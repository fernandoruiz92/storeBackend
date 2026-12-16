import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CheckHealthUseCase } from '@application/use-cases/check-health.use-case';
import {
  HEALTH_CHECK_PORT,
  type HealthCheckPort,
} from '@domain/ports/health-check.port';
import { TypeOrmHealthCheckAdapter } from '@infrastructure/adapters/typeorm-health-check.adapter';
import configuration, {
  type DatabaseConfig,
} from '@infrastructure/config/configuration';
import {
  envValidationOptions,
  envValidationSchema,
} from '@infrastructure/config/env.validation';
import { HealthController } from '@infrastructure/http/health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema: envValidationSchema,
      validationOptions: envValidationOptions,
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: config.getOrThrow<number>('throttle.ttlMs'),
          limit: config.getOrThrow<number>('throttle.limit'),
        },
      ],
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const database = config.getOrThrow<DatabaseConfig>('database');
        return {
          type: 'postgres' as const,
          host: database.host,
          port: database.port,
          username: database.user,
          password: database.password,
          database: database.name,
          ssl: database.ssl
            ? { rejectUnauthorized: database.sslRejectUnauthorized }
            : false,
          autoLoadEntities: true,
          synchronize: false,
          retryAttempts: 10,
          retryDelay: 3000,
          connectTimeoutMS: 5000,
        };
      },
    }),
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: HEALTH_CHECK_PORT, useClass: TypeOrmHealthCheckAdapter },
    {
      provide: CheckHealthUseCase,
      inject: [HEALTH_CHECK_PORT],
      useFactory: (healthCheck: HealthCheckPort) =>
        new CheckHealthUseCase(healthCheck),
    },
  ],
})
export class AppModule {}
