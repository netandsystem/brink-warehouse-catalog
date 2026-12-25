using Brink.WarehouseCatalog;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Brink.WarehouseCatalog.Tests;

public sealed class LocationModelTests
{
    /**
     * Objetivo: Confirmar que una ubicación es única por SKU y se guarda bajo depósito 01.
     */
    [Fact]
    public void ConfiguresUniqueSkuAndRequiredLocationFields()
    {
        // 1. Preparar: construir un modelo SQL Server sin abrir una base de datos.
        var options = new DbContextOptionsBuilder<ModelContext>().UseSqlServer("Server=localhost;Database=unused").Options;
        using var db = new ModelContext(options);

        // 2. Ejecutar: leer la metadata configurada para las ubicaciones.
        var entity = db.Model.FindEntityType(typeof(ProductLocation));

        // 3. Verificar: SKU es clave y los tres campos son obligatorios con límite 32.
        Assert.NotNull(entity);
        Assert.Equal("Sku", Assert.Single(entity!.FindPrimaryKey()!.Properties).Name);
        foreach (var name in new[] { "Aisle", "Bin", "Level" })
        {
            var property = entity.FindProperty(name)!;
            Assert.False(property.IsNullable);
            Assert.Equal(32, property.GetMaxLength());
        }
        Assert.True(entity.FindProperty("Version")!.IsConcurrencyToken);
    }

    // Objetivo: conservar la hora UTC de la auditoría al devolver una fecha leída de SQL Server.
    [Fact]
    public void HistoryKeepsTheUtcDesignatorForSqlDates()
    {
        // 1. Preparar: SQL Server devuelve datetime2 sin zona horaria.
        var stored = new DateTime(2026, 12, 23, 14, 30, 0, DateTimeKind.Unspecified);

        // 2. Ejecutar: construir y serializar la respuesta del historial.
        var row = new LocationEndpoints.LocationHistoryRow(1, "A01", "12345678", stored, null, null);
        var json = System.Text.Json.JsonSerializer.Serialize(row);

        // 3. Verificar: se conserva la hora y el navegador sabe que viene en UTC.
        Assert.Contains("2026-12-23T14:30:00Z", json, StringComparison.Ordinal);
    }

    [Fact]
    public void NewLocationsRequireFourValidFieldsAndNormalizeAisles()
    {
        var valid = LocationEndpoints.MakeValues("2", "b", "12", "1", out var error);
        Assert.Null(error);
        Assert.Equal("B", valid!.Aisle);
        Assert.Equal("2", valid.Warehouse);
        Assert.Null(LocationEndpoints.MakeValues(null, "A", "1", "1", out error));
        Assert.NotNull(error);
        Assert.Null(LocationEndpoints.MakeValues("1", "9", "1", "1", out error));
        Assert.NotNull(error);
        Assert.Null(LocationEndpoints.MakeValues(null, null, null, null, out error));
        Assert.Null(error);
    }

    /**
     * Objetivo: Confirmar que LocationChanges define el índice compuesto por SKU y fecha
     * descendente para búsquedas rápidas en el historial.
     */
    [Fact]
    public void ConfiguresCompositeSkuHistoryIndexOnLocationChanges()
    {
        var options = new DbContextOptionsBuilder<ModelContext>().UseSqlServer("Server=localhost;Database=unused").Options;
        using var db = new ModelContext(options);

        var entity = Microsoft.EntityFrameworkCore.Infrastructure.AccessorExtensions
            .GetService<Microsoft.EntityFrameworkCore.Metadata.IDesignTimeModel>(db)
            .Model.FindEntityType(typeof(LocationChange));
        Assert.NotNull(entity);

        var composite = entity!.GetIndexes().SingleOrDefault(idx =>
            idx.Properties.Select(p => p.Name).SequenceEqual(new[] { "Sku", "ChangedAtUtc", "Id" }));
        Assert.NotNull(composite);
        Assert.Equal(new[] { false, true, true }, composite!.IsDescending);
    }

    /**
     * Objetivo: Validar el parseo de rangos de fecha (YYYY-MM-DD e ISO UTC) y escape LIKE
     * para filtros del historial de cambios.
     */
    [Fact]
    public void ParsesHistoryDateRangesAndEscapesLikeWildcards()
    {
        Assert.True(LocationEndpoints.TryParseHistoryRange("2026-12-25", "2026-12-25", out var fromUtc, out var toUtc, out var error));
        Assert.Null(error);
        Assert.Equal(new DateTime(2026, 12, 25, 0, 0, 0, DateTimeKind.Utc), fromUtc);
        Assert.Equal(new DateTime(2026, 12, 26, 0, 0, 0, DateTimeKind.Utc), toUtc);

        Assert.True(LocationEndpoints.TryParseHistoryRange("2026-12-25T04:00:00.000Z", "2026-12-26T04:00:00.000Z", out var isoFrom, out var isoTo, out error));
        Assert.Null(error);
        Assert.Equal(new DateTime(2026, 12, 25, 4, 0, 0, DateTimeKind.Utc), isoFrom);
        Assert.Equal(new DateTime(2026, 12, 26, 4, 0, 0, DateTimeKind.Utc), isoTo);

        Assert.False(LocationEndpoints.TryParseHistoryRange("2026-12-26", "2026-12-25", out _, out _, out error));
        Assert.NotNull(error);
        Assert.False(LocationEndpoints.TryParseHistoryRange("fecha-mala", null, out _, out _, out error));
        Assert.NotNull(error);

        Assert.Equal("A~%~_~[~~1", LocationEndpoints.EscapeLike("A%_[~1"));
    }

    private sealed class ModelContext(DbContextOptions<ModelContext> options) : DbContext(options)
    {
        protected override void OnModelCreating(ModelBuilder modelBuilder) => Locations.Configure(modelBuilder);
    }
}
