import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ServiceUnavailableError, ValidationError } from '@domain/errors';
import type { PaymentCard } from '@domain/models/payment-card';
import {
  CARD_TOKENIZATION_FAILED,
  GATEWAY_OUTCOME_UNKNOWN,
  GATEWAY_REJECTED,
  GATEWAY_UNAVAILABLE,
  type TransactionStatus,
} from '@domain/models/transaction';
import type {
  CreateGatewayTransactionInput,
  GatewayTransactionResult,
  PaymentGatewayPort,
} from '@domain/ports/payment-gateway.port';
import { Result } from '@domain/result';
import type { WompiConfig } from '@infrastructure/config/configuration';

type WompiTransactionData = {
  id?: unknown;
  reference?: unknown;
  status?: unknown;
  status_message?: unknown;
};

type WompiResponse<T> = { data?: T };

type HttpOutcome =
  | { kind: 'ok'; body: unknown }
  | { kind: 'client-error'; status: number }
  | { kind: 'unavailable'; reason: string };

const WOMPI_STATUSES: readonly TransactionStatus[] = [
  'PENDING',
  'APPROVED',
  'DECLINED',
  'VOIDED',
  'ERROR',
];

/** Unknown statuses are kept as PENDING so they are never finalized by mistake. */
export const mapWompiStatus = (status: unknown): TransactionStatus =>
  WOMPI_STATUSES.includes(status as TransactionStatus)
    ? (status as TransactionStatus)
    : 'PENDING';

export const integritySignature = (
  reference: string,
  amountInCents: number,
  currency: string,
  integritySecret: string,
): string =>
  createHash('sha256')
    .update(`${reference}${amountInCents}${currency}${integritySecret}`)
    .digest('hex');

const unavailable = () =>
  new ServiceUnavailableError(
    'Payment gateway is unavailable',
    GATEWAY_UNAVAILABLE,
  );

const outcomeUnknown = () =>
  new ServiceUnavailableError(
    'The payment gateway did not confirm the charge',
    GATEWAY_OUTCOME_UNKNOWN,
  );

const HTTP_REQUEST_TIMEOUT = 408;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

@Injectable()
export class WompiPaymentGatewayAdapter implements PaymentGatewayPort {
  private readonly logger = new Logger(WompiPaymentGatewayAdapter.name);
  private readonly config: WompiConfig;

  constructor(config: ConfigService) {
    this.config = config.getOrThrow<WompiConfig>('wompi');
  }

  async tokenizeCard(
    card: PaymentCard,
  ): Promise<Result<string, ValidationError | ServiceUnavailableError>> {
    // The request body holds the card number and CVC: it is never logged.
    const outcome = await this.request('POST', '/tokens/cards', {
      token: this.config.publicKey,
      body: {
        number: card.number,
        cvc: card.cvc,
        exp_month: card.expMonth,
        exp_year: card.expYear,
        card_holder: card.cardHolder,
      },
    });

    if (outcome.kind === 'client-error') {
      return Result.fail(
        new ValidationError(
          'The card could not be tokenized',
          CARD_TOKENIZATION_FAILED,
        ),
      );
    }
    if (outcome.kind === 'unavailable') return Result.fail(unavailable());

    const data = (outcome.body as WompiResponse<{ id?: unknown }>)?.data;
    if (!isRecord(data) || typeof data.id !== 'string') {
      this.logger.warn('Wompi card token response without id');
      return Result.fail(unavailable());
    }
    return Result.ok(data.id);
  }

  async createTransaction(
    input: CreateGatewayTransactionInput,
  ): Promise<
    Result<GatewayTransactionResult, ValidationError | ServiceUnavailableError>
  > {
    const tokens = await this.getAcceptanceTokens();
    if (!tokens) return Result.fail(unavailable());

    const outcome = await this.request('POST', '/transactions', {
      token: this.config.privateKey,
      body: {
        amount_in_cents: input.amountInCents,
        currency: input.currency,
        signature: integritySignature(
          input.reference,
          input.amountInCents,
          input.currency,
          this.config.integritySecret,
        ),
        customer_email: input.customerEmail,
        reference: input.reference,
        acceptance_token: tokens.acceptance,
        accept_personal_auth: tokens.personalAuth,
        payment_method: {
          type: 'CARD',
          token: input.cardToken,
          installments: input.installments,
        },
      },
    });
    if (
      outcome.kind === 'client-error' &&
      outcome.status !== HTTP_REQUEST_TIMEOUT
    ) {
      return Result.fail(
        new ValidationError(
          'The payment gateway rejected the transaction',
          GATEWAY_REJECTED,
        ),
      );
    }
    // The request was sent: without a readable answer it may have been charged.
    return this.toTransactionResult(outcome).mapError(outcomeUnknown);
  }

  async getTransaction(
    gatewayTransactionId: string,
  ): Promise<Result<GatewayTransactionResult, ServiceUnavailableError>> {
    const outcome = await this.request(
      'GET',
      `/transactions/${encodeURIComponent(gatewayTransactionId)}`,
      { token: this.config.privateKey },
    );
    return this.toTransactionResult(outcome);
  }

  /**
   * GET /transactions?reference= is not in the public Wompi docs (see README). Only an empty list
   * means "not found": any other unexpected answer is a failure, so a real charge is never
   * taken for a missing one.
   */
  async findTransactionByReference(
    reference: string,
  ): Promise<Result<GatewayTransactionResult | null, ServiceUnavailableError>> {
    const outcome = await this.request(
      'GET',
      `/transactions?reference=${encodeURIComponent(reference)}`,
      { token: this.config.privateKey },
    );
    if (outcome.kind !== 'ok') return Result.fail(unavailable());

    const data = (outcome.body as WompiResponse<unknown> | null)?.data;
    if (Array.isArray(data)) {
      if (data.length === 0) return Result.ok(null);
      const match = data.find(
        (item: unknown): item is WompiTransactionData =>
          isRecord(item) && item.reference === reference,
      );
      if (match) {
        return this.toTransactionResult({ kind: 'ok', body: { data: match } });
      }
    }
    this.logger.warn('Unexpected Wompi response to a search by reference');
    return Result.fail(unavailable());
  }

  private async getAcceptanceTokens(): Promise<{
    acceptance: string;
    personalAuth: string;
  } | null> {
    const outcome = await this.request(
      'GET',
      `/merchants/${encodeURIComponent(this.config.publicKey)}`,
      {},
    );
    if (outcome.kind !== 'ok') return null;

    const data = (outcome.body as WompiResponse<Record<string, unknown>>)?.data;
    const acceptance = isRecord(data?.presigned_acceptance)
      ? data.presigned_acceptance.acceptance_token
      : undefined;
    const personalAuth = isRecord(data?.presigned_personal_data_auth)
      ? data.presigned_personal_data_auth.acceptance_token
      : undefined;

    if (typeof acceptance !== 'string' || typeof personalAuth !== 'string') {
      this.logger.warn('Wompi merchant response without acceptance tokens');
      return null;
    }
    return { acceptance, personalAuth };
  }

  private toTransactionResult(
    outcome: HttpOutcome,
  ): Result<GatewayTransactionResult, ServiceUnavailableError> {
    if (outcome.kind !== 'ok') return Result.fail(unavailable());

    const data = (outcome.body as WompiResponse<WompiTransactionData>)?.data;
    if (!isRecord(data) || typeof data.id !== 'string') {
      this.logger.warn('Wompi transaction response without id');
      return Result.fail(unavailable());
    }
    return Result.ok({
      gatewayTransactionId: data.id,
      status: mapWompiStatus(data.status),
      statusMessage:
        typeof data.status_message === 'string' ? data.status_message : null,
    });
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    options: { token?: string; body?: unknown },
  ): Promise<HttpOutcome> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    let response: Response;
    try {
      response = await fetch(`${this.config.baseUrl}${path}`, {
        method,
        headers,
        body:
          options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'unknown';
      this.logger.warn(
        `Wompi ${method} ${this.safePath(path)} failed: ${reason}`,
      );
      return { kind: 'unavailable', reason };
    }

    if (response.status >= 400 && response.status < 500) {
      const detail = await this.errorDetail(response);
      this.logger.warn(
        `Wompi ${method} ${this.safePath(path)} responded ${response.status}${detail}`,
      );
      return { kind: 'client-error', status: response.status };
    }
    if (!response.ok) {
      this.logger.warn(
        `Wompi ${method} ${this.safePath(path)} responded ${response.status}`,
      );
      return { kind: 'unavailable', reason: `HTTP ${response.status}` };
    }

    try {
      return { kind: 'ok', body: await response.json() };
    } catch {
      this.logger.warn(`Wompi ${method} ${this.safePath(path)} invalid JSON`);
      return { kind: 'unavailable', reason: 'invalid JSON' };
    }
  }

  /**
   * Wompi error bodies look like { error: { type, messages: { field: [...] } } }. Only the type
   * and the field names are kept: the messages can echo card data, so they are never logged.
   */
  private async errorDetail(response: Response): Promise<string> {
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return '';
    }
    const error = isRecord(body) ? body.error : undefined;
    if (!isRecord(error)) return '';

    const type = typeof error.type === 'string' ? ` ${error.type}` : '';
    const fields = isRecord(error.messages)
      ? ` [${Object.keys(error.messages).join(', ')}]`
      : '';
    return `${type}${fields}`;
  }

  /** Avoids writing the public key into logs. */
  private safePath(path: string): string {
    return path.startsWith('/merchants/') ? '/merchants/:key' : path;
  }
}
