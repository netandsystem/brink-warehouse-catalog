using System.Security.Claims;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace Brink.WarehouseCatalog;

internal static class LocationEndpoints
{
    public static void MapLocationEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/supervisor/locations").RequireAuthorization("Supervisor");
        group.MapGet("", GetPageAsync);
        group.MapGet("/history", GetHistoryAsync);
        group.MapPost("/preview", PreviewAsync);
        group.MapPost("/apply", ApplyAsync);
    }

    private static async Task<IResult> GetPageAsync(string? q, int? page, bool? missing, WarehouseDb? db,
        Locations locations, SaintCatalog catalog, CancellationToken cancellationToken)
    {
        if (db is null) return Results.StatusCode(503);
        var query = (q ?? "").Trim();
        var pageNumber = page ?? 1;
        if (query.Length > 80 || pageNumber is < 1 or > 10000) return Results.BadRequest();
        try
        {
            var saintPage = await catalog.SearchAsync(query, pageNumber, cancellationToken);
            var enriched = await locations.EnrichAsync(saintPage, cancellationToken);
            var rows = enriched.Products.Where(x => missing != true || x.Location is null).Select(x => new LocationRow(x.Sku,
                x.Description, x.Location?.Warehouse, x.Location?.Aisle, x.Location?.Bin, x.Location?.Level, x.Location?.Version)).ToArray();
            return Results.Ok(new { rows, page = pageNumber, hasMore = saintPage.HasMore, locationsAvailable = enriched.LocationsAvailable });
        }
        catch (SqlException) { return Results.StatusCode(503); }
    }

    private const int HistoryPageSize = 100;

    private static async Task<IResult> GetHistoryAsync(int? page, string? sku, string? from, string? to,
        WarehouseDb? db, CancellationToken cancellationToken)
    {
        if (db is null) return Results.StatusCode(503);
        var pageNumber = page ?? 1;
        var skuPrefix = (sku ?? "").Trim();
        if (pageNumber is < 1 or > 10000 || skuPrefix.Length > 80) return Results.BadRequest();
        if (!TryParseHistoryRange(from, to, out var fromUtc, out var toUtc, out var rangeError))
            return Results.BadRequest(new { error = rangeError });
        try
        {
            IQueryable<LocationChange> query = db.LocationChanges.AsNoTracking();
            if (skuPrefix.Length > 0)
            {
                var pattern = EscapeLike(skuPrefix) + "%";
                query = query.Where(x => EF.Functions.Like(x.Sku, pattern, "~"));
            }
            if (fromUtc.HasValue) query = query.Where(x => x.ChangedAtUtc >= fromUtc.Value);
            if (toUtc.HasValue) query = query.Where(x => x.ChangedAtUtc < toUtc.Value);

            var rows = await query
                .OrderByDescending(x => x.ChangedAtUtc)
                .ThenByDescending(x => x.Id)
                .Skip((pageNumber - 1) * HistoryPageSize)
                .Take(HistoryPageSize + 1)
                .Select(x => new LocationHistoryRow(x.Id, x.Sku, x.ChangedBy, x.ChangedAtUtc,
                    ValuesOrNull(x.BeforeWarehouse, x.BeforeAisle, x.BeforeBin, x.BeforeLevel),
                    ValuesOrNull(x.AfterWarehouse, x.AfterAisle, x.AfterBin, x.AfterLevel)))
                .ToArrayAsync(cancellationToken);
            var hasMore = rows.Length > HistoryPageSize;
            if (hasMore) rows = rows[..HistoryPageSize];
            return Results.Ok(new { rows, page = pageNumber, hasMore });
        }
        catch (SqlException) { return Results.StatusCode(503); }
    }

    internal static bool TryParseHistoryRange(string? from, string? to, out DateTime? fromUtc, out DateTime? toUtc, out string? error)
    {
        fromUtc = null;
        toUtc = null;
        error = null;
        if (!string.IsNullOrWhiteSpace(from))
        {
            if (!TryParseHistoryBoundary(from.Trim(), isUpperBound: false, out var parsedFrom))
            {
                error = "La fecha inicial no es válida.";
                return false;
            }
            fromUtc = parsedFrom;
        }
        if (!string.IsNullOrWhiteSpace(to))
        {
            if (!TryParseHistoryBoundary(to.Trim(), isUpperBound: true, out var parsedTo))
            {
                error = "La fecha final no es válida.";
                return false;
            }
            toUtc = parsedTo;
        }
        if (fromUtc.HasValue && toUtc.HasValue && fromUtc.Value >= toUtc.Value)
        {
            error = "La fecha inicial debe ser anterior a la fecha final.";
            return false;
        }
        return true;
    }

    private static bool TryParseHistoryBoundary(string raw, bool isUpperBound, out DateTime utcValue)
    {
        utcValue = default;
        if (raw.Length == 10 && DateOnly.TryParseExact(raw, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.None, out var dateOnly))
        {
            if (isUpperBound && dateOnly == DateOnly.MaxValue) return false;
            var target = isUpperBound ? dateOnly.AddDays(1) : dateOnly;
            utcValue = target.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            return true;
        }
        if (DateTimeOffset.TryParse(raw, System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal, out var dto))
        {
            utcValue = dto.UtcDateTime;
            return true;
        }
        return false;
    }

    internal static string EscapeLike(string value) => SqlServerText.EscapeLike(value);

    private static async Task<IResult> PreviewAsync(LocationBatchRequest request, SaintCatalog catalog, WarehouseDb? db,
        IAntiforgery antiforgery, HttpContext context, CancellationToken cancellationToken)
    {
        if (!await ValidateCsrf(context, antiforgery)) return Results.BadRequest();
        if (db is null) return Results.StatusCode(503);
        if (request.Rows is null || request.Rows.Count is 0 or > 10000) return Results.BadRequest(new { error = "rows debe contener de 1 a 10000 registros." });
        HashSet<string> canonical;
        Dictionary<string, ProductLocation> current;
        try
        {
            canonical = await catalog.FindCanonicalSkusAsync(SubmittedSkus(request), cancellationToken);
            var skus = canonical.ToArray();
            current = await db.Locations.AsNoTracking().Where(x => skus.Contains(x.Sku))
                .ToDictionaryAsync(x => x.Sku, StringComparer.OrdinalIgnoreCase, cancellationToken);
        }
        catch (SqlException) { return Results.StatusCode(503); }
        var canonicalBySku = canonical.ToDictionary(sku => sku, StringComparer.OrdinalIgnoreCase);
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var rows = request.Rows.Select(input =>
        {
            var submittedSku = input?.Sku?.Trim() ?? "";
            var sku = canonicalBySku.GetValueOrDefault(submittedSku, submittedSku);
            current.TryGetValue(sku, out var before);
            var after = MakeValues(input?.Warehouse, input?.Aisle, input?.Bin, input?.Level, out var error, request.FromExcel);
            if (request.FromExcel && after is not null) after = Merge(after, before);
            var unknownSku = sku.Length == 0 || !canonical.Contains(sku);
            if (unknownSku) error = "SKU desconocido.";
            else if (!seen.Add(sku)) error = "SKU duplicado en la solicitud.";
            return new LocationPreviewRow(sku, Values(before), after, error, error is null && !Equal(before, after), before is null ? null : Convert.ToBase64String(before.Version), unknownSku ? "unknown_sku" : null);
        }).ToArray();
        return Results.Ok(new { rows });
    }

    private static async Task<IResult> ApplyAsync(LocationBatchRequest request, SaintCatalog catalog, WarehouseDb? db, IAntiforgery antiforgery,
        HttpContext context, CancellationToken cancellationToken)
    {
        if (!await ValidateCsrf(context, antiforgery)) return Results.BadRequest();
        if (db is null) return Results.StatusCode(503);
        if (request.Rows is null || request.Rows.Count is 0 or > 10000) return Results.BadRequest(new { error = "rows debe contener de 1 a 10000 registros." });
        HashSet<string> canonical;
        try { canonical = await catalog.FindCanonicalSkusAsync(SubmittedSkus(request), cancellationToken); }
        catch (SqlException) { return Results.StatusCode(503); }
        var canonicalBySku = canonical.ToDictionary(sku => sku, StringComparer.OrdinalIgnoreCase);
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var parsed = new List<(LocationInput Row, LocationValues? Values, byte[]? Version)>();
        foreach (var row in request.Rows)
        {
            if (row?.Sku is null || !canonical.Contains(row.Sku.Trim())) return Results.BadRequest(new { error = "SKU vacío o desconocido." });
            var sku = canonicalBySku[row.Sku.Trim()];
            if (!seen.Add(sku)) return Results.BadRequest(new { error = "SKU duplicado." });
            LocationValues? values;
            if (row.UndoChangeId.HasValue)
            {
                values = ValuesOrNull(row.Warehouse, row.Aisle, row.Bin, row.Level);
            }
            else
            {
                values = MakeValues(row.Warehouse, row.Aisle, row.Bin, row.Level, out var error, request.FromExcel);
                if (error is not null) return Results.BadRequest(new { error });
            }
            byte[]? version = null;
            if (row.ExpectedVersion is not null)
            {
                try { version = Convert.FromBase64String(row.ExpectedVersion); }
                catch (FormatException) { return Results.BadRequest(new { error = "expectedVersion inválida." }); }
            }
            if (values is null && row.ExpectedVersion is null) return Results.BadRequest(new { error = "La eliminación requiere versión vigente." });
            parsed.Add((row with { Sku = sku }, values, version));
        }
        var actor = context.User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (string.IsNullOrWhiteSpace(actor)) return Results.Forbid();
        try
        {
            // Keep the latest audit entries stable throughout undo validation and saving.
            var checksAudit = parsed.Any(x => x.Row.ExpectedDeletionId.HasValue || x.Row.UndoChangeId.HasValue);
            await using var transaction = checksAudit
                ? await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, cancellationToken)
                : await db.Database.BeginTransactionAsync(cancellationToken);
            var undo = new List<(string Sku, LocationValues? Old, ProductLocation? Saved, LocationChange Audit)>();
            var successCount = 0;
            var skus = seen.ToArray();
            var current = await db.Locations.Where(x => skus.Contains(x.Sku))
                .ToDictionaryAsync(x => x.Sku, StringComparer.OrdinalIgnoreCase, cancellationToken);
            var auditedSkus = parsed.Where(x => x.Row.ExpectedDeletionId.HasValue || x.Row.UndoChangeId.HasValue)
                .Select(x => x.Row.Sku!).ToArray();
            var latestChanges = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
            if (auditedSkus.Length > 0)
                latestChanges = await db.LocationChanges.Where(x => auditedSkus.Contains(x.Sku)).GroupBy(x => x.Sku)
                    .Select(group => new { Sku = group.Key, Id = group.Max(x => x.Id) })
                    .ToDictionaryAsync(x => x.Sku, x => x.Id, StringComparer.OrdinalIgnoreCase, cancellationToken);
            var undoIds = parsed.Where(x => x.Row.UndoChangeId.HasValue).Select(x => x.Row.UndoChangeId!.Value).ToArray();
            var undoAudits = undoIds.Length == 0
                ? new Dictionary<long, LocationChange>()
                : await db.LocationChanges.AsNoTracking().Where(x => undoIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, cancellationToken);
            foreach (var (input, after, version) in parsed)
            {
                var sku = input.Sku!.Trim();
                current.TryGetValue(sku, out var before);
                if (before is null && version is not null || before is not null && (version is null || !before.Version.SequenceEqual(version)))
                    return Results.Conflict(new { error = "La ubicación cambió desde la vista previa.", sku });
                var updated = request.FromExcel && input.UndoChangeId is null && after is not null ? Merge(after, before) : after;
                if (input.UndoChangeId is long undoId)
                {
                    if (!undoAudits.TryGetValue(undoId, out var prior) || prior.Sku != sku || prior.ChangedBy != actor ||
                        prior.BeforeWarehouse != after?.Warehouse || prior.BeforeAisle != after?.Aisle || prior.BeforeBin != after?.Bin || prior.BeforeLevel != after?.Level ||
                        !latestChanges.TryGetValue(sku, out var latestUndoId) || latestUndoId != undoId)
                        return Results.Conflict(new { error = "No se pudo restaurar la ubicación anterior.", sku });
                }
                if (input.ExpectedDeletionId is long deletionId)
                {
                    if (before is not null || !latestChanges.TryGetValue(sku, out var lastChange) || lastChange != deletionId)
                        return Results.Conflict(new { error = "La ubicación cambió desde que se guardó.", sku });
                }
                if (Equal(before, updated)) continue;
                var old = Values(before);
                ProductLocation? saved = before;
                if (updated is null)
                {
                    db.Locations.Remove(before!);
                    saved = null;
                }
                else if (before is null)
                {
                    saved = new ProductLocation { Sku = sku, Warehouse = updated.Warehouse, Aisle = updated.Aisle, Bin = updated.Bin, Level = updated.Level };
                    db.Locations.Add(saved);
                }
                else { before.Warehouse = updated.Warehouse; before.Aisle = updated.Aisle; before.Bin = updated.Bin; before.Level = updated.Level; }
                var audit = new LocationChange { Sku = sku, ChangedBy = actor, ChangedAtUtc = DateTime.UtcNow,
                    BeforeWarehouse = old?.Warehouse, AfterWarehouse = updated?.Warehouse,
                    BeforeAisle = old?.Aisle, BeforeBin = old?.Bin, BeforeLevel = old?.Level,
                    AfterAisle = updated?.Aisle, AfterBin = updated?.Bin, AfterLevel = updated?.Level };
                db.LocationChanges.Add(audit);
                undo.Add((sku, old, saved, audit));
                successCount++;
            }
            await db.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            var undoRows = undo.Select(x => new LocationInput(x.Sku, x.Old?.Aisle, x.Old?.Bin, x.Old?.Level,
                x.Saved is null ? null : Convert.ToBase64String(x.Saved.Version), x.Saved is null ? x.Audit.Id : null, x.Old?.Warehouse, x.Audit.Id));
            return Results.Ok(new { successCount, undoRows });
        }
        catch (DbUpdateConcurrencyException) { return Results.Conflict(new { error = "La ubicación cambió desde la vista previa." }); }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 }) { return Results.Conflict(new { error = "La ubicación cambió desde la vista previa." }); }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException) { return Results.StatusCode(503); }
        catch (SqlException) { return Results.StatusCode(503); }
    }

    private static string[] SubmittedSkus(LocationBatchRequest request) => request.Rows!
        .Where(row => !string.IsNullOrWhiteSpace(row?.Sku))
        .Select(row => row!.Sku!.Trim())
        .Where(sku => sku.Length <= 80)
        .ToArray();

    private static async Task<bool> ValidateCsrf(HttpContext context, IAntiforgery antiforgery)
    {
        try { await antiforgery.ValidateRequestAsync(context); return true; }
        catch (AntiforgeryValidationException) { return false; }
    }

    internal static LocationValues? MakeValues(string? warehouse, string? aisle, string? bin, string? level, out string? error, bool fromExcel = false)
    {
        error = null;
        warehouse = TrimOrNull(warehouse);
        aisle = TrimOrNull(aisle)?.ToUpperInvariant();
        bin = TrimOrNull(bin);
        level = TrimOrNull(level);
        var values = ValuesOrNull(warehouse, aisle, bin, level);
        if (values is null)
        {
            if (fromExcel) error = "Indica al menos un campo de ubicación.";
            return null;
        }
        if (!fromExcel && (warehouse is null || aisle is null || bin is null || level is null))
        {
            error = "Completa almacén, estante, casilla y nivel.";
            return null;
        }
        if (warehouse is not (null or "1" or "2" or "3" or "5") || aisle is not (null or "A" or "B" or "C") ||
            !IsValidPosition(bin) || !IsValidPosition(level))
        {
            error = "Selecciona valores válidos para la ubicación.";
            return null;
        }
        return values;
    }

    private static string? TrimOrNull(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static bool IsValidPosition(string? value) => value is null ||
        int.TryParse(value, out var number) && number is >= 1 and <= 50 &&
        value == number.ToString(System.Globalization.CultureInfo.InvariantCulture);

    private static LocationValues? ValuesOrNull(string? warehouse, string? aisle, string? bin, string? level) =>
        warehouse is null && aisle is null && bin is null && level is null ? null : new(warehouse, aisle, bin, level);

    private static LocationValues Merge(LocationValues incoming, ProductLocation? current) => new(
        incoming.Warehouse ?? current?.Warehouse, incoming.Aisle ?? current?.Aisle,
        incoming.Bin ?? current?.Bin, incoming.Level ?? current?.Level);
    private static LocationValues? Values(ProductLocation? x) => x is null ? null : new(x.Warehouse, x.Aisle, x.Bin, x.Level);
    private static bool Equal(ProductLocation? x, LocationValues? y) => x is null ? y is null : y is not null && x.Warehouse == y.Warehouse && x.Aisle == y.Aisle && x.Bin == y.Bin && x.Level == y.Level;

    internal sealed record LocationBatchRequest(List<LocationInput?>? Rows, bool FromExcel = false);
    internal sealed record LocationInput(string? Sku, string? Aisle, string? Bin, string? Level, string? ExpectedVersion = null, long? ExpectedDeletionId = null, string? Warehouse = null, long? UndoChangeId = null);
    internal sealed record LocationValues(string? Warehouse, string? Aisle, string? Bin, string? Level);
    internal sealed record LocationPreviewRow(string Sku, LocationValues? Before, LocationValues? After, string? Error, bool Changed, string? ExpectedVersion, string? ErrorCode);
    internal sealed record LocationRow(string Sku, string Description, string? Warehouse, string? Aisle, string? Bin, string? Level, string? Version);
    internal sealed record LocationHistoryRow(long Id, string Sku, string ChangedBy, DateTime ChangedAtUtc, LocationValues? Before, LocationValues? After)
    {
        public DateTime ChangedAtUtc { get; } = DateTime.SpecifyKind(ChangedAtUtc, DateTimeKind.Utc);
    }
}