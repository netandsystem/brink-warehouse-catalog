using Brink.WarehouseCatalog;
using Xunit;

namespace Brink.WarehouseCatalog.Tests;

public sealed class WarehouseImagesTests : IDisposable
{
    private readonly string directory = Path.Combine(Path.GetTempPath(), "warehouse-tests", Guid.NewGuid().ToString("N"));

    [Fact]
    public async Task ReportsAvailabilityAsTheDirectoryDisappearsAndReturns()
    {
        var images = new WarehouseImages(directory);
        Assert.False((await images.ReadMapAsync(CancellationToken.None)).Available);

        Directory.CreateDirectory(directory);
        Assert.True((await images.ReadMapAsync(CancellationToken.None)).Available);

        Directory.Delete(directory);
        Assert.False((await images.ReadMapAsync(CancellationToken.None)).Available);

        Directory.CreateDirectory(directory);
        Assert.True((await images.ReadMapAsync(CancellationToken.None)).Available);
    }

    [Fact]
    public async Task RecoversAfterManifestIsCorrupted()
    {
        Directory.CreateDirectory(directory);
        var manifest = Path.Combine(directory, "images-map.json");
        await File.WriteAllTextAsync(manifest, "{invalid");
        var images = new WarehouseImages(directory);

        var failed = await images.ReadMapAsync(CancellationToken.None);
        Assert.False(failed.Available);
        Assert.Empty(failed.Map);

        await File.WriteAllTextAsync(manifest, "{}");
        var recovered = await images.ReadMapAsync(CancellationToken.None);
        Assert.True(recovered.Available);
        Assert.Empty(recovered.Map);
    }

    [Fact]
    public async Task IncludesOnlySafeFileNamesThatExist()
    {
        Directory.CreateDirectory(Path.Combine(directory, "images"));
        await File.WriteAllTextAsync(Path.Combine(directory, "images", "0000001_0.png"), "test");
        await File.WriteAllTextAsync(Path.Combine(directory, "images-map.json"),
            """{"SKU":"0000001_0.png","MISSING":"0000002_0.jpg","UNSAFE":"../other.png"}""");
        var images = new WarehouseImages(directory);

        var result = await images.ReadMapAsync(CancellationToken.None);

        Assert.True(result.Available);
        Assert.Single(result.Map);
        Assert.Equal("0000001_0.png", result.Map["sku"]);
        Assert.Null(images.GetImagePath("../other.png"));
    }

    [Fact]
    public async Task AmbiguousSkuDoesNotPointToAnImage()
    {
        Directory.CreateDirectory(Path.Combine(directory, "images"));
        await File.WriteAllTextAsync(Path.Combine(directory, "images", "0000001_0.png"), "one");
        await File.WriteAllTextAsync(Path.Combine(directory, "images", "0000002_0.png"), "two");
        await File.WriteAllTextAsync(Path.Combine(directory, "images-map.json"),
            """{"SKU":"0000001_0.png","sku":"0000002_0.png"}""");

        var result = await new WarehouseImages(directory).ReadMapAsync(CancellationToken.None);

        Assert.True(result.Available);
        Assert.Single(result.Map);
        Assert.Null(result.Map["SKU"]);
    }

    public void Dispose()
    {
        if (Directory.Exists(directory))
            Directory.Delete(directory, recursive: true);
    }
}
