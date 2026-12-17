import { NotFoundError, ServiceUnavailableError } from '@domain/errors';
import {
  GATEWAY_TRANSACTION_NOT_FOUND,
  RECONCILIATION_GRACE_MS,
  isFinalStatus,
  type Transaction,
} from '@domain/models/transaction';
import type {
  GatewayTransactionResult,
  PaymentGatewayPort,
} from '@domain/ports/payment-gateway.port';
import type {
  FinalizeTransactionInput,
  TransactionRepositoryPort,
} from '@domain/ports/transaction-repository.port';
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
    private readonly now: () => Date = () => new Date(),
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
    if (stored.status !== 'PENDING') return Result.ok(stored);
    return stored.gatewayTransactionId
      ? this.poll(stored, stored.gatewayTransactionId)
      : this.reconcile(stored);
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

    return this.finalize(stored.id, {
      status: polled.value.status,
      statusMessage: polled.value.statusMessage,
      gatewayTransactionId,
    });
  }

  /** The charge had an unknown outcome: looks it up in the gateway by reference. */
  private async reconcile(
    stored: Transaction,
  ): Promise<Result<Transaction, ServiceUnavailableError>> {
    let found;
    try {
      found = await this.gateway.findTransactionByReference(stored.reference);
    } catch {
      return Result.ok(stored);
    }

    if (found.isFail()) return Result.ok(stored);
    if (found.value) return this.applyFound(stored, found.value);

    const elapsedMs = this.now().getTime() - stored.createdAt.getTime();
    if (elapsedMs < RECONCILIATION_GRACE_MS) return Result.ok(stored);
    return this.finalize(stored.id, {
      status: 'ERROR',
      statusMessage: GATEWAY_TRANSACTION_NOT_FOUND,
    });
  }

  private async applyFound(
    stored: Transaction,
    { gatewayTransactionId, status, statusMessage }: GatewayTransactionResult,
  ): Promise<Result<Transaction, ServiceUnavailableError>> {
    if (isFinalStatus(status)) {
      // finalize also stores the gateway id.
      return this.finalize(stored.id, {
        status,
        statusMessage,
        gatewayTransactionId,
      });
    }
    try {
      await this.transactions.attachGatewayTransaction(
        stored.id,
        gatewayTransactionId,
      );
      return Result.ok({ ...stored, gatewayTransactionId });
    } catch {
      return Result.fail(databaseUnavailable());
    }
  }

  private async finalize(
    id: string,
    result: FinalizeTransactionInput,
  ): Promise<Result<Transaction, ServiceUnavailableError>> {
    try {
      return Result.ok(await this.transactions.finalize(id, result));
    } catch {
      return Result.fail(databaseUnavailable());
    }
  }
}
