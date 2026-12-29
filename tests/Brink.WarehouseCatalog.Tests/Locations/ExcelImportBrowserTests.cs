using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using System.Xml.Linq;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;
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

    [Theory]
    [InlineData(" aL maCéN ", " eS tAnTe ")]
    [InlineData(" ALMACEN\u00A0", " pA SiLLo ")]
    public async Task ImportsTwoProductsFromWorkbookAndPersistsTheirLocations(string warehouseHeader, string aisleHeader)
    {
        var page = await LoginAndOpenImport();
        var applyResponse = page.WaitForResponseAsync(response =>
            response.Url.EndsWith("/api/supervisor/locations/apply") && response.Request.Method == "POST");
        await page.Locator("#supExcelFile").SetInputFilesAsync(new FilePayload
        {
            Name = "ubicaciones.xlsx", MimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            Buffer = Workbook(" \u00A0A01  ", " B02 ", warehouseHeader, aisleHeader)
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
    public async Task ImportsReorderedAndOmittedColumnsAndRejectsAmbiguousHeaders()
    {
        var page = await LoginAndOpenImport();
        var upload = page.Locator("#supExcelFile");
        var overrides = new Dictionary<string, string>
        {
            ["A1"] = " Nivel ", ["B1"] = " sKu ", ["C1"] = "", ["D1"] = " ALMACÉN ", ["E1"] = "",
            ["A2"] = " 4 ", ["B2"] = " A01 ", ["C2"] = "", ["D2"] = " 5 ", ["E2"] = "",
            ["A3"] = " 2 ", ["B3"] = " B02 ", ["C3"] = "", ["D3"] = "", ["E3"] = ""
        };
        await upload.SetInputFilesAsync(new FilePayload
        {
            Name = "orden-distinto.xlsx", MimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            Buffer = Workbook("A01", "B02", overrides: overrides)
        });
        await Expect(page.GetByText("2 ubicaciones se actualizarán.")).ToBeVisibleAsync();
        await page.GetByRole(AriaRole.Button, new() { Name = "Importar", Exact = true }).ClickAsync();
        await Expect(page.GetByText("2 ubicaciones guardadas.")).ToBeVisibleAsync();
        await using var db = new WarehouseDb(fixture.LocationOptions);
        var saved = await db.Locations.AsNoTracking().OrderBy(x => x.Sku).ToArrayAsync();
        Assert.Collection(saved,
            first => Assert.Equal(("A01", "5", null, null, "4"), (first.Sku, first.Warehouse, first.Aisle, first.Bin, first.Level)),
            second => Assert.Equal(("B02", null, null, null, "2"), (second.Sku, second.Warehouse, second.Aisle, second.Bin, second.Level)));

        await page.GetByRole(AriaRole.Button, new() { Name = "Importar Excel" }).ClickAsync();
        overrides["D1"] = "SKU";
        await upload.SetInputFilesAsync(new FilePayload
        {
            Name = "duplicado.xlsx", MimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            Buffer = Workbook("A01", "B02", overrides: overrides)
        });
        await Expect(page.GetByRole(AriaRole.Alert)).ToContainTextAsync("está repetido");
        await Expect(page.GetByRole(AriaRole.Button, new() { Name = "Importar", Exact = true })).ToBeDisabledAsync();

        overrides["A1"] = "";
        overrides["D1"] = "";
        await upload.SetInputFilesAsync(new FilePayload
        {
            Name = "solo-sku.xlsx", MimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            Buffer = Workbook("A01", "B02", overrides: overrides)
        });
        await Expect(page.GetByRole(AriaRole.Alert)).ToContainTextAsync("SKU y al menos una columna de ubicación");
    }

    [Theory]
    [InlineData(ColorScheme.Light)]
    [InlineData(ColorScheme.Dark)]
    public async Task ExcelShowsProcessingSuccessAndErrors(ColorScheme colorScheme)
    {
        var page = await Login(new ViewportSize { Width = 390, Height = 844 }, colorScheme);
        await page.GetByRole(AriaRole.Button, new() { Name = "Importar Excel" }).ClickAsync();
        var continuePreview = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        await page.RouteAsync("**/api/supervisor/locations/preview", async route =>
        {
            await continuePreview.Task;
            await route.ContinueAsync();
        });
        try
        {
            await page.Locator("#supExcelFile").SetInputFilesAsync(new FilePayload
            {
                Name = "ubicaciones.xlsx", MimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                Buffer = Workbook("A01", "B02")
            });
            var processing = page.GetByRole(AriaRole.Status).Filter(new() { HasText = "Revisando el archivo y sus productos" });
            await Expect(processing).ToHaveClassAsync(new System.Text.RegularExpressions.Regex("is-busy"));
            await Expect(processing.Locator(".sup-import-spinner")).ToBeVisibleAsync();
            await Expect(page.GetByRole(AriaRole.Button, new() { Name = "Importar", Exact = true })).ToBeDisabledAsync();
        }
        finally { continuePreview.TrySetResult(); }

        await Expect(page.GetByText("2 ubicaciones se actualizarán.")).ToBeVisibleAsync();
        await page.GetByRole(AriaRole.Button, new() { Name = "Importar", Exact = true }).ClickAsync();
        var toast = page.GetByRole(AriaRole.Region, new() { Name = "Última operación" });
        await Expect(toast).ToHaveClassAsync(new System.Text.RegularExpressions.Regex("is-import-success"));
        await Expect(toast.GetByRole(AriaRole.Status)).ToHaveTextAsync("2 ubicaciones guardadas.");

        await page.GetByRole(AriaRole.Button, new() { Name = "Importar Excel" }).ClickAsync();
        await page.GetByText("O pegar filas desde Excel").ClickAsync();
        await page.Locator("#supExcelPaste").FillAsync("SKU\tAlmacén");
        await Expect(page.GetByRole(AriaRole.Alert)).ToHaveClassAsync(new System.Text.RegularExpressions.Regex("is-error"));
    }

    [Fact]
    public async Task ImportsTenThousandProductsWithinOneMinuteAndCanUndo()
    {
        await using (var connection = new SqlConnection(fixture.SaintConnection))
        {
            await connection.OpenAsync();
            await using var command = new SqlCommand("""
                WITH numbers AS (
                    SELECT TOP (10000) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS n
                    FROM sys.all_objects a CROSS JOIN sys.all_objects b
                )
                INSERT dbo.SAPROD (CodProd, Descrip, Activo)
                SELECT CONCAT('P', RIGHT(CONCAT('00000', n), 5)), 'Producto de rendimiento', 1 FROM numbers;
                """, connection);
            await command.ExecuteNonQueryAsync();
        }

        var page = await LoginAndOpenImport();
        var workbook = LargeWorkbook();
        var elapsed = Stopwatch.StartNew();
        await page.Locator("#supExcelFile").SetInputFilesAsync(new FilePayload
        {
            Name = "10000-productos.xlsx", MimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            Buffer = workbook
        });
        await Expect(page.GetByText("10000 ubicaciones se actualizarán.")).ToBeVisibleAsync(new() { Timeout = 60_000 });
        await page.GetByRole(AriaRole.Button, new() { Name = "Importar", Exact = true }).ClickAsync();
        await Expect(page.GetByText("10000 ubicaciones guardadas.")).ToBeVisibleAsync(new() { Timeout = 60_000 });
        elapsed.Stop();
        Assert.True(elapsed.Elapsed < TimeSpan.FromMinutes(1), $"La importación tardó {elapsed.Elapsed.TotalSeconds:F1} segundos.");

        await using var db = new WarehouseDb(fixture.LocationOptions);
        Assert.Equal(10000, await db.Locations.CountAsync());
        Assert.Equal(10000, await db.LocationChanges.CountAsync());

        await page.GetByRole(AriaRole.Button, new() { Name = "Deshacer", Exact = true }).ClickAsync();
        await Expect(page.GetByText("Cambios deshechos.")).ToBeVisibleAsync(new() { Timeout = 60_000 });
        Assert.Equal(0, await db.Locations.CountAsync());
        Assert.Equal(20000, await db.LocationChanges.CountAsync());
        Console.WriteLine($"Importación de 10000 productos: {elapsed.Elapsed.TotalSeconds:F2} segundos.");
    }

    private byte[] LargeWorkbook(int count = 10000)
    {
        using var output = new MemoryStream();
        using (var template = File.OpenRead(Path.Combine(root, "wwwroot", "supervisor", "Plantilla-ubicaciones.xlsx")))
            template.CopyTo(output);
        using (var archive = new ZipArchive(output, ZipArchiveMode.Update, leaveOpen: true))
        {
            var entry = archive.GetEntry("xl/worksheets/sheet1.xml")!;
            XDocument xml;
            using (var input = entry.Open()) xml = XDocument.Load(input);
            XNamespace ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
            var sheetData = xml.Descendants(ns + "sheetData").Single();
            sheetData.RemoveNodes();
            static XElement Cell(XNamespace ns, string reference, string value) =>
                new(ns + "c", new XAttribute("r", reference), new XAttribute("t", "inlineStr"),
                    new XElement(ns + "is", new XElement(ns + "t", value)));
            sheetData.Add(new XElement(ns + "row", new XAttribute("r", 1),
                Cell(ns, "A1", "SKU"), Cell(ns, "B1", "Almacén")));
            for (var i = 1; i <= count; i++)
            {
                var row = i + 1;
                sheetData.Add(new XElement(ns + "row", new XAttribute("r", row),
                    Cell(ns, $"A{row}", $"P{i:00000}"), Cell(ns, $"B{row}", "1")));
            }
            entry.Delete();
            using var target = archive.CreateEntry("xl/worksheets/sheet1.xml").Open();
            xml.Save(target);
        }
        return output.ToArray();
    }

    [Fact]
    public async Task ExplainsEmptyAndOversizedImportsSeparately()
    {
        var page = await LoginAndOpenImport();
        await page.GetByText("O pegar filas desde Excel").ClickAsync();
        var paste = page.Locator("#supExcelPaste");
        await paste.FillAsync("SKU\tAlmacén");
        await Expect(page.GetByRole(AriaRole.Alert)).ToContainTextAsync("No se encontraron productos");
        await page.Locator("#supExcelFile").SetInputFilesAsync(new FilePayload
        {
            Name = "10001-productos.xlsx", MimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            Buffer = LargeWorkbook(10001)
        });
        await Expect(page.GetByRole(AriaRole.Alert)).ToContainTextAsync("contiene 10001 filas de datos");
        await Expect(page.GetByRole(AriaRole.Alert)).ToContainTextAsync("máximo es 10000");
    }

    [Fact]
    public async Task CompletesPartialLocationsAcrossImportsAndUndoRestoresThePartialState()
    {
        var page = await LoginAndOpenImport();
        var import = page.GetByRole(AriaRole.Button, new() { Name = "Importar", Exact = true });
        await page.Locator("#supExcelFile").SetInputFilesAsync(new FilePayload
        {
            Name = "ubicaciones-parciales.xlsx", MimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            Buffer = Workbook("A01", "B02", overrides: new Dictionary<string, string>
            {
                ["C2"] = "", ["D2"] = "", ["E2"] = ""
            })
        });
        await Expect(page.GetByText("2 ubicaciones se actualizarán.")).ToBeVisibleAsync();
        await import.ClickAsync();
        await Expect(page.GetByText("2 ubicaciones guardadas.")).ToBeVisibleAsync();
        await Expect(page.GetByRole(AriaRole.Button, new() { Name = "Editar ubicación de A01" }).First).ToBeVisibleAsync();

        await page.GetByRole(AriaRole.Button, new() { Name = "Importar Excel" }).ClickAsync();
        await page.GetByText("O pegar filas desde Excel").ClickAsync();
        await page.Locator("#supExcelPaste").FillAsync("A01");
        await Expect(page.GetByText("SKU A01 — Indica al menos un campo de ubicación.")).ToBeVisibleAsync();
        await Expect(import).ToBeDisabledAsync();

        await page.Locator("#supExcelPaste").FillAsync("A01\t\t\t7");
        await Expect(page.GetByText("1 ubicación se actualizará.")).ToBeVisibleAsync();
        await import.ClickAsync();
        await Expect(page.GetByText("Ubicación guardada.", new() { Exact = true })).ToBeVisibleAsync();

        await using var db = new WarehouseDb(fixture.LocationOptions);
        var updated = await db.Locations.AsNoTracking().SingleAsync(x => x.Sku == "A01");
        Assert.Equal(("1", null, "7", null), (updated.Warehouse, updated.Aisle, updated.Bin, updated.Level));
        var historyPayload = await page.EvaluateAsync<JsonElement>("async () => (await fetch('/api/supervisor/locations/history?sku=A01')).json()");
        var latest = historyPayload.GetProperty("rows")[0];
        Assert.Equal("1", latest.GetProperty("before").GetProperty("warehouse").GetString());
        Assert.Equal("7", latest.GetProperty("after").GetProperty("bin").GetString());

        await page.GetByRole(AriaRole.Button, new() { Name = "Deshacer", Exact = true }).ClickAsync();
        await Expect(page.GetByText("Cambios deshechos.")).ToBeVisibleAsync();
        var restored = await db.Locations.AsNoTracking().SingleAsync(x => x.Sku == "A01");
        Assert.Equal(("1", null, null, null), (restored.Warehouse, restored.Aisle, restored.Bin, restored.Level));
    }

    [Fact]
    public async Task WarnsAboutUnknownSkuAndImportsValidProducts()
    {
        var page = await LoginAndOpenImport();
        var applyRequests = 0;
        page.Request += (_, request) => { if (request.Url.EndsWith("/api/supervisor/locations/apply")) applyRequests++; };
        var preview = page.WaitForResponseAsync(response => response.Url.EndsWith("/api/supervisor/locations/preview"));
        await page.Locator("#supExcelFile").SetInputFilesAsync(new FilePayload
        {
            Name = "ubicaciones-invalidas.xlsx", MimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            Buffer = Workbook("A01", " B0 2 ", overrides: new Dictionary<string, string> { ["B3"] = "", ["C3"] = "", ["D3"] = "", ["E3"] = "" })
        });
        var payload = await (await preview).JsonAsync();
        Assert.Contains(payload!.Value.GetProperty("rows").EnumerateArray(), row =>
            row.GetProperty("sku").GetString() == "B0 2" && row.GetProperty("error").GetString() == "SKU desconocido.");
        await Expect(page.GetByText("1 SKU no encontrado")).ToBeVisibleAsync();
        await Expect(page.GetByRole(AriaRole.List, new() { Name = "SKU no encontrados" })).ToContainTextAsync("B0 2");
        await Expect(page.GetByRole(AriaRole.Button, new() { Name = "Importar", Exact = true })).ToBeEnabledAsync();

        // The API must also reject the complete batch if a client bypasses the disabled button.
        var apiResult = await page.EvaluateAsync<int>(@"async () => {
            const session = await (await fetch('/api/supervisor/session')).json();
            const response = await fetch('/api/supervisor/locations/apply', {
                method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': session.csrfToken },
                body: JSON.stringify({ rows: [
                    { sku: 'A01', warehouse: '1', aisle: 'A', bin: '4', level: '2' },
                    { sku: 'B0 2', warehouse: '2', aisle: 'B', bin: '12', level: '1' }
                ] })
            });
            return response.status;
        }");
        Assert.Equal(400, apiResult);
        Assert.Equal(1, applyRequests); // Only the explicit API bypass above was sent.
        await using var db = new WarehouseDb(fixture.LocationOptions);
        Assert.Empty(await db.Locations.AsNoTracking().ToArrayAsync());
        Assert.Empty(await db.LocationChanges.AsNoTracking().ToArrayAsync());

        await page.GetByRole(AriaRole.Button, new() { Name = "Importar", Exact = true }).ClickAsync();
        await Expect(page.GetByText("Ubicación guardada.", new() { Exact = true })).ToBeVisibleAsync();
        var saved = await db.Locations.AsNoTracking().SingleAsync();
        Assert.Equal("A01", saved.Sku);
        Assert.Equal(("1", "A", "4", "2"), (saved.Warehouse, saved.Aisle, saved.Bin, saved.Level));
        Assert.Equal(1, await db.LocationChanges.CountAsync());
    }

    [Fact]
    public async Task AllUnknownSkusAreListedAndCannotBeImported()
    {
        var page = await LoginAndOpenImport();
        await page.Locator("#supExcelFile").SetInputFilesAsync(new FilePayload
        {
            Name = "desconocidos.xlsx", MimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            Buffer = Workbook("ZZ1", "ZZ2")
        });
        await Expect(page.GetByText("2 SKU no encontrados")).ToBeVisibleAsync();
        var warning = page.GetByRole(AriaRole.List, new() { Name = "SKU no encontrados" });
        await Expect(warning).ToContainTextAsync("ZZ1");
        await Expect(warning).ToContainTextAsync("ZZ2");
        await Expect(page.GetByText("Ningún SKU del archivo se encuentra en el catálogo.")).ToBeVisibleAsync();
        await Expect(page.GetByRole(AriaRole.Button, new() { Name = "Importar", Exact = true })).ToBeDisabledAsync();
        await page.GetByText("O pegar filas desde Excel").ClickAsync();
        await page.Locator("#supExcelPaste").FillAsync("SKU\tAlmacén\nZZ1\t1\nzz1\t1\nA01\t1");
        await Expect(page.GetByText("1 SKU no encontrado")).ToBeVisibleAsync();
        await Expect(page.GetByRole(AriaRole.Button, new() { Name = "Importar", Exact = true })).ToBeEnabledAsync();
        await using var db = new WarehouseDb(fixture.LocationOptions);
        Assert.Empty(await db.Locations.AsNoTracking().ToArrayAsync());
    }

    [Theory]
    [InlineData(390, ColorScheme.Light)]
    [InlineData(390, ColorScheme.Dark)]
    [InlineData(1280, ColorScheme.Light)]
    [InlineData(1280, ColorScheme.Dark)]
    public async Task BatchValidationHighlightsMissingFieldsAndExcelErrorsUseErrorStyle(int width, ColorScheme colorScheme)
    {
        var page = await Login(new ViewportSize { Width = width, Height = 844 }, colorScheme);
        await page.GetByRole(AriaRole.Button, new() { Name = "Edición masiva" }).ClickAsync();
        await page.GetByRole(AriaRole.Checkbox, new() { Name = "Seleccionar visibles" }).CheckAsync();
        await page.GetByRole(AriaRole.Region, new() { Name = "Selección masiva" })
            .GetByRole(AriaRole.Button, new() { Name = "Asignar ubicación" }).ClickAsync();

        var dialog = page.GetByRole(AriaRole.Dialog, new() { NameRegex = new("^Asignar ubicación") });
        await dialog.GetByRole(AriaRole.Combobox, new() { Name = "Almacén" }).ClickAsync();
        await page.GetByRole(AriaRole.Option, new() { Name = "1", Exact = true }).ClickAsync();
        await dialog.GetByRole(AriaRole.Button, new() { NameRegex = new("^Guardar en") }).ClickAsync();
        await Expect(dialog.GetByRole(AriaRole.Alert)).ToHaveClassAsync(new System.Text.RegularExpressions.Regex("sup-form-error"));
        await Expect(dialog.GetByRole(AriaRole.Combobox, new() { Name = "Almacén" })).Not.ToHaveAttributeAsync("aria-invalid", "true");
        foreach (var label in new[] { "Estante", "Casilla", "Nivel" })
            await Expect(dialog.GetByRole(AriaRole.Combobox, new() { Name = label })).ToHaveAttributeAsync("aria-invalid", "true");

        await dialog.GetByRole(AriaRole.Combobox, new() { Name = "Estante" }).ClickAsync();
        await page.GetByRole(AriaRole.Option, new() { Name = "A", Exact = true }).ClickAsync();
        await Expect(dialog.GetByRole(AriaRole.Combobox, new() { Name = "Estante" })).Not.ToHaveAttributeAsync("aria-invalid", "true");
        await dialog.GetByRole(AriaRole.Button, new() { Name = "Cancelar", Exact = true }).ClickAsync();
        await page.GetByRole(AriaRole.Button, new() { Name = "Cancelar selección" }).ClickAsync();
        await page.GetByRole(AriaRole.Button, new() { Name = "Descartar selección" }).ClickAsync();

        await page.GetByRole(AriaRole.Button, new() { Name = "Importar Excel" }).ClickAsync();
        await page.GetByText("O pegar filas desde Excel").ClickAsync();
        await page.Locator("#supExcelPaste").FillAsync("A01");
        await Expect(page.GetByText("SKU A01 — Indica al menos un campo de ubicación.")).ToBeVisibleAsync();
        await Expect(page.GetByRole(AriaRole.Alert)).ToHaveClassAsync(new System.Text.RegularExpressions.Regex("is-error"));
    }

    [Theory]
    [InlineData(260, ColorScheme.Light)]
    [InlineData(260, ColorScheme.Dark)]
    [InlineData(1280, ColorScheme.Light)]
    [InlineData(1280, ColorScheme.Dark)]
    public async Task BatchActionsStayInsideTheFloatingBar(int width, ColorScheme colorScheme)
    {
        var page = await Login(new ViewportSize { Width = width, Height = 800 }, colorScheme);
        await page.GetByRole(AriaRole.Button, new() { Name = "Edición masiva" }).ClickAsync();
        await page.GetByRole(AriaRole.Checkbox, new() { Name = "Seleccionar visibles" }).CheckAsync();

        var bar = page.GetByRole(AriaRole.Region, new() { Name = "Selección masiva" });
        var assign = bar.GetByRole(AriaRole.Button, new() { Name = "Asignar ubicación", Exact = true });
        await Expect(assign).ToBeEnabledAsync();
        var barBounds = await bar.BoundingBoxAsync();
        Assert.NotNull(barBounds);
        var cancel = bar.GetByRole(AriaRole.Button, new() { Name = "Cancelar", Exact = true });
        var countBounds = await bar.Locator("[aria-live=polite]").BoundingBoxAsync();
        Assert.NotNull(countBounds);
        foreach (var button in new[] { assign, cancel })
        {
            var bounds = await button.BoundingBoxAsync();
            Assert.NotNull(bounds);
            Assert.True(bounds.X >= barBounds.X && bounds.X + bounds.Width <= barBounds.X + barBounds.Width);
            Assert.True(bounds.Y > countBounds.Y + countBounds.Height && bounds.Y + bounds.Height <= barBounds.Y + barBounds.Height);
        }

        if (width == 1280)
        {
            var cancelBounds = await cancel.BoundingBoxAsync();
            var assignBounds = await assign.BoundingBoxAsync();
            Assert.NotNull(cancelBounds);
            Assert.NotNull(assignBounds);
            Assert.InRange(Math.Abs(cancelBounds.Y - assignBounds.Y), 0f, 1f);
            Assert.InRange(cancelBounds.X - barBounds.X, 14f, 16f);
            Assert.InRange(barBounds.X + barBounds.Width - assignBounds.X - assignBounds.Width, 14f, 16f);
        }

        await assign.ClickAsync();
        await Expect(page.GetByRole(AriaRole.Heading, new() { NameRegex = new("^Asignar ubicación") })).ToBeVisibleAsync();
    }

    private async Task<IPage> Login(ViewportSize? viewport = null, ColorScheme? colorScheme = null)
    {
        var context = await browser!.NewContextAsync(new BrowserNewContextOptions
        {
            ServiceWorkers = ServiceWorkerPolicy.Block,
            ViewportSize = viewport,
            ColorScheme = colorScheme
        });
        var page = await context.NewPageAsync();
        await page.GotoAsync(address);
        await page.GetByRole(AriaRole.Button, new() { Name = "Acceso supervisor" }).ClickAsync();
        await page.Locator("#supCedula").FillAsync(Cedula);
        await page.Locator("#supPassword").FillAsync(Password);
        await page.GetByRole(AriaRole.Button, new() { Name = "Ingresar", Exact = true }).ClickAsync();
        return page;
    }

    private async Task<IPage> LoginAndOpenImport()
    {
        var page = await Login();
        await page.GetByRole(AriaRole.Button, new() { Name = "Importar Excel" }).ClickAsync();
        return page;
    }

    private byte[] Workbook(string firstSku, string secondSku, string? warehouseHeader = null, string? aisleHeader = null,
        Dictionary<string, string>? overrides = null)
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
            var cells = xml.Descendants(ns + "c").ToDictionary(cell => (string)cell.Attribute("r")!, cell => cell.Descendants(ns + "t").Single());
            cells["A2"].Value = firstSku;
            cells["A3"].Value = secondSku;
            if (warehouseHeader is not null && aisleHeader is not null)
            {
                cells["A1"].Value = " s K u ";
                cells["B1"].Value = warehouseHeader;
                cells["C1"].Value = aisleHeader;
                cells["D1"].Value = " Ca SiLLa ";
                cells["E1"].Value = " NiVEL ";
                foreach (var (reference, value) in new[]
                {
                    ("B2", " 1 "), ("C2", " a "), ("D2", " 4 "), ("E2", " 2 "),
                    ("B3", " 2 "), ("C3", " b "), ("D3", " 12 "), ("E3", " 1 ")
                }) cells[reference].Value = value;
            }
            if (overrides is not null)
                foreach (var (reference, value) in overrides) cells[reference].Value = value;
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
        if (!string.IsNullOrWhiteSpace(fixture.SaintConnection))
        {
            await using var connection = new SqlConnection(fixture.SaintConnection);
            await connection.OpenAsync();
            await using var command = new SqlCommand(
                "DELETE dbo.SAPROD WHERE CodProd >= 'P00001' AND CodProd <= 'P10000';", connection);
            await command.ExecuteNonQueryAsync();
        }
        if (server is not null)
        {
            if (!server.HasExited) { server.Kill(entireProcessTree: true); await server.WaitForExitAsync(); }
            server.Dispose();
        }
    }
}
