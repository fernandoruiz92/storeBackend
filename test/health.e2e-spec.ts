import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import {
  HEALTH_CHECK_PORT,
  type HealthCheckPort,
} from '../src/domain/ports/health-check.port';
import { setupApp } from '../src/infrastructure/http/setup-app';
import { CustomerOrmEntity } from '../src/infrastructure/persistence/customer.orm-entity';
import { DeliveryOrmEntity } from '../src/infrastructure/persistence/delivery.orm-entity';
import { ProductOrmEntity } from '../src/infrastructure/persistence/product.orm-entity';
import { TransactionOrmEntity } from '../src/infrastructure/persistence/transaction.orm-entity';

describe('Health (e2e)', () => {
  let app: INestApplication<App>;
  let healthCheck: jest.Mocked<HealthCheckPort>;

  beforeEach(async () => {
    healthCheck = { checkDatabase: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getDataSourceToken())
      .useValue({ isInitialized: false })
      .overrideProvider(getRepositoryToken(ProductOrmEntity))
      .useValue({})
      .overrideProvider(getRepositoryToken(CustomerOrmEntity))
      .useValue({})
      .overrideProvider(getRepositoryToken(TransactionOrmEntity))
      .useValue({})
      .overrideProvider(getRepositoryToken(DeliveryOrmEntity))
      .useValue({})
      .overrideProvider(HEALTH_CHECK_PORT)
      .useValue(healthCheck)
      .compile();

    app = setupApp(moduleRef.createNestApplication({ logger: false }));
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /api/v1/health returns 200 when the database is up', async () => {
    healthCheck.checkDatabase.mockResolvedValue(true);

    const response = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

    expect(response.body).toEqual({
      status: 'up',
      database: 'up',
      checkedAt: expect.any(String) as string,
    });
  });

  it('GET /api/v1/health returns 503 with the error format when the database is down', async () => {
    healthCheck.checkDatabase.mockResolvedValue(false);

    const response = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(503);

    expect(response.body).toEqual({
      statusCode: 503,
      code: 'DATABASE_UNAVAILABLE',
      message: 'Database is unavailable',
      timestamp: expect.any(String) as string,
      path: '/api/v1/health',
    });
  });

  it('includes helmet headers and hides X-Powered-By', async () => {
    healthCheck.checkDatabase.mockResolvedValue(true);

    const response = await request(app.getHttpServer()).get('/api/v1/health');

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('returns 429 after exceeding THROTTLE_LIMIT requests', async () => {
    healthCheck.checkDatabase.mockResolvedValue(true);
    const limit = Number(process.env.THROTTLE_LIMIT);

    for (let i = 0; i < limit; i++) {
      await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    }
    const response = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(429);

    expect(response.body).toMatchObject({
      statusCode: 429,
      code: 'TOO_MANY_REQUESTS',
    });
  });

  it('documents the health endpoint in Swagger', async () => {
    await request(app.getHttpServer()).get('/api/docs').expect(200);
    const response = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const paths = (response.body as { paths: Record<string, unknown> }).paths;
    expect(paths).toHaveProperty('/api/v1/health');
  });
});
