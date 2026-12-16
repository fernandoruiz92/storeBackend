import { ApiProperty } from '@nestjs/swagger';
import type {
  ComponentStatus,
  HealthStatus,
} from '@domain/models/health-status';

export class HealthStatusResponse implements HealthStatus {
  @ApiProperty({ enum: ['up', 'down'], example: 'up' })
  status!: ComponentStatus;

  @ApiProperty({ enum: ['up', 'down'], example: 'up' })
  database!: ComponentStatus;

  @ApiProperty({ example: '2026-12-16T10:00:00.000Z' })
  checkedAt!: string;
}
