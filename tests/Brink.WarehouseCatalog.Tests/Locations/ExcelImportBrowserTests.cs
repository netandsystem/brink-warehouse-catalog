using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using System.Xml.Linq;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Playwright;
using Xunit;
using static Microsoft.Playwright.Assertions;

namespace Brink.WarehouseCatalog.Tests;

[Collection("SQL Server integration")]
[Trait("Category", "Integration")]
public sealed class ExcelImportBrowserTests(SqlServerFixture fixture) : IAsyncLifetime
{
    private const string Cedula = "18452910";
    private const string Password = "PruebaExcel2026!";
    private Process? server;
    private IPlaywright? playwright;
    private IBrowser? browser;
    private string root = null!;
    private string address = null!;

    public async Task InitializeAsync()
    {
        root = FindRoot();
        if (!File.Exists(Path.Combine(root, "Frontend", "dist", "index.html")))
            throw new InvalidOperationException("Compila el frontend con pnpm --dir Frontend build antes de ejecutar las pruebas de navegador.");

        await using (var db = new WarehouseDb(fixture.LocationOptions))
        {
            await db.LocationChanges.ExecuteDeleteAsync();
            await db.Locations.ExecuteDeleteAsync();
            await db.SupervisorAudits.ExecuteDeleteAsync();
            await db.Supervisors.ExecuteDeleteAsync();
            var settings = await db.SupervisorSettings.SingleAsync(x => x.Id == 1);
            settings.PasswordHash = new PasswordHasher<SupervisorSettings>().HashPassword(settings, Password);
            settings.SecurityVersion++;
            db.Supervisors.Add(new Supervisor { Cedula = Cedula, IsEnabled = true });
            await db.SaveChangesAsync();
        }

        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        address = $"http://127.0.0.1:{port}";
        var info = new ProcessStartInfo("dotnet")
        {
            WorkingDirectory = root,
            UseShellExecute = false,
            CreateNoWindow = true
        };
        info.ArgumentList.Add(typeof(WarehouseDb).Assembly.Location);
        info.Environment["ASPNETCORE_URLS"] = address;
        info.Environment["ASPNETCORE_ENVIRONMENT"] = "Development";
        info.Environment["ConnectionStrings__Saint"] = fixture.SaintConnection;
        await using (var db = new WarehouseDb(fixture.LocationOptions))
            info.Environment["ConnectionStrings__Warehouse"] = db.Database.GetConnectionString()!;
        info.Environment["ConnectionStrings__WarehouseMigrations"] = "";
        info.Environment["Supervisor__AllowHttp"] = "true";
        info.Environment["SENTRY_DSN"] = "";
        server = Process.Start(info) ?? throw new InvalidOperationException("No se pudo iniciar la aplicación de pruebas.");
        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(1) };
        var ready = false;
        for (var attempt = 0; attempt < 100; attempt++)
        {
            if (server.HasExited) throw new InvalidOperationException("La aplicación de pruebas terminó antes de iniciar.");
            try { ready = (await client.GetAsync(address + "/health")).IsSuccessStatusCode; }
            catch (HttpRequestException) { }
            catch (TaskCanceledException) { }
            if (ready) break;
            await Task.Delay(200);
        }
        if (!ready) throw new TimeoutException("La aplicación de pruebas no respondió.");

        playwright = await Playwright.CreateAsync();
        var executable = Environment.GetEnvironmentVariable("PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH");
        browser = await playwright.Chromium.LaunchAsync(new BrowserTypeLaunchOptions
        {
            Headless = true,
            ExecutablePath = string.IsNullOrWhiteSpace(executable) ? null : executable
        });
    }

    [Fact]
    public async Task ImportsTwoProductsFromWorkbookAndPersistsTheirLocations()
    {
        var page = await LoginAndOpenImport();
        var applyResponse = page.WaitForResponseAsync(response =>
            response.Url.EndsWith("/api/supervisor/locations/apply") && response.Request.Method == "POST");
        await page.Locator("#supExcelFile").SetInputFilesAsync(new FilePayload
        {
            Name = "ubicaciones.xlsx", MimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            Buffer = Workbook("A01", "B02")
        });
        await Expect(page.GetByText("2 ubicaciones se actualizarán.")).ToBeVisibleAsync();
        await page.GetByRole(AriaRole.Button, new() { Name = "Importar", Exact = true }).ClickAsync();
        Assert.True((await applyResponse).Ok);
        await Expect(page.GetByText("2 ubicaciones guardadas.")).ToBeVisibleAsync();

        await using var db = new WarehouseDb(fixture.LocationOptions);
        var saved = await db.Locations.AsNoTracking().OrderBy(x => x.Sku).ToArrayAsync();
        Assert.Collection(saved,
            first => { Assert.Equal("A01", first.Sku); Assert.Equal(("1", "A", "4", "2"), (first.Warehouse, first.Aisle, first.Bin, first.Level)); },
            second => { Assert.Equal("B02", second.Sku); Assert.Equal(("2", "B", "12", "1"), (second.Warehouse, second.Aisle, second.Bin, second.Level)); });
        Assert.Equal(2, await db.LocationChanges.CountAsync());
    }

    [Fact]
    public async Task RejectsWholeWorkbookWhenOneSkuIsUnknown()
    {
        var page = await LoginAndOpenImport();
        var applyRequests = 0;
        page.Request += (_, request) => { if (request.Url.EndsWith("/api/supervisor/locations/apply")) applyRequests++; };
        var preview = page.WaitForResponseAsync(response => response.Url.EndsWith("/api/supervisor/locations/preview"));
        await page.Locator("#supExcelFile").SetInputFilesAsync(new FilePayload
        {
            Name = "ubicaciones-invalidas.xlsx", MimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            Buffer = Workbook("A01", "ZZZ")
        });
        var payload = await (await preview).JsonAsync();
        Assert.Contains(payload!.Value.GetProperty("rows").EnumerateArray(), row =>
            row.GetProperty("sku").GetString() == "ZZZ" && row.GetProperty("error").GetString() == "SKU desconocido.");
        await Expect(page.GetByText("Corrige las filas indicadas y vuelve a cargarlas.")).ToBeVisibleAsync();
        await Expect(page.GetByRole(AriaRole.Button, new() { Name = "Importar", Exact = true })).ToBeDisabledAsync();

        // The API must also reject the complete batch if a client bypasses the disabled button.
        var apiResult = await page.EvaluateAsync<int>(@"async () => {
            const session = await (await fetch('/api/supervisor/session')).json();
            const response = await fetch('/api/supervisor/locations/apply', {
                method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': session.csrfToken },
                body: JSON.stringify({ rows: [
                    { sku: 'A01', warehouse: '1', aisle: 'A', bin: '4', level: '2' },
                    { sku: 'ZZZ', warehouse: '2', aisle: 'B', bin: '12', level: '1' }
                ] })
            });
            return response.status;
        }");
        Assert.Equal(400, apiResult);
        Assert.Equal(1, applyRequests); // Only the explicit API bypass above was sent.
        await using var db = new WarehouseDb(fixture.LocationOptions);
        Assert.Empty(await db.Locations.AsNoTracking().ToArrayAsync());
        Assert.Empty(await db.LocationChanges.AsNoTracking().ToArrayAsync());
    }

    private async Task<IPage> LoginAndOpenImport()
    {
        var context = await browser!.NewContextAsync(new BrowserNewContextOptions { ServiceWorkers = ServiceWorkerPolicy.Block });
        var page = await context.NewPageAsync();
        await page.GotoAsync(address);
        await page.GetByRole(AriaRole.Button, new() { Name = "Acceso supervisor" }).ClickAsync();
        await page.Locator("#supCedula").FillAsync(Cedula);
        await page.Locator("#supPassword").FillAsync(Password);
        await page.GetByRole(AriaRole.Button, new() { Name = "Ingresar", Exact = true }).ClickAsync();
        await page.GetByRole(AriaRole.Button, new() { Name = "Importar Excel" }).ClickAsync();
        return page;
    }

    private byte[] Workbook(string firstSku, string secondSku)
    {
        using var stream = new MemoryStream(File.ReadAllBytes(Path.Combine(root, "wwwroot", "supervisor", "Plantilla-ubicaciones.xlsx")));
        // MemoryStream(byte[]) is not expandable, so copy it before updating the ZIP.
        using var output = new MemoryStream();
        stream.CopyTo(output);
        using (var archive = new ZipArchive(output, ZipArchiveMode.Update, leaveOpen: true))
        {
            var entry = archive.GetEntry("xl/worksheets/sheet1.xml")!;
            XDocument xml;
            using (var input = entry.Open()) xml = XDocument.Load(input);
            XNamespace ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
            foreach (var (reference, sku) in new[] { ("A2", firstSku), ("A3", secondSku) })
                xml.Descendants(ns + "c").Single(cell => (string?)cell.Attribute("r") == reference).Descendants(ns + "t").Single().Value = sku;
            entry.Delete();
            using var target = archive.CreateEntry("xl/worksheets/sheet1.xml").Open();
            xml.Save(target);
        }
        return output.ToArray();
    }

    private static string FindRoot()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir != null; dir = dir.Parent)
            if (File.Exists(Path.Combine(dir.FullName, "Brink.WarehouseCatalog.csproj"))) return dir.FullName;
        throw new DirectoryNotFoundException("No se encontró la raíz del repositorio.");
    }

    public async Task DisposeAsync()
    {
        if (browser is not null) await browser.CloseAsync();
        playwright?.Dispose();
        if (server is not null)
        {
            if (!server.HasExited) { server.Kill(entireProcessTree: true); await server.WaitForExitAsync(); }
            server.Dispose();
        }
    }
}
