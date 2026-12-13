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
                Assert.Null(product.ImageUrl);
            },
            product =>
            {
                Assert.Equal("B02", product.Sku);
                Assert.Equal(0m, product.Quantity);
            });

        var byCode = await catalog.SearchAsync("A01", 1, CancellationToken.None);
        Assert.Equal("A01", Assert.Single(byCode.Products).Sku);
        var byDescription = await catalog.SearchAsync("Martillo", 1, CancellationToken.None);
        Assert.Equal("B02", Assert.Single(byDescription.Products).Sku);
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
