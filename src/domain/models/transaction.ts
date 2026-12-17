import type { Delivery } from './delivery';

export type TransactionStatus =
  'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR';

export type FinalTransactionStatus = Exclude<TransactionStatus, 'PENDING'>;

export type CardBrand = 'VISA' | 'MASTERCARD';

export type Currency = 'COP';

export type TransactionAmounts = {
  /** Integer COP amounts, sent by the frontend. */
  productAmount: number;
  baseFee: number;
  /** Stored in the `delivery` column. */
  deliveryFee: number;
  /** = productAmount + baseFee + deliveryFee */
  totalAmount: number;
};

export type Transaction = {
  id: string;
  /** Human readable reference, e.g. 'TX-20261216-AB12CD34'. */
  reference: string;
  customerId: string;
  productId: string;
  quantity: number;
  amounts: TransactionAmounts;
  currency: Currency;
  status: TransactionStatus;
  statusMessage: string | null;
  gatewayTransactionId: string | null;
  cardBrand: CardBrand;
  cardLastFour: string;
  installments: number;
  createdAt: Date;
  finalizedAt: Date | null;
  delivery: Delivery;
};

export const MAX_QUANTITY = 10;
export const OUT_OF_STOCK_MESSAGE = 'OUT_OF_STOCK_REFUND_REQUIRED';
export const CARD_TOKENIZATION_FAILED = 'CARD_TOKENIZATION_FAILED';
export const GATEWAY_UNAVAILABLE = 'GATEWAY_UNAVAILABLE';
/** The gateway refused the charge: nothing was charged. */
export const GATEWAY_REJECTED = 'GATEWAY_REJECTED';
/** The charge request was sent but its outcome is unknown: it may have been charged. */
export const GATEWAY_OUTCOME_UNKNOWN = 'GATEWAY_OUTCOME_UNKNOWN';
export const GATEWAY_TRANSACTION_NOT_FOUND = 'GATEWAY_TRANSACTION_NOT_FOUND';
/** Time to wait before a charge missing in the gateway is considered never made. */
export const RECONCILIATION_GRACE_MS = 120_000;

export const isFinalStatus = (
  status: TransactionStatus,
): status is FinalTransactionStatus => status !== 'PENDING';

export const isAmountConsistent = ({
  productAmount,
  baseFee,
  deliveryFee,
  totalAmount,
}: TransactionAmounts): boolean =>
  productAmount + baseFee + deliveryFee === totalAmount;

const REFERENCE_SUFFIX_LENGTH = 8;

/** 'TX-' + yyyyMMdd (UTC) + '-' + 8 random [A-Z0-9] characters. */
export const buildReference = (now: Date, randomSuffix: string): string => {
  const yyyy = now.getUTCFullYear().toString().padStart(4, '0');
  const mm = (now.getUTCMonth() + 1).toString().padStart(2, '0');
  const dd = now.getUTCDate().toString().padStart(2, '0');
  return `TX-${yyyy}${mm}${dd}-${randomSuffix.slice(0, REFERENCE_SUFFIX_LENGTH)}`;
};

export const REFERENCE_PATTERN = /^TX-\d{8}-[A-Z0-9]{8}$/;
