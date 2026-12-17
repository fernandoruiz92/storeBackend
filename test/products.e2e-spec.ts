import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import type { Product } from '../src/domain/models/product';
import {
  PRODUCT_REPOSITORY_PORT,
  type ProductRepositoryPort,
} from '../src/domain/ports/product-repository.port';
import { setupApp } from '../src/infrastructure/http/setup-app';
import { CustomerOrmEntity } from '../src/infrastructure/persistence/customer.orm-entity';
import { DeliveryOrmEntity } from '../src/infrastructure/persistence/delivery.orm-entity';
import { ProductOrmEntity } from '../src/infrastructure/persistence/product.orm-entity';
import { TransactionOrmEntity } from '../src/infrastructure/persistence/transaction.orm-entity';

const product: Product = {
  id: '6f1c2a4e-3b7d-4c1a-9f2e-8d5b6a7c9e01',
  sku: 'CAM-001',
  name: 'Camisa algodón',
  description: 'Camisa 100% algodón',
  price: 89900,
  stock: 12,
  imageUrl: 'https://example.com/images/cam-001.png',
};

describe('Products (e2e)', () => {
  let app: INestApplication<App>;
  let findPage: jest.MockedFunction<ProductRepositoryPort['findPage']>;

  beforeEach(async () => {
    findPage = jest.fn();
    const repository: ProductRepositoryPort = { findPage, findById: jest.fn() };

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
      .overrideProvider(PRODUCT_REPOSITORY_PORT)
      .useValue(repository)
      .compile();

    app = setupApp(moduleRef.createNestApplication({ logger: false }));
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /api/v1/products uses page 1 and limit 5 by default', async () => {
    findPage.mockResolvedValue({ items: [product], totalItems: 12 });

    const response = await request(app.getHttpServer())
      .get('/api/v1/products')
      .expect(200);

    expect(response.body).toEqual({
      items: [product],
      meta: { page: 1, limit: 5, totalItems: 12, totalPages: 3 },
    });
    expect(typeof (response.body as { items: Product[] }).items[0].price).toBe(
      'number',
    );
    expect(findPage).toHaveBeenCalledWith({}, { page: 1, limit: 5 });
  });

  it('accepts a custom page and limit', async () => {
    findPage.mockResolvedValue({ items: [], totalItems: 12 });

    const response = await request(app.getHttpServer())
      .get('/api/v1/products?page=2&limit=10')
      .expect(200);

    expect(response.body).toEqual({
      items: [],
      meta: { page: 2, limit: 10, totalItems: 12, totalPages: 2 },
    });
    expect(findPage).toHaveBeenCalledWith({}, { page: 2, limit: 10 });
  });

  it('returns an empty page with totalPages 0 when nothing matches', async () => {
    findPage.mockResolvedValue({ items: [], totalItems: 0 });

    const response = await request(app.getHttpServer())
      .get('/api/v1/products?page=3')
      .expect(200);

    expect(response.body).toEqual({
      items: [],
      meta: { page: 3, limit: 5, totalItems: 0, totalPages: 0 },
    });
  });

  it('passes the trimmed filter to the repository', async () => {
    findPage.mockResolvedValue({ items: [], totalItems: 0 });

    await request(app.getHttpServer())
      .get('/api/v1/products')
      .query({ filter: ' CAMISA ' })
      .expect(200);

    expect(findPage).toHaveBeenCalledWith(
      { filter: 'CAMISA' },
      { page: 1, limit: 5 },
    );
  });

  it('ignores a blank filter', async () => {
    findPage.mockResolvedValue({ items: [], totalItems: 0 });

    await request(app.getHttpServer())
      .get('/api/v1/products')
      .query({ filter: '   ' })
      .expect(200);

    expect(findPage).toHaveBeenCalledWith({}, { page: 1, limit: 5 });
  });

  it('returns 400 for the removed per-field filters', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/products?name=camisa')
      .expect(400);
  });

  it.each(['page=0', 'page=abc', 'limit=0', 'limit=51'])(
    'returns 400 with the error format for ?%s',
    async (query) => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/products?${query}`)
        .expect(400);

      expect(response.body).toEqual({
        statusCode: 400,
        code: 'BAD_REQUEST',
        message: expect.any(Array) as string[],
        timestamp: expect.any(String) as string,
        path: `/api/v1/products?${query}`,
      });
      expect(findPage).not.toHaveBeenCalled();
    },
  );

  it('returns 400 for an undeclared parameter', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/products?foo=1')
      .expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
      message: ['property foo should not exist'],
    });
  });

  it('returns 503 with the error format when the repository fails', async () => {
    findPage.mockRejectedValue(new Error('ECONNREFUSED'));

    const response = await request(app.getHttpServer())
      .get('/api/v1/products')
      .expect(503);

    expect(response.body).toEqual({
      statusCode: 503,
      code: 'DATABASE_UNAVAILABLE',
      message: 'Database is unavailable',
      timestamp: expect.any(String) as string,
      path: '/api/v1/products',
    });
  });

  it('documents the endpoint with its query params in Swagger', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const document = response.body as {
      paths: Record<string, { get: { parameters: { name: string }[] } }>;
      components: { schemas: Record<string, unknown> };
    };
    const parameters = document.paths['/api/v1/products'].get.parameters.map(
      (parameter) => parameter.name,
    );
    expect(parameters).toEqual(
      expect.arrayContaining(['page', 'limit', 'filter']),
    );
    expect(parameters).not.toContain('sku');
    expect(document.components.schemas).toHaveProperty('ProductPageResponse');
  });
});
