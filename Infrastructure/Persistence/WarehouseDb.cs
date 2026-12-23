using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace Brink.WarehouseCatalog;

internal sealed class WarehouseDb(DbContextOptions<WarehouseDb> options) : DbContext(options)
{
    public DbSet<Supervisor> Supervisors => Set<Supervisor>();
    public DbSet<SupervisorSettings> SupervisorSettings => Set<SupervisorSettings>();
    public DbSet<SupervisorAudit> SupervisorAudits => Set<SupervisorAudit>();
    public DbSet<ProductLocation> Locations => Set<ProductLocation>();
    public DbSet<LocationChange> LocationChanges => Set<LocationChange>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        SupervisorAccess.Configure(modelBuilder);
        Brink.WarehouseCatalog.Locations.Configure(modelBuilder);
    }
}

internal sealed class WarehouseDbDesignFactory : IDesignTimeDbContextFactory<WarehouseDb>
{
    public WarehouseDb CreateDbContext(string[] args)
    {
        var configuration = new ConfigurationBuilder()
            .SetBasePath(Directory.GetCurrentDirectory())
            .AddJsonFile("appsettings.Development.json", optional: true)
            .AddEnvironmentVariables()
            .Build();
        var connection = configuration.GetConnectionString("Warehouse");
        if (string.IsNullOrWhiteSpace(connection))
            throw new InvalidOperationException("Configure ConnectionStrings__Warehouse para ejecutar las herramientas de EF Core.");

        var options = new DbContextOptionsBuilder<WarehouseDb>().UseSqlServer(connection).Options;
        return new WarehouseDb(options);
    }
}
