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
                x.Description, x.Location?.Aisle, x.Location?.Bin, x.Location?.Level, x.Location?.Version)).ToArray();
            return Results.Ok(new { rows, page = pageNumber, hasMore = saintPage.HasMore, locationsAvailable = enriched.LocationsAvailable });
        }
        catch (SqlException) { return Results.StatusCode(503); }
    }

    private static async Task<IResult> GetHistoryAsync(int? page, WarehouseDb? db, CancellationToken cancellationToken)
    {
        if (db is null) return Results.StatusCode(503);
        var pageNumber = page ?? 1;
        if (pageNumber is < 1 or > 10000) return Results.BadRequest();
        try
        {
            var rows = await db.LocationChanges.AsNoTracking().OrderByDescending(x => x.ChangedAtUtc).ThenByDescending(x => x.Id)
                .Skip((pageNumber - 1) * 100).Take(100).Select(x => new LocationHistoryRow(x.Id, x.Sku, x.ChangedBy, x.ChangedAtUtc,
                    x.BeforeAisle == null ? null : new LocationValues(x.BeforeAisle, x.BeforeBin!, x.BeforeLevel!),
                    x.AfterAisle == null ? null : new LocationValues(x.AfterAisle, x.AfterBin!, x.AfterLevel!))).ToArrayAsync(cancellationToken);
            return Results.Ok(new { rows, page = pageNumber, hasMore = rows.Length == 100 });
        }
        catch (SqlException) { return Results.StatusCode(503); }
    }

    private static async Task<IResult> PreviewAsync(LocationBatchRequest request, SaintCatalog catalog, WarehouseDb? db,
        IAntiforgery antiforgery, HttpContext context, CancellationToken cancellationToken)
    {
        if (!await ValidateCsrf(context, antiforgery)) return Results.BadRequest();
        if (db is null) return Results.StatusCode(503);
        if (request.Rows is null || request.Rows.Count is 0 or > 500) return Results.BadRequest(new { error = "rows debe contener de 1 a 500 registros." });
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
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var rows = request.Rows.Select(input =>
        {
            var submittedSku = input?.Sku?.Trim() ?? "";
            var sku = canonical.FirstOrDefault(x => string.Equals(x, submittedSku, StringComparison.OrdinalIgnoreCase)) ?? submittedSku;
            current.TryGetValue(sku, out var before);
            var after = MakeValues(input?.Aisle, input?.Bin, input?.Level, out var error);
            if (sku.Length == 0 || !canonical.Contains(sku)) error = "SKU desconocido.";
            else if (!seen.Add(sku)) error = "SKU duplicado en la solicitud.";
            return new LocationPreviewRow(sku, Values(before), after, error, error is null && !Equal(before, after), before is null ? null : Convert.ToBase64String(before.Version));
        }).ToArray();
        return Results.Ok(new { rows });
    }

    private static async Task<IResult> ApplyAsync(LocationBatchRequest request, SaintCatalog catalog, WarehouseDb? db, IAntiforgery antiforgery,
        HttpContext context, CancellationToken cancellationToken)
    {
        if (!await ValidateCsrf(context, antiforgery)) return Results.BadRequest();
        if (db is null) return Results.StatusCode(503);
        if (request.Rows is null || request.Rows.Count is 0 or > 500) return Results.BadRequest(new { error = "rows debe contener de 1 a 500 registros." });
        HashSet<string> canonical;
        try { canonical = await catalog.FindCanonicalSkusAsync(SubmittedSkus(request), cancellationToken); }
        catch (SqlException) { return Results.StatusCode(503); }
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var parsed = new List<(LocationInput Row, LocationValues? Values, byte[]? Version)>();
        foreach (var row in request.Rows)
        {
            if (row?.Sku is null || !canonical.Contains(row.Sku.Trim())) return Results.BadRequest(new { error = "SKU vacío o desconocido." });
            var sku = canonical.First(x => string.Equals(x, row.Sku.Trim(), StringComparison.OrdinalIgnoreCase));
            if (!seen.Add(sku)) return Results.BadRequest(new { error = "SKU duplicado." });
            var values = MakeValues(row.Aisle, row.Bin, row.Level, out var error);
            if (error is not null) return Results.BadRequest(new { error });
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
            // An undo that restores a deleted row must also verify its last audit entry.
            var restoresDeleted = parsed.Any(x => x.Row.ExpectedDeletionId.HasValue);
            await using var transaction = restoresDeleted
                ? await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, cancellationToken)
                : await db.Database.BeginTransactionAsync(cancellationToken);
            var undo = new List<(string Sku, LocationValues? Old, ProductLocation? Saved, LocationChange Audit)>();
            var successCount = 0;
            var skus = seen.ToArray();
            var current = await db.Locations.Where(x => skus.Contains(x.Sku))
                .ToDictionaryAsync(x => x.Sku, StringComparer.OrdinalIgnoreCase, cancellationToken);
            var deletedSkus = parsed.Where(x => x.Row.ExpectedDeletionId.HasValue).Select(x => x.Row.Sku!).ToArray();
            var latestChanges = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
            if (deletedSkus.Length > 0)
                latestChanges = await db.LocationChanges.Where(x => deletedSkus.Contains(x.Sku)).GroupBy(x => x.Sku)
                    .Select(group => new { Sku = group.Key, Id = group.Max(x => x.Id) })
                    .ToDictionaryAsync(x => x.Sku, x => x.Id, StringComparer.OrdinalIgnoreCase, cancellationToken);
            foreach (var (input, after, version) in parsed)
            {
                var sku = input.Sku!.Trim();
                current.TryGetValue(sku, out var before);
                if (before is null && version is not null || before is not null && (version is null || !before.Version.SequenceEqual(version)))
                    return Results.Conflict(new { error = "La ubicación cambió desde la vista previa.", sku });
                if (input.ExpectedDeletionId is long deletionId)
                {
                    if (before is not null || !latestChanges.TryGetValue(sku, out var lastChange) || lastChange != deletionId)
                        return Results.Conflict(new { error = "La ubicación cambió desde que se guardó.", sku });
                }
                if (before is null && after is null) continue;
                if (before is not null && Equal(before, after)) continue;
                var old = Values(before);
                ProductLocation? saved = before;
                if (after is null)
                {
                    db.Locations.Remove(before!);
                    saved = null;
                }
                else if (before is null)
                {
                    saved = new ProductLocation { Sku = sku, Aisle = after.Aisle, Bin = after.Bin, Level = after.Level };
                    db.Locations.Add(saved);
                }
                else { before.Aisle = after.Aisle; before.Bin = after.Bin; before.Level = after.Level; }
                var audit = new LocationChange { Sku = sku, ChangedBy = actor, ChangedAtUtc = DateTime.UtcNow,
                    BeforeAisle = old?.Aisle, BeforeBin = old?.Bin, BeforeLevel = old?.Level,
                    AfterAisle = after?.Aisle, AfterBin = after?.Bin, AfterLevel = after?.Level };
                db.LocationChanges.Add(audit);
                undo.Add((sku, old, saved, audit));
                successCount++;
            }
            await db.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            var undoRows = undo.Select(x => new LocationInput(x.Sku, x.Old?.Aisle, x.Old?.Bin, x.Old?.Level,
                x.Saved is null ? null : Convert.ToBase64String(x.Saved.Version), x.Saved is null ? x.Audit.Id : null));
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

    private static LocationValues? MakeValues(string? aisle, string? bin, string? level, out string? error)
    {
        error = null;
        var allBlank = string.IsNullOrWhiteSpace(aisle) && string.IsNullOrWhiteSpace(bin) && string.IsNullOrWhiteSpace(level);
        if (allBlank) return null;
        var values = new[] { aisle?.Trim(), bin?.Trim(), level?.Trim() };
        if (values.Any(string.IsNullOrWhiteSpace) || values.Any(x => x!.Length > 32)) { error = "Pasillo, casilla y nivel deben tener entre 1 y 32 caracteres."; return null; }
        return new LocationValues(values[0]!, values[1]!, values[2]!);
    }

    private static LocationValues? Values(ProductLocation? x) => x is null ? null : new(x.Aisle, x.Bin, x.Level);
    private static bool Equal(ProductLocation? x, LocationValues? y) => x is null ? y is null : y is not null && x.Aisle == y.Aisle && x.Bin == y.Bin && x.Level == y.Level;

    internal sealed record LocationBatchRequest(List<LocationInput?>? Rows);
    internal sealed record LocationInput(string? Sku, string? Aisle, string? Bin, string? Level, string? ExpectedVersion = null, long? ExpectedDeletionId = null);
    internal sealed record LocationValues(string Aisle, string Bin, string Level);
    internal sealed record LocationPreviewRow(string Sku, LocationValues? Before, LocationValues? After, string? Error, bool Changed, string? ExpectedVersion);
    internal sealed record LocationRow(string Sku, string Description, string? Aisle, string? Bin, string? Level, string? Version);
    internal sealed record LocationHistoryRow(long Id, string Sku, string ChangedBy, DateTime ChangedAtUtc, LocationValues? Before, LocationValues? After)
    {
        public DateTime ChangedAtUtc { get; } = DateTime.SpecifyKind(ChangedAtUtc, DateTimeKind.Utc);
    }
}