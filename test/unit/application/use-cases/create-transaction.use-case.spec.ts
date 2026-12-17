import { mockPort } from '../../../mock-port';
import {
  CreateTransactionUseCase,
  type CreateTransactionCommand,
} from '@application/use-cases/create-transaction.use-case';
import { ServiceUnavailableError, ValidationError } from '@domain/errors';
import type { Product } from '@domain/models/product';
import type { Transaction } from '@domain/models/transaction';
import type { PaymentGatewayPort } from '@domain/ports/payment-gateway.port';
import type { ProductRepositoryPort } from '@domain/ports/product-repository.port';
import type { TransactionRepositoryPort } from '@domain/ports/transaction-repository.port';
import { Result } from '@domain/result';

const NOW = new Date('2026-12-16T15:00:00.000Z');
const PRODUCT_ID = '6f1c0000-0000-4000-8000-000000000001';
const TX_ID = '0b7e0000-0000-4000-8000-000000000001';

const product: Product = {
  id: PRODUCT_ID,
  sku: 'CAM-001',
  name: 'Camisa',
  description: 'Camisa',
  price: 89900,
  stock: 5,
  imageUrl: 'https://example.com/cam.png',
};

const command = (
  overrides: Partial<CreateTransactionCommand> = {},
): CreateTransactionCommand => ({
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
    email: '  Ana@Example.COM ',
    phoneNumber: '3001234567',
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
  },
  ...overrides,
});

const pendingTransaction = (
  overrides: Partial<Transaction> = {},
): Transaction => ({
  id: TX_ID,
  reference: 'TX-20261216-AB12CD34',
  customerId: 'c1',
  productId: PRODUCT_ID,
  quantity: 1,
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
  createdAt: NOW,
  finalizedAt: null,
  delivery: {
    id: 'd1',
    status: 'PENDING',
    recipientName: 'Ana Pérez',
    phoneNumber: '3001234567',
    addressLine1: 'Calle 10 # 20-30',
    city: 'Bogotá',
    region: 'Cundinamarca',
    country: 'CO',
  },
  ...overrides,
});

const setup = () => {
  const products = mockPort<ProductRepositoryPort>(['findPage', 'findById']);
  products.findById.mockResolvedValue(product);

  const transactions = mockPort<TransactionRepositoryPort>([
    'createPending',
    'attachGatewayTransaction',
    'finalize',
    'findById',
  ]);
  transactions.createPending.mockResolvedValue(pendingTransaction());
  transactions.attachGatewayTransaction.mockResolvedValue(undefined);
  transactions.finalize.mockImplementation((_id, result) =>
    Promise.resolve(
      pendingTransaction({
        status: result.status,
        statusMessage: result.statusMessage,
        finalizedAt: NOW,
      }),
    ),
  );

  const gateway = mockPort<PaymentGatewayPort>([
    'tokenizeCard',
    'createTransaction',
    'getTransaction',
  ]);
  gateway.tokenizeCard.mockResolvedValue(Result.ok('tok_1'));
  gateway.createTransaction.mockResolvedValue(
    Result.ok({
      gatewayTransactionId: 'wompi-1',
      status: 'PENDING',
      statusMessage: null,
    }),
  );
  const useCase = new CreateTransactionUseCase(
    products,
    transactions,
    gateway,
    () => 'TX-20261216-AB12CD34',
    () => NOW,
  );
  return { useCase, products, transactions, gateway };
};

const failCode = (result: Result<unknown>) =>
  result.isFail() ? result.error.code : undefined;

describe('CreateTransactionUseCase', () => {
  it('creates the PENDING transaction, charges it and stores the gateway id', async () => {
    const { useCase, transactions, gateway } = setup();

    const result = await useCase.execute(command());

    expect(result.isOk() && result.value).toMatchObject({
      id: TX_ID,
      status: 'PENDING',
      gatewayTransactionId: 'wompi-1',
    });
    expect(transactions.createPending).toHaveBeenCalledWith({
      reference: 'TX-20261216-AB12CD34',
      productId: PRODUCT_ID,
      quantity: 1,
      amounts: command().amounts,
      customer: {
        fullName: 'Ana Pérez',
        email: 'ana@example.com',
        phoneNumber: '3001234567',
      },
      delivery: { ...command().delivery, country: 'CO' },
      cardBrand: 'VISA',
      cardLastFour: '4242',
      installments: 1,
    });
    expect(gateway.tokenizeCard).toHaveBeenCalledWith(command().card);
    expect(gateway.createTransaction).toHaveBeenCalledWith({
      reference: 'TX-20261216-AB12CD34',
      amountInCents: 10490000,
      currency: 'COP',
      customerEmail: 'ana@example.com',
      cardToken: 'tok_1',
      installments: 1,
    });
    expect(transactions.attachGatewayTransaction).toHaveBeenCalledWith(
      TX_ID,
      'wompi-1',
    );
    expect(transactions.finalize).not.toHaveBeenCalled();
  });

  it('detects MASTERCARD and keeps an explicit delivery country', async () => {
    const { useCase, transactions } = setup();

    await useCase.execute(
      command({
        card: { ...command().card, number: '5555555555554444' },
        delivery: { ...command().delivery, country: 'PE' },
      }),
    );

    expect(transactions.createPending).toHaveBeenCalledWith(
      expect.objectContaining({
        cardBrand: 'MASTERCARD',
        cardLastFour: '4444',
        delivery: expect.objectContaining({ country: 'PE' }) as unknown,
      }),
    );
  });

  it('finalizes right away when the gateway already returns a final status', async () => {
    const { useCase, transactions, gateway } = setup();
    gateway.createTransaction.mockResolvedValue(
      Result.ok({
        gatewayTransactionId: 'wompi-1',
        status: 'APPROVED',
        statusMessage: null,
      }),
    );

    const result = await useCase.execute(command());

    expect(transactions.finalize).toHaveBeenCalledWith(TX_ID, {
      status: 'APPROVED',
      statusMessage: null,
      gatewayTransactionId: 'wompi-1',
    });
    expect(result.isOk() && result.value.status).toBe('APPROVED');
  });

  it.each([
    [
      'totalAmount does not add up',
      { amounts: { ...command().amounts, totalAmount: 1 } },
      'AMOUNT_MISMATCH',
    ],
    [
      'the card fails Luhn',
      { card: { ...command().card, number: '4242424242424241' } },
      'INVALID_CARD_NUMBER',
    ],
    [
      'the card is AMEX',
      { card: { ...command().card, number: '378282246310005' } },
      'UNSUPPORTED_CARD_BRAND',
    ],
    [
      'the card is expired',
      { card: { ...command().card, expMonth: '11', expYear: '26' } },
      'CARD_EXPIRED',
    ],
    ['quantity is 0', { quantity: 0 }, 'INVALID_QUANTITY'],
    ['quantity is 11', { quantity: 11 }, 'INVALID_QUANTITY'],
    [
      'installments is 37',
      { card: { ...command().card, installments: 37 } },
      'INVALID_INSTALLMENTS',
    ],
  ])(
    'fails with a ValidationError when %s',
    async (_label, overrides, code) => {
      const { useCase, products, transactions } = setup();

      const result = await useCase.execute(command(overrides));

      expect(result.isFail() && result.error).toBeInstanceOf(ValidationError);
      expect(failCode(result)).toBe(code);
      expect(products.findById).not.toHaveBeenCalled();
      expect(transactions.createPending).not.toHaveBeenCalled();
    },
  );

  it('never includes the card number or CVC in error messages', async () => {
    const { useCase } = setup();

    const result = await useCase.execute(
      command({ card: { ...command().card, number: '4242424242424241' } }),
    );

    expect(result.isFail() && result.error.message).not.toContain(
      '4242424242424241',
    );
  });

  it('fails with PRODUCT_NOT_FOUND when the product does not exist', async () => {
    const { useCase, products, transactions } = setup();
    products.findById.mockResolvedValue(null);

    const result = await useCase.execute(command());

    expect(failCode(result)).toBe('PRODUCT_NOT_FOUND');
    expect(transactions.createPending).not.toHaveBeenCalled();
  });

  it('fails with INSUFFICIENT_STOCK when quantity exceeds the stock', async () => {
    const { useCase, transactions } = setup();

    const result = await useCase.execute(command({ quantity: 6 }));

    expect(failCode(result)).toBe('INSUFFICIENT_STOCK');
    expect(transactions.createPending).not.toHaveBeenCalled();
  });

  it('fails with DATABASE_UNAVAILABLE when loading the product throws', async () => {
    const { useCase, products } = setup();
    products.findById.mockRejectedValue(new Error('ECONNREFUSED'));

    const result = await useCase.execute(command());

    expect(failCode(result)).toBe('DATABASE_UNAVAILABLE');
  });

  it('fails with DATABASE_UNAVAILABLE when createPending throws, without calling the gateway', async () => {
    const { useCase, transactions, gateway } = setup();
    transactions.createPending.mockRejectedValue(new Error('ECONNREFUSED'));

    const result = await useCase.execute(command());

    expect(failCode(result)).toBe('DATABASE_UNAVAILABLE');
    expect(gateway.tokenizeCard).not.toHaveBeenCalled();
  });

  it('finalizes as ERROR with CARD_TOKENIZATION_FAILED when tokenization is rejected', async () => {
    const { useCase, transactions, gateway } = setup();
    gateway.tokenizeCard.mockResolvedValue(
      Result.fail(new ValidationError('rejected', 'CARD_TOKENIZATION_FAILED')),
    );

    const result = await useCase.execute(command());

    expect(gateway.createTransaction).not.toHaveBeenCalled();
    expect(transactions.finalize).toHaveBeenCalledWith(TX_ID, {
      status: 'ERROR',
      statusMessage: 'CARD_TOKENIZATION_FAILED',
    });
    expect(result.isOk() && result.value.status).toBe('ERROR');
  });

  it('finalizes as ERROR with GATEWAY_UNAVAILABLE when creating the gateway transaction fails', async () => {
    const { useCase, transactions, gateway } = setup();
    gateway.createTransaction.mockResolvedValue(
      Result.fail(new ServiceUnavailableError('down', 'GATEWAY_UNAVAILABLE')),
    );

    const result = await useCase.execute(command());

    expect(transactions.attachGatewayTransaction).not.toHaveBeenCalled();
    expect(transactions.finalize).toHaveBeenCalledWith(TX_ID, {
      status: 'ERROR',
      statusMessage: 'GATEWAY_UNAVAILABLE',
    });
    expect(result.isOk() && result.value.status).toBe('ERROR');
  });

  it('treats an unexpected gateway exception as GATEWAY_UNAVAILABLE', async () => {
    const { useCase, transactions, gateway } = setup();
    gateway.tokenizeCard.mockRejectedValue(new Error('boom'));

    const result = await useCase.execute(command());

    expect(transactions.finalize).toHaveBeenCalledWith(TX_ID, {
      status: 'ERROR',
      statusMessage: 'GATEWAY_UNAVAILABLE',
    });
    expect(result.isOk()).toBe(true);
  });

  it('fails with DATABASE_UNAVAILABLE when storing the gateway id throws', async () => {
    const { useCase, transactions } = setup();
    transactions.attachGatewayTransaction.mockRejectedValue(new Error('down'));

    const result = await useCase.execute(command());

    expect(failCode(result)).toBe('DATABASE_UNAVAILABLE');
  });

  it('never throws, even if the reference generator does', async () => {
    const { products, transactions, gateway } = setup();
    const useCase = new CreateTransactionUseCase(
      products,
      transactions,
      gateway,
      () => {
        throw new Error('no entropy');
      },
      () => NOW,
    );

    const result = await useCase.execute(command());

    expect(failCode(result)).toBe('DATABASE_UNAVAILABLE');
  });

  it('uses the current date by default to check expiry', async () => {
    const { products, transactions, gateway } = setup();
    const useCase = new CreateTransactionUseCase(
      products,
      transactions,
      gateway,
      () => 'TX-20261216-AB12CD34',
    );

    const result = await useCase.execute(
      command({ card: { ...command().card, expYear: '00' } }),
    );

    expect(failCode(result)).toBe('CARD_EXPIRED');
  });
});
