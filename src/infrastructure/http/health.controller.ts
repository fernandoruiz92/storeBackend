import { Controller, Get } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { unwrapOrThrowHttp } from './domain-error.mapper';
import { ErrorResponse } from './error-response';
import { CheckHealthUseCase } from '@application/use-cases/check-health.use-case';
import type { HealthStatus } from '@domain/models/health-status';
import { HealthStatusResponse } from './health-status.response';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly checkHealth: CheckHealthUseCase) {}

  @Get()
  @ApiOperation({ summary: 'Check the API and database status' })
  @ApiOkResponse({ type: HealthStatusResponse })
  @ApiServiceUnavailableResponse({ type: ErrorResponse })
  async check(): Promise<HealthStatus> {
    return unwrapOrThrowHttp(await this.checkHealth.execute());
  }
}
