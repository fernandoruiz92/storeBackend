import { DomainError } from './errors';

export type Result<T, E extends DomainError = DomainError> =
  Ok<T, E> | Fail<T, E>;

export interface MatchHandlers<T, E, R> {
  ok: (value: T) => R;
  fail: (error: E) => R;
}

abstract class BaseResult<T, E extends DomainError> {
  abstract readonly kind: 'ok' | 'fail';

  isOk(): this is Ok<T, E> {
    return this.kind === 'ok';
  }

  isFail(): this is Fail<T, E> {
    return this.kind === 'fail';
  }

  map<U>(fn: (value: T) => U): Result<U, E> {
    const self = this.self();
    return self.kind === 'ok'
      ? new Ok<U, E>(fn(self.value))
      : new Fail<U, E>(self.error);
  }

  mapError<F extends DomainError>(fn: (error: E) => F): Result<T, F> {
    const self = this.self();
    return self.kind === 'ok'
      ? new Ok<T, F>(self.value)
      : new Fail<T, F>(fn(self.error));
  }

  flatMap<U, F extends DomainError>(
    fn: (value: T) => Result<U, F>,
  ): Result<U, E | F> {
    const self = this.self();
    return self.kind === 'ok' ? fn(self.value) : new Fail<U, E | F>(self.error);
  }

  async mapAsync<U>(fn: (value: T) => Promise<U>): Promise<Result<U, E>> {
    const self = this.self();
    return self.kind === 'ok'
      ? new Ok<U, E>(await fn(self.value))
      : new Fail<U, E>(self.error);
  }

  async flatMapAsync<U, F extends DomainError>(
    fn: (value: T) => Promise<Result<U, F>>,
  ): Promise<Result<U, E | F>> {
    const self = this.self();
    return self.kind === 'ok' ? fn(self.value) : new Fail<U, E | F>(self.error);
  }

  match<R>(handlers: MatchHandlers<T, E, R>): R {
    const self = this.self();
    return self.kind === 'ok'
      ? handlers.ok(self.value)
      : handlers.fail(self.error);
  }

  private self(): Result<T, E> {
    return this as unknown as Result<T, E>;
  }
}

export class Ok<T, E extends DomainError = never> extends BaseResult<T, E> {
  readonly kind = 'ok' as const;

  constructor(readonly value: T) {
    super();
  }
}

export class Fail<T, E extends DomainError> extends BaseResult<T, E> {
  readonly kind = 'fail' as const;

  constructor(readonly error: E) {
    super();
  }
}

export const Result = {
  ok<T, E extends DomainError = never>(value: T): Result<T, E> {
    return new Ok<T, E>(value);
  },
  fail<T = never, E extends DomainError = DomainError>(error: E): Result<T, E> {
    return new Fail<T, E>(error);
  },
};
