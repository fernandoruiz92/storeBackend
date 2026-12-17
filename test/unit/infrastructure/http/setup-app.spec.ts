import { Body, Controller, Get, INestApplication, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import request from 'supertest';
import { App } from 'supertest/types';
import { setupApp } from '@infrastructure/http/setup-app';

class CreateItemDto {
  @IsString()
  name!: string;
}

@Controller('items')
class ItemsController {
  @Get('boom')
  boom(): never {
    throw new Error('internal secret detail');
  }

  @Post()
  create(@Body() dto: CreateItemDto): CreateItemDto {
    return dto;
  }
}

describe('setupApp', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ItemsController],
    }).compile();

    app = setupApp(moduleRef.createNestApplication({ logger: false }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('applies the global prefix', async () => {
    await request(app.getHttpServer())
      .post('/items')
      .send({ name: 'x' })
      .expect(404);
    await request(app.getHttpServer())
      .post('/api/v1/items')
      .send({ name: 'x' })
      .expect(201, { name: 'x' });
  });

  it('adds helmet headers and hides X-Powered-By', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/items')
      .send({ name: 'x' });

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('sends a CSP without upgrade-insecure-requests so Swagger loads over HTTP', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs');
    const csp = response.headers['content-security-policy'];

    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toContain('upgrade-insecure-requests');
  });

  it('allows CORS requests from any origin without credentials', async () => {
    const responses = await Promise.all(
      ['http://allowed.test', 'http://other.test'].map((origin) =>
        request(app.getHttpServer())
          .get('/api/v1/items/boom')
          .set('Origin', origin),
      ),
    );

    for (const response of responses) {
      expect(response.headers['access-control-allow-origin']).toBe('*');
      expect(
        response.headers['access-control-allow-credentials'],
      ).toBeUndefined();
    }
  });

  it('answers CORS preflight requests for any origin', async () => {
    const response = await request(app.getHttpServer())
      .options('/api/v1/items')
      .set('Origin', 'http://other.test')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);

    expect(response.headers['access-control-allow-origin']).toBe('*');
    expect(
      response.headers['access-control-allow-credentials'],
    ).toBeUndefined();
  });

  it('rejects non whitelisted properties', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/items')
      .send({ name: 'x', isAdmin: true })
      .expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: ['property isAdmin should not exist'],
      path: '/api/v1/items',
    });
  });

  it('returns 500 without internal details for unhandled errors', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/items/boom')
      .expect(500);

    expect(response.body).toEqual({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      timestamp: expect.any(String) as string,
      path: '/api/v1/items/boom',
    });
    expect(JSON.stringify(response.body)).not.toContain('secret');
  });

  it('serves Swagger at /api/docs', async () => {
    await request(app.getHttpServer()).get('/api/docs').expect(200);
  });

  it('redirects the root path to Swagger', async () => {
    await request(app.getHttpServer())
      .get('/')
      .expect(302)
      .expect('Location', '/api/docs');
  });
});
