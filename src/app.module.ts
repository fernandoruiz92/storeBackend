import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CheckHealthUseCase } from '@application/use-cases/check-health.use-case';
import { ListProductsUseCase } from '@application/use-cases/list-products.use-case';
import {
  HEALTH_CHECK_PORT,
  type HealthCheckPort,
} from '@domain/ports/health-check.port';
import {
  PRODUCT_REPOSITORY_PORT,
  type ProductRepositoryPort,
} from '@domain/ports/product-repository.port';
import { TypeOrmHealthCheckAdapter } from '@infrastructure/adapters/typeorm-health-check.adapter';
import { TypeOrmProductRepositoryAdapter } from '@infrastructure/adapters/typeorm-product-repository.adapter';
import configuration, {
  type DatabaseConfig,
} from '@infrastructure/config/configuration';
import {
  envValidationOptions,
  envValidationSchema,
} from '@infrastructure/config/env.validation';
import { HealthController } from '@infrastructure/http/health.controller';
import { ProductsController } from '@infrastructure/http/products.controller';
import { ProductOrmEntity } from '@infrastructure/persistence/product.orm-entity';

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
    TypeOrmModule.forFeature([ProductOrmEntity]),
  ],
  controllers: [HealthController, ProductsController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: HEALTH_CHECK_PORT, useClass: TypeOrmHealthCheckAdapter },
    {
      provide: CheckHealthUseCase,
      inject: [HEALTH_CHECK_PORT],
      useFactory: (healthCheck: HealthCheckPort) =>
        new CheckHealthUseCase(healthCheck),
    },
    {
      provide: PRODUCT_REPOSITORY_PORT,
      useClass: TypeOrmProductRepositoryAdapter,
    },
    {
      provide: ListProductsUseCase,
      inject: [PRODUCT_REPOSITORY_PORT],
      useFactory: (products: ProductRepositoryPort) =>
        new ListProductsUseCase(products),
    },
  ],
})
export class AppModule {}
