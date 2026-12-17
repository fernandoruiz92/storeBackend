import type { ServiceUnavailableError, ValidationError } from '../errors';
import type { PaymentCard } from '../models/payment-card';
import type { Currency, TransactionStatus } from '../models/transaction';
import type { Result } from '../result';

export const PAYMENT_GATEWAY_PORT = Symbol('PAYMENT_GATEWAY_PORT');

export type GatewayTransactionResult = {
  gatewayTransactionId: string;
  status: TransactionStatus;
  statusMessage: string | null;
};

export type CreateGatewayTransactionInput = {
  reference: string;
  /** totalAmount * 100 */
  amountInCents: number;
  currency: Currency;
  customerEmail: string;
  cardToken: string;
  installments: number;
};

export interface PaymentGatewayPort {
  tokenizeCard(
    card: PaymentCard,
  ): Promise<Result<string, ValidationError | ServiceUnavailableError>>;
  createTransaction(
    input: CreateGatewayTransactionInput,
  ): Promise<Result<GatewayTransactionResult, ServiceUnavailableError>>;
  getTransaction(
    gatewayTransactionId: string,
  ): Promise<Result<GatewayTransactionResult, ServiceUnavailableError>>;
}
