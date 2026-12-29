using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Xunit;

namespace Brink.WarehouseCatalog.Tests;

public sealed class WarehouseMigrationTests
{
    // Objetivo: comprobar que la base local tiene una migración completa y reproducible.
    [Fact]
    public void LocalMigrationBuildsAllTablesAndMatchesTheRuntimeModel()
    {
        // 1. Preparar: configurar un SQL Server ficticio para generar SQL sin abrir la conexión.
        using var db = new WarehouseDb(new DbContextOptionsBuilder<WarehouseDb>()
            .UseSqlServer("Server=unused;Database=WarehouseFixture;Integrated Security=True").Options);

        // 2. Ejecutar: generar el SQL idempotente y comparar el modelo con el snapshot.
        var sql = db.GetService<IMigrator>().GenerateScript(options: MigrationsSqlGenerationOptions.Idempotent);
        var pendingChanges = db.Database.HasPendingModelChanges();

        // 3. Verificar: el esquema nuevo incluye acceso, ubicaciones, auditoría e índice compuesto del historial sin depender de Saint.
        Assert.False(pendingChanges);
        Assert.Contains("ALTER TABLE [ProductLocations] ADD [Warehouse] nvarchar(32) NULL", sql, StringComparison.Ordinal);
        foreach (var column in new[] { "Aisle", "Bin", "Level" })
            Assert.Contains($"ALTER TABLE [ProductLocations] ALTER COLUMN [{column}] nvarchar(32) NULL", sql, StringComparison.Ordinal);
        Assert.Contains("ALTER TABLE [LocationChanges] ADD [BeforeWarehouse] nvarchar(32) NULL", sql, StringComparison.Ordinal);
        Assert.Contains("ALTER TABLE [LocationChanges] ADD [AfterWarehouse] nvarchar(32) NULL", sql, StringComparison.Ordinal);
        Assert.Contains("ON [LocationChanges] ([Sku], [ChangedAtUtc] DESC, [Id] DESC)", sql, StringComparison.Ordinal);
        Assert.Contains("rowversion", sql, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("SAPROD", sql, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("SAEXIS", sql, StringComparison.OrdinalIgnoreCase);
        foreach (var entity in db.Model.GetEntityTypes())
            Assert.Contains($"CREATE TABLE [{entity.GetTableName()}]", sql, StringComparison.Ordinal);
    }
}
