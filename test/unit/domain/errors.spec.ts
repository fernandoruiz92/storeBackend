import {
  ConflictError,
  DomainError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '@domain/errors';

describe('Domain errors', () => {
  it.each([
    [ValidationError, 'VALIDATION_ERROR'],
    [NotFoundError, 'NOT_FOUND'],
    [ConflictError, 'CONFLICT'],
    [ServiceUnavailableError, 'SERVICE_UNAVAILABLE'],
  ])('%p uses %s as default code', (ErrorClass, defaultCode) => {
    const error = new ErrorClass('something happened');

    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe(defaultCode);
    expect(error.message).toBe('something happened');
    expect(error.name).toBe(ErrorClass.name);
  });

  it('accepts a specific code', () => {
    const error = new NotFoundError('Product not found', 'PRODUCT_NOT_FOUND');

    expect(error.code).toBe('PRODUCT_NOT_FOUND');
  });
});
