import { mockPort, type MockPort } from './mock-port';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { ServiceUnavailableError, ValidationError } from '../src/domain/errors';
import type { Product } from '../src/domain/models/product';
import type { Transaction } from '../src/domain/models/transaction';
import {
  PAYMENT_GATEWAY_PORT,
  type PaymentGatewayPort,
} from '../src/domain/ports/payment-gateway.port';
import {
  PRODUCT_REPOSITORY_PORT,
  type ProductRepositoryPort,
} from '../src/domain/ports/product-repository.port';
import {
  TRANSACTION_REPOSITORY_PORT,
  type TransactionRepositoryPort,
} from '../src/domain/ports/transaction-repository.port';
import { Result } from '../src/domain/result';
import { setupApp } from '../src/infrastructure/http/setup-app';
import { CustomerOrmEntity } from '../src/infrastructure/persistence/customer.orm-entity';
import { DeliveryOrmEntity } from '../src/infrastructure/persistence/delivery.orm-entity';
import { ProductOrmEntity } from '../src/infrastructure/persistence/product.orm-entity';
import { TransactionOrmEntity } from '../src/infrastructure/persistence/transaction.orm-entity';

const PRODUCT_ID = '6f1c2a4e-3b7d-4c1a-9f2e-8d5b6a7c9e01';
const TX_ID = '0b7e3f2a-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
const REFERENCE_FORMAT = /^TX-\d{8}-[A-Z0-9]{8}$/;

const product: Product = {
  id: PRODUCT_ID,
  sku: 'CAM-001',
  name: 'Camisa algodón',
  description: 'Camisa 100% algodón',
  price: 89900,
  stock: 3,
  imageUrl: 'https://example.com/images/cam-001.png',
};

const validBody = () => ({
  id: TX_ID,
  productId: PRODUCT_ID,
  quantity: 1,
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
  card: {
    number: '4242424242424242',
    cvc: '123',
    expMonth: '08',
    expYear: '28',
    cardHolder: 'ANA PEREZ',
    installments: 1,
  },
  delivery: {
    recipientName: 'Ana Pérez',
    phoneNumber: '3001234567',
    addressLine1: 'Calle 10 # 20-30',
    city: 'Bogotá',
    region: 'Cundinamarca',
    country: 'CO',
    postalCode: '110111',
  },
});

describe('Transactions (e2e)', () => {
  let app: INestApplication<App>;
  let products: MockPort<ProductRepositoryPort>;
  let transactions: MockPort<TransactionRepositoryPort>;
  let gateway: MockPort<PaymentGatewayPort>;
  let stored: Transaction;

  const pendingFrom = (
    input: Parameters<TransactionRepositoryPort['createPending']>[0],
  ): Transaction => ({
    id: input.id,
    reference: input.reference,
    customerId: 'c1',
    productId: input.productId,
    quantity: input.quantity,
    amounts: input.amounts,
    currency: 'COP',
    status: 'PENDING',
    statusMessage: null,
    gatewayTransactionId: null,
    cardBrand: input.cardBrand,
    cardLastFour: input.cardLastFour,
    installments: input.installments,
    createdAt: new Date('2026-12-16T15:00:00.000Z'),
    finalizedAt: null,
    delivery: { ...input.delivery, id: 'd1', status: 'PENDING' },
  });

  beforeEach(async () => {
    products = mockPort<ProductRepositoryPort>(['findPage', 'findById']);
    products.findById.mockResolvedValue(product);

    transactions = mockPort<TransactionRepositoryPort>([
      'createPending',
      'attachGatewayTransaction',
      'finalize',
      'findById',
    ]);
    transactions.createPending.mockImplementation((input) => {
      const created = !stored;
      stored ??= pendingFrom(input);
      return Promise.resolve({ transaction: stored, created });
    });
    transactions.attachGatewayTransaction.mockImplementation(
      (_id, gatewayTransactionId) => {
        stored = { ...stored, gatewayTransactionId };
        return Promise.resolve();
      },
    );
    transactions.finalize.mockImplementation((_id, result) => {
      if (stored.status === 'PENDING') {
        stored = {
          ...stored,
          status: result.status,
          statusMessage: result.statusMessage,
          finalizedAt: new Date('2026-12-16T15:00:05.000Z'),
          delivery: {
            ...stored.delivery,
            status: result.status === 'APPROVED' ? 'ASSIGNED' : 'CANCELLED',
          },
        };
      }
      return Promise.resolve(stored);
    });
    transactions.findById.mockImplementation(() =>
      Promise.resolve(stored ?? null),
    );

    gateway = mockPort<PaymentGatewayPort>([
      'tokenizeCard',
      'createTransaction',
      'getTransaction',
      'findTransactionByReference',
    ]);
    gateway.tokenizeCard.mockResolvedValue(Result.ok('tok_test'));
    gateway.createTransaction.mockResolvedValue(
      Result.ok({
        gatewayTransactionId: 'wompi-1',
        status: 'PENDING',
        statusMessage: null,
      }),
    );

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getDataSourceToken())
      .useValue({ isInitialized: false })
      .overrideProvider(getRepositoryToken(ProductOrmEntity))
      .useValue({})
      .overrideProvider(getRepositoryToken(CustomerOrmEntity))
      .useValue({})
      .overrideProvider(getRepositoryToken(TransactionOrmEntity))
      .useValue({})
      .overrideProvider(getRepositoryToken(DeliveryOrmEntity))
      .useValue({})
      .overrideProvider(PRODUCT_REPOSITORY_PORT)
      .useValue(products)
      .overrideProvider(TRANSACTION_REPOSITORY_PORT)
      .useValue(transactions)
      .overrideProvider(PAYMENT_GATEWAY_PORT)
      .useValue(gateway)
      .compile();

    app = setupApp(moduleRef.createNestApplication({ logger: false }));
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    stored = undefined as unknown as Transaction;
  });

  const post = (body: unknown) =>
    request(app.getHttpServer())
      .post('/api/v1/transactions')
      .send(body as object);

  it('POST /api/v1/transactions creates a PENDING transaction (201)', async () => {
    const response = await post(validBody()).expect(201);

    expect(response.body).toEqual({
      id: TX_ID,
      reference: expect.stringMatching(REFERENCE_FORMAT) as string,
      status: 'PENDING',
      statusMessage: null,
      productId: PRODUCT_ID,
      quantity: 1,
      amounts: {
        productAmount: 89900,
        baseFee: 3000,
        deliveryFee: 12000,
        totalAmount: 104900,
      },
      currency: 'COP',
      cardBrand: 'VISA',
      cardLastFour: '4242',
      installments: 1,
      createdAt: '2026-12-16T15:00:00.000Z',
      finalizedAt: null,
      delivery: { id: 'd1', status: 'PENDING' },
    });
    expect(gateway.createTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ amountInCents: 10490000, currency: 'COP' }),
    );
    expect(transactions.attachGatewayTransaction).toHaveBeenCalledWith(
      TX_ID,
      'wompi-1',
    );
    expect(JSON.stringify(transactions.createPending.mock.calls)).not.toContain(
      '4242424242424242',
    );
  });

  it('stores a MASTERCARD as brand MASTERCARD and last four 4444', async () => {
    const body = validBody();
    body.card.number = '5555555555554444';

    const response = await post(body).expect(201);

    expect(response.body).toMatchObject({
      cardBrand: 'MASTERCARD',
      cardLastFour: '4444',
    });
  });

  it.each([
    ['APPROVED', 'ASSIGNED'],
    ['DECLINED', 'CANCELLED'],
  ] as const)(
    'GET /api/v1/transactions/:id finalizes %s',
    async (status, deliveryStatus) => {
      await post(validBody()).expect(201);
      gateway.getTransaction.mockResolvedValue(
        Result.ok({
          gatewayTransactionId: 'wompi-1',
          status,
          statusMessage: null,
        }),
      );

      const response = await request(app.getHttpServer())
        .get(`/api/v1/transactions/${TX_ID}`)
        .expect(200);

      expect(response.body).toMatchObject({
        id: TX_ID,
        status,
        finalizedAt: '2026-12-16T15:00:05.000Z',
        delivery: { status: deliveryStatus },
      });
      expect(gateway.getTransaction).toHaveBeenCalledWith('wompi-1');
    },
  );

  it('GET on a finalized transaction does not call Wompi again', async () => {
    await post(validBody()).expect(201);
    gateway.getTransaction.mockResolvedValue(
      Result.ok({
        gatewayTransactionId: 'wompi-1',
        status: 'APPROVED',
        statusMessage: null,
      }),
    );
    await request(app.getHttpServer()).get(`/api/v1/transactions/${TX_ID}`);

    await request(app.getHttpServer())
      .get(`/api/v1/transactions/${TX_ID}`)
      .expect(200);

    expect(gateway.getTransaction).toHaveBeenCalledTimes(1);
    expect(transactions.finalize).toHaveBeenCalledTimes(1);
  });

  it('GET returns the stored PENDING state (200) when Wompi is down', async () => {
    await post(validBody()).expect(201);
    gateway.getTransaction.mockResolvedValue(
      Result.fail(new ServiceUnavailableError('down', 'GATEWAY_UNAVAILABLE')),
    );

    const response = await request(app.getHttpServer())
      .get(`/api/v1/transactions/${TX_ID}`)
      .expect(200);

    expect(response.body).toMatchObject({ status: 'PENDING' });
    expect(transactions.finalize).not.toHaveBeenCalled();
  });

  it('repeating an approved POST responds 201 without charging or checking the stock again', async () => {
    gateway.createTransaction.mockResolvedValue(
      Result.ok({
        gatewayTransactionId: 'wompi-1',
        status: 'APPROVED',
        statusMessage: null,
      }),
    );
    await post(validBody()).expect(201);
    products.findById.mockResolvedValue({ ...product, stock: 0 });

    const response = await post(validBody()).expect(201);

    expect(response.body).toMatchObject({ id: TX_ID, status: 'APPROVED' });
    expect(gateway.createTransaction).toHaveBeenCalledTimes(1);
  });

  it('two simultaneous POST with the same id charge once', async () => {
    const responses = await Promise.all([post(validBody()), post(validBody())]);

    expect(responses.map(({ status }) => status)).toEqual([201, 201]);
    expect(gateway.createTransaction).toHaveBeenCalledTimes(1);
  });

  it('POST responds 409 TRANSACTION_ID_CONFLICT for a known id with another product', async () => {
    await post(validBody()).expect(201);

    const response = await post({
      ...validBody(),
      productId: '6f1c2a4e-3b7d-4c1a-9f2e-8d5b6a7c9e02',
    }).expect(409);

    expect(response.body).toMatchObject({ code: 'TRANSACTION_ID_CONFLICT' });
  });

  it('POST responds 201 PENDING when the charge times out and GET reconciles it by reference', async () => {
    gateway.createTransaction.mockResolvedValue(
      Result.fail(
        new ServiceUnavailableError('timeout', 'GATEWAY_OUTCOME_UNKNOWN'),
      ),
    );
    const created = await post(validBody()).expect(201);
    expect(created.body).toMatchObject({ status: 'PENDING' });

    gateway.findTransactionByReference.mockResolvedValue(
      Result.ok({
        gatewayTransactionId: 'wompi-1',
        status: 'APPROVED',
        statusMessage: null,
      }),
    );
    for (let i = 0; i < 2; i += 1) {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/transactions/${TX_ID}`)
        .expect(200);
      expect(response.body).toMatchObject({
        status: 'APPROVED',
        delivery: { status: 'ASSIGNED' },
      });
    }
    expect(transactions.finalize).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['id', { id: undefined }],
    [
      'legalIdType',
      { customer: { ...validBody().customer, legalIdType: undefined } },
    ],
    ['legalId', { customer: { ...validBody().customer, legalId: undefined } }],
  ])('POST responds 400 without %s', async (_label, patch) => {
    await post({ ...validBody(), ...patch }).expect(400);
    expect(transactions.createPending).not.toHaveBeenCalled();
  });

  it('POST responds 201 with ERROR and a cancelled delivery when Wompi rejects the charge', async () => {
    gateway.createTransaction.mockResolvedValue(
      Result.fail(new ValidationError('rejected', 'GATEWAY_REJECTED')),
    );

    const response = await post(validBody()).expect(201);

    expect(response.body).toMatchObject({
      status: 'ERROR',
      statusMessage: 'GATEWAY_REJECTED',
      delivery: { status: 'CANCELLED' },
    });
  });

  it.each([
    [
      'amounts that do not add up',
      (body: ReturnType<typeof validBody>) => {
        body.amounts.totalAmount = 100000;
      },
      'AMOUNT_MISMATCH',
    ],
    [
      'a legal id that does not match its type',
      (body: ReturnType<typeof validBody>) => {
        body.customer.legalId = '123';
      },
      'INVALID_LEGAL_ID',
    ],
    [
      'a card that fails Luhn',
      (body: ReturnType<typeof validBody>) => {
        body.card.number = '4242424242424241';
      },
      'INVALID_CARD_NUMBER',
    ],
    [
      'an AMEX card',
      (body: ReturnType<typeof validBody>) => {
        // AMEX prefix (37), 16 digits and valid Luhn: passes the DTO, fails the brand check
        body.card.number = '3782822463100003';
      },
      'UNSUPPORTED_CARD_BRAND',
    ],
    [
      'an expired card',
      (body: ReturnType<typeof validBody>) => {
        body.card.expMonth = '01';
        body.card.expYear = '20';
      },
      'CARD_EXPIRED',
    ],
  ])('POST responds 400 for %s', async (_label, mutate, code) => {
    const body = validBody();
    mutate(body);

    const response = await post(body).expect(400);

    expect(response.body).toEqual({
      statusCode: 400,
      code,
      message: expect.any(String) as string,
      timestamp: expect.any(String) as string,
      path: '/api/v1/transactions',
    });
    expect(JSON.stringify(response.body)).not.toContain(body.card.number);
    expect(transactions.createPending).not.toHaveBeenCalled();
    expect(gateway.tokenizeCard).not.toHaveBeenCalled();
  });

  it('POST responds 404 PRODUCT_NOT_FOUND for an unknown product', async () => {
    products.findById.mockResolvedValue(null);

    const response = await post(validBody()).expect(404);

    expect(response.body).toMatchObject({ code: 'PRODUCT_NOT_FOUND' });
  });

  it('POST responds 409 INSUFFICIENT_STOCK and creates nothing', async () => {
    const body = validBody();
    body.quantity = 4;

    const response = await post(body).expect(409);

    expect(response.body).toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    expect(transactions.createPending).not.toHaveBeenCalled();
  });

  it.each([
    ['quantity = 0', (b: ReturnType<typeof validBody>) => (b.quantity = 0)],
    ['quantity = 11', (b: ReturnType<typeof validBody>) => (b.quantity = 11)],
    [
      'installments = 37',
      (b: ReturnType<typeof validBody>) => (b.card.installments = 37),
    ],
  ])('POST responds 400 for %s', async (_label, mutate) => {
    const body = validBody();
    mutate(body);

    await post(body).expect(400);
    expect(transactions.createPending).not.toHaveBeenCalled();
  });

  it('POST responds 400 for an undeclared field without echoing card data', async () => {
    const response = await post({ ...validBody(), foo: 1 }).expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
      message: ['property foo should not exist'],
    });
    expect(JSON.stringify(response.body)).not.toContain('4242424242424242');
  });

  it('POST responds 400 for an undeclared nested field', async () => {
    const body = validBody();
    await post({ ...body, card: { ...body.card, pin: '1234' } }).expect(400);
  });

  it('GET responds 400 when :id is not a UUID', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/transactions/not-a-uuid')
      .expect(400);
    expect(transactions.findById).not.toHaveBeenCalled();
  });

  it('GET responds 404 TRANSACTION_NOT_FOUND for an unknown id', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/transactions/${TX_ID}`)
      .expect(404);

    expect(response.body).toMatchObject({ code: 'TRANSACTION_NOT_FOUND' });
  });
});
