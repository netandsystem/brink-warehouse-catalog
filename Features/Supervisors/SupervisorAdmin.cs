using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Brink.WarehouseCatalog;

internal static class SupervisorAdmin
{
    public static async Task<int> RunAsync(IServiceProvider services, string[] args)
    {
        if (args.Length == 0 || args[0] is "help" or "--help" or "-h")
        {
            Console.WriteLine("Uso: supervisors <set-password|close-enrollment|add|enable|disable|list> [cedula]");
            return args.Length == 0 ? 2 : 0;
        }

        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetService<WarehouseDb>();
        if (db is null) { Console.Error.WriteLine("La base de datos de ubicaciones no está configurada."); return 2; }
        try
        {
            switch (args[0].ToLowerInvariant())
            {
                case "set-password":
                {
                    var password = ReadSecret("Nueva contraseña compartida: ");
                    if (password.Length is < 12 or > 1024) { Console.Error.WriteLine("La contraseña debe tener al menos 12 caracteres."); return 2; }
                    var confirmation = ReadSecret("Repita la contraseña: ");
                    if (!string.Equals(password, confirmation, StringComparison.Ordinal)) { Console.Error.WriteLine("Las contraseñas no coinciden."); return 2; }
                    await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
                    var settings = await SupervisorAccess.LockSettingsAsync(db);
                    var oldValue = settings.PasswordHash is null ? "sin configurar" : "configurada";
                    settings.PasswordHash = new PasswordHasher<SupervisorSettings>().HashPassword(settings, password);
                    settings.SecurityVersion++;
                    settings.EnrollmentActivatedAtUtc ??= DateTimeOffset.UtcNow;
                    await db.SaveChangesAsync();
                    db.Set<SupervisorAudit>().Add(new SupervisorAudit { Action = "password-change", OccurredAtUtc = DateTimeOffset.UtcNow,
                        BeforeValue = oldValue, AfterValue = "configurada" });
                    await db.SaveChangesAsync();
                    await transaction.CommitAsync();
                    Console.WriteLine("Contraseña guardada; se invalidaron todas las sesiones.");
                    return 0;
                }
                case "close-enrollment":
                {
                    await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
                    var settings = await SupervisorAccess.LockSettingsAsync(db);
                    var oldValue = settings.EnrollmentClosedAtUtc?.ToString("O") ?? "abierto";
                    settings.EnrollmentClosedAtUtc ??= DateTimeOffset.UtcNow;
                    await db.SaveChangesAsync();
                    db.Set<SupervisorAudit>().Add(new SupervisorAudit { Action = "enrollment-close", OccurredAtUtc = DateTimeOffset.UtcNow,
                        BeforeValue = oldValue, AfterValue = settings.EnrollmentClosedAtUtc.Value.ToString("O") });
                    await db.SaveChangesAsync();
                    await transaction.CommitAsync();
                    Console.WriteLine("Registro inicial cerrado.");
                    return 0;
                }
                case "add" when args.Length == 2:
                {
                    var cedula = SupervisorCedula.Canonicalize(args[1]);
                    await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
                    await SupervisorAccess.LockSettingsAsync(db);
                    if (await db.Supervisors.AnyAsync(x => x.Cedula == cedula)) { Console.Error.WriteLine("La cédula ya existe."); return 2; }
                    var now = DateTimeOffset.UtcNow;
                    db.Supervisors.Add(new Supervisor { Cedula = cedula, IsEnabled = true, CreatedAtUtc = now });
                    db.Set<SupervisorAudit>().Add(new SupervisorAudit { TargetCedula = cedula,
                        Action = "manual-add", OccurredAtUtc = now, BeforeValue = "no registrado", AfterValue = "habilitado" });
                    await db.SaveChangesAsync();
                    await transaction.CommitAsync();
                    Console.WriteLine("Supervisor agregado.");
                    return 0;
                }
                case "enable" or "disable" when args.Length == 2:
                {
                    var cedula = SupervisorCedula.Canonicalize(args[1]);
                    await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
                    await SupervisorAccess.LockSettingsAsync(db);
                    var supervisor = await db.Supervisors.SingleOrDefaultAsync(x => x.Cedula == cedula);
                    if (supervisor is null) { Console.Error.WriteLine("Cédula no encontrada."); return 2; }
                    var enable = args[0].Equals("enable", StringComparison.OrdinalIgnoreCase);
                    if (supervisor.IsEnabled != enable)
                    {
                        var previous = supervisor.IsEnabled ? "habilitado" : "deshabilitado";
                        supervisor.IsEnabled = enable;
                        supervisor.SecurityVersion++;
                        supervisor.UpdatedAtUtc = DateTimeOffset.UtcNow;
                        db.Set<SupervisorAudit>().Add(new SupervisorAudit { TargetCedula = cedula,
                            Action = enable ? "manual-enable" : "manual-disable", OccurredAtUtc = supervisor.UpdatedAtUtc.Value,
                            BeforeValue = previous, AfterValue = enable ? "habilitado" : "deshabilitado" });
                        await db.SaveChangesAsync();
                    }
                    await transaction.CommitAsync();
                    Console.WriteLine(enable ? "Supervisor habilitado." : "Supervisor deshabilitado.");
                    return 0;
                }
                case "list" when args.Length == 1:
                {
                    foreach (var supervisor in await db.Supervisors.AsNoTracking().OrderBy(x => x.Cedula).ToListAsync())
                        Console.WriteLine($"{supervisor.Cedula}\t{(supervisor.IsEnabled ? "habilitado" : "deshabilitado")}");
                    return 0;
                }
                default:
                    Console.Error.WriteLine("Comando o argumentos inválidos. Use 'supervisors help'.");
                    return 2;
            }
        }
        catch (ArgumentException ex)
        {
            Console.Error.WriteLine(ex.Message);
            return 2;
        }
        catch (Exception ex) when (ex is DbUpdateException or InvalidOperationException or Microsoft.Data.SqlClient.SqlException)
        {
            Console.Error.WriteLine("No se pudo completar la operación de supervisores.");
            return 1;
        }
    }

    private static string ReadSecret(string prompt)
    {
        Console.Write(prompt);
        var chars = new List<char>();
        while (true)
        {
            var key = Console.ReadKey(intercept: true);
            if (key.Key == ConsoleKey.Enter) break;
            if (key.Key == ConsoleKey.Backspace) { if (chars.Count > 0) chars.RemoveAt(chars.Count - 1); continue; }
            if (!char.IsControl(key.KeyChar)) chars.Add(key.KeyChar);
        }
        Console.WriteLine();
        return new string(chars.ToArray());
    }
}
