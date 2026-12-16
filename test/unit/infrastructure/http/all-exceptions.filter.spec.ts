import {
  ArgumentsHost,
  BadRequestException,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { ServiceUnavailableError, ValidationError } from '@domain/errors';
import { AllExceptionsFilter } from '@infrastructure/http/all-exceptions.filter';
import { toHttpException } from '@infrastructure/http/domain-error.mapper';

const createHost = (url = '/api/v1/test') => {
  const json = jest.fn<void, [Record<string, unknown>]>();
  const status = jest.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ url }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
};

describe('AllExceptionsFilter', () => {
  let filter: AllExceptionsFilter;
  let loggerError: jest.SpyInstance;

  beforeEach(() => {
    filter = new AllExceptionsFilter();
    loggerError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  const run = (exception: unknown) => {
    const { host, status, json } = createHost();
    filter.catch(exception, host);
    return { status, body: json.mock.calls[0][0] };
  };

  it('formats a thrown domain error', () => {
    const { status, body } = run(new ValidationError('Invalid amount'));

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(body).toEqual({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Invalid amount',
      timestamp: expect.any(String) as string,
      path: '/api/v1/test',
    });
    expect(new Date(body.timestamp as string).toISOString()).toBe(
      body.timestamp,
    );
  });

  it('formats an HttpException built from a domain error', () => {
    const { status, body } = run(
      toHttpException(
        new ServiceUnavailableError('Database down', 'DATABASE_UNAVAILABLE'),
      ),
    );

    expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(body).toMatchObject({
      statusCode: 503,
      code: 'DATABASE_UNAVAILABLE',
      message: 'Database down',
    });
  });

  it('keeps the validation messages of a Nest BadRequestException', () => {
    const { body } = run(
      new BadRequestException(['name should not be empty', 'age is invalid']),
    );

    expect(body).toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: ['name should not be empty', 'age is invalid'],
    });
  });

  it('formats a Nest NotFoundException', () => {
    const { body } = run(new NotFoundException());

    expect(body).toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Not Found',
    });
  });

  it('formats an HttpException with a string payload', () => {
    const { body } = run(new HttpException('I am a teapot', 418));

    expect(body).toMatchObject({
      statusCode: 418,
      code: 'I_AM_A_TEAPOT',
      message: 'I am a teapot',
    });
  });

  it('formats the throttler exception as 429', () => {
    const { body } = run(new ThrottlerException());

    expect(body).toMatchObject({
      statusCode: 429,
      code: 'TOO_MANY_REQUESTS',
    });
  });

  it('falls back to a generic code and the exception message', () => {
    const { body } = run(new HttpException({ detail: 42 }, 499));

    expect(body).toMatchObject({
      statusCode: 499,
      code: 'HTTP_ERROR',
      message: 'Http Exception',
    });
  });

  it('hides the details of an unknown error', () => {
    const { status, body } = run(
      new Error('connection string postgres://user:secret@db'),
    );

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(body).toEqual({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      timestamp: expect.any(String) as string,
      path: '/api/v1/test',
    });
    expect(JSON.stringify(body)).not.toContain('secret');
    expect(JSON.stringify(body)).not.toContain('stack');
    expect(loggerError).toHaveBeenCalled();
  });

  it('hides the details of a thrown non-error value', () => {
    const { body } = run('boom');

    expect(body).toMatchObject({
      statusCode: 500,
      message: 'Internal server error',
    });
    expect(loggerError).toHaveBeenCalledWith('Unhandled exception', 'boom');
  });
});
