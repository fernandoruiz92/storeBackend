import { HttpException, HttpStatus } from '@nestjs/common';
import {
  ConflictError,
  DomainError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '@domain/errors';
import { Result } from '@domain/result';

export interface DomainErrorBody {
  code: string;
  message: string;
}

export const domainErrorToHttpStatus = (error: DomainError): HttpStatus => {
  if (error instanceof ValidationError) return HttpStatus.BAD_REQUEST;
  if (error instanceof NotFoundError) return HttpStatus.NOT_FOUND;
  if (error instanceof ConflictError) return HttpStatus.CONFLICT;
  if (error instanceof ServiceUnavailableError) {
    return HttpStatus.SERVICE_UNAVAILABLE;
  }
  return HttpStatus.INTERNAL_SERVER_ERROR;
};

export const toHttpException = (error: DomainError): HttpException => {
  const body: DomainErrorBody = { code: error.code, message: error.message };
  return new HttpException(body, domainErrorToHttpStatus(error), {
    cause: error,
  });
};

export const unwrapOrThrowHttp = <T, E extends DomainError>(
  result: Result<T, E>,
): T =>
  result.match({
    ok: (value) => value,
    fail: (error) => {
      throw toHttpException(error);
    },
  });
