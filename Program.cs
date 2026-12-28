using System.Net;
using Serilog;
using Brink.WarehouseCatalog;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.FileProviders;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using IpNetwork = System.Net.IPNetwork;

var isSupervisorCommand = args.Length > 0 && args[0] == "supervisors";
var builder = WebApplication.CreateBuilder(isSupervisorCommand ? [] : args);
if (!string.IsNullOrWhiteSpace(builder.Configuration["SENTRY_DSN"] ?? builder.Configuration["Sentry:Dsn"]))
    builder.WebHost.UseSentry();
builder.Services.AddSerilog((services, logger) => logger
    .ReadFrom.Configuration(builder.Configuration)
    .ReadFrom.Services(services)
    .Enrich.FromLogContext()
    .WriteTo.Console());
var connectionString = builder.Configuration.GetConnectionString("Saint");
if (!isSupervisorCommand && string.IsNullOrWhiteSpace(connectionString))
    throw new InvalidOperationException("ConnectionStrings:Saint es obligatorio.");

var warehouseConnection = builder.Configuration.GetConnectionString("Warehouse");
var warehouseConfigured = !string.IsNullOrWhiteSpace(warehouseConnection);
builder.Services.AddDbContext<WarehouseDb>(options =>
    options.UseSqlServer(warehouseConnection, sql => sql.CommandTimeout(5)));
builder.Services.AddScoped<Locations>();
var allowSupervisorHttp = builder.Configuration.GetValue<bool>("Supervisor:AllowHttp");
SupervisorEndpoints.AddSupervisorAccess(builder.Services, allowSupervisorHttp);

var refreshSeconds = builder.Configuration.GetValue<int?>("Catalog:RefreshIntervalSeconds") ?? 120;
if (refreshSeconds is < 5 or > 3600)
    throw new InvalidOperationException("Catalog:RefreshIntervalSeconds debe estar entre 5 y 3600.");

var imageRoot = builder.Configuration["WarehouseImages:Directory"] ?? "warehouse-images";
var images = new WarehouseImages(Path.GetFullPath(imageRoot, builder.Environment.ContentRootPath));
var allowedNetworks = (builder.Configuration["Lan:AllowedNetworks"] ?? "")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
    .Select(IpNetwork.Parse)
    .ToArray();

if (!isSupervisorCommand)
    builder.Services.AddSingleton(new SaintCatalog(connectionString!, images));

var app = builder.Build();
if (warehouseConfigured)
{
    var migrationConnection = builder.Configuration.GetConnectionString("WarehouseMigrations");
    if (!string.IsNullOrWhiteSpace(migrationConnection))
    {
        var runtimeTarget = new SqlConnectionStringBuilder(warehouseConnection);
        var migrationTarget = new SqlConnectionStringBuilder(migrationConnection);
        if (!string.Equals(runtimeTarget.DataSource, migrationTarget.DataSource, StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(runtimeTarget.InitialCatalog, migrationTarget.InitialCatalog, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Las conexiones Warehouse y WarehouseMigrations deben apuntar al mismo servidor y base de datos.");
    }
    var migrationOptions = new DbContextOptionsBuilder<WarehouseDb>()
        .UseSqlServer(string.IsNullOrWhiteSpace(migrationConnection) ? warehouseConnection : migrationConnection,
            sql => sql.CommandTimeout(120))
        .Options;
    try
    {
        await using var migrationDb = new WarehouseDb(migrationOptions);
        await migrationDb.Database.MigrateAsync();
    }
    catch (Exception ex)
    {
        app.Logger.LogCritical(ex, "No se pudieron aplicar las migraciones de la base de ubicaciones.");
        throw;
    }
}
if (isSupervisorCommand)
{
    if (!warehouseConfigured)
    {
        Console.Error.WriteLine("Configure ConnectionStrings__Warehouse para administrar supervisores.");
        Environment.ExitCode = 1;
        return;
    }

    Environment.ExitCode = await SupervisorAdmin.RunAsync(app.Services, args[1..]);
    return;
}
app.Use(async (context, next) =>
{
    var remote = context.Connection.RemoteIpAddress;
    if (remote?.IsIPv4MappedToIPv6 == true)
        remote = remote.MapToIPv4();

    if (remote is null || (!IPAddress.IsLoopback(remote) && !allowedNetworks.Any(network => network.Contains(remote))))
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        return;
    }

    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    var supervisorApi = context.Request.Path.StartsWithSegments("/api/supervisor");
    if (supervisorApi || context.Request.Path.Equals("/supervisor.html", StringComparison.OrdinalIgnoreCase))
    {
        context.Response.Headers.CacheControl = "no-store";
        if (!context.Request.IsHttps && !allowSupervisorHttp)
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsync("El acceso de supervisores requiere HTTPS.");
            return;
        }

        if (supervisorApi && !warehouseConfigured)
        {
            context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
            return;
        }
    }

    await next();
});

app.MapGet("/health", (HttpContext context) =>
    context.Connection.RemoteIpAddress is { } remote &&
    (IPAddress.IsLoopback(remote) || (remote.IsIPv4MappedToIPv6 && IPAddress.IsLoopback(remote.MapToIPv4())))
        ? Results.Ok(new { status = "healthy" })
        : Results.NotFound());

if (app.Environment.IsDevelopment())
{
    var frontend = Path.Combine(app.Environment.ContentRootPath, "Frontend", "dist");
    if (Directory.Exists(frontend))
    {
        var files = new PhysicalFileProvider(frontend);
        app.Lifetime.ApplicationStopped.Register(files.Dispose);
        app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
        app.UseStaticFiles(new StaticFileOptions { FileProvider = files });
    }
}
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRouting();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
SupervisorEndpoints.MapSupervisorAccess(app);
app.MapLocationEndpoints();

app.MapGet("/api/catalog", async (string? q, int? page, SaintCatalog catalog, Locations locations, HttpContext context,
    ILogger<Program> logger, CancellationToken cancellationToken) =>
{
    context.Response.Headers.CacheControl = "no-store";
    q = q?.Trim() ?? "";
    var pageNumber = page ?? 1;
    if (q.Length > 80 || pageNumber is < 1 or > 10000)
        return Results.BadRequest();

    try
    {
        var result = await catalog.SearchAsync(q, pageNumber, cancellationToken);
        return Results.Ok(warehouseConfigured
            ? await locations.EnrichAsync(result, cancellationToken)
            : result with { LocationsAvailable = false });
    }
    catch (SqlException ex)
    {
        logger.LogError(ex, "No se pudo consultar el catalogo de Saint.");
        SentrySdk.CaptureException(ex);
        return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
    }
});

app.MapGet("/api/catalog/{sku}/movements", async (string sku, string? from, string? to, string? op, int? page,
    SaintCatalog catalog, HttpContext context, ILogger<Program> logger, CancellationToken cancellationToken) =>
{
    context.Response.Headers.CacheControl = "no-store";
    sku = sku.Trim();
    var pageNumber = page ?? 1;
    if (sku.Length is 0 or > 80 || pageNumber is < 1 or > 10000)
        return Results.BadRequest();
    if (!SaintCatalog.TryParseMovementFilters(from, to, op, out var fromDate, out var toDateExclusive, out var operations, out var error))
        return Results.BadRequest(new { error });

    try
    {
        var result = await catalog.GetMovementsAsync(sku, fromDate, toDateExclusive, operations, pageNumber, cancellationToken);
        return Results.Ok(result);
    }
    catch (SqlException ex)
    {
        logger.LogError(ex, "No se pudieron consultar los movimientos de inventario en Saint para {Sku}.", sku);
        SentrySdk.CaptureException(ex);
        return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
    }
});

app.MapGet("/api/catalog-settings", (HttpContext context) =>
{
    context.Response.Headers.CacheControl = "no-store";
    return Results.Ok(new { refreshIntervalSeconds = refreshSeconds });
});

app.MapGet("/api/images-status", async (HttpContext context, CancellationToken cancellationToken) =>
{
    context.Response.Headers.CacheControl = "no-store";
    var (_, available) = await images.ReadMapAsync(cancellationToken);
    return Results.Ok(new { available });
});

var contentTypes = new FileExtensionContentTypeProvider();
app.MapGet("/product-images/{fileName}", (string fileName, HttpContext context) =>
{
    var path = images.GetImagePath(fileName);
    if (path is null || !contentTypes.TryGetContentType(path, out var type) || !File.Exists(path))
        return Results.NotFound();

    context.Response.Headers.CacheControl = "private, max-age=3600";
    return Results.File(path, type, enableRangeProcessing: true);
});

app.Run();
