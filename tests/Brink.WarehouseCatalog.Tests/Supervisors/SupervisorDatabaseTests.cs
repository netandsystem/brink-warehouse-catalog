using Brink.WarehouseCatalog;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Brink.WarehouseCatalog.Tests;

/**
 * Objetivo: Comprobar que el bloqueo del singleton mantiene el cupo de
 * inscripción automática en veinte aun cuando llegan solicitudes a la vez.
 */
public sealed class SupervisorDatabaseTests
{
    private static string? Connection => Environment.GetEnvironmentVariable("WAREHOUSE_TEST_LOCATIONS_CONNECTION");

    [SupervisorDatabaseFact]
    public async Task ConcurrentAutoEnrollmentNeverExceedsTwenty()
    {
        // 1. Preparar: base de migración aislada con ajustes nuevos y ventana abierta.
        var options = new DbContextOptionsBuilder<WarehouseDb>().UseSqlServer(Connection).Options;
        await using (var setup = new WarehouseDb(options))
        {
            await setup.Database.MigrateAsync();
            await setup.SupervisorAudits.ExecuteDeleteAsync();
            await setup.Supervisors.ExecuteDeleteAsync();
            var settings = await setup.SupervisorSettings.SingleAsync(x => x.Id == 1);
            settings.PasswordHash = "test-hash";
            settings.EnrollmentActivatedAtUtc = DateTimeOffset.UtcNow;
            settings.EnrollmentClosedAtUtc = null;
            settings.SecurityVersion = 0;
            await setup.SaveChangesAsync();
        }

        // 2. Ejecutar: treinta conexiones serializan la misma inscripción inicial.
        var start = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var attempts = Enumerable.Range(0, 30).Select(async index =>
        {
            await start.Task;
            await using var db = new WarehouseDb(options);
            await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
            var settings = await SupervisorAccess.LockSettingsAsync(db);
            var enrolled = await SupervisorAccess.TryAutoEnrollAsync(db, settings, $"900000000{index:D4}", DateTimeOffset.UtcNow, CancellationToken.None);
            await transaction.CommitAsync();
            return enrolled is not null;
        }).ToArray();
        start.SetResult();
        var results = await Task.WhenAll(attempts);

        // 3. Verificar: solo veinte solicitudes obtienen alta persistida.
        await using var verify = new WarehouseDb(options);
        Assert.Equal(20, results.Count(x => x));
        Assert.Equal(20, await verify.Supervisors.CountAsync());
        Assert.Equal(20, await verify.SupervisorAudits.CountAsync(x => x.Action == "auto-enroll"));
    }

    /**
     * Objetivo: Confirmar que una fecha inicial vencida o el cierre manual
     * impiden nuevas altas aunque la contraseña se haya configurado otra vez.
     */
    [SupervisorDatabaseFact]
    public async Task ExpiredOrClosedEnrollmentDoesNotReopenFromPasswordChange()
    {
        // 1. Preparar: dejar cupos libres en una transacción que se revierte al final.
        var options = new DbContextOptionsBuilder<WarehouseDb>().UseSqlServer(Connection).Options;
        await using var db = new WarehouseDb(options);
        await db.Database.MigrateAsync();
        await using var transaction = await db.Database.BeginTransactionAsync();
        await db.Supervisors.ExecuteDeleteAsync();
        var settings = await SupervisorAccess.LockSettingsAsync(db);
        var now = DateTimeOffset.UtcNow;
        settings.PasswordHash = "replaced-test-hash";
        settings.SecurityVersion++;
        settings.EnrollmentActivatedAtUtc = now.AddMonths(-1);
        settings.EnrollmentClosedAtUtc = null;
        await db.SaveChangesAsync();

        // 2. Ejecutar: intentar alta con credencial vigente después del cambio.
        var expired = await SupervisorAccess.TryAutoEnrollAsync(db, settings, "9000000099999", now, CancellationToken.None);
        settings.EnrollmentActivatedAtUtc = now;
        settings.EnrollmentClosedAtUtc = now;
        await db.SaveChangesAsync();
        var closed = await SupervisorAccess.TryAutoEnrollAsync(db, settings, "9000000099998", now, CancellationToken.None);

        // 3. Verificar: ni el cambio de hash ni la activación posterior reabren la ventana.
        Assert.Null(expired);
        Assert.Null(closed);
    }
}

public sealed class SupervisorDatabaseFactAttribute : FactAttribute
{
    public SupervisorDatabaseFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("WAREHOUSE_TEST_LOCATIONS_CONNECTION")))
            Skip = "Requiere SQL Server aislado en WAREHOUSE_TEST_LOCATIONS_CONNECTION.";
    }
}
