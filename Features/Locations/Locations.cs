using Microsoft.EntityFrameworkCore;

namespace Brink.WarehouseCatalog;

internal sealed class ProductLocation
{
    public required string Sku { get; set; }
    public string? Warehouse { get; set; }
    public required string Aisle { get; set; }
    public required string Bin { get; set; }
    public required string Level { get; set; }
    public byte[] Version { get; set; } = [];
}

internal sealed class LocationChange
{
    public long Id { get; set; }
    public required string Sku { get; set; }
    public required string ChangedBy { get; set; }
    public DateTime ChangedAtUtc { get; set; }
    public string? BeforeWarehouse { get; set; }
    public string? AfterWarehouse { get; set; }
    public string? BeforeAisle { get; set; }
    public string? BeforeBin { get; set; }
    public string? BeforeLevel { get; set; }
    public string? AfterAisle { get; set; }
    public string? AfterBin { get; set; }
    public string? AfterLevel { get; set; }
}

internal sealed record ProductLocationView(string? Warehouse, string Aisle, string Bin, string Level, string Version);

internal sealed class Locations(WarehouseDb db, ILogger<Locations> logger)
{
    public static void Configure(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ProductLocation>(entity =>
        {
            entity.ToTable("ProductLocations");
            entity.HasKey(x => x.Sku);
            entity.Property(x => x.Sku).HasMaxLength(80).IsRequired();
            entity.Property(x => x.Warehouse).HasMaxLength(32);
            entity.Property(x => x.Aisle).HasMaxLength(32).IsRequired();
            entity.Property(x => x.Bin).HasMaxLength(32).IsRequired();
            entity.Property(x => x.Level).HasMaxLength(32).IsRequired();
            entity.Property(x => x.Version).IsRowVersion();
        });
        modelBuilder.Entity<LocationChange>(entity =>
        {
            entity.ToTable("LocationChanges");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Sku).HasMaxLength(80).IsRequired();
            entity.Property(x => x.ChangedBy).HasMaxLength(64).IsRequired();
            entity.Property(x => x.ChangedAtUtc).IsRequired();
            foreach (var field in new[] { nameof(LocationChange.BeforeWarehouse), nameof(LocationChange.AfterWarehouse), nameof(LocationChange.BeforeAisle), nameof(LocationChange.BeforeBin), nameof(LocationChange.BeforeLevel), nameof(LocationChange.AfterAisle), nameof(LocationChange.AfterBin), nameof(LocationChange.AfterLevel) })
                entity.Property<string?>(field).HasMaxLength(32);
            entity.HasIndex(x => x.ChangedAtUtc);
            entity.HasIndex(x => new { x.Sku, x.ChangedAtUtc, x.Id })
                .IsDescending(false, true, true);
        });
    }

    public async Task<CatalogPage> EnrichAsync(CatalogPage page, CancellationToken cancellationToken)
    {
        if (page.Products.Count == 0)
            return page with { LocationsAvailable = true };
        try
        {
            var skus = page.Products.Select(x => x.Sku).ToArray();
            var locations = await db.Locations.AsNoTracking().Where(x => skus.Contains(x.Sku))
                .ToDictionaryAsync(x => x.Sku, cancellationToken);
            return page with
            {
                LocationsAvailable = true,
                Products = page.Products.Select(product => product with
                {
                    Location = locations.TryGetValue(product.Sku, out var location)
                        ? new ProductLocationView(location.Warehouse, location.Aisle, location.Bin, location.Level, Convert.ToBase64String(location.Version))
                        : null
                }).ToArray()
            };
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning("No se pudieron consultar ubicaciones locales del catálogo.");
            return page with { LocationsAvailable = false };
        }
    }
}
