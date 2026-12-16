import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { DomainError } from '@domain/errors';
import type { Request, Response } from 'express';
import { domainErrorToHttpStatus } from './domain-error.mapper';
import { ErrorResponse } from './error-response';

type ResolvedError = Pick<ErrorResponse, 'statusCode' | 'code' | 'message'>;

const INTERNAL_ERROR: ResolvedError = {
  statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
  code: 'INTERNAL_SERVER_ERROR',
  message: 'Internal server error',
};

const statusToCode = (status: number): string =>
  HttpStatus[status] ?? 'HTTP_ERROR';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isMessage = (value: unknown): value is string | string[] =>
  typeof value === 'string' ||
  (Array.isArray(value) && value.every((item) => typeof item === 'string'));

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();

    const resolved = this.resolve(exception);
    const body: ErrorResponse = {
      ...resolved,
      timestamp: new Date().toISOString(),
      path: request.url,
    };

    response.status(body.statusCode).json(body);
  }

  private resolve(exception: unknown): ResolvedError {
    if (exception instanceof DomainError) {
      return {
        statusCode: domainErrorToHttpStatus(exception),
        code: exception.code,
        message: exception.message,
      };
    }

    if (exception instanceof HttpException) {
      return this.resolveHttpException(exception);
    }

    this.logger.error(
      'Unhandled exception',
      exception instanceof Error ? exception.stack : String(exception),
    );
    return INTERNAL_ERROR;
  }

  private resolveHttpException(exception: HttpException): ResolvedError {
    const statusCode = exception.getStatus();
    const payload = exception.getResponse();

    if (typeof payload === 'string') {
      return { statusCode, code: statusToCode(statusCode), message: payload };
    }

    const code =
      isRecord(payload) && typeof payload.code === 'string'
        ? payload.code
        : statusToCode(statusCode);
    const message =
      isRecord(payload) && isMessage(payload.message)
        ? payload.message
        : exception.message;

    return { statusCode, code, message };
  }
}
