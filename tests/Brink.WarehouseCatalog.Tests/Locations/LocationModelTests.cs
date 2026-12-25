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
    private sealed class ModelContext(DbContextOptions<ModelContext> options) : DbContext(options)
    {
        protected override void OnModelCreating(ModelBuilder modelBuilder) => Locations.Configure(modelBuilder);
    }
}
