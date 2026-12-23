using Brink.WarehouseCatalog;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Xunit;

namespace Brink.WarehouseCatalog.Tests;

/**
 * Objetivo: Asegurar que la cédula declarada se canonicaliza de forma estable
 * y que se rechazan entradas ambiguas antes de usarlas como identidad.
 */
public sealed class SupervisorAccessTests
{
    // Objetivo: permitir ambas cookies por HTTP solo en el modo temporal de LAN.
    [Theory]
    [InlineData(false, CookieSecurePolicy.Always)]
    [InlineData(true, CookieSecurePolicy.SameAsRequest)]
    public void ConfiguresCookiesForTheSelectedTransport(bool allowHttp, CookieSecurePolicy expected)
    {
        // 1. Preparar: registrar los servicios del panel con la configuración seleccionada.
        var services = new ServiceCollection();
        SupervisorEndpoints.AddSupervisorAccess(services, allowHttp);
        using var provider = services.BuildServiceProvider();

        // 2. Ejecutar: leer las opciones de cookies de sesión y antifalsificación.
        var session = provider.GetRequiredService<IOptionsMonitor<CookieAuthenticationOptions>>().Get("SupervisorCookie");
        var antiforgery = provider.GetRequiredService<IOptions<AntiforgeryOptions>>().Value;

        // 3. Verificar: ambas cookies siguen la política sin quitar SameSite ni HttpOnly.
        Assert.Equal(expected, session.Cookie.SecurePolicy);
        Assert.Equal(expected, antiforgery.Cookie.SecurePolicy);
        Assert.Equal(SameSiteMode.Strict, session.Cookie.SameSite);
        Assert.Equal(SameSiteMode.Strict, antiforgery.Cookie.SameSite);
        Assert.True(session.Cookie.HttpOnly);
        Assert.True(antiforgery.Cookie.HttpOnly);
    }

    [Theory]
    [InlineData(" 001-234 567 ", "001234567")]
    [InlineData("001.234.567", "001234567")]
    public void CanonicalizesCedulaSeparators(string input, string expected)
    {
        // 1. Preparar: cédula válida con separadores de presentación.
        // 2. Ejecutar: canonicalizar la identidad declarada.
        var actual = SupervisorCedula.Canonicalize(input);

        // 3. Verificar: formato estable para persistencia y comparación.
        Assert.Equal(expected, actual);
    }

    /**
     * Objetivo: Evitar que una identidad vacía o con caracteres ajenos a la
     * cédula sea aceptada por el servicio de autenticación.
     */
    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("ABC-123")]
    [InlineData("12/34")]
    public void RejectsInvalidCedula(string input)
    {
        // 1. Preparar: entrada vacía o con caracteres que no son separadores.
        // 2. Ejecutar: canonicalizar la identidad declarada.
        // 3. Verificar: el servicio la rechaza sin generar una identidad.
        Assert.Throws<ArgumentException>(() => SupervisorCedula.Canonicalize(input));
    }
}
