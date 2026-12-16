import { ServiceUnavailableError } from '@domain/errors';
import type { HealthCheckPort } from '@domain/ports/health-check.port';
import { CheckHealthUseCase } from '@application/use-cases/check-health.use-case';

describe('CheckHealthUseCase', () => {
  const fixedDate = new Date('2026-12-16T10:00:00.000Z');
  let port: jest.Mocked<HealthCheckPort>;
  let useCase: CheckHealthUseCase;

  beforeEach(() => {
    port = { checkDatabase: jest.fn() };
    useCase = new CheckHealthUseCase(port, () => fixedDate);
  });

  it('returns an ok result when the database is up', async () => {
    port.checkDatabase.mockResolvedValue(true);

    const result = await useCase.execute();

    expect(result.isOk()).toBe(true);
    expect(result.isOk() && result.value).toEqual({
      status: 'up',
      database: 'up',
      checkedAt: '2026-12-16T10:00:00.000Z',
    });
  });

  it('returns a ServiceUnavailableError when the database is down', async () => {
    port.checkDatabase.mockResolvedValue(false);

    const result = await useCase.execute();

    expect(result.isFail()).toBe(true);
    if (result.isFail()) {
      expect(result.error).toBeInstanceOf(ServiceUnavailableError);
      expect(result.error.code).toBe('DATABASE_UNAVAILABLE');
    }
  });

  it('does not throw when the port throws', async () => {
    port.checkDatabase.mockRejectedValue(new Error('socket hang up'));

    const result = await useCase.execute();

    expect(result.isFail()).toBe(true);
  });

  it('uses the current date by default', async () => {
    port.checkDatabase.mockResolvedValue(true);
    const before = Date.now();

    const result = await new CheckHealthUseCase(port).execute();

    const checkedAt = result.isOk() ? Date.parse(result.value.checkedAt) : 0;
    expect(checkedAt).toBeGreaterThanOrEqual(before);
  });
});
