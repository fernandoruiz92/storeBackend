import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  type QueryDeepPartialEntity,
} from 'typeorm';
import type { CustomerData } from '@domain/models/customer';
import type { DeliveryStatus } from '@domain/models/delivery';
import {
  OUT_OF_STOCK_MESSAGE,
  type Transaction,
} from '@domain/models/transaction';
import type {
  CreatePendingTransactionInput,
  CreatePendingTransactionResult,
  FinalizeTransactionInput,
  TransactionRepositoryPort,
} from '@domain/ports/transaction-repository.port';
import { DeliveryOrmEntity } from '@infrastructure/persistence/delivery.orm-entity';
import { ProductOrmEntity } from '@infrastructure/persistence/product.orm-entity';
import { TransactionOrmEntity } from '@infrastructure/persistence/transaction.orm-entity';

const NOW = () => 'NOW()';

export const UPSERT_CUSTOMER_SQL = `
  INSERT INTO customers (id, full_name, email, phone_number, legal_id_type, legal_id)
  VALUES ($1, $2, $3, $4, $5, $6)
  ON CONFLICT (email) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    phone_number = EXCLUDED.phone_number,
    legal_id_type = COALESCE(EXCLUDED.legal_id_type, customers.legal_id_type),
    legal_id = COALESCE(EXCLUDED.legal_id, customers.legal_id)
  RETURNING id`;

export class TransactionNotFoundException extends Error {
  constructor(id: string) {
    super(`Transaction ${id} not found`);
    this.name = 'TransactionNotFoundException';
  }
}

export const toTransaction = (
  entity: TransactionOrmEntity,
  delivery: DeliveryOrmEntity,
): Transaction => ({
  id: entity.id,
  reference: entity.reference,
  customerId: entity.customerId,
  productId: entity.productId,
  quantity: entity.quantity,
  amounts: {
    productAmount: entity.productAmount,
    baseFee: entity.baseFee,
    deliveryFee: entity.deliveryFee,
    totalAmount: entity.totalAmount,
  },
  currency: entity.currency,
  status: entity.status,
  statusMessage: entity.statusMessage,
  gatewayTransactionId: entity.gatewayTransactionId,
  cardBrand: entity.cardBrand,
  cardLastFour: entity.cardLastFour,
  installments: entity.installments,
  createdAt: entity.createdAt,
  finalizedAt: entity.finalizedAt,
  delivery: {
    id: delivery.id,
    status: delivery.status,
    recipientName: delivery.recipientName,
    phoneNumber: delivery.phoneNumber,
    addressLine1: delivery.addressLine1,
    city: delivery.city,
    region: delivery.region,
    country: delivery.country,
    ...(delivery.postalCode ? { postalCode: delivery.postalCode } : {}),
  },
});

@Injectable()
export class TypeOrmTransactionRepositoryAdapter implements TransactionRepositoryPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  createPending(
    input: CreatePendingTransactionInput,
  ): Promise<CreatePendingTransactionResult> {
    return this.dataSource.transaction(async (manager) => {
      const customerId = await this.upsertCustomer(manager, input.customer);
      const { id } = input;

      const created = await this.insertIfNew(manager, {
        id,
        reference: input.reference,
        customerId,
        productId: input.productId,
        quantity: input.quantity,
        productAmount: input.amounts.productAmount,
        baseFee: input.amounts.baseFee,
        deliveryFee: input.amounts.deliveryFee,
        totalAmount: input.amounts.totalAmount,
        currency: 'COP',
        status: 'PENDING',
        statusMessage: null,
        gatewayTransactionId: null,
        paymentMethodType: 'CARD',
        cardBrand: input.cardBrand,
        cardLastFour: input.cardLastFour,
        installments: input.installments,
        createdAt: NOW,
        updatedAt: NOW,
        finalizedAt: null,
      });
      if (!created) {
        return { transaction: await this.load(manager, id), created };
      }

      await manager.insert(DeliveryOrmEntity, {
        id: randomUUID(),
        transactionId: id,
        customerId,
        recipientName: input.delivery.recipientName,
        phoneNumber: input.delivery.phoneNumber,
        addressLine1: input.delivery.addressLine1,
        city: input.delivery.city,
        region: input.delivery.region,
        country: input.delivery.country,
        postalCode: input.delivery.postalCode ?? null,
        status: 'PENDING',
        createdAt: NOW,
        updatedAt: NOW,
      });

      return { transaction: await this.load(manager, id), created };
    });
  }

  async attachGatewayTransaction(
    id: string,
    gatewayTransactionId: string,
  ): Promise<void> {
    await this.dataSource.manager.update(
      TransactionOrmEntity,
      { id },
      { gatewayTransactionId, updatedAt: NOW },
    );
  }

  finalize(id: string, result: FinalizeTransactionInput): Promise<Transaction> {
    return this.dataSource.transaction(async (manager) => {
      // SELECT ... FOR UPDATE: concurrent finalizations wait here.
      const transaction = await manager.findOne(TransactionOrmEntity, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!transaction) throw new TransactionNotFoundException(id);
      if (transaction.status !== 'PENDING') return this.load(manager, id);

      let statusMessage = result.statusMessage;
      let deliveryStatus: DeliveryStatus = 'CANCELLED';

      if (result.status === 'APPROVED') {
        const discounted = await this.discountStock(
          manager,
          transaction.productId,
          transaction.quantity,
        );
        if (discounted) {
          deliveryStatus = 'ASSIGNED';
        } else {
          statusMessage = OUT_OF_STOCK_MESSAGE;
        }
      }

      await manager.update(
        TransactionOrmEntity,
        { id },
        {
          status: result.status,
          statusMessage,
          ...(result.gatewayTransactionId
            ? { gatewayTransactionId: result.gatewayTransactionId }
            : {}),
          finalizedAt: NOW,
          updatedAt: NOW,
        },
      );
      await manager.update(
        DeliveryOrmEntity,
        { transactionId: id },
        { status: deliveryStatus, updatedAt: NOW },
      );

      return this.load(manager, id);
    });
  }

  async findById(id: string): Promise<Transaction | null> {
    const manager = this.dataSource.manager;
    const transaction = await manager.findOneBy(TransactionOrmEntity, { id });
    if (!transaction) return null;
    const delivery = await manager.findOneByOrFail(DeliveryOrmEntity, {
      transactionId: id,
    });
    return toTransaction(transaction, delivery);
  }

  private async upsertCustomer(
    manager: EntityManager,
    customer: CustomerData,
  ): Promise<string> {
    const rows: Array<{ id: string }> = await manager.query(
      UPSERT_CUSTOMER_SQL,
      [
        randomUUID(),
        customer.fullName,
        customer.email,
        customer.phoneNumber,
        customer.legalIdType,
        customer.legalId,
      ],
    );
    return rows[0].id;
  }

  /**
   * Returns false when the id already existed. A concurrent insert of the same id waits here
   * until the first one commits.
   */
  private async insertIfNew(
    manager: EntityManager,
    values: QueryDeepPartialEntity<TransactionOrmEntity>,
  ): Promise<boolean> {
    const result = await manager
      .createQueryBuilder()
      .insert()
      .into(TransactionOrmEntity)
      .values(values)
      // Nothing to overwrite: ON CONFLICT (id) DO NOTHING.
      .orUpdate([], ['id'])
      .returning('id')
      .execute();
    return (result.raw as unknown[]).length === 1;
  }

  /** Atomic: only discounts when there is enough stock. */
  private async discountStock(
    manager: EntityManager,
    productId: string,
    quantity: number,
  ): Promise<boolean> {
    const result = await manager
      .createQueryBuilder()
      .update(ProductOrmEntity)
      .set({ stock: () => 'stock - :quantity' })
      .where('id = :productId AND stock >= :quantity')
      .setParameters({ productId, quantity })
      .execute();
    return result.affected === 1;
  }

  private async load(manager: EntityManager, id: string): Promise<Transaction> {
    const transaction = await manager.findOneByOrFail(TransactionOrmEntity, {
      id,
    });
    const delivery = await manager.findOneByOrFail(DeliveryOrmEntity, {
      transactionId: id,
    });
    return toTransaction(transaction, delivery);
  }
}
