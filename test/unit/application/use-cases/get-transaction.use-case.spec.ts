import { mockPort } from '../../../mock-port';
import { GetTransactionUseCase } from '@application/use-cases/get-transaction.use-case';
import { ServiceUnavailableError } from '@domain/errors';
import type { Transaction } from '@domain/models/transaction';
import type { PaymentGatewayPort } from '@domain/ports/payment-gateway.port';
import type { TransactionRepositoryPort } from '@domain/ports/transaction-repository.port';
import { Result } from '@domain/result';

const NOW = new Date('2026-12-16T15:00:00.000Z');
const TX_ID = '0b7e0000-0000-4000-8000-000000000001';

const transaction = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: TX_ID,
  reference: 'TX-20261216-AB12CD34',
  customerId: 'c1',
  productId: 'p1',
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
  gatewayTransactionId: 'wompi-1',
  cardBrand: 'VISA',
  cardLastFour: '4242',
  installments: 1,
  createdAt: new Date(),
  finalizedAt: null,
  delivery: {
    id: 'd1',
    status: 'PENDING',
    recipientName: 'Ana',
    phoneNumber: '3001234567',
    addressLine1: 'Calle 1',
    city: 'Bogotá',
    region: 'Cundinamarca',
    country: 'CO',
  },
  ...overrides,
});

const setup = (stored: Transaction | null = transaction()) => {
  const transactions = mockPort<TransactionRepositoryPort>([
    'createPending',
    'attachGatewayTransaction',
    'finalize',
    'findById',
  ]);
  transactions.finalize.mockImplementation((_id, result) =>
    Promise.resolve(
      transaction({
        status: result.status,
        statusMessage: result.statusMessage,
        finalizedAt: new Date(),
      }),
    ),
  );
  transactions.findById.mockResolvedValue(stored);

  const gateway = mockPort<PaymentGatewayPort>([
    'tokenizeCard',
    'createTransaction',
    'getTransaction',
    'findTransactionByReference',
  ]);
  return {
    useCase: new GetTransactionUseCase(transactions, gateway, () => NOW),
    transactions,
    gateway,
  };
};

describe('GetTransactionUseCase', () => {
  it('fails with TRANSACTION_NOT_FOUND when it does not exist', async () => {
    const { useCase } = setup(null);

    const result = await useCase.execute(TX_ID);

    expect(result.isFail() && result.error.code).toBe('TRANSACTION_NOT_FOUND');
  });

  it('fails with DATABASE_UNAVAILABLE when the repository throws', async () => {
    const { useCase, transactions } = setup();
    transactions.findById.mockRejectedValue(new Error('down'));

    const result = await useCase.execute(TX_ID);

    expect(result.isFail() && result.error.code).toBe('DATABASE_UNAVAILABLE');
  });

  it('returns a final transaction without calling the gateway', async () => {
    const stored = transaction({ status: 'APPROVED', finalizedAt: new Date() });
    const { useCase, gateway, transactions } = setup(stored);

    const result = await useCase.execute(TX_ID);

    expect(result.isOk() && result.value).toBe(stored);
    expect(gateway.getTransaction).not.toHaveBeenCalled();
    expect(transactions.finalize).not.toHaveBeenCalled();
  });

  describe('reconciliation of a PENDING transaction without gateway id', () => {
    const unconfirmed = (ageMs = 0) =>
      transaction({
        gatewayTransactionId: null,
        createdAt: new Date(NOW.getTime() - ageMs),
      });

    it.each(['APPROVED', 'DECLINED', 'VOIDED', 'ERROR'] as const)(
      'finalizes it when the gateway has it as %s',
      async (status) => {
        const { useCase, gateway, transactions } = setup(unconfirmed());
        gateway.findTransactionByReference.mockResolvedValue(
          Result.ok({
            gatewayTransactionId: 'wompi-9',
            status,
            statusMessage: null,
          }),
        );

        const result = await useCase.execute(TX_ID);

        expect(gateway.findTransactionByReference).toHaveBeenCalledWith(
          'TX-20261216-AB12CD34',
        );
        expect(gateway.getTransaction).not.toHaveBeenCalled();
        expect(transactions.finalize).toHaveBeenCalledTimes(1);
        expect(transactions.finalize).toHaveBeenCalledWith(TX_ID, {
          status,
          statusMessage: null,
          gatewayTransactionId: 'wompi-9',
        });
        expect(result.isOk() && result.value.status).toBe(status);
      },
    );

    it('stores the gateway id when the gateway still has it PENDING', async () => {
      const { useCase, gateway, transactions } = setup(unconfirmed(600_000));
      gateway.findTransactionByReference.mockResolvedValue(
        Result.ok({
          gatewayTransactionId: 'wompi-9',
          status: 'PENDING',
          statusMessage: null,
        }),
      );

      const result = await useCase.execute(TX_ID);

      expect(transactions.attachGatewayTransaction).toHaveBeenCalledWith(
        TX_ID,
        'wompi-9',
      );
      expect(transactions.finalize).not.toHaveBeenCalled();
      expect(result.isOk() && result.value).toMatchObject({
        status: 'PENDING',
        gatewayTransactionId: 'wompi-9',
      });
    });

    it('fails with DATABASE_UNAVAILABLE when storing the gateway id throws', async () => {
      const { useCase, gateway, transactions } = setup(unconfirmed());
      gateway.findTransactionByReference.mockResolvedValue(
        Result.ok({
          gatewayTransactionId: 'wompi-9',
          status: 'PENDING',
          statusMessage: null,
        }),
      );
      transactions.attachGatewayTransaction.mockRejectedValue(new Error('x'));

      const result = await useCase.execute(TX_ID);

      expect(result.isFail() && result.error.code).toBe('DATABASE_UNAVAILABLE');
    });

    it('stays PENDING when it is not found 1 ms before 2 minutes', async () => {
      const stored = unconfirmed(119_999);
      const { useCase, gateway, transactions } = setup(stored);
      gateway.findTransactionByReference.mockResolvedValue(Result.ok(null));

      const result = await useCase.execute(TX_ID);

      expect(result.isOk() && result.value).toBe(stored);
      expect(transactions.finalize).not.toHaveBeenCalled();
    });

    it('ends as ERROR when it is not found at exactly 2 minutes', async () => {
      const { useCase, gateway, transactions } = setup(unconfirmed(120_000));
      gateway.findTransactionByReference.mockResolvedValue(Result.ok(null));

      const result = await useCase.execute(TX_ID);

      expect(transactions.finalize).toHaveBeenCalledWith(TX_ID, {
        status: 'ERROR',
        statusMessage: 'GATEWAY_TRANSACTION_NOT_FOUND',
      });
      expect(result.isOk() && result.value.status).toBe('ERROR');
    });

    it('stays PENDING after 2 minutes when the gateway fails', async () => {
      const stored = unconfirmed(600_000);
      const { useCase, gateway, transactions } = setup(stored);
      gateway.findTransactionByReference.mockResolvedValue(
        Result.fail(new ServiceUnavailableError('down', 'GATEWAY_UNAVAILABLE')),
      );

      const result = await useCase.execute(TX_ID);

      expect(result.isOk() && result.value).toBe(stored);
      expect(transactions.finalize).not.toHaveBeenCalled();
    });

    it('stays PENDING after 2 minutes when the gateway throws', async () => {
      const stored = unconfirmed(600_000);
      const { useCase, gateway, transactions } = setup(stored);
      gateway.findTransactionByReference.mockRejectedValue(new Error('boom'));

      const result = await useCase.execute(TX_ID);

      expect(result.isOk() && result.value).toBe(stored);
      expect(transactions.finalize).not.toHaveBeenCalled();
    });

    it('uses the current date by default', async () => {
      const { gateway, transactions } = setup(
        transaction({ gatewayTransactionId: null, createdAt: new Date() }),
      );
      gateway.findTransactionByReference.mockResolvedValue(Result.ok(null));

      const result = await new GetTransactionUseCase(
        transactions,
        gateway,
      ).execute(TX_ID);

      expect(result.isOk() && result.value.status).toBe('PENDING');
    });
  });

  it.each(['APPROVED', 'DECLINED', 'VOIDED', 'ERROR'] as const)(
    'finalizes when the gateway returns %s',
    async (status) => {
      const { useCase, gateway, transactions } = setup();
      gateway.getTransaction.mockResolvedValue(
        Result.ok({
          gatewayTransactionId: 'wompi-1',
          status,
          statusMessage: 'msg',
        }),
      );

      const result = await useCase.execute(TX_ID);

      expect(gateway.getTransaction).toHaveBeenCalledWith('wompi-1');
      expect(transactions.finalize).toHaveBeenCalledWith(TX_ID, {
        status,
        statusMessage: 'msg',
        gatewayTransactionId: 'wompi-1',
      });
      expect(result.isOk() && result.value.status).toBe(status);
    },
  );

  it('returns the stored state when the gateway is still PENDING', async () => {
    const stored = transaction();
    const { useCase, gateway, transactions } = setup(stored);
    gateway.getTransaction.mockResolvedValue(
      Result.ok({
        gatewayTransactionId: 'wompi-1',
        status: 'PENDING',
        statusMessage: null,
      }),
    );

    const result = await useCase.execute(TX_ID);

    expect(result.isOk() && result.value).toBe(stored);
    expect(transactions.finalize).not.toHaveBeenCalled();
  });

  it('returns the stored state when the gateway fails', async () => {
    const stored = transaction();
    const { useCase, gateway } = setup(stored);
    gateway.getTransaction.mockResolvedValue(
      Result.fail(new ServiceUnavailableError('down', 'GATEWAY_UNAVAILABLE')),
    );

    const result = await useCase.execute(TX_ID);

    expect(result.isOk() && result.value).toBe(stored);
  });

  it('returns the stored state when the gateway throws', async () => {
    const stored = transaction();
    const { useCase, gateway } = setup(stored);
    gateway.getTransaction.mockRejectedValue(new Error('boom'));

    const result = await useCase.execute(TX_ID);

    expect(result.isOk() && result.value).toBe(stored);
  });

  it('fails with DATABASE_UNAVAILABLE when finalize throws', async () => {
    const { useCase, gateway, transactions } = setup();
    gateway.getTransaction.mockResolvedValue(
      Result.ok({
        gatewayTransactionId: 'wompi-1',
        status: 'APPROVED',
        statusMessage: null,
      }),
    );
    transactions.finalize.mockRejectedValue(new Error('down'));

    const result = await useCase.execute(TX_ID);

    expect(result.isFail() && result.error.code).toBe('DATABASE_UNAVAILABLE');
  });
});
