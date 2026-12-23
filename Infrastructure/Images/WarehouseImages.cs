using System.Text.Json;
using System.Text.RegularExpressions;

namespace Brink.WarehouseCatalog;

internal sealed partial class WarehouseImages(string directory)
{
    public string? GetImagePath(string fileName) => ImageFileName().IsMatch(fileName)
        ? Path.Combine(directory, "images", fileName)
        : null;

    public async Task<(IReadOnlyDictionary<string, string?> Map, bool Available)> ReadMapAsync(CancellationToken cancellationToken)
    {
        try
        {
            if (!Directory.Exists(directory))
                return (new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase), false);
            return (await ReadAvailableMapAsync(cancellationToken), true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
        {
            return (new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase), false);
        }
    }

    private async Task<IReadOnlyDictionary<string, string?>> ReadAvailableMapAsync(CancellationToken cancellationToken)
    {
        var manifest = Path.Combine(directory, "images-map.json");
        var available = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
        if (!File.Exists(manifest))
            return available;

        await using var stream = new FileStream(
            manifest, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete, 81920, useAsync: true
        );
        var map = await JsonSerializer.DeserializeAsync<Dictionary<string, string>>(
            stream, cancellationToken: cancellationToken
        );
        if (map is null)
            return available;

        foreach (var (sku, fileName) in map)
        {
            var path = fileName is null ? null : GetImagePath(fileName);
            if (path is not null && File.Exists(path) && !available.TryAdd(sku, fileName)
                && available[sku] != fileName)
                available[sku] = null;
        }
        return available;
    }

    [GeneratedRegex(@"\A[0-9]{7,}_0\.(?:jpg|jpeg|png|gif|webp|bmp|avif|ico)\z")]
    private static partial Regex ImageFileName();
}
