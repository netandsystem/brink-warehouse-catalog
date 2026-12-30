using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Sentry;

namespace Brink.WarehouseCatalog;

internal enum ApiErrorKind
{
    ClientCancellation,
    DatabaseFailure,
    Unhandled
}

internal static class ApiExceptionClassifier
{
    public static bool IsClientCancellation(Exception exception, CancellationToken requestAborted) =>
        requestAborted.IsCancellationRequested && IsCancellationException(exception);

    public static ApiErrorKind Classify(Exception exception, CancellationToken requestAborted)
    {
        if (IsClientCancellation(exception, requestAborted))
            return ApiErrorKind.ClientCancellation;

        if (exception is SqlException or DbUpdateException { InnerException: SqlException })
            return ApiErrorKind.DatabaseFailure;

        return ApiErrorKind.Unhandled;
    }

    private static bool IsCancellationException(Exception exception) =>
        exception is OperationCanceledException
            or SqlException
            or DbUpdateException { InnerException: SqlException or OperationCanceledException };
}

internal sealed class ApiExceptionMiddleware
{
    private readonly RequestDelegate next;
    private readonly ILogger<ApiExceptionMiddleware> logger;
    private readonly Action<Exception> captureException;

    public ApiExceptionMiddleware(RequestDelegate next, ILogger<ApiExceptionMiddleware> logger)
        : this(next, logger, static ex => SentrySdk.CaptureException(ex))
    {
    }

    internal ApiExceptionMiddleware(
        RequestDelegate next,
        ILogger<ApiExceptionMiddleware> logger,
        Action<Exception> captureException)
    {
        this.next = next;
        this.logger = logger;
        this.captureException = captureException;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await next(context);
        }
        catch (Exception ex)
        {
            switch (ApiExceptionClassifier.Classify(ex, context.RequestAborted))
            {
                case ApiErrorKind.ClientCancellation:
                    if (!context.Response.HasStarted)
                        context.Response.StatusCode = StatusCodes.Status499ClientClosedRequest;
                    return;

                case ApiErrorKind.DatabaseFailure:
                    logger.LogError(ex, "Error de base de datos al atender {Method} {Path}.",
                        context.Request.Method, context.Request.Path.Value);
                    captureException(ex);
                    if (!context.Response.HasStarted)
                        context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
                    return;

                default:
                    throw;
            }
        }
    }
}
