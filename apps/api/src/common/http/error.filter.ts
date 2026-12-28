import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { ErrorCode, ErrorResponse } from '@nearby/contracts';
import type { Request, Response } from 'express';
import { AppError } from './app-error.js';

const BY_STATUS: Record<number, [ErrorCode, string]> = {
  400: ['MALFORMED_REQUEST', 'The request could not be read'],
  401: ['UNAUTHENTICATED', 'Sign in to continue'],
  403: ['FORBIDDEN', 'You cannot do this'],
  404: ['NOT_FOUND', 'Not found'],
  409: ['CONFLICT', 'This conflicts with the current state'],
  413: ['PAYLOAD_TOO_LARGE', 'The request is too large'],
  429: ['RATE_LIMITED', 'Too many requests. Try again later'],
};

/** Turns every failure into the same shape. Only AppError text reaches the client. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const error = toAppError(exception);

    if (error.status >= 500) this.logger.error({ err: exception }, 'Unhandled error');
    if (response.headersSent) {
      response.destroy();
      return;
    }
    if (error.details.retryAfterSeconds !== undefined) {
      response.setHeader('Retry-After', error.details.retryAfterSeconds);
    }
    const body: ErrorResponse = {
      error: {
        code: error.code,
        message: error.message,
        requestId: request.id as string,
        ...error.details,
      },
    };
    response.status(error.status).json(body);
  }
}

function toAppError(exception: unknown): AppError {
  if (exception instanceof AppError) return exception;
  if (isOverloaded(exception)) {
    return new AppError('UNAVAILABLE', 'Nearby is busy. Try again in a moment', {
      retryAfterSeconds: 5,
    });
  }
  const status = clientErrorStatus(exception);
  if (status === undefined) return new AppError('INTERNAL', 'Something went wrong on our side');
  const [code, message] = BY_STATUS[status] ?? ['MALFORMED_REQUEST', 'The request is not valid'];
  return new AppError(code, message);
}

/** No database connection came free in time. The words are those of pg-pool, which has no code. */
function isOverloaded(exception: unknown): boolean {
  if (!(exception instanceof Error)) return false;
  return (
    exception.message === 'timeout exceeded when trying to connect' || isOverloaded(exception.cause)
  );
}

/** Status of a Nest exception or a body-parser error, when the client caused it. */
function clientErrorStatus(exception: unknown): number | undefined {
  let status: unknown;
  if (exception instanceof HttpException) status = exception.getStatus();
  // body-parser marks errors that are safe to blame on the client with expose: true.
  else if (exception instanceof Error && 'expose' in exception && exception.expose === true) {
    status = 'status' in exception ? exception.status : undefined;
  }
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}
