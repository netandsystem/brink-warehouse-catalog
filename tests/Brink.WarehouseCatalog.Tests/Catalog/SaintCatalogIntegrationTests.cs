using Brink.WarehouseCatalog;
using Xunit;

namespace Brink.WarehouseCatalog.Tests;

public sealed class SaintCatalogIntegrationTests
{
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
}

public sealed class SaintFixtureFactAttribute : FactAttribute
{
    public SaintFixtureFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("WAREHOUSE_TEST_SAINT_CONNECTION")))
            Skip = "Requiere el SQL Server de prueba configurado con WAREHOUSE_TEST_SAINT_CONNECTION.";
    }
}
