import { DataSource, type EntityManager } from 'typeorm';
import type { CreatePendingTransactionInput } from '@domain/ports/transaction-repository.port';
import {
  TransactionNotFoundException,
  TypeOrmTransactionRepositoryAdapter,
  UPSERT_CUSTOMER_SQL,
} from '@infrastructure/adapters/typeorm-transaction-repository.adapter';
import { DeliveryOrmEntity } from '@infrastructure/persistence/delivery.orm-entity';
import { ProductOrmEntity } from '@infrastructure/persistence/product.orm-entity';
import { TransactionOrmEntity } from '@infrastructure/persistence/transaction.orm-entity';

const anyFunction = expect.any(Function) as unknown;
const TX_ID = '0b7e0000-0000-4000-8000-000000000001';
const PRODUCT_ID = '6f1c0000-0000-4000-8000-000000000001';
const CUSTOMER_ID = 'c0000000-0000-4000-8000-000000000001';

const transactionEntity = (
  overrides: Partial<TransactionOrmEntity> = {},
): TransactionOrmEntity =>
  Object.assign(new TransactionOrmEntity(), {
    id: TX_ID,
    reference: 'TX-20261216-AB12CD34',
    customerId: CUSTOMER_ID,
    productId: PRODUCT_ID,
    quantity: 2,
    productAmount: 89900,
    baseFee: 3000,
    deliveryFee: 12000,
    totalAmount: 104900,
    currency: 'COP',
    status: 'PENDING',
    statusMessage: null,
    gatewayTransactionId: null,
    paymentMethodType: 'CARD',
    cardBrand: 'VISA',
    cardLastFour: '4242',
    installments: 1,
    createdAt: new Date('2026-12-16T15:00:00.000Z'),
    updatedAt: new Date('2026-12-16T15:00:00.000Z'),
    finalizedAt: null,
    ...overrides,
  });

const deliveryEntity = (
  overrides: Partial<DeliveryOrmEntity> = {},
): DeliveryOrmEntity =>
  Object.assign(new DeliveryOrmEntity(), {
    id: 'd0000000-0000-4000-8000-000000000001',
    transactionId: TX_ID,
    customerId: CUSTOMER_ID,
    recipientName: 'Ana Pérez',
    phoneNumber: '3001234567',
    addressLine1: 'Calle 10 # 20-30',
    city: 'Bogotá',
    region: 'Cundinamarca',
    country: 'CO',
    postalCode: '110111',
    status: 'PENDING',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });

const createInput = (): CreatePendingTransactionInput => ({
  id: TX_ID,
  reference: 'TX-20261216-AB12CD34',
  productId: PRODUCT_ID,
  quantity: 2,
  amounts: {
    productAmount: 89900,
    baseFee: 3000,
    deliveryFee: 12000,
    totalAmount: 104900,
  },
  customer: {
    fullName: 'Ana Pérez',
    email: 'ana@example.com',
    phoneNumber: '3001234567',
    legalIdType: 'CC',
    legalId: '1020304050',
  },
  delivery: {
    recipientName: 'Ana Pérez',
    phoneNumber: '3001234567',
    addressLine1: 'Calle 10 # 20-30',
    city: 'Bogotá',
    region: 'Cundinamarca',
    country: 'CO',
  },
  cardBrand: 'VISA',
  cardLastFour: '4242',
  installments: 1,
});

const setup = () => {
  const updateBuilder = {
    update: jest.fn(),
    set: jest.fn<unknown, [Record<string, () => string>]>(),
    where: jest.fn(),
    setParameters: jest.fn(),
    execute: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  updateBuilder.update.mockReturnValue(updateBuilder);
  updateBuilder.set.mockReturnValue(updateBuilder);
  updateBuilder.where.mockReturnValue(updateBuilder);
  updateBuilder.setParameters.mockReturnValue(updateBuilder);

  const insertBuilder = {
    into: jest.fn().mockReturnThis(),
    values: jest.fn().mockReturnThis(),
    orUpdate: jest.fn().mockReturnThis(),
    returning: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ raw: [{ id: TX_ID }] }),
  };
  const queryBuilder = { ...updateBuilder, insert: () => insertBuilder };

  const manager = {
    query: jest.fn().mockResolvedValue([{ id: CUSTOMER_ID }]),
    insert: jest.fn().mockResolvedValue(undefined),
    update: jest
      .fn<Promise<void>, [unknown, unknown, Record<string, unknown>]>()
      .mockResolvedValue(undefined),
    findOne: jest.fn(),
    findOneBy: jest.fn(),
    findOneByOrFail: jest.fn((entity: unknown) =>
      Promise.resolve(
        entity === TransactionOrmEntity
          ? transactionEntity()
          : deliveryEntity(),
      ),
    ),
    createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
  };
  const dataSource = {
    manager,
    transaction: jest.fn((work: (m: EntityManager) => Promise<unknown>) =>
      work(manager as unknown as EntityManager),
    ),
  };
  const adapter = new TypeOrmTransactionRepositoryAdapter(
    dataSource as unknown as DataSource,
  );
  return { adapter, manager, dataSource, updateBuilder, insertBuilder };
};

describe('TypeOrmTransactionRepositoryAdapter', () => {
  describe('createPending', () => {
    it('upserts the customer and inserts the transaction and delivery in one DB transaction', async () => {
      const { adapter, manager, dataSource, insertBuilder } = setup();

      const { transaction, created } =
        await adapter.createPending(createInput());

      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
      expect(manager.query).toHaveBeenCalledWith(UPSERT_CUSTOMER_SQL, [
        expect.any(String),
        'Ana Pérez',
        'ana@example.com',
        '3001234567',
        'CC',
        '1020304050',
      ]);
      expect(UPSERT_CUSTOMER_SQL).toContain('ON CONFLICT (email) DO UPDATE');

      expect(created).toBe(true);
      expect(insertBuilder.into).toHaveBeenCalledWith(TransactionOrmEntity);
      expect(insertBuilder.orUpdate).toHaveBeenCalledWith([], ['id']);
      const [values] = insertBuilder.values.mock.calls[0] as [
        Record<string, unknown>,
      ];
      expect(values).toMatchObject({
        id: TX_ID,
        reference: 'TX-20261216-AB12CD34',
        customerId: CUSTOMER_ID,
        productId: PRODUCT_ID,
        quantity: 2,
        productAmount: 89900,
        baseFee: 3000,
        deliveryFee: 12000,
        totalAmount: 104900,
        currency: 'COP',
        status: 'PENDING',
        paymentMethodType: 'CARD',
        cardBrand: 'VISA',
        cardLastFour: '4242',
        installments: 1,
      });
      expect(manager.insert).toHaveBeenCalledTimes(1);
      const [deliveryCall] = manager.insert.mock.calls as [
        [unknown, Record<string, unknown>],
      ];
      expect(deliveryCall[0]).toBe(DeliveryOrmEntity);
      expect(deliveryCall[1]).toMatchObject({
        transactionId: TX_ID,
        customerId: CUSTOMER_ID,
        status: 'PENDING',
        postalCode: null,
        country: 'CO',
      });

      expect(transaction).toMatchObject({
        id: TX_ID,
        status: 'PENDING',
        amounts: { totalAmount: 104900 },
        delivery: { status: 'PENDING', postalCode: '110111' },
      });
    });

    it('returns the stored transaction, without another delivery, when the id already exists', async () => {
      const { adapter, manager, insertBuilder } = setup();
      insertBuilder.execute.mockResolvedValue({ raw: [] });

      const result = await adapter.createPending(createInput());

      expect(result.created).toBe(false);
      expect(result.transaction.id).toBe(TX_ID);
      expect(manager.insert).not.toHaveBeenCalled();
    });

    it('builds INSERT ... ON CONFLICT (id) DO NOTHING', () => {
      const sql = new DataSource({ type: 'postgres' })
        .createQueryBuilder()
        .insert()
        .into('transactions', ['id'])
        .values({ id: TX_ID })
        .orUpdate([], ['id'])
        .getSql();

      expect(sql.replace(/\s+/g, ' ')).toContain(
        'ON CONFLICT ( "id" ) DO NOTHING',
      );
    });

    it('propagates database errors', async () => {
      const { adapter, manager } = setup();
      manager.query.mockRejectedValue(new Error('ECONNREFUSED'));

      await expect(adapter.createPending(createInput())).rejects.toThrow(
        'ECONNREFUSED',
      );
      expect(manager.insert).not.toHaveBeenCalled();
    });
  });

  describe('attachGatewayTransaction', () => {
    it('stores the gateway id and touches updated_at', async () => {
      const { adapter, manager } = setup();

      await adapter.attachGatewayTransaction(TX_ID, 'wompi-1');

      expect(manager.update).toHaveBeenCalledWith(
        TransactionOrmEntity,
        { id: TX_ID },
        { gatewayTransactionId: 'wompi-1', updatedAt: anyFunction },
      );
    });
  });

  describe('findById', () => {
    it('returns null when the transaction does not exist', async () => {
      const { adapter, manager } = setup();
      manager.findOneBy.mockResolvedValue(null);

      await expect(adapter.findById(TX_ID)).resolves.toBeNull();
    });

    it('maps the transaction and its delivery', async () => {
      const { adapter, manager } = setup();
      manager.findOneBy.mockResolvedValue(transactionEntity());
      manager.findOneByOrFail.mockResolvedValue(
        deliveryEntity({ postalCode: null }),
      );

      const result = await adapter.findById(TX_ID);

      expect(result).toEqual({
        id: TX_ID,
        reference: 'TX-20261216-AB12CD34',
        customerId: CUSTOMER_ID,
        productId: PRODUCT_ID,
        quantity: 2,
        amounts: {
          productAmount: 89900,
          baseFee: 3000,
          deliveryFee: 12000,
          totalAmount: 104900,
        },
        currency: 'COP',
        status: 'PENDING',
        statusMessage: null,
        gatewayTransactionId: null,
        cardBrand: 'VISA',
        cardLastFour: '4242',
        installments: 1,
        createdAt: new Date('2026-12-16T15:00:00.000Z'),
        finalizedAt: null,
        delivery: {
          id: 'd0000000-0000-4000-8000-000000000001',
          status: 'PENDING',
          recipientName: 'Ana Pérez',
          phoneNumber: '3001234567',
          addressLine1: 'Calle 10 # 20-30',
          city: 'Bogotá',
          region: 'Cundinamarca',
          country: 'CO',
        },
      });
      expect(manager.findOneByOrFail).toHaveBeenCalledWith(DeliveryOrmEntity, {
        transactionId: TX_ID,
      });
    });
  });

  describe('finalize', () => {
    const transactionUpdate = (manager: ReturnType<typeof setup>['manager']) =>
      manager.update.mock.calls.find(
        ([entity]) => entity === TransactionOrmEntity,
      )?.[2] as Record<string, unknown>;
    const deliveryUpdate = (manager: ReturnType<typeof setup>['manager']) =>
      manager.update.mock.calls.find(
        ([entity]) => entity === DeliveryOrmEntity,
      )?.[2] as Record<string, unknown>;

    it('locks the row with SELECT ... FOR UPDATE inside a DB transaction', async () => {
      const { adapter, manager, dataSource } = setup();
      manager.findOne.mockResolvedValue(transactionEntity());

      await adapter.finalize(TX_ID, {
        status: 'DECLINED',
        statusMessage: null,
      });

      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
      expect(manager.findOne).toHaveBeenCalledWith(TransactionOrmEntity, {
        where: { id: TX_ID },
        lock: { mode: 'pessimistic_write' },
      });
    });

    it('APPROVED with stock: discounts stock atomically and assigns the delivery', async () => {
      const { adapter, manager, updateBuilder } = setup();
      manager.findOne.mockResolvedValue(transactionEntity());

      await adapter.finalize(TX_ID, {
        status: 'APPROVED',
        statusMessage: null,
        gatewayTransactionId: 'wompi-1',
      });

      expect(updateBuilder.update).toHaveBeenCalledWith(ProductOrmEntity);
      expect(updateBuilder.where).toHaveBeenCalledWith(
        'id = :productId AND stock >= :quantity',
      );
      expect(updateBuilder.setParameters).toHaveBeenCalledWith({
        productId: PRODUCT_ID,
        quantity: 2,
      });
      const set = updateBuilder.set.mock.calls[0][0] as {
        stock: () => string;
      };
      expect(set.stock()).toBe('stock - :quantity');
      expect(transactionUpdate(manager)).toEqual({
        status: 'APPROVED',
        statusMessage: null,
        gatewayTransactionId: 'wompi-1',
        finalizedAt: anyFunction,
        updatedAt: anyFunction,
      });
      expect(deliveryUpdate(manager)).toEqual({
        status: 'ASSIGNED',
        updatedAt: anyFunction,
      });
    });

    it('APPROVED without stock: keeps APPROVED with OUT_OF_STOCK_REFUND_REQUIRED and cancels the delivery', async () => {
      const { adapter, manager, updateBuilder } = setup();
      manager.findOne.mockResolvedValue(transactionEntity());
      updateBuilder.execute.mockResolvedValue({ affected: 0 });

      await adapter.finalize(TX_ID, {
        status: 'APPROVED',
        statusMessage: null,
      });

      expect(transactionUpdate(manager)).toMatchObject({
        status: 'APPROVED',
        statusMessage: 'OUT_OF_STOCK_REFUND_REQUIRED',
      });
      expect(transactionUpdate(manager)).not.toHaveProperty(
        'gatewayTransactionId',
      );
      expect(deliveryUpdate(manager)).toMatchObject({ status: 'CANCELLED' });
    });

    it.each(['DECLINED', 'VOIDED', 'ERROR'] as const)(
      '%s: keeps the stock and cancels the delivery',
      async (status) => {
        const { adapter, manager, updateBuilder } = setup();
        manager.findOne.mockResolvedValue(transactionEntity());

        await adapter.finalize(TX_ID, {
          status,
          statusMessage: 'Wompi says no',
        });

        expect(updateBuilder.execute).not.toHaveBeenCalled();
        expect(transactionUpdate(manager)).toMatchObject({
          status,
          statusMessage: 'Wompi says no',
          finalizedAt: anyFunction,
        });
        expect(deliveryUpdate(manager)).toMatchObject({ status: 'CANCELLED' });
      },
    );

    it('is idempotent: does nothing when the transaction is no longer PENDING', async () => {
      const { adapter, manager, updateBuilder } = setup();
      manager.findOne.mockResolvedValue(
        transactionEntity({ status: 'APPROVED' }),
      );

      const result = await adapter.finalize(TX_ID, {
        status: 'APPROVED',
        statusMessage: null,
      });

      expect(updateBuilder.execute).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalled();
      expect(result.id).toBe(TX_ID);
    });

    it('throws when the transaction does not exist', async () => {
      const { adapter, manager } = setup();
      manager.findOne.mockResolvedValue(null);

      await expect(
        adapter.finalize(TX_ID, { status: 'ERROR', statusMessage: null }),
      ).rejects.toBeInstanceOf(TransactionNotFoundException);
    });
  });
});
