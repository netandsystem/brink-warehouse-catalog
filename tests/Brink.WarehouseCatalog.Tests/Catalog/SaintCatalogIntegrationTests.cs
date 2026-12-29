using Brink.WarehouseCatalog;
using Xunit;

namespace Brink.WarehouseCatalog.Tests;

[Collection("SQL Server integration")]
[Trait("Category", "Integration")]
public sealed class SaintCatalogIntegrationTests(SqlServerFixture fixture)
{
    [Fact]
    public async Task ReadsDeposit01AndSearchesWithoutImages()
    {
        var connectionString = fixture.SaintConnection;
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
    public async Task ReadsProductMovementsForAllowedOperationsAndFilters()
    {
        var connectionString = fixture.SaintConnection;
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
