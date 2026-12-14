using System.Net;
using Serilog;
using Brink.WarehouseCatalog;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Data.SqlClient;
using IpNetwork = System.Net.IPNetwork;

var builder = WebApplication.CreateBuilder(args);
if (!string.IsNullOrWhiteSpace(builder.Configuration["SENTRY_DSN"] ?? builder.Configuration["Sentry:Dsn"]))
    builder.WebHost.UseSentry();
builder.Services.AddSerilog((services, logger) => logger
    .ReadFrom.Configuration(builder.Configuration)
    .ReadFrom.Services(services)
    .Enrich.FromLogContext()
    .WriteTo.Console());
var connectionString = builder.Configuration.GetConnectionString("Saint");
if (string.IsNullOrWhiteSpace(connectionString))
    throw new InvalidOperationException("ConnectionStrings:Saint es obligatorio.");

var refreshSeconds = builder.Configuration.GetValue<int?>("Catalog:RefreshIntervalSeconds") ?? 30;
if (refreshSeconds is < 5 or > 3600)
    throw new InvalidOperationException("Catalog:RefreshIntervalSeconds debe estar entre 5 y 3600.");

var imageRoot = builder.Configuration["WarehouseImages:Directory"] ?? "warehouse-images";
var images = new WarehouseImages(Path.GetFullPath(imageRoot, builder.Environment.ContentRootPath));
var allowedNetworks = (builder.Configuration["Lan:AllowedNetworks"] ?? "")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
    .Select(IpNetwork.Parse)
    .ToArray();

builder.Services.AddSingleton(new SaintCatalog(connectionString, images));

var app = builder.Build();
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
    await next();
});

app.MapGet("/health", (HttpContext context) =>
    context.Connection.RemoteIpAddress is { } remote &&
    (IPAddress.IsLoopback(remote) || (remote.IsIPv4MappedToIPv6 && IPAddress.IsLoopback(remote.MapToIPv4())))
        ? Results.Ok(new { status = "healthy" })
        : Results.NotFound());

app.UseDefaultFiles();
app.UseStaticFiles();

app.MapGet("/api/catalog", async (string? q, int? page, SaintCatalog catalog, HttpContext context,
    ILogger<Program> logger, CancellationToken cancellationToken) =>
{
    context.Response.Headers.CacheControl = "no-store";
    q = q?.Trim() ?? "";
    var pageNumber = page ?? 1;
    if (q.Length > 80 || pageNumber is < 1 or > 10000)
        return Results.BadRequest();

    try
    {
        return Results.Ok(await catalog.SearchAsync(q, pageNumber, cancellationToken));
    }
    catch (SqlException ex)
    {
        logger.LogError(ex, "No se pudo consultar el catalogo de Saint.");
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
