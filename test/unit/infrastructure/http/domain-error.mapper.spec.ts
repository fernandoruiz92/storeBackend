import { HttpException, HttpStatus } from '@nestjs/common';
import {
  ConflictError,
  DomainError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '@domain/errors';
import { Result } from '@domain/result';
import {
  domainErrorToHttpStatus,
  toHttpException,
  unwrapOrThrowHttp,
} from '@infrastructure/http/domain-error.mapper';

class UnmappedError extends DomainError {
  constructor() {
    super('unmapped', 'UNMAPPED');
  }
}

describe('domain-error.mapper', () => {
  describe('domainErrorToHttpStatus', () => {
    it.each<[DomainError, HttpStatus]>([
      [new ValidationError('bad'), HttpStatus.BAD_REQUEST],
      [new NotFoundError('missing'), HttpStatus.NOT_FOUND],
      [new ConflictError('taken'), HttpStatus.CONFLICT],
      [new ServiceUnavailableError('down'), HttpStatus.SERVICE_UNAVAILABLE],
      [new UnmappedError(), HttpStatus.INTERNAL_SERVER_ERROR],
    ])('maps %p to %i', (error, status) => {
      expect(domainErrorToHttpStatus(error)).toBe(status);
    });
  });

  describe('toHttpException', () => {
    it('builds an HttpException with code and message', () => {
      const error = new NotFoundError('Product not found', 'PRODUCT_NOT_FOUND');

      const exception = toHttpException(error);

      expect(exception).toBeInstanceOf(HttpException);
      expect(exception.getStatus()).toBe(HttpStatus.NOT_FOUND);
      expect(exception.getResponse()).toEqual({
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product not found',
      });
      expect(exception.cause).toBe(error);
    });
  });

  describe('unwrapOrThrowHttp', () => {
    it('returns the value of an ok result', () => {
      expect(unwrapOrThrowHttp(Result.ok({ id: 1 }))).toEqual({ id: 1 });
    });

    it('throws the mapped HttpException for a failed result', () => {
      const result = Result.fail(new ConflictError('taken'));

      expect(() => unwrapOrThrowHttp(result)).toThrow(HttpException);
      try {
        unwrapOrThrowHttp(result);
      } catch (exception) {
        expect((exception as HttpException).getStatus()).toBe(
          HttpStatus.CONFLICT,
        );
      }
    });
  });
});
