using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using System.Threading.RateLimiting;

namespace Brink.WarehouseCatalog;

internal sealed class Supervisor
{
    public int Id { get; set; }
    [MaxLength(32)] public string Cedula { get; set; } = "";
    public bool IsEnabled { get; set; }
    public int SecurityVersion { get; set; }
    public DateTimeOffset CreatedAtUtc { get; set; }
    public DateTimeOffset? UpdatedAtUtc { get; set; }
}

internal sealed class SupervisorSettings
{
    public int Id { get; set; } = 1;
    [MaxLength(512)] public string? PasswordHash { get; set; }
    public DateTimeOffset? EnrollmentActivatedAtUtc { get; set; }
    public DateTimeOffset? EnrollmentClosedAtUtc { get; set; }
    public int SecurityVersion { get; set; }
}

internal sealed class SupervisorAudit
{
    public long Id { get; set; }
    [MaxLength(32)] public string? DeclaredCedula { get; set; }
    [MaxLength(32)] public string? TargetCedula { get; set; }
    [MaxLength(40)] public string Action { get; set; } = "";
    public DateTimeOffset OccurredAtUtc { get; set; }
    [MaxLength(1000)] public string? BeforeValue { get; set; }
    [MaxLength(1000)] public string? AfterValue { get; set; }
}

internal static class SupervisorAccess
{
    internal static Task<SupervisorSettings> LockSettingsAsync(WarehouseDb db, CancellationToken cancellationToken = default) =>
        db.SupervisorSettings.FromSqlRaw("SELECT * FROM [SupervisorSettings] WITH (UPDLOCK, HOLDLOCK) WHERE [Id] = 1")
            .SingleAsync(cancellationToken);

    internal static bool IsEnrollmentOpen(SupervisorSettings settings, DateTimeOffset now) =>
        settings.EnrollmentActivatedAtUtc is { } activated && settings.EnrollmentClosedAtUtc is null &&
        now < activated.AddMonths(1);

    internal static async Task<Supervisor?> TryAutoEnrollAsync(WarehouseDb db, SupervisorSettings settings, string cedula,
        DateTimeOffset now, CancellationToken cancellationToken)
    {
        if (!IsEnrollmentOpen(settings, now) || await db.Supervisors.CountAsync(cancellationToken) >= 20) return null;

        var supervisor = new Supervisor { Cedula = cedula, IsEnabled = true, CreatedAtUtc = now };
        db.Supervisors.Add(supervisor);
        db.Set<SupervisorAudit>().Add(new SupervisorAudit { DeclaredCedula = cedula, TargetCedula = cedula,
            Action = "auto-enroll", OccurredAtUtc = now, BeforeValue = "no registrado", AfterValue = "habilitado" });
        await db.SaveChangesAsync(cancellationToken);
        return supervisor;
    }

    public static void Configure(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Supervisor>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => x.Cedula).IsUnique();
            entity.Property(x => x.Cedula).HasMaxLength(32).IsRequired();
            entity.Property(x => x.CreatedAtUtc).HasPrecision(0);
            entity.Property(x => x.UpdatedAtUtc).HasPrecision(0);
        });
        modelBuilder.Entity<SupervisorSettings>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.PasswordHash).HasMaxLength(512);
            entity.Property(x => x.EnrollmentActivatedAtUtc).HasPrecision(0);
            entity.Property(x => x.EnrollmentClosedAtUtc).HasPrecision(0);
            entity.HasData(new SupervisorSettings { Id = 1 });
        });
        modelBuilder.Entity<SupervisorAudit>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => x.OccurredAtUtc);
            entity.Property(x => x.OccurredAtUtc).HasPrecision(0);
            entity.Property(x => x.Action).HasMaxLength(40).IsRequired();
        });
    }
}

internal static class SupervisorCedula
{
    public static string Canonicalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            throw new ArgumentException("La cédula es obligatoria.", nameof(value));

        var canonical = new string(value.Where(char.IsAsciiDigit).ToArray());
        if (canonical.Length is < 5 or > 32 || value.Any(c => !char.IsAsciiDigit(c) && c is not (' ' or '-' or '.')))
            throw new ArgumentException("La cédula tiene un formato inválido.", nameof(value));
        return canonical;
    }
}

internal static class SupervisorSessionPolicy
{
    public static readonly TimeSpan IdleTimeout = TimeSpan.FromMinutes(30);
    public static readonly TimeSpan StandardAbsoluteTimeout = TimeSpan.FromHours(8);
    public static readonly TimeSpan PersistentAbsoluteTimeout = TimeSpan.FromDays(30);
    public static readonly TimeSpan ActivityRefreshInterval = TimeSpan.FromSeconds(30);

    public const string IdleExpiryHeader = "X-Supervisor-Idle-Expires-At";
    public const string PersistentClaim = "session_persistent";
    public const string AbsoluteExpiryClaim = "session_abs_exp";
    public const string LastActivityClaim = "session_last_activity";

    public static (ClaimsPrincipal Principal, AuthenticationProperties Properties, DateTimeOffset ExpiresAtUtc) CreateTicket(
        Supervisor supervisor, SupervisorSettings settings, bool rememberDevice, DateTimeOffset now)
    {
        var expiresAtUtc = rememberDevice ? now.Add(PersistentAbsoluteTimeout) : now.Add(StandardAbsoluteTimeout);
        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, supervisor.Cedula),
            new(ClaimTypes.Role, "Supervisor"),
            new("supervisor_version", supervisor.SecurityVersion.ToString(System.Globalization.CultureInfo.InvariantCulture)),
            new("settings_version", settings.SecurityVersion.ToString(System.Globalization.CultureInfo.InvariantCulture)),
            new(PersistentClaim, rememberDevice ? "true" : "false"),
            new(AbsoluteExpiryClaim, expiresAtUtc.ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture))
        };
        if (!rememberDevice)
            claims.Add(new(LastActivityClaim, now.ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture)));

        var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, "SupervisorCookie"));
        var properties = new AuthenticationProperties
        {
            IsPersistent = rememberDevice,
            AllowRefresh = !rememberDevice,
            IssuedUtc = now,
            ExpiresUtc = expiresAtUtc
        };
        return (principal, properties, expiresAtUtc);
    }

    public static SessionEvaluation Evaluate(ClaimsPrincipal? principal, DateTimeOffset now, bool isPassiveCheck)
    {
        if (principal?.Identity?.IsAuthenticated != true)
            return SessionEvaluation.Rejected();

        var persistent = string.Equals(principal.FindFirstValue(PersistentClaim), "true", StringComparison.Ordinal);
        if (!long.TryParse(principal.FindFirstValue(AbsoluteExpiryClaim), System.Globalization.NumberStyles.Integer,
                System.Globalization.CultureInfo.InvariantCulture, out var absUnix))
            return SessionEvaluation.Rejected();

        var absExp = DateTimeOffset.FromUnixTimeSeconds(absUnix);
        if (now >= absExp)
            return SessionEvaluation.Rejected();

        if (persistent)
            return SessionEvaluation.Valid(persistent: true, absExp, refreshedPrincipal: null);

        if (!long.TryParse(principal.FindFirstValue(LastActivityClaim), System.Globalization.NumberStyles.Integer,
                System.Globalization.CultureInfo.InvariantCulture, out var lastActivityUnix))
            return SessionEvaluation.Rejected();

        var lastActivity = DateTimeOffset.FromUnixTimeSeconds(lastActivityUnix);
        if (now - lastActivity >= IdleTimeout)
            return SessionEvaluation.Rejected();

        if (isPassiveCheck || (now - lastActivity) < ActivityRefreshInterval)
            return SessionEvaluation.Valid(persistent: false, absExp, refreshedPrincipal: null, lastActivity.Add(IdleTimeout));

        var updatedClaims = principal.Claims
            .Where(c => c.Type != LastActivityClaim)
            .Append(new Claim(LastActivityClaim, now.ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture)));
        var refreshed = new ClaimsPrincipal(new ClaimsIdentity(updatedClaims, principal.Identity.AuthenticationType));
        return SessionEvaluation.Valid(persistent: false, absExp, refreshedPrincipal: refreshed,
            DateTimeOffset.FromUnixTimeSeconds(now.ToUnixTimeSeconds()).Add(IdleTimeout));
    }

    internal readonly record struct SessionEvaluation(
        bool IsValid, bool Persistent, DateTimeOffset AbsoluteExpiresUtc,
        ClaimsPrincipal? RefreshedPrincipal, DateTimeOffset? IdleExpiresUtc)
    {
        public static SessionEvaluation Rejected() => new(false, false, default, null, null);
        public static SessionEvaluation Valid(bool persistent, DateTimeOffset absExp, ClaimsPrincipal? refreshedPrincipal,
            DateTimeOffset? idleExpiresUtc = null) =>
            new(true, persistent, absExp, refreshedPrincipal, idleExpiresUtc);
    }
}

internal static class SupervisorAccessRegistration
{
    public static IServiceCollection AddSupervisorAccessCore(this IServiceCollection services, bool allowHttp)
    {
        var securePolicy = allowHttp ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
        services.AddAntiforgery(options =>
        {
            options.HeaderName = "X-CSRF-TOKEN";
            options.Cookie.Name = "brink.supervisor.csrf";
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Strict;
            options.Cookie.SecurePolicy = securePolicy;
        });
        services.AddAuthentication("SupervisorCookie").AddCookie("SupervisorCookie", options =>
        {
            options.Cookie.Name = "brink.supervisor.session";
            options.Cookie.Path = "/api/supervisor";
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Strict;
            options.Cookie.SecurePolicy = securePolicy;
            options.ExpireTimeSpan = SupervisorSessionPolicy.StandardAbsoluteTimeout;
            options.SlidingExpiration = false;
            options.Events.OnRedirectToLogin = context => { context.Response.StatusCode = 401; return Task.CompletedTask; };
            options.Events.OnValidatePrincipal = async context =>
            {
                if (context.Principal?.Identity?.IsAuthenticated != true ||
                    !int.TryParse(context.Principal.FindFirstValue("supervisor_version"), out var version) ||
                    !int.TryParse(context.Principal.FindFirstValue("settings_version"), out var settingsVersion))
                { context.RejectPrincipal(); return; }

                var timeProvider = context.HttpContext.RequestServices.GetService<TimeProvider>() ?? TimeProvider.System;
                var now = timeProvider.GetUtcNow();
                var isPassiveCheck = (HttpMethods.IsGet(context.Request.Method) &&
                    context.Request.Path.Equals("/api/supervisor/session", StringComparison.OrdinalIgnoreCase)) ||
                    context.Request.Path.Equals("/api/supervisor/activity", StringComparison.OrdinalIgnoreCase);

                var evaluation = SupervisorSessionPolicy.Evaluate(context.Principal, now, isPassiveCheck);
                if (!evaluation.IsValid)
                {
                    context.RejectPrincipal();
                    await context.HttpContext.SignOutAsync("SupervisorCookie");
                    return;
                }

                var cedula = context.Principal.FindFirstValue(ClaimTypes.NameIdentifier);
                var db = context.HttpContext.RequestServices.GetService(typeof(WarehouseDb)) as WarehouseDb;
                if (cedula is null || db is null) { context.RejectPrincipal(); return; }
                try
                {
                    var supervisor = await db.Supervisors.AsNoTracking().SingleOrDefaultAsync(x => x.Cedula == cedula, context.HttpContext.RequestAborted);
                    var settings = await db.SupervisorSettings.AsNoTracking().SingleOrDefaultAsync(x => x.Id == 1, context.HttpContext.RequestAborted);
                    if (supervisor is not { IsEnabled: true } || supervisor.SecurityVersion != version || settings?.SecurityVersion != settingsVersion)
                    {
                        context.RejectPrincipal();
                        await context.HttpContext.SignOutAsync("SupervisorCookie");
                        return;
                    }
                }
                catch (Exception ex) when (ex is SqlException or InvalidOperationException) { context.RejectPrincipal(); return; }

                if (evaluation.IdleExpiresUtc is { } idleExpiresUtc)
                    context.Response.Headers[SupervisorSessionPolicy.IdleExpiryHeader] = idleExpiresUtc.ToString("O");

                if (evaluation.RefreshedPrincipal is not null)
                {
                    context.ReplacePrincipal(evaluation.RefreshedPrincipal);
                    context.Properties.IsPersistent = false;
                    context.Properties.AllowRefresh = true;
                    context.Properties.ExpiresUtc = evaluation.AbsoluteExpiresUtc;
                    context.ShouldRenew = true;
                }
            };
        });
        services.AddAuthorization(options => options.AddPolicy("Supervisor", policy =>
            policy.AddAuthenticationSchemes("SupervisorCookie").RequireAuthenticatedUser().RequireRole("Supervisor")));
        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.AddPolicy("supervisor-login", context =>
                RateLimitPartition.GetFixedWindowLimiter(context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = 5,
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0,
                    AutoReplenishment = true
                }));
        });
        services.AddScoped<IPasswordHasher<SupervisorSettings>, PasswordHasher<SupervisorSettings>>();
        return services;
    }
}
