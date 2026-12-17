import defaultConfiguration, {
  configuration,
} from '@infrastructure/config/configuration';

describe('configuration', () => {
  it('maps environment variables to a typed config', () => {
    const config = configuration({
      NODE_ENV: 'production',
      PORT: '8080',
      DB_HOST: 'db',
      DB_PORT: '6543',
      DB_USER: 'user',
      DB_PASSWORD: 'secret',
      DB_NAME: 'store',
      DB_SSL: 'true',
      DB_SSL_REJECT_UNAUTHORIZED: 'false',
      CORS_ORIGINS: 'http://a.com, http://b.com ,',
      THROTTLE_TTL_MS: '1000',
      THROTTLE_LIMIT: '5',
      WOMPI_BASE_URL: 'https://wompi.test/v1/',
      WOMPI_PUBLIC_KEY: 'pub',
      WOMPI_PRIVATE_KEY: 'prv',
      WOMPI_INTEGRITY_SECRET: 'integrity',
      WOMPI_TIMEOUT_MS: '2500',
    });

    expect(config).toEqual({
      nodeEnv: 'production',
      port: 8080,
      database: {
        host: 'db',
        port: 6543,
        user: 'user',
        password: 'secret',
        name: 'store',
        ssl: true,
        sslRejectUnauthorized: false,
      },
      cors: { origins: ['http://a.com', 'http://b.com'] },
      throttle: { ttlMs: 1000, limit: 5 },
      wompi: {
        baseUrl: 'https://wompi.test/v1',
        publicKey: 'pub',
        privateKey: 'prv',
        integritySecret: 'integrity',
        timeoutMs: 2500,
      },
    });
  });

  it('falls back to defaults when variables are absent', () => {
    const config = configuration({});

    expect(config).toEqual({
      nodeEnv: 'development',
      port: 3000,
      database: {
        host: '',
        port: 5432,
        user: '',
        password: '',
        name: '',
        ssl: false,
        sslRejectUnauthorized: true,
      },
      cors: { origins: [] },
      throttle: { ttlMs: 60000, limit: 100 },
      wompi: {
        baseUrl: '',
        publicKey: '',
        privateKey: '',
        integritySecret: '',
        timeoutMs: 10000,
      },
    });
  });

  it('reads process.env through the default export', () => {
    process.env.DB_HOST = 'from-process';

    expect(defaultConfiguration().database.host).toBe('from-process');
  });
});
