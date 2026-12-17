import {
  ConflictError,
  DomainError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '@domain/errors';
import type { CustomerData } from '@domain/models/customer';
import {
  DEFAULT_DELIVERY_COUNTRY,
  type DeliveryData,
} from '@domain/models/delivery';
import {
  MAX_INSTALLMENTS,
  MIN_INSTALLMENTS,
  detectCardBrand,
  isExpired,
  isValidLuhn,
  lastFour,
  type PaymentCard,
} from '@domain/models/payment-card';
import type { Product } from '@domain/models/product';
import {
  GATEWAY_UNAVAILABLE,
  MAX_QUANTITY,
  isAmountConsistent,
  isFinalStatus,
  type CardBrand,
  type Transaction,
  type TransactionAmounts,
} from '@domain/models/transaction';
import type {
  GatewayTransactionResult,
  PaymentGatewayPort,
} from '@domain/ports/payment-gateway.port';
import type { ProductRepositoryPort } from '@domain/ports/product-repository.port';
import type { TransactionRepositoryPort } from '@domain/ports/transaction-repository.port';
import { Result } from '@domain/result';

export type CreateTransactionCommand = {
  productId: string;
  quantity: number;
  amounts: TransactionAmounts;
  customer: CustomerData;
  card: PaymentCard;
  delivery: Omit<DeliveryData, 'country'> & { country?: string };
};

export type CreateTransactionError =
  ValidationError | NotFoundError | ConflictError | ServiceUnavailableError;

const databaseUnavailable = () =>
  new ServiceUnavailableError(
    'Database is unavailable',
    'DATABASE_UNAVAILABLE',
  );

/** Runs a repository call, turning any exception into DATABASE_UNAVAILABLE. */
const fromDatabase = async <T>(
  work: () => Promise<T>,
): Promise<Result<T, ServiceUnavailableError>> => {
  try {
    return Result.ok(await work());
  } catch {
    return Result.fail(databaseUnavailable());
  }
};

/** Runs a gateway call; an unexpected exception counts as GATEWAY_UNAVAILABLE. */
const fromGateway = async <T, E extends DomainError>(
  work: () => Promise<Result<T, E>>,
): Promise<Result<T, E | ServiceUnavailableError>> => {
  try {
    return await work();
  } catch {
    return Result.fail(
      new ServiceUnavailableError(
        'Payment gateway is unavailable',
        GATEWAY_UNAVAILABLE,
      ),
    );
  }
};

export class CreateTransactionUseCase {
  constructor(
    private readonly products: ProductRepositoryPort,
    private readonly transactions: TransactionRepositoryPort,
    private readonly gateway: PaymentGatewayPort,
    private readonly generateReference: () => string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    command: CreateTransactionCommand,
  ): Promise<Result<Transaction, CreateTransactionError>> {
    try {
      return await this.validate(command).flatMapAsync((cardBrand) =>
        this.checkStock(command).then((stock) =>
          stock.flatMapAsync(() => this.createAndCharge(command, cardBrand)),
        ),
      );
    } catch {
      return Result.fail(databaseUnavailable());
    }
  }

  private validate(
    command: CreateTransactionCommand,
  ): Result<CardBrand, ValidationError> {
    const { quantity, amounts, card } = command;

    if (
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_QUANTITY
    ) {
      return Result.fail(
        new ValidationError(
          `quantity must be an integer between 1 and ${MAX_QUANTITY}`,
          'INVALID_QUANTITY',
        ),
      );
    }
    if (!isAmountConsistent(amounts)) {
      return Result.fail(
        new ValidationError(
          'totalAmount must be productAmount + baseFee + deliveryFee',
          'AMOUNT_MISMATCH',
        ),
      );
    }
    if (!isValidLuhn(card.number)) {
      return Result.fail(
        new ValidationError('Invalid card number', 'INVALID_CARD_NUMBER'),
      );
    }
    const brand = detectCardBrand(card.number);
    if (!brand) {
      return Result.fail(
        new ValidationError(
          'Only VISA and MASTERCARD cards are accepted',
          'UNSUPPORTED_CARD_BRAND',
        ),
      );
    }
    if (isExpired(card.expMonth, card.expYear, this.now())) {
      return Result.fail(
        new ValidationError('Card is expired', 'CARD_EXPIRED'),
      );
    }
    if (
      !Number.isInteger(card.installments) ||
      card.installments < MIN_INSTALLMENTS ||
      card.installments > MAX_INSTALLMENTS
    ) {
      return Result.fail(
        new ValidationError(
          `installments must be between ${MIN_INSTALLMENTS} and ${MAX_INSTALLMENTS}`,
          'INVALID_INSTALLMENTS',
        ),
      );
    }
    return Result.ok(brand);
  }

  private async checkStock(
    command: CreateTransactionCommand,
  ): Promise<
    Result<Product, NotFoundError | ConflictError | ServiceUnavailableError>
  > {
    const found = await fromDatabase(() =>
      this.products.findById(command.productId),
    );
    return found.flatMap(
      (product): Result<Product, NotFoundError | ConflictError> => {
        if (!product) {
          return Result.fail(
            new NotFoundError('Product not found', 'PRODUCT_NOT_FOUND'),
          );
        }
        if (command.quantity > product.stock) {
          return Result.fail(
            new ConflictError(
              'Not enough stock for the requested quantity',
              'INSUFFICIENT_STOCK',
            ),
          );
        }
        return Result.ok(product);
      },
    );
  }

  private async createAndCharge(
    command: CreateTransactionCommand,
    cardBrand: CardBrand,
  ): Promise<Result<Transaction, ServiceUnavailableError>> {
    const customer: CustomerData = {
      ...command.customer,
      email: command.customer.email.trim().toLowerCase(),
    };

    const pending = await fromDatabase(() =>
      this.transactions.createPending({
        reference: this.generateReference(),
        productId: command.productId,
        quantity: command.quantity,
        amounts: command.amounts,
        customer,
        delivery: {
          ...command.delivery,
          country: command.delivery.country ?? DEFAULT_DELIVERY_COUNTRY,
        },
        cardBrand,
        cardLastFour: lastFour(command.card.number),
        installments: command.card.installments,
      }),
    );

    return pending.flatMapAsync((transaction) =>
      this.charge(transaction, command.card, customer.email),
    );
  }

  /** From here on a gateway failure never becomes an HTTP error: the transaction ends as ERROR. */
  private async charge(
    transaction: Transaction,
    card: PaymentCard,
    customerEmail: string,
  ): Promise<Result<Transaction, ServiceUnavailableError>> {
    const charged = await fromGateway(() =>
      this.gateway.tokenizeCard(card),
    ).then((token) =>
      token.flatMapAsync((cardToken) =>
        fromGateway(() =>
          this.gateway.createTransaction({
            reference: transaction.reference,
            amountInCents: transaction.amounts.totalAmount * 100,
            currency: transaction.currency,
            customerEmail,
            cardToken,
            installments: transaction.installments,
          }),
        ),
      ),
    );

    return charged.match({
      ok: (gatewayResult) =>
        this.applyGatewayResult(transaction, gatewayResult),
      fail: (error) =>
        fromDatabase(() =>
          this.transactions.finalize(transaction.id, {
            status: 'ERROR',
            statusMessage: error.code,
          }),
        ),
    });
  }

  private async applyGatewayResult(
    transaction: Transaction,
    { gatewayTransactionId, status, statusMessage }: GatewayTransactionResult,
  ): Promise<Result<Transaction, ServiceUnavailableError>> {
    return fromDatabase(async () => {
      await this.transactions.attachGatewayTransaction(
        transaction.id,
        gatewayTransactionId,
      );
      if (isFinalStatus(status)) {
        return this.transactions.finalize(transaction.id, {
          status,
          statusMessage,
          gatewayTransactionId,
        });
      }
      return { ...transaction, gatewayTransactionId };
    });
  }
}
