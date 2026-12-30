using System.Runtime.CompilerServices;
using Brink.WarehouseCatalog;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Xunit;

namespace Brink.WarehouseCatalog.Tests;

/**
 * Objetivo: Verificar que el middleware centralizado silencia cancelaciones del cliente
 * (499), reporta fallos reales de SQL Server (503) y propaga errores no controlados.
 */
public sealed class ApiExceptionMiddlewareTests
{
    private static SqlException CreateSqlException() =>
        (SqlException)RuntimeHelpers.GetUninitializedObject(typeof(SqlException));

    private static DefaultHttpContext CreateContext(CancellationToken requestAborted, bool responseStarted = false)
    {
        var context = new DefaultHttpContext
        {
            RequestAborted = requestAborted
        };
        context.Request.Method = HttpMethods.Get;
        context.Request.Path = "/api/catalog";

        if (responseStarted)
            context.Features.Set<IHttpResponseFeature>(new StartedResponseFeature());

        return context;
    }

    [Fact]
    public async Task TaskCanceledWithAbortedRequestReturns499WithoutLogsOrSentry()
    {
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        var logger = new RecordingLogger();
        var captured = new List<Exception>();
        var middleware = new ApiExceptionMiddleware(_ => throw new TaskCanceledException(), logger, captured.Add);
        var context = CreateContext(cts.Token);

        await middleware.InvokeAsync(context);

        Assert.Equal(StatusCodes.Status499ClientClosedRequest, context.Response.StatusCode);
        Assert.Empty(logger.Entries);
        Assert.Empty(captured);
    }

    [Fact]
    public async Task OperationCanceledWithAbortedRequestReturns499WithoutLogsOrSentry()
    {
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        var logger = new RecordingLogger();
        var captured = new List<Exception>();
        var middleware = new ApiExceptionMiddleware(_ => throw new OperationCanceledException(cts.Token), logger, captured.Add);
        var context = CreateContext(cts.Token);

        await middleware.InvokeAsync(context);

        Assert.Equal(StatusCodes.Status499ClientClosedRequest, context.Response.StatusCode);
        Assert.Empty(logger.Entries);
        Assert.Empty(captured);
    }

    [Fact]
    public async Task CancellationWithoutAbortedRequestIsRethrown()
    {
        var logger = new RecordingLogger();
        var captured = new List<Exception>();
        var expected = new TaskCanceledException("Timeout interno");
        var middleware = new ApiExceptionMiddleware(_ => throw expected, logger, captured.Add);
        var context = CreateContext(CancellationToken.None);

        var actual = await Assert.ThrowsAsync<TaskCanceledException>(() => middleware.InvokeAsync(context));

        Assert.Same(expected, actual);
        Assert.Empty(logger.Entries);
        Assert.Empty(captured);
    }

    [Fact]
    public async Task SqlExceptionWithAbortedRequestReturns499WithoutLogsOrSentry()
    {
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        var logger = new RecordingLogger();
        var captured = new List<Exception>();
        var sqlEx = CreateSqlException();
        var middleware = new ApiExceptionMiddleware(_ => throw sqlEx, logger, captured.Add);
        var context = CreateContext(cts.Token);

        await middleware.InvokeAsync(context);

        Assert.Equal(StatusCodes.Status499ClientClosedRequest, context.Response.StatusCode);
        Assert.Empty(logger.Entries);
        Assert.Empty(captured);
    }

    [Fact]
    public async Task DbUpdateExceptionWrappingSqlExceptionWithAbortedRequestReturns499WithoutLogsOrSentry()
    {
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        var logger = new RecordingLogger();
        var captured = new List<Exception>();
        var dbEx = new DbUpdateException("Update aborted", CreateSqlException());
        var middleware = new ApiExceptionMiddleware(_ => throw dbEx, logger, captured.Add);
        var context = CreateContext(cts.Token);

        await middleware.InvokeAsync(context);

        Assert.Equal(StatusCodes.Status499ClientClosedRequest, context.Response.StatusCode);
        Assert.Empty(logger.Entries);
        Assert.Empty(captured);
    }

    [Fact]
    public async Task SqlExceptionWithoutAbortedRequestReturns503LogsErrorAndCapturesSentry()
    {
        var logger = new RecordingLogger();
        var captured = new List<Exception>();
        var sqlEx = CreateSqlException();
        var middleware = new ApiExceptionMiddleware(_ => throw sqlEx, logger, captured.Add);
        var context = CreateContext(CancellationToken.None);

        await middleware.InvokeAsync(context);

        Assert.Equal(StatusCodes.Status503ServiceUnavailable, context.Response.StatusCode);
        var logEntry = Assert.Single(logger.Entries);
        Assert.Equal(LogLevel.Error, logEntry.Level);
        Assert.Same(sqlEx, logEntry.Exception);
        Assert.Same(sqlEx, Assert.Single(captured));
    }

    [Fact]
    public async Task DbUpdateExceptionWrappingSqlExceptionWithoutAbortedRequestReturns503LogsErrorAndCapturesSentry()
    {
        var logger = new RecordingLogger();
        var captured = new List<Exception>();
        var dbEx = new DbUpdateException("SQL outage", CreateSqlException());
        var middleware = new ApiExceptionMiddleware(_ => throw dbEx, logger, captured.Add);
        var context = CreateContext(CancellationToken.None);

        await middleware.InvokeAsync(context);

        Assert.Equal(StatusCodes.Status503ServiceUnavailable, context.Response.StatusCode);
        var logEntry = Assert.Single(logger.Entries);
        Assert.Equal(LogLevel.Error, logEntry.Level);
        Assert.Same(dbEx, logEntry.Exception);
        Assert.Same(dbEx, Assert.Single(captured));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task UnhandledExceptionIsRethrownRegardlessOfRequestAborted(bool aborted)
    {
        using var cts = new CancellationTokenSource();
        if (aborted) cts.Cancel();
        var logger = new RecordingLogger();
        var captured = new List<Exception>();
        var expected = new InvalidOperationException("Error inesperado");
        var middleware = new ApiExceptionMiddleware(_ => throw expected, logger, captured.Add);
        var context = CreateContext(cts.Token);

        var actual = await Assert.ThrowsAsync<InvalidOperationException>(() => middleware.InvokeAsync(context));

        Assert.Same(expected, actual);
        Assert.Empty(logger.Entries);
        Assert.Empty(captured);
    }

    [Fact]
    public async Task ClientCancellationWithStartedResponseDoesNotOverwriteStatusCode()
    {
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        var logger = new RecordingLogger();
        var captured = new List<Exception>();
        var middleware = new ApiExceptionMiddleware(_ => throw new TaskCanceledException(), logger, captured.Add);
        var context = CreateContext(cts.Token, responseStarted: true);

        await middleware.InvokeAsync(context);

        Assert.Equal(StatusCodes.Status200OK, context.Response.StatusCode);
        Assert.Empty(logger.Entries);
        Assert.Empty(captured);
    }

    [Fact]
    public async Task DatabaseFailureWithStartedResponseStillLogsAndCapturesWithoutThrowing()
    {
        var logger = new RecordingLogger();
        var captured = new List<Exception>();
        var sqlEx = CreateSqlException();
        var middleware = new ApiExceptionMiddleware(_ => throw sqlEx, logger, captured.Add);
        var context = CreateContext(CancellationToken.None, responseStarted: true);

        await middleware.InvokeAsync(context);

        Assert.Equal(StatusCodes.Status200OK, context.Response.StatusCode);
        var logEntry = Assert.Single(logger.Entries);
        Assert.Equal(LogLevel.Error, logEntry.Level);
        Assert.Same(sqlEx, logEntry.Exception);
        Assert.Same(sqlEx, Assert.Single(captured));
    }

    private sealed class RecordingLogger : ILogger<ApiExceptionMiddleware>
    {
        public List<(LogLevel Level, Exception? Exception)> Entries { get; } = [];

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(
            LogLevel logLevel,
            EventId eventId,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            Entries.Add((logLevel, exception));
        }
    }

    private sealed class StartedResponseFeature : IHttpResponseFeature
    {
        public int StatusCode { get; set; } = StatusCodes.Status200OK;
        public string? ReasonPhrase { get; set; }
        public IHeaderDictionary Headers { get; set; } = new HeaderDictionary();
        public Stream Body { get; set; } = Stream.Null;
        public bool HasStarted => true;

        public void OnStarting(Func<object, Task> callback, object state) { }
        public void OnCompleted(Func<object, Task> callback, object state) { }
    }
}
