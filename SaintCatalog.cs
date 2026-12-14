using System.Data;
using Microsoft.Data.SqlClient;

namespace Brink.WarehouseCatalog;

internal sealed class SaintCatalog(string connectionString, WarehouseImages images)
{
    private const int PageSize = 50;
    private const string SearchSql = """
        SELECT p.CodProd, p.Descrip, COALESCE(s.Existen, 0)
        FROM dbo.SAPROD AS p
        LEFT JOIN dbo.SAEXIS AS s ON s.CodProd = p.CodProd AND s.CodUbic = @deposit
        WHERE p.Activo <> 0
            AND (@query IS NULL OR p.CodProd LIKE @query ESCAPE '~' OR p.Descrip LIKE @query ESCAPE '~')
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
            imageMap.TryGetValue(sku, out var fileName);
            products.Add(new CatalogProduct(sku, description, reader.GetDecimal(2),
                fileName is null ? null : $"/product-images/{fileName}"));
        }

        var hasMore = products.Count > PageSize;
        if (hasMore)
            products.RemoveAt(PageSize);
        return new CatalogPage(products, page, hasMore, imagesAvailable);
    }

    private static string EscapeSearch(string query) => query
        .Replace("~", "~~", StringComparison.Ordinal)
        .Replace("%", "~%", StringComparison.Ordinal)
        .Replace("_", "~_", StringComparison.Ordinal)
        .Replace("[", "~[", StringComparison.Ordinal);
}

internal sealed record CatalogProduct(string Sku, string Description, decimal Quantity, string? ImageUrl);
internal sealed record CatalogPage(IReadOnlyList<CatalogProduct> Products, int Page, bool HasMore, bool ImagesAvailable);
