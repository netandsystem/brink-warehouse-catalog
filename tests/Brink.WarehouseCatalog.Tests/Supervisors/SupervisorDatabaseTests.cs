using Brink.WarehouseCatalog;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Brink.WarehouseCatalog.Tests;

/**
 * Objetivo: Comprobar que el bloqueo del singleton mantiene el cupo de
 * inscripción automática en veinte aun cuando llegan solicitudes a la vez.
 */
[Collection("SQL Server integration")]
[Trait("Category", "Integration")]
public sealed class SupervisorDatabaseTests(SqlServerFixture fixture)
{

    [Fact]
    public async Task ConcurrentAutoEnrollmentNeverExceedsTwenty()
    {
        // 1. Preparar: base de migración aislada con ajustes nuevos y ventana abierta.
        var options = fixture.LocationOptions;
        await using (var setup = new WarehouseDb(options))
        {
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
}
