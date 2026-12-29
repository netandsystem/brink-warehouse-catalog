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
            var authenticated = context.User.Identity?.IsAuthenticated == true;
            var cedula = authenticated ? context.User.FindFirstValue(ClaimTypes.NameIdentifier) : null;
            var persistent = authenticated && string.Equals(context.User.FindFirstValue(SupervisorSessionPolicy.PersistentClaim), "true", StringComparison.Ordinal);
            DateTimeOffset? expiresAtUtc = authenticated &&
                long.TryParse(context.User.FindFirstValue(SupervisorSessionPolicy.AbsoluteExpiryClaim),
                    System.Globalization.NumberStyles.Integer, System.Globalization.CultureInfo.InvariantCulture, out var absUnix)
                ? DateTimeOffset.FromUnixTimeSeconds(absUnix)
                : null;
            return Results.Ok(new
            {
                cedula,
                persistent,
                expiresAtUtc,
                idleTimeoutMinutes = authenticated && !persistent ? (int)SupervisorSessionPolicy.IdleTimeout.TotalMinutes : (int?)null,
                csrfToken = tokens.RequestToken
            });
        });
        group.MapPost("/login", LoginAsync).RequireRateLimiting("supervisor-login");
        group.MapPost("/activity", ActivityAsync).RequireAuthorization("Supervisor");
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

            var timeProvider = services.GetService<TimeProvider>() ?? TimeProvider.System;
            var nowUtc = timeProvider.GetUtcNow();
            var (principal, properties, expiresAtUtc) = SupervisorSessionPolicy.CreateTicket(supervisor, settings, request.RememberDevice, nowUtc);
            await context.SignInAsync("SupervisorCookie", principal, properties);
            return Results.Ok(new
            {
                cedula = supervisor.Cedula,
                persistent = request.RememberDevice,
                expiresAtUtc,
                idleTimeoutMinutes = request.RememberDevice ? (int?)null : (int)SupervisorSessionPolicy.IdleTimeout.TotalMinutes
            });
        }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException) { return Results.StatusCode(StatusCodes.Status503ServiceUnavailable); }
        catch (SqlException) { return Results.StatusCode(StatusCodes.Status503ServiceUnavailable); }
        catch (InvalidOperationException) { return Results.StatusCode(StatusCodes.Status503ServiceUnavailable); }
    }

    private static async Task<IResult> ActivityAsync(HttpContext context, IAntiforgery antiforgery)
    {
        context.Response.Headers.CacheControl = "no-store";
        try { await antiforgery.ValidateRequestAsync(context); }
        catch (AntiforgeryValidationException) { return Results.BadRequest(); }

        // Authentication checks the existing ticket without renewing it. Only a
        // request that passes antiforgery validation can extend this session.
        var clock = context.RequestServices.GetService<TimeProvider>() ?? TimeProvider.System;
        var evaluation = SupervisorSessionPolicy.Evaluate(context.User, clock.GetUtcNow(), isPassiveCheck: false);
        if (!evaluation.IsValid) return Results.Unauthorized();

        if (evaluation.RefreshedPrincipal is { } renewed)
        {
            var ticket = await context.AuthenticateAsync("SupervisorCookie");
            if (ticket.Properties is not { } properties) return Results.Unauthorized();
            await context.SignInAsync("SupervisorCookie", renewed, properties);
        }

        if (evaluation.IdleExpiresUtc is { } idleExpiresUtc)
            context.Response.Headers[SupervisorSessionPolicy.IdleExpiryHeader] = idleExpiresUtc.ToString("O");
        return Results.NoContent();
    }

    private static async Task<IResult> LogoutAsync(HttpContext context, IAntiforgery antiforgery)
    {
        context.Response.Headers.CacheControl = "no-store";
        try { await antiforgery.ValidateRequestAsync(context); }
        catch (AntiforgeryValidationException) { return Results.BadRequest(); }
        await context.SignOutAsync("SupervisorCookie");
        return Results.NoContent();
    }

    internal sealed record LoginRequest(string? Cedula, string? Password, bool RememberDevice = false);
}
