import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CheckHealthUseCase } from '@application/use-cases/check-health.use-case';
import { CreateTransactionUseCase } from '@application/use-cases/create-transaction.use-case';
import { GetTransactionUseCase } from '@application/use-cases/get-transaction.use-case';
import { ListProductsUseCase } from '@application/use-cases/list-products.use-case';
import {
  HEALTH_CHECK_PORT,
  type HealthCheckPort,
} from '@domain/ports/health-check.port';
import {
  PAYMENT_GATEWAY_PORT,
  type PaymentGatewayPort,
} from '@domain/ports/payment-gateway.port';
import {
  PRODUCT_REPOSITORY_PORT,
  type ProductRepositoryPort,
} from '@domain/ports/product-repository.port';
import {
  TRANSACTION_REPOSITORY_PORT,
  type TransactionRepositoryPort,
} from '@domain/ports/transaction-repository.port';
import { generateRandomReference } from '@infrastructure/adapters/random-reference.generator';
import { TypeOrmHealthCheckAdapter } from '@infrastructure/adapters/typeorm-health-check.adapter';
import { TypeOrmProductRepositoryAdapter } from '@infrastructure/adapters/typeorm-product-repository.adapter';
import { TypeOrmTransactionRepositoryAdapter } from '@infrastructure/adapters/typeorm-transaction-repository.adapter';
import { WompiPaymentGatewayAdapter } from '@infrastructure/adapters/wompi-payment-gateway.adapter';
import configuration, {
  type DatabaseConfig,
} from '@infrastructure/config/configuration';
import {
  envValidationOptions,
  envValidationSchema,
} from '@infrastructure/config/env.validation';
import { HealthController } from '@infrastructure/http/health.controller';
import { ProductsController } from '@infrastructure/http/products.controller';
import { TransactionsController } from '@infrastructure/http/transactions.controller';
import { CustomerOrmEntity } from '@infrastructure/persistence/customer.orm-entity';
import { DeliveryOrmEntity } from '@infrastructure/persistence/delivery.orm-entity';
import { ProductOrmEntity } from '@infrastructure/persistence/product.orm-entity';
import { TransactionOrmEntity } from '@infrastructure/persistence/transaction.orm-entity';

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
    TypeOrmModule.forFeature([
      ProductOrmEntity,
      CustomerOrmEntity,
      TransactionOrmEntity,
      DeliveryOrmEntity,
    ]),
  ],
  controllers: [HealthController, ProductsController, TransactionsController],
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
    {
      provide: TRANSACTION_REPOSITORY_PORT,
      useClass: TypeOrmTransactionRepositoryAdapter,
    },
    { provide: PAYMENT_GATEWAY_PORT, useClass: WompiPaymentGatewayAdapter },
    {
      provide: CreateTransactionUseCase,
      inject: [
        PRODUCT_REPOSITORY_PORT,
        TRANSACTION_REPOSITORY_PORT,
        PAYMENT_GATEWAY_PORT,
      ],
      useFactory: (
        products: ProductRepositoryPort,
        transactions: TransactionRepositoryPort,
        gateway: PaymentGatewayPort,
      ) =>
        new CreateTransactionUseCase(products, transactions, gateway, () =>
          generateRandomReference(),
        ),
    },
    {
      provide: GetTransactionUseCase,
      inject: [TRANSACTION_REPOSITORY_PORT, PAYMENT_GATEWAY_PORT],
      useFactory: (
        transactions: TransactionRepositoryPort,
        gateway: PaymentGatewayPort,
      ) => new GetTransactionUseCase(transactions, gateway),
    },
  ],
})
export class AppModule {}
