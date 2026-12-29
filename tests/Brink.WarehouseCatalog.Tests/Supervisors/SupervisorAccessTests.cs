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
    [Fact]
    public void EnrollmentExpiresAtOneCalendarMonthAndManualClosureStopsItEarly()
    {
        var now = new DateTimeOffset(2026, 12, 29, 12, 0, 0, TimeSpan.Zero);
        var settings = new SupervisorSettings { PasswordHash = "test-hash" };
        Assert.False(SupervisorAccess.IsEnrollmentOpen(settings, now));

        settings.EnrollmentActivatedAtUtc = now.AddMonths(-1);
        Assert.True(SupervisorAccess.IsEnrollmentOpen(settings, now.AddTicks(-1)));
        settings.PasswordHash = "replaced-test-hash";
        settings.SecurityVersion++;
        Assert.False(SupervisorAccess.IsEnrollmentOpen(settings, now));

        settings.EnrollmentActivatedAtUtc = now.AddDays(-1);
        settings.EnrollmentClosedAtUtc = now;
        Assert.False(SupervisorAccess.IsEnrollmentOpen(settings, now));
    }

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

    /**
     * Objetivo: Verificar que una sesión estándar (no persistente) vence tras
     * 30 minutos de inactividad y respeta el tope absoluto de 8 horas aun con actividad.
     */
    [Fact]
    public void StandardSessionExpiresAfterIdleTimeoutAndAbsoluteCeiling()
    {
        // 1. Preparar: emitir ticket sin marcar "Mantener mi sesión en este equipo".
        var start = new DateTimeOffset(2026, 12, 25, 12, 0, 0, TimeSpan.Zero);
        var supervisor = new Supervisor { Cedula = "18452910", IsEnabled = true, SecurityVersion = 1 };
        var settings = new SupervisorSettings { Id = 1, SecurityVersion = 2 };
        var (principal, props, expiresAt) = SupervisorSessionPolicy.CreateTicket(supervisor, settings, rememberDevice: false, start);

        Assert.False(props.IsPersistent);
        Assert.True(props.AllowRefresh);
        Assert.Equal(start.AddHours(8), expiresAt);

        // 2. Ejecutar y verificar: una verificación pasiva no renueva la inactividad.
        var passive = SupervisorSessionPolicy.Evaluate(principal, start.AddMinutes(10), isPassiveCheck: true);
        Assert.True(passive.IsValid);
        Assert.Null(passive.RefreshedPrincipal);
        Assert.Equal(start.AddMinutes(30), passive.IdleExpiresUtc);

        // Con actividad antes de los 30 min se renueva la marca de actividad sin mover el tope de 8 horas.
        var active = SupervisorSessionPolicy.Evaluate(principal, start.AddMinutes(10), isPassiveCheck: false);
        Assert.True(active.IsValid);
        Assert.NotNull(active.RefreshedPrincipal);
        Assert.Equal(start.AddHours(8), active.AbsoluteExpiresUtc);
        Assert.Equal(start.AddMinutes(40), active.IdleExpiresUtc);

        // Justo antes del límite sigue vigente. Al llegar, una acción tardía no la reabre.
        var previousMinute = SupervisorSessionPolicy.Evaluate(active.RefreshedPrincipal, start.AddMinutes(39), isPassiveCheck: true);
        Assert.True(previousMinute.IsValid);
        Assert.Equal(start.AddMinutes(40), previousMinute.IdleExpiresUtc);
        Assert.False(SupervisorSessionPolicy.Evaluate(active.RefreshedPrincipal, start.AddMinutes(40), isPassiveCheck: false).IsValid);

        // Mantener actividad hasta poco antes del límite para aislar el vencimiento absoluto.
        var current = principal;
        for (var minutes = 10; minutes < 8 * 60; minutes += 10)
        {
            var renewed = SupervisorSessionPolicy.Evaluate(current, start.AddMinutes(minutes), isPassiveCheck: false);
            Assert.True(renewed.IsValid);
            current = Assert.IsType<System.Security.Claims.ClaimsPrincipal>(renewed.RefreshedPrincipal);
        }

        Assert.True(SupervisorSessionPolicy.Evaluate(current, start.AddMinutes(479), isPassiveCheck: true).IsValid);
        Assert.False(SupervisorSessionPolicy.Evaluate(current, start.AddHours(8), isPassiveCheck: false).IsValid);
    }

    /**
     * Objetivo: Verificar que una sesión persistente no vence por inactividad
     * y permanece vigente hasta 30 días.
     */
    [Fact]
    public void PersistentSessionIgnoresIdleTimeoutUpToThirtyDays()
    {
        // 1. Preparar: emitir ticket marcando "Mantener mi sesión en este equipo".
        var start = new DateTimeOffset(2026, 12, 25, 12, 0, 0, TimeSpan.Zero);
        var supervisor = new Supervisor { Cedula = "18452910", IsEnabled = true, SecurityVersion = 1 };
        var settings = new SupervisorSettings { Id = 1, SecurityVersion = 2 };
        var (principal, props, expiresAt) = SupervisorSessionPolicy.CreateTicket(supervisor, settings, rememberDevice: true, start);

        Assert.True(props.IsPersistent);
        Assert.False(props.AllowRefresh);
        Assert.Equal(start.AddDays(30), expiresAt);

        // 2. Ejecutar y verificar: sigue válida tras días de inactividad y vence a los 30 días.
        var afterTwoWeeks = SupervisorSessionPolicy.Evaluate(principal, start.AddDays(14), isPassiveCheck: false);
        Assert.True(afterTwoWeeks.IsValid);
        Assert.True(afterTwoWeeks.Persistent);
        Assert.Null(afterTwoWeeks.IdleExpiresUtc);
        Assert.Null(afterTwoWeeks.RefreshedPrincipal);

        var afterThirtyDays = SupervisorSessionPolicy.Evaluate(principal, start.AddDays(30), isPassiveCheck: false);
        Assert.False(afterThirtyDays.IsValid);
    }
}
