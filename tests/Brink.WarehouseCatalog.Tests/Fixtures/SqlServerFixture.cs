using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Testcontainers.MsSql;
using Xunit;

namespace Brink.WarehouseCatalog.Tests;

[CollectionDefinition("SQL Server integration")]
public sealed class SqlServerIntegrationCollection : ICollectionFixture<SqlServerFixture>
{
}

public sealed class SqlServerFixture : IAsyncLifetime
{
    private readonly MsSqlContainer _container = new MsSqlBuilder("mcr.microsoft.com/mssql/server:2022-latest")
        .WithEnvironment("MSSQL_PID", "Developer")
        .Build();

    internal string SaintConnection { get; private set; } = null!;
    internal DbContextOptions<WarehouseDb> LocationOptions { get; private set; } = null!;

    public async Task InitializeAsync()
    {
        using var startupTimeout = new CancellationTokenSource(TimeSpan.FromMinutes(5));
        var token = startupTimeout.Token;
        await _container.StartAsync(token);
        var serverConnection = _container.GetConnectionString();
        await ExecuteAsync(serverConnection, "CREATE DATABASE [WarehouseFixture];", token);
        await ExecuteAsync(serverConnection, "CREATE DATABASE [WarehouseLocationsFixture];", token);

        SaintConnection = new SqlConnectionStringBuilder(serverConnection) { InitialCatalog = "WarehouseFixture" }.ConnectionString;
        var fixturePath = Path.Combine(AppContext.BaseDirectory, "Fixtures", "saint-fixture.sql");
        await ExecuteAsync(SaintConnection, await File.ReadAllTextAsync(fixturePath, token), token);

        var locationConnection = new SqlConnectionStringBuilder(serverConnection) { InitialCatalog = "WarehouseLocationsFixture" }.ConnectionString;
        LocationOptions = new DbContextOptionsBuilder<WarehouseDb>().UseSqlServer(locationConnection).Options;
        await using var db = new WarehouseDb(LocationOptions);
        await db.Database.MigrateAsync(token);
    }

    public Task DisposeAsync() => _container.DisposeAsync().AsTask();

    private static async Task ExecuteAsync(string connectionString, string sql, CancellationToken cancellationToken)
    {
        await using var connection = new SqlConnection(connectionString);
        await connection.OpenAsync(cancellationToken);
        await using var command = new SqlCommand(sql, connection);
        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
