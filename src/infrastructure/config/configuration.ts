export interface DatabaseConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  name: string;
  ssl: boolean;
  sslRejectUnauthorized: boolean;
}

export interface AppConfig {
  nodeEnv: string;
  port: number;
  database: DatabaseConfig;
  cors: { origins: string[] };
  throttle: { ttlMs: number; limit: number };
}

const parseList = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

export const configuration = (
  env: NodeJS.ProcessEnv = process.env,
): AppConfig => ({
  nodeEnv: env.NODE_ENV ?? 'development',
  port: Number(env.PORT ?? 3000),
  database: {
    host: env.DB_HOST ?? '',
    port: Number(env.DB_PORT ?? 5432),
    user: env.DB_USER ?? '',
    password: env.DB_PASSWORD ?? '',
    name: env.DB_NAME ?? '',
    ssl: env.DB_SSL === 'true',
    sslRejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED !== 'false',
  },
  cors: { origins: parseList(env.CORS_ORIGINS) },
  throttle: {
    ttlMs: Number(env.THROTTLE_TTL_MS ?? 60000),
    limit: Number(env.THROTTLE_LIMIT ?? 100),
  },
});

export default () => configuration();
