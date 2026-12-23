using System.Security.Claims;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.EntityFrameworkCore;
using Microsoft.Data.SqlClient;

namespace Brink.WarehouseCatalog;

internal static class SupervisorEndpoints
{
    public static IServiceCollection AddSupervisorAccess(IServiceCollection services, bool allowHttp)
    {
        services.AddSupervisorAccessCore(allowHttp);
        return services;
    }

    public static void MapSupervisorAccess(WebApplication app)
    {
        var group = app.MapGroup("/api/supervisor");
        group.MapGet("/session", (HttpContext context, IAntiforgery antiforgery) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            var tokens = antiforgery.GetAndStoreTokens(context);
            return Results.Ok(new { cedula = context.User.FindFirstValue(ClaimTypes.NameIdentifier), csrfToken = tokens.RequestToken });
        });
        group.MapPost("/login", LoginAsync).RequireRateLimiting("supervisor-login");
        group.MapPost("/logout", LogoutAsync).RequireAuthorization("Supervisor");
    }

    private static async Task<IResult> LoginAsync(LoginRequest request, HttpContext context, IAntiforgery antiforgery,
        IServiceProvider services, Microsoft.AspNetCore.Identity.IPasswordHasher<SupervisorSettings> hasher,
        CancellationToken cancellationToken)
    {
        context.Response.Headers.CacheControl = "no-store";
        try { await antiforgery.ValidateRequestAsync(context); }
        catch (AntiforgeryValidationException) { return Results.BadRequest(); }
        var db = services.GetService<WarehouseDb>();
        if (db is null) return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);

        string cedula;
        try { cedula = SupervisorCedula.Canonicalize(request.Cedula); }
        catch (ArgumentException) { return Results.Unauthorized(); }
        if (string.IsNullOrEmpty(request.Password) || request.Password.Length > 1024)
            return Results.Unauthorized();

        try
        {
            await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, cancellationToken);
            var settings = await SupervisorAccess.LockSettingsAsync(db, cancellationToken);
            if (settings.PasswordHash is null) return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
            var verification = hasher.VerifyHashedPassword(settings, settings.PasswordHash, request.Password);
            if (verification == Microsoft.AspNetCore.Identity.PasswordVerificationResult.Failed) return Results.Unauthorized();

            var supervisor = await db.Supervisors.SingleOrDefaultAsync(x => x.Cedula == cedula, cancellationToken);
            if (supervisor is null)
            {
                var now = DateTimeOffset.UtcNow;
                supervisor = await SupervisorAccess.TryAutoEnrollAsync(db, settings, cedula, now, cancellationToken);
                if (supervisor is null) return Results.Unauthorized();
            }
            if (!supervisor.IsEnabled) return Results.Unauthorized();
            await transaction.CommitAsync(cancellationToken);

            var claims = new[]
            {
                new Claim(ClaimTypes.NameIdentifier, supervisor.Cedula),
                new Claim(ClaimTypes.Role, "Supervisor"),
                new Claim("supervisor_version", supervisor.SecurityVersion.ToString(System.Globalization.CultureInfo.InvariantCulture)),
                new Claim("settings_version", settings.SecurityVersion.ToString(System.Globalization.CultureInfo.InvariantCulture))
            };
            await context.SignInAsync("SupervisorCookie", new ClaimsPrincipal(new ClaimsIdentity(claims, "SupervisorCookie")),
                new AuthenticationProperties { AllowRefresh = false, IsPersistent = true, ExpiresUtc = DateTimeOffset.UtcNow.AddHours(8) });
            return Results.Ok(new { cedula = supervisor.Cedula });
        }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException) { return Results.StatusCode(StatusCodes.Status503ServiceUnavailable); }
        catch (SqlException) { return Results.StatusCode(StatusCodes.Status503ServiceUnavailable); }
        catch (InvalidOperationException) { return Results.StatusCode(StatusCodes.Status503ServiceUnavailable); }
    }

    private static async Task<IResult> LogoutAsync(HttpContext context, IAntiforgery antiforgery)
    {
        context.Response.Headers.CacheControl = "no-store";
        try { await antiforgery.ValidateRequestAsync(context); }
        catch (AntiforgeryValidationException) { return Results.BadRequest(); }
        await context.SignOutAsync("SupervisorCookie");
        return Results.NoContent();
    }

    internal sealed record LoginRequest(string? Cedula, string? Password);
}
