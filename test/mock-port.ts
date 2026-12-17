/**
 * Port mock whose members are properties (not methods), so asserting on them
 * does not trigger @typescript-eslint/unbound-method.
 */
export type MockPort<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? jest.Mock<R, A>
    : never;
};

/** Creates a MockPort with one jest.fn() per listed member. */
export const mockPort = <T>(keys: ReadonlyArray<keyof T>): MockPort<T> =>
  Object.fromEntries(keys.map((key) => [key, jest.fn()])) as MockPort<T>;
