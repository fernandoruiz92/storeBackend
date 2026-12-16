import { ConflictError, NotFoundError, ValidationError } from '@domain/errors';
import { Fail, Ok, Result } from '@domain/result';

describe('Result', () => {
  describe('ok', () => {
    it('wraps a value', () => {
      const result = Result.ok(5);

      expect(result).toBeInstanceOf(Ok);
      expect(result.isOk()).toBe(true);
      expect(result.isFail()).toBe(false);
      if (result.isOk()) {
        expect(result.value).toBe(5);
      }
    });
  });

  describe('fail', () => {
    it('wraps an error', () => {
      const error = new NotFoundError('missing');
      const result = Result.fail(error);

      expect(result).toBeInstanceOf(Fail);
      expect(result.isOk()).toBe(false);
      expect(result.isFail()).toBe(true);
      if (result.isFail()) {
        expect(result.error).toBe(error);
      }
    });
  });

  describe('map', () => {
    it('transforms the value of an ok result', () => {
      const result = Result.ok(2).map((value) => value * 10);

      expect(result).toEqual(Result.ok(20));
    });

    it('does not call the function on a failed result', () => {
      const fn = jest.fn();
      const error = new ValidationError('invalid');

      const result = Result.fail<number>(error).map(fn);

      expect(fn).not.toHaveBeenCalled();
      expect(result).toEqual(Result.fail(error));
    });
  });

  describe('mapError', () => {
    it('transforms the error of a failed result', () => {
      const result = Result.fail(new NotFoundError('missing')).mapError(
        (error) => new ConflictError(`wrapped: ${error.message}`),
      );

      expect(result.isFail() && result.error).toEqual(
        new ConflictError('wrapped: missing'),
      );
    });

    it('does not call the function on an ok result', () => {
      const fn = jest.fn();

      const result = Result.ok('value').mapError(fn);

      expect(fn).not.toHaveBeenCalled();
      expect(result).toEqual(Result.ok('value'));
    });
  });

  describe('flatMap (sync)', () => {
    const half = (value: number): Result<number, ValidationError> =>
      value % 2 === 0
        ? Result.ok(value / 2)
        : Result.fail(new ValidationError('odd number'));

    it('chains an ok result into another ok result', () => {
      expect(Result.ok(8).flatMap(half).flatMap(half)).toEqual(Result.ok(2));
    });

    it('stops at the first failure', () => {
      const result = Result.ok(6).flatMap(half).flatMap(half);

      expect(result.isFail() && result.error.message).toBe('odd number');
    });

    it('does not call the function on a failed result', () => {
      const fn = jest.fn();
      const error = new NotFoundError('missing');

      const result = Result.fail<number>(error).flatMap(fn);

      expect(fn).not.toHaveBeenCalled();
      expect(result).toEqual(Result.fail(error));
    });
  });

  describe('flatMapAsync', () => {
    const findUser = (id: number): Promise<Result<string, NotFoundError>> =>
      Promise.resolve(
        id === 1
          ? Result.ok('alice')
          : Result.fail(new NotFoundError('user not found')),
      );

    it('chains an async result', async () => {
      await expect(Result.ok(1).flatMapAsync(findUser)).resolves.toEqual(
        Result.ok('alice'),
      );
    });

    it('propagates an async failure', async () => {
      const result = await Result.ok(2).flatMapAsync(findUser);

      expect(result.isFail() && result.error.message).toBe('user not found');
    });

    it('does not call the function on a failed result', async () => {
      const fn = jest.fn();
      const error = new ValidationError('invalid');

      const result = await Result.fail<number>(error).flatMapAsync(fn);

      expect(fn).not.toHaveBeenCalled();
      expect(result).toEqual(Result.fail(error));
    });
  });

  describe('mapAsync', () => {
    it('transforms the value with an async function', async () => {
      await expect(
        Result.ok(3).mapAsync((value) => Promise.resolve(value + 1)),
      ).resolves.toEqual(Result.ok(4));
    });

    it('does not call the function on a failed result', async () => {
      const fn = jest.fn();
      const error = new ValidationError('invalid');

      const result = await Result.fail<number>(error).mapAsync(fn);

      expect(fn).not.toHaveBeenCalled();
      expect(result).toEqual(Result.fail(error));
    });
  });

  describe('match', () => {
    const describeResult = (result: Result<number>) =>
      result.match({
        ok: (value) => `ok:${value}`,
        fail: (error) => `fail:${error.code}`,
      });

    it('calls the ok handler for an ok result', () => {
      expect(describeResult(Result.ok(7))).toBe('ok:7');
    });

    it('calls the fail handler for a failed result', () => {
      expect(describeResult(Result.fail(new ConflictError('taken')))).toBe(
        'fail:CONFLICT',
      );
    });
  });
});
