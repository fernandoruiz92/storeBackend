import { NotFoundError, ServiceUnavailableError } from '@domain/errors';
import { isFinalStatus, type Transaction } from '@domain/models/transaction';
import type { PaymentGatewayPort } from '@domain/ports/payment-gateway.port';
import type { TransactionRepositoryPort } from '@domain/ports/transaction-repository.port';
import { Result } from '@domain/result';

export type GetTransactionError = NotFoundError | ServiceUnavailableError;

const databaseUnavailable = () =>
  new ServiceUnavailableError(
    'Database is unavailable',
    'DATABASE_UNAVAILABLE',
  );

export class GetTransactionUseCase {
  constructor(
    private readonly transactions: TransactionRepositoryPort,
    private readonly gateway: PaymentGatewayPort,
  ) {}

  async execute(id: string): Promise<Result<Transaction, GetTransactionError>> {
    let stored: Transaction | null;
    try {
      stored = await this.transactions.findById(id);
    } catch {
      return Result.fail(databaseUnavailable());
    }

    if (!stored) {
      return Result.fail(
        new NotFoundError('Transaction not found', 'TRANSACTION_NOT_FOUND'),
      );
    }
    if (stored.status !== 'PENDING' || !stored.gatewayTransactionId) {
      return Result.ok(stored);
    }
    return this.poll(stored, stored.gatewayTransactionId);
  }

  /** Asks the gateway; if it is down or still pending, the stored state is returned. */
  private async poll(
    stored: Transaction,
    gatewayTransactionId: string,
  ): Promise<Result<Transaction, ServiceUnavailableError>> {
    let polled;
    try {
      polled = await this.gateway.getTransaction(gatewayTransactionId);
    } catch {
      return Result.ok(stored);
    }

    if (polled.isFail() || !isFinalStatus(polled.value.status)) {
      return Result.ok(stored);
    }

    const { status, statusMessage } = polled.value;
    try {
      return Result.ok(
        await this.transactions.finalize(stored.id, {
          status,
          statusMessage,
          gatewayTransactionId,
        }),
      );
    } catch {
      return Result.fail(databaseUnavailable());
    }
  }
}
