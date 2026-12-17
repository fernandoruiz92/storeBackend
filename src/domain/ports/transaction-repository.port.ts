import type { CustomerData } from '../models/customer';
import type { DeliveryData } from '../models/delivery';
import type {
  CardBrand,
  FinalTransactionStatus,
  Transaction,
  TransactionAmounts,
} from '../models/transaction';

export const TRANSACTION_REPOSITORY_PORT = Symbol(
  'TRANSACTION_REPOSITORY_PORT',
);

export type CreatePendingTransactionInput = {
  /** Chosen by the client: it makes the creation idempotent. */
  id: string;
  reference: string;
  productId: string;
  quantity: number;
  amounts: TransactionAmounts;
  customer: CustomerData;
  delivery: DeliveryData;
  cardBrand: CardBrand;
  cardLastFour: string;
  installments: number;
};

export type CreatePendingTransactionResult = {
  transaction: Transaction;
  /** false = the id already existed and the stored transaction is returned. */
  created: boolean;
};

export type FinalizeTransactionInput = {
  status: FinalTransactionStatus;
  statusMessage: string | null;
  gatewayTransactionId?: string;
};

export interface TransactionRepositoryPort {
  /** One DB transaction: customer upsert by email + PENDING transaction + PENDING delivery. */
  createPending(
    input: CreatePendingTransactionInput,
  ): Promise<CreatePendingTransactionResult>;
  attachGatewayTransaction(
    id: string,
    gatewayTransactionId: string,
  ): Promise<void>;
  /** One DB transaction with SELECT ... FOR UPDATE. No-op if it is no longer PENDING. */
  finalize(id: string, result: FinalizeTransactionInput): Promise<Transaction>;
  findById(id: string): Promise<Transaction | null>;
}
