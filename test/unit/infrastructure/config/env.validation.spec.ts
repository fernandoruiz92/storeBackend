import {
  envValidationOptions,
  envValidationSchema,
} from '@infrastructure/config/env.validation';

const wompiEnv = {
  WOMPI_BASE_URL: 'https://api-sandbox.co.uat.wompi.dev/v1',
  WOMPI_PUBLIC_KEY: 'pub_stagtest_x',
  WOMPI_PRIVATE_KEY: 'prv_stagtest_x',
  WOMPI_INTEGRITY_SECRET: 'stagtest_integrity_x',
};

const validEnv = {
  NODE_ENV: 'development',
  PORT: '3000',
  DB_HOST: 'localhost',
  DB_PORT: '5432',
  DB_USER: 'store',
  DB_PASSWORD: 'store',
  DB_NAME: 'store',
  THROTTLE_TTL_MS: '60000',
  THROTTLE_LIMIT: '100',
  ...wompiEnv,
};

const validate = (env: Record<string, string | undefined>) =>
  envValidationSchema.validate(env, envValidationOptions);

describe('envValidationSchema', () => {
  it('accepts a complete environment and converts numbers', () => {
    const result = validate(validEnv);

    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({ PORT: 3000, DB_PORT: 5432 });
  });

  it('applies defaults to optional variables', () => {
    const result = validate({
      DB_HOST: 'localhost',
      DB_USER: 'store',
      DB_PASSWORD: 'store',
      DB_NAME: 'store',
      ...wompiEnv,
    });

    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      DB_PORT: 5432,
      DB_SSL: false,
      DB_SSL_REJECT_UNAUTHORIZED: true,
      THROTTLE_TTL_MS: 60000,
      THROTTLE_LIMIT: 100,
      WOMPI_TIMEOUT_MS: 10000,
    });
  });

  it.each([
    'DB_HOST',
    'DB_USER',
    'DB_PASSWORD',
    'DB_NAME',
    'WOMPI_BASE_URL',
    'WOMPI_PUBLIC_KEY',
    'WOMPI_PRIVATE_KEY',
    'WOMPI_INTEGRITY_SECRET',
  ])('fails naming the variable when %s is missing', (key) => {
    const { error } = validate({ ...validEnv, [key]: undefined });

    expect(error?.message).toContain(`"${key}" is required`);
  });

  it('accepts an environment without a CORS origins variable', () => {
    const { error } = validate(validEnv);

    expect(error).toBeUndefined();
  });

  it('reports every missing variable at once', () => {
    const { error } = validate({});

    expect(error?.details.map((detail) => detail.context?.key)).toEqual(
      expect.arrayContaining(['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']),
    );
  });

  it('rejects an invalid NODE_ENV', () => {
    const { error } = validate({ ...validEnv, NODE_ENV: 'staging' });

    expect(error?.message).toContain('"NODE_ENV" must be one of');
  });

  it('converts DB_SSL flags to booleans', () => {
    const result = validate({
      ...validEnv,
      DB_SSL: 'true',
      DB_SSL_REJECT_UNAUTHORIZED: 'false',
    });

    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({
      DB_SSL: true,
      DB_SSL_REJECT_UNAUTHORIZED: false,
    });
  });

  it('rejects a non boolean DB_SSL', () => {
    const { error } = validate({ ...validEnv, DB_SSL: 'maybe' });

    expect(error?.message).toContain('"DB_SSL" must be a boolean');
  });

  it('rejects a non numeric port', () => {
    const { error } = validate({ ...validEnv, PORT: 'abc' });

    expect(error?.message).toContain('"PORT" must be a number');
  });

  it('rejects a WOMPI_BASE_URL that is not a URL', () => {
    const { error } = validate({ ...validEnv, WOMPI_BASE_URL: 'not a url' });

    expect(error?.message).toContain('"WOMPI_BASE_URL" must be a valid uri');
  });

  it('rejects a non positive WOMPI_TIMEOUT_MS', () => {
    const { error } = validate({ ...validEnv, WOMPI_TIMEOUT_MS: '0' });

    expect(error?.message).toContain(
      '"WOMPI_TIMEOUT_MS" must be a positive number',
    );
  });
});
