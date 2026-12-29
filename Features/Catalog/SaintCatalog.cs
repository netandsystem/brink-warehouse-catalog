using System.Data.SqlTypes;
using System.Data;
using System.Globalization;
using Microsoft.Data.SqlClient;

namespace Brink.WarehouseCatalog;

internal sealed class SaintCatalog(string connectionString, WarehouseImages images)
{
    private const int PageSize = 50;
    private const int MovementsPageSize = 50;
    internal static readonly string[] AllowedMovementOperations = ["FAC", "DEV", "COM", "DEC", "CAR", "DES", "AJU"];
    private static readonly HashSet<string> AllowedMovementOperationsSet = new(AllowedMovementOperations, StringComparer.OrdinalIgnoreCase);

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

    private const string ProductHeaderSql = """
        SELECT TOP 1 p.CodProd, p.Descrip, p.Marca, COALESCE(s.Existen, 0)
        FROM dbo.SAPROD AS p
        LEFT JOIN dbo.SAEXIS AS s ON s.CodProd = p.CodProd AND s.CodUbic = @deposit
        WHERE p.CodProd = @sku;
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

    public async Task<ProductMovementsPage> GetMovementsAsync(string sku, DateTime? fromDate, DateTime? toDateExclusive,
        IReadOnlyCollection<string> operations, int page, CancellationToken cancellationToken)
    {
        var activeOps = operations.Count == 0
            ? new HashSet<string>(AllowedMovementOperations, StringComparer.OrdinalIgnoreCase)
            : new HashSet<string>(operations, StringComparer.OrdinalIgnoreCase);

        var branches = new List<string>(3);

        var salesTypes = new List<string>(2);
        if (activeOps.Contains("FAC")) salesTypes.Add("'A'");
        if (activeOps.Contains("DEV")) salesTypes.Add("'B'");
        if (salesTypes.Count > 0)
        {
            branches.Add($"""
                SELECT
                    RTRIM(i.CodItem) AS Sku,
                    COALESCE(NULLIF(RTRIM(i.Descrip1), ''), '') AS Description,
                    CASE i.TipoFac WHEN 'A' THEN 'FAC' ELSE 'DEV' END AS Operation,
                    RTRIM(i.NumeroD) AS Document,
                    f.FechaE AS IssuedAt,
                    LTRIM(RTRIM(CONCAT(RTRIM(COALESCE(f.CodClie, '')), ' ', RTRIM(COALESCE(f.Descrip, ''))))) AS CustomerName,
                    COALESCE(NULLIF(RTRIM(i.CodVend), ''), NULLIF(RTRIM(f.CodVend), ''), '') AS Seller,
                    CASE WHEN i.TipoFac = 'A' THEN -ABS(i.Cantidad) ELSE ABS(i.Cantidad) END AS Quantity,
                    i.NroLinea AS LineNumber
                FROM dbo.SAITEMFAC AS i
                INNER JOIN dbo.SAFACT AS f ON f.TipoFac = i.TipoFac AND f.NumeroD = i.NumeroD
                WHERE i.TipoFac IN ({string.Join(",", salesTypes)})
                  AND i.CodItem = @sku
                  AND i.CodUbic = @deposit
                  AND (@from IS NULL OR f.FechaE >= @from)
                  AND (@to IS NULL OR f.FechaE < @to)
                """);
        }

        var purchaseTypes = new List<string>(2);
        if (activeOps.Contains("COM")) purchaseTypes.Add("'H'");
        if (activeOps.Contains("DEC")) purchaseTypes.Add("'I'");
        if (purchaseTypes.Count > 0)
        {
            branches.Add($"""
                SELECT
                    RTRIM(i.CodItem) AS Sku,
                    COALESCE(NULLIF(RTRIM(i.Descrip1), ''), '') AS Description,
                    CASE i.TipoCom WHEN 'H' THEN 'COM' ELSE 'DEC' END AS Operation,
                    RTRIM(i.NumeroD) AS Document,
                    c.FechaE AS IssuedAt,
                    LTRIM(RTRIM(CONCAT(RTRIM(COALESCE(c.CodProv, '')), ' ', RTRIM(COALESCE(c.Descrip, ''))))) AS CustomerName,
                    '' AS Seller,
                    CASE WHEN i.TipoCom = 'H' THEN ABS(i.Cantidad) ELSE -ABS(i.Cantidad) END AS Quantity,
                    i.NroLinea AS LineNumber
                FROM dbo.SAITEMCOM AS i
                INNER JOIN dbo.SACOMP AS c ON c.TipoCom = i.TipoCom AND c.NumeroD = i.NumeroD
                WHERE i.TipoCom IN ({string.Join(",", purchaseTypes)})
                  AND i.CodItem = @sku
                  AND i.CodUbic = @deposit
                  AND (@from IS NULL OR c.FechaE >= @from)
                  AND (@to IS NULL OR c.FechaE < @to)
                """);
        }

        var inventoryTypes = new List<string>(3);
        if (activeOps.Contains("CAR")) inventoryTypes.Add("'O'");
        if (activeOps.Contains("DES")) inventoryTypes.Add("'P'");
        if (activeOps.Contains("AJU")) inventoryTypes.Add("'Q'");
        if (inventoryTypes.Count > 0)
        {
            branches.Add($"""
                SELECT
                    RTRIM(i.CodItem) AS Sku,
                    COALESCE(NULLIF(RTRIM(i.Descrip1), ''), '') AS Description,
                    CASE i.TipoOpI WHEN 'O' THEN 'CAR' WHEN 'P' THEN 'DES' ELSE 'AJU' END AS Operation,
                    RTRIM(i.NumeroD) AS Document,
                    o.FechaE AS IssuedAt,
                    COALESCE(NULLIF(RTRIM(o.Autori), ''), NULLIF(RTRIM(o.UsoMat), ''), '') AS CustomerName,
                    '' AS Seller,
                    CASE i.TipoOpI
                        WHEN 'O' THEN ABS(i.Cantidad)
                        WHEN 'P' THEN -ABS(i.Cantidad)
                        ELSE CASE WHEN COALESCE(i.Signo, 1) < 0 THEN -ABS(i.Cantidad) ELSE i.Cantidad END
                    END AS Quantity,
                    i.NroLinea AS LineNumber
                FROM dbo.SAITEMOPI AS i
                INNER JOIN dbo.SAOPEI AS o ON o.TipoOpI = i.TipoOpI AND o.NumeroD = i.NumeroD
                WHERE i.TipoOpI IN ({string.Join(",", inventoryTypes)})
                  AND i.CodItem = @sku
                  AND i.CodUbic = @deposit
                  AND (@from IS NULL OR o.FechaE >= @from)
                  AND (@to IS NULL OR o.FechaE < @to)
                """);
        }

        var (imageMap, _) = await images.ReadMapAsync(cancellationToken);

        await using var connection = new SqlConnection(connectionString);
        await connection.OpenAsync(cancellationToken);

        MovementProductSummary? product = null;
        await using (var headerCmd = new SqlCommand(ProductHeaderSql, connection) { CommandTimeout = 10 })
        {
            headerCmd.Parameters.Add("@sku", SqlDbType.VarChar, 80).Value = sku;
            headerCmd.Parameters.Add("@deposit", SqlDbType.VarChar, 10).Value = "01";
            await using var reader = await headerCmd.ExecuteReaderAsync(cancellationToken);
            if (await reader.ReadAsync(cancellationToken))
            {
                var canonicalSku = reader.GetString(0).Trim();
                var desc = reader.IsDBNull(1) ? "" : reader.GetString(1).Trim();
                var brand = reader.IsDBNull(2) ? null : reader.GetString(2).Trim();
                if (string.IsNullOrEmpty(brand)) brand = null;
                imageMap.TryGetValue(canonicalSku, out var fileName);
                product = new MovementProductSummary(canonicalSku, desc, brand, reader.GetDecimal(3),
                    fileName is null ? null : $"/product-images/{fileName}");
            }
        }

        var movements = new List<ProductMovement>(MovementsPageSize + 1);
        var sql = $"""
            SELECT Sku, Description, Operation, Document, IssuedAt, CustomerName, Seller, Quantity
            FROM (
                {string.Join("\nUNION ALL\n", branches)}
            ) AS m
            ORDER BY IssuedAt DESC, Document DESC, LineNumber DESC
            OFFSET @offset ROWS FETCH NEXT @count ROWS ONLY;
            """;

        await using (var cmd = new SqlCommand(sql, connection) { CommandTimeout = 15 })
        {
            cmd.Parameters.Add("@sku", SqlDbType.VarChar, 80).Value = product?.Sku ?? sku;
            cmd.Parameters.Add("@deposit", SqlDbType.VarChar, 10).Value = "01";
            cmd.Parameters.Add("@from", SqlDbType.DateTime).Value = (object?)fromDate ?? DBNull.Value;
            cmd.Parameters.Add("@to", SqlDbType.DateTime).Value = (object?)toDateExclusive ?? DBNull.Value;
            cmd.Parameters.Add("@offset", SqlDbType.Int).Value = (page - 1) * MovementsPageSize;
            cmd.Parameters.Add("@count", SqlDbType.Int).Value = MovementsPageSize + 1;

            await using var reader = await cmd.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                var rowSku = reader.GetString(0).Trim();
                var rowDesc = reader.IsDBNull(1) ? "" : reader.GetString(1).Trim();
                if (string.IsNullOrEmpty(rowDesc)) rowDesc = product?.Description ?? rowSku;
                var operation = reader.GetString(2).Trim();
                var document = reader.IsDBNull(3) ? "" : reader.GetString(3).Trim();
                var issuedAt = reader.GetDateTime(4);
                var customerName = reader.IsDBNull(5) ? null : reader.GetString(5).Trim();
                if (string.IsNullOrEmpty(customerName)) customerName = null;
                var seller = reader.IsDBNull(6) ? null : reader.GetString(6).Trim();
                if (string.IsNullOrEmpty(seller)) seller = null;
                var quantity = reader.GetDecimal(7);
                movements.Add(new ProductMovement(rowSku, rowDesc, operation, document, issuedAt, customerName, seller, quantity));
            }
        }

        var hasMore = movements.Count > MovementsPageSize;
        if (hasMore)
            movements.RemoveAt(MovementsPageSize);

        return new ProductMovementsPage(product?.Sku ?? sku, product, movements, page, hasMore);
    }

    internal static bool TryParseMovementFilters(string? from, string? to, string? op,
        out DateTime? fromDate, out DateTime? toDateExclusive, out string[] operations, out string? error)
    {
        fromDate = null;
        toDateExclusive = null;
        operations = [];
        error = null;

        if (!string.IsNullOrWhiteSpace(from))
        {
            if (!DateOnly.TryParseExact(from.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsedFrom) ||
                parsedFrom < DateOnly.FromDateTime(SqlDateTime.MinValue.Value))
            {
                error = "La fecha inicial no es válida.";
                return false;
            }
            fromDate = parsedFrom.ToDateTime(TimeOnly.MinValue);
        }

        if (!string.IsNullOrWhiteSpace(to))
        {
            if (!DateOnly.TryParseExact(to.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsedTo) ||
                parsedTo < DateOnly.FromDateTime(SqlDateTime.MinValue.Value) || parsedTo == DateOnly.MaxValue)
            {
                error = "La fecha final no es válida.";
                return false;
            }
            toDateExclusive = parsedTo.AddDays(1).ToDateTime(TimeOnly.MinValue);
        }

        if (fromDate.HasValue && toDateExclusive.HasValue && fromDate.Value >= toDateExclusive.Value)
        {
            error = "La fecha inicial no puede ser mayor que la fecha final.";
            return false;
        }

        if (!string.IsNullOrWhiteSpace(op))
        {
            var parsedOps = op.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Select(x => x.ToUpperInvariant())
                .Distinct(StringComparer.Ordinal)
                .ToArray();
            if (parsedOps.Any(x => !AllowedMovementOperationsSet.Contains(x)))
            {
                error = "Operación no válida.";
                return false;
            }
            operations = parsedOps;
        }

        return true;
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

    private static string EscapeSearch(string query) => SqlServerText.EscapeLike(query);
}

internal sealed record CatalogProduct(string Sku, string Description, string? Description2, decimal Quantity,
    int QuantityPerPackage, int? QuantityPerBulk, string? ImageUrl, ProductLocationView? Location = null, bool RequireBatchMultiples = false, string? Brand = null);
internal sealed record CatalogPage(IReadOnlyList<CatalogProduct> Products, int Page, bool HasMore, bool ImagesAvailable, bool LocationsAvailable = false);
internal sealed record MovementProductSummary(string Sku, string Description, string? Brand, decimal Quantity, string? ImageUrl = null);
internal sealed record ProductMovement(string Sku, string Description, string Operation, string Document, DateTime IssuedAt,
    string? CustomerName, string? Seller, decimal Quantity);
internal sealed record ProductMovementsPage(string Sku, MovementProductSummary? Product, IReadOnlyList<ProductMovement> Movements, int Page, bool HasMore);
