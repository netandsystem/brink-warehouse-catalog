using System.Data;
using Microsoft.Data.SqlClient;

namespace Brink.WarehouseCatalog;

internal sealed class SaintCatalog(string connectionString, WarehouseImages images)
{
    private const int PageSize = 50;
    private const string SearchSql = """
        SELECT p.CodProd, p.Descrip, p.Descrip2, COALESCE(s.Existen, 0), pack.Cant, pack.CantB, CONVERT(bit, pack.disponible), p.Marca
        FROM dbo.SAPROD AS p
        LEFT JOIN dbo.SAEXIS AS s ON s.CodProd = p.CodProd AND s.CodUbic = @deposit
        LEFT JOIN dbo.SAPROD_01 AS pack ON pack.CodProd = p.CodProd
        WHERE p.Activo <> 0
            AND (@query IS NULL OR p.CodProd LIKE @query ESCAPE '~'
                OR p.Descrip LIKE @query ESCAPE '~' OR p.Descrip2 LIKE @query ESCAPE '~')
        ORDER BY p.CodProd
        OFFSET @offset ROWS FETCH NEXT @count ROWS ONLY;
        """;

    public async Task<CatalogPage> SearchAsync(string query, int page, CancellationToken cancellationToken)
    {
        var (imageMap, imagesAvailable) = await images.ReadMapAsync(cancellationToken);
        var products = new List<CatalogProduct>(PageSize + 1);
        await using var connection = new SqlConnection(connectionString);
        await connection.OpenAsync(cancellationToken);
        await using var command = new SqlCommand(SearchSql, connection) { CommandTimeout = 10 };
        command.Parameters.Add("@deposit", SqlDbType.VarChar, 10).Value = "01";
        command.Parameters.Add("@query", SqlDbType.NVarChar, 162).Value = query.Length == 0
            ? DBNull.Value
            : "%" + EscapeSearch(query) + "%";
        command.Parameters.Add("@offset", SqlDbType.Int).Value = (page - 1) * PageSize;
        command.Parameters.Add("@count", SqlDbType.Int).Value = PageSize + 1;

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            var sku = reader.GetString(0).Trim();
            var description = reader.IsDBNull(1) ? "" : reader.GetString(1).Trim();
            var description2 = reader.IsDBNull(2) ? null : reader.GetString(2).Trim();
            if (string.IsNullOrEmpty(description2)) description2 = null;
            var brand = reader.IsDBNull(7) ? null : reader.GetString(7).Trim();
            if (string.IsNullOrEmpty(brand)) brand = null;
            var quantityPerPackage = reader.IsDBNull(4) ? 1 : (int)Math.Max(1, reader.GetDecimal(4));
            int? quantityPerBulk = reader.IsDBNull(5) ? null : (int)decimal.Truncate(reader.GetDecimal(5));
            imageMap.TryGetValue(sku, out var fileName);
            products.Add(new CatalogProduct(sku, description, description2, reader.GetDecimal(3),
                quantityPerPackage, quantityPerBulk, fileName is null ? null : $"/product-images/{fileName}",
                RequireBatchMultiples: !reader.IsDBNull(6) && reader.GetBoolean(6), Brand: brand));
        }

        var hasMore = products.Count > PageSize;
        if (hasMore)
            products.RemoveAt(PageSize);
        return new CatalogPage(products, page, hasMore, imagesAvailable);
    }

    public async Task<HashSet<string>> FindCanonicalSkusAsync(IReadOnlyCollection<string> requested, CancellationToken cancellationToken)
    {
        var result = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (requested.Count == 0) return result;
        await using var connection = new SqlConnection(connectionString);
        await connection.OpenAsync(cancellationToken);
        foreach (var batch in requested.Distinct(StringComparer.OrdinalIgnoreCase).Chunk(200))
        {
            var parameters = batch.Select((_, index) => $"@sku{index}").ToArray();
            await using var command = new SqlCommand($"SELECT CodProd FROM dbo.SAPROD WHERE Activo <> 0 AND CodProd IN ({string.Join(",", parameters)})", connection) { CommandTimeout = 10 };
            for (var i = 0; i < batch.Length; i++) command.Parameters.Add(parameters[i], SqlDbType.VarChar, 80).Value = batch[i];
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken)) result.Add(reader.GetString(0).Trim());
        }
        return result;
    }

    private static string EscapeSearch(string query) => query
        .Replace("~", "~~", StringComparison.Ordinal)
        .Replace("%", "~%", StringComparison.Ordinal)
        .Replace("_", "~_", StringComparison.Ordinal)
        .Replace("[", "~[", StringComparison.Ordinal);
}

internal sealed record CatalogProduct(string Sku, string Description, string? Description2, decimal Quantity,
    int QuantityPerPackage, int? QuantityPerBulk, string? ImageUrl, ProductLocationView? Location = null, bool RequireBatchMultiples = false, string? Brand = null);
internal sealed record CatalogPage(IReadOnlyList<CatalogProduct> Products, int Page, bool HasMore, bool ImagesAvailable, bool LocationsAvailable = false);
