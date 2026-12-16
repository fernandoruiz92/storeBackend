import { ServiceUnavailableError } from '@domain/errors';
import { Result } from '@domain/result';
import type { HealthStatus } from '@domain/models/health-status';
import type { HealthCheckPort } from '@domain/ports/health-check.port';

export class CheckHealthUseCase {
  constructor(
    private readonly healthCheck: HealthCheckPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(): Promise<Result<HealthStatus, ServiceUnavailableError>> {
    const databaseUp = await this.isDatabaseUp();

    if (!databaseUp) {
      return Result.fail(
        new ServiceUnavailableError(
          'Database is unavailable',
          'DATABASE_UNAVAILABLE',
        ),
      );
    }

    return Result.ok({
      status: 'up',
      database: 'up',
      checkedAt: this.now().toISOString(),
    });
  }

  private async isDatabaseUp(): Promise<boolean> {
    try {
      return await this.healthCheck.checkDatabase();
    } catch {
      return false;
    }
  }
}
