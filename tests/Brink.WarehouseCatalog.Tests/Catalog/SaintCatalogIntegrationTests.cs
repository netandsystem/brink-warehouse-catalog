using Brink.WarehouseCatalog;
using Xunit;

namespace Brink.WarehouseCatalog.Tests;

public sealed class SaintCatalogIntegrationTests
{
    [Theory]
    [InlineData("1752-12-31", null)]
    [InlineData(null, "1752-12-31")]
    [InlineData(null, "9999-12-31")]
    public void MovementFiltersRejectDatesThatCannotBeUsedInSql(string? from, string? to)
    {
        Assert.False(SaintCatalog.TryParseMovementFilters(from, to, null, out _, out _, out _, out var error));
        Assert.NotNull(error);
    }

    [Fact]
    public void MovementFiltersAllowTheFirstSqlDate()
    {
        Assert.True(SaintCatalog.TryParseMovementFilters("1753-01-01", "1753-01-01", null,
            out var from, out var toExclusive, out _, out _));
        Assert.Equal(new DateTime(1753, 1, 1), from);
        Assert.Equal(new DateTime(1753, 1, 2), toExclusive);
    }

    [SaintFixtureFact]
    public async Task ReadsDeposit01AndSearchesWithoutImages()
    {
        var connectionString = Environment.GetEnvironmentVariable("WAREHOUSE_TEST_SAINT_CONNECTION")!;
        var images = new WarehouseImages(Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N")));
        var catalog = new SaintCatalog(connectionString, images);

        var all = await catalog.SearchAsync("", 1, CancellationToken.None);
        Assert.False(all.ImagesAvailable);
        Assert.Collection(all.Products,
            product =>
            {
                Assert.Equal("A01", product.Sku);
                Assert.Equal(-6.125m, product.Quantity);
                Assert.Equal("Acero cromado", product.Description2);
                Assert.Equal("Brink", product.Brand);
                Assert.Equal(4, product.QuantityPerPackage);
                Assert.Equal(0, product.QuantityPerBulk);
                Assert.True(product.RequireBatchMultiples);
                Assert.Null(product.ImageUrl);
            },
            product =>
            {
                Assert.Equal("B02", product.Sku);
                Assert.Equal(0m, product.Quantity);
                Assert.Null(product.Description2);
                Assert.Null(product.Brand);
                Assert.Equal(1, product.QuantityPerPackage);
                Assert.Null(product.QuantityPerBulk);
                Assert.False(product.RequireBatchMultiples);
            });

        var byCode = await catalog.SearchAsync("A01", 1, CancellationToken.None);
        Assert.Equal("A01", Assert.Single(byCode.Products).Sku);
        var byDescription = await catalog.SearchAsync("Martillo", 1, CancellationToken.None);
        Assert.Equal("B02", Assert.Single(byDescription.Products).Sku);
        var byDescription2 = await catalog.SearchAsync("cromado", 1, CancellationToken.None);
        Assert.Equal("A01", Assert.Single(byDescription2.Products).Sku);
        var literalWildcard = await catalog.SearchAsync("%", 1, CancellationToken.None);
        Assert.Empty(literalWildcard.Products);
    }

    [Fact]
    public void ValidatesMovementFiltersAndAllowedOperations()
    {
        Assert.True(SaintCatalog.TryParseMovementFilters("2026-11-01", "2026-11-30", "fac,dev,aju",
            out var from, out var toExclusive, out var ops, out var error));
        Assert.Null(error);
        Assert.Equal(new DateTime(2026, 11, 1), from);
        Assert.Equal(new DateTime(2026, 12, 1), toExclusive);
        Assert.Equal(new[] { "FAC", "DEV", "AJU" }, ops);

        Assert.False(SaintCatalog.TryParseMovementFilters("2026-11-30", "2026-11-01", null, out _, out _, out _, out error));
        Assert.NotNull(error);
        Assert.False(SaintCatalog.TryParseMovementFilters(null, null, "TRA", out _, out _, out _, out error));
        Assert.NotNull(error);
        Assert.False(SaintCatalog.TryParseMovementFilters("mala-fecha", null, null, out _, out _, out _, out error));
        Assert.NotNull(error);
    }

    [SaintFixtureFact]
    public async Task ReadsProductMovementsForAllowedOperationsAndFilters()
    {
        var connectionString = Environment.GetEnvironmentVariable("WAREHOUSE_TEST_SAINT_CONNECTION")!;
        var images = new WarehouseImages(Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N")));
        var catalog = new SaintCatalog(connectionString, images);

        var all = await catalog.GetMovementsAsync("A01", null, null, [], 1, CancellationToken.None);
        Assert.Equal("A01", all.Sku);
        Assert.NotNull(all.Product);
        Assert.Equal(7, all.Movements.Count);
        Assert.DoesNotContain(all.Movements, m => m.Operation == "NEC");

        var byOp = await catalog.GetMovementsAsync("A01", new DateTime(2026, 11, 20), new DateTime(2026, 11, 22), ["FAC", "DEV"], 1, CancellationToken.None);
        Assert.Collection(byOp.Movements,
            dev => { Assert.Equal("DEV", dev.Operation); Assert.Equal(2m, dev.Quantity); Assert.Equal("183", dev.Seller); },
            fac => { Assert.Equal("FAC", fac.Operation); Assert.Equal(-5m, fac.Quantity); Assert.Equal("10001 FERRETERIA UNO C.A.", fac.CustomerName); });
    }
}

public sealed class SaintFixtureFactAttribute : FactAttribute
{
    public SaintFixtureFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("WAREHOUSE_TEST_SAINT_CONNECTION")))
            Skip = "Requiere el SQL Server de prueba configurado con WAREHOUSE_TEST_SAINT_CONNECTION.";
    }
}
