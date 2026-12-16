import { HttpException, HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CheckHealthUseCase } from '@application/use-cases/check-health.use-case';
import {
  HEALTH_CHECK_PORT,
  type HealthCheckPort,
} from '@domain/ports/health-check.port';
import { HealthController } from '@infrastructure/http/health.controller';

describe('HealthController', () => {
  let controller: HealthController;
  let port: jest.Mocked<HealthCheckPort>;

  beforeEach(async () => {
    port = { checkDatabase: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: HEALTH_CHECK_PORT, useValue: port },
        {
          provide: CheckHealthUseCase,
          inject: [HEALTH_CHECK_PORT],
          useFactory: (healthCheck: HealthCheckPort) =>
            new CheckHealthUseCase(healthCheck),
        },
      ],
    }).compile();

    controller = moduleRef.get(HealthController);
  });

  it('returns the health status when the database is up', async () => {
    port.checkDatabase.mockResolvedValue(true);

    await expect(controller.check()).resolves.toMatchObject({
      status: 'up',
      database: 'up',
    });
  });

  it('throws a 503 HttpException when the database is down', async () => {
    port.checkDatabase.mockResolvedValue(false);

    const error = await controller.check().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    expect((error as HttpException).getResponse()).toEqual({
      code: 'DATABASE_UNAVAILABLE',
      message: 'Database is unavailable',
    });
  });
});
