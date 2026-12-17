import { createHash } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { ServiceUnavailableError, ValidationError } from '@domain/errors';
import type { PaymentCard } from '@domain/models/payment-card';
import {
  WompiPaymentGatewayAdapter,
  integritySignature,
  mapWompiStatus,
} from '@infrastructure/adapters/wompi-payment-gateway.adapter';
import type { WompiConfig } from '@infrastructure/config/configuration';

const config: WompiConfig = {
  baseUrl: 'https://wompi.test/v1',
  publicKey: 'pub_test',
  privateKey: 'prv_test',
  integritySecret: 'integrity_secret',
  timeoutMs: 1234,
};

const card: PaymentCard = {
  number: '4242424242424242',
  cvc: '123',
  expMonth: '08',
  expYear: '28',
  cardHolder: 'ANA PEREZ',
  installments: 1,
};

const jsonResponse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const merchantResponse = () =>
  jsonResponse(200, {
    data: {
      presigned_acceptance: { acceptance_token: 'acc-token' },
      presigned_personal_data_auth: { acceptance_token: 'personal-token' },
    },
  });

const createInput = {
  reference: 'TX-20261216-AB12CD34',
  amountInCents: 10490000,
  currency: 'COP' as const,
  customerEmail: 'ana@example.com',
  cardToken: 'tok_test_1',
  installments: 3,
};

type FetchCall = [string, RequestInit];

describe('WompiPaymentGatewayAdapter', () => {
  let fetchMock: jest.SpyInstance;
  let warn: jest.SpyInstance;
  let adapter: WompiPaymentGatewayAdapter;

  beforeEach(() => {
    fetchMock = jest.spyOn(global, 'fetch');
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    adapter = new WompiPaymentGatewayAdapter({
      getOrThrow: () => config,
    } as unknown as ConfigService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const call = (index: number) => fetchMock.mock.calls[index] as FetchCall;
  const headersOf = (index: number) =>
    call(index)[1].headers as Record<string, string>;
  const bodyOf = (index: number) =>
    JSON.parse(call(index)[1].body as string) as Record<string, unknown>;

  describe('tokenizeCard', () => {
    it('posts the card with the public key and returns the token', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(201, { status: 'CREATED', data: { id: 'tok_1' } }),
      );

      const result = await adapter.tokenizeCard(card);

      expect(result.isOk() && result.value).toBe('tok_1');
      expect(call(0)[0]).toBe('https://wompi.test/v1/tokens/cards');
      expect(call(0)[1].method).toBe('POST');
      expect(call(0)[1].signal).toBeInstanceOf(AbortSignal);
      expect(headersOf(0).Authorization).toBe('Bearer pub_test');
      expect(bodyOf(0)).toEqual({
        number: '4242424242424242',
        cvc: '123',
        exp_month: '08',
        exp_year: '28',
        card_holder: 'ANA PEREZ',
      });
    });

    it('returns CARD_TOKENIZATION_FAILED on a 4xx and never logs the card', async () => {
      fetchMock.mockResolvedValue(jsonResponse(422, { error: 'invalid' }));

      const result = await adapter.tokenizeCard(card);

      expect(result.isFail() && result.error).toBeInstanceOf(ValidationError);
      expect(result.isFail() && result.error.code).toBe(
        'CARD_TOKENIZATION_FAILED',
      );
      const logged = JSON.stringify(warn.mock.calls);
      expect(logged).not.toContain('4242424242424242');
      expect(logged).not.toContain('"123"');
    });

    it('logs the Wompi error type and field names but not their messages', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(422, {
          error: {
            type: 'INPUT_VALIDATION_ERROR',
            messages: {
              number: ['4242424242424242 is not valid'],
              exp_year: ['must be in the future'],
            },
          },
        }),
      );

      await adapter.tokenizeCard(card);

      expect(warn).toHaveBeenCalledWith(
        'Wompi POST /tokens/cards responded 422 INPUT_VALIDATION_ERROR [number, exp_year]',
      );
      const logged = JSON.stringify(warn.mock.calls);
      expect(logged).not.toContain('4242424242424242');
      expect(logged).not.toContain('must be in the future');
    });

    it('logs only the status when the 4xx body is not JSON', async () => {
      fetchMock.mockResolvedValue(
        new Response('Unauthorized', { status: 401 }),
      );

      const result = await adapter.tokenizeCard(card);

      expect(result.isFail() && result.error.code).toBe(
        'CARD_TOKENIZATION_FAILED',
      );
      expect(warn).toHaveBeenCalledWith(
        'Wompi POST /tokens/cards responded 401',
      );
    });

    it.each([
      ['a 5xx', () => fetchMock.mockResolvedValue(jsonResponse(503, {}))],
      [
        'a network error',
        () => fetchMock.mockRejectedValue(new TypeError('fetch failed')),
      ],
      [
        'a timeout',
        () =>
          fetchMock.mockRejectedValue(
            new DOMException('timed out', 'TimeoutError'),
          ),
      ],
      [
        'invalid JSON',
        () =>
          fetchMock.mockResolvedValue(new Response('<html>', { status: 200 })),
      ],
      [
        'a body without id',
        () => fetchMock.mockResolvedValue(jsonResponse(201, { data: {} })),
      ],
    ])('returns GATEWAY_UNAVAILABLE on %s', async (_label, arrange) => {
      arrange();

      const result = await adapter.tokenizeCard(card);

      expect(result.isFail() && result.error).toBeInstanceOf(
        ServiceUnavailableError,
      );
      expect(result.isFail() && result.error.code).toBe('GATEWAY_UNAVAILABLE');
    });
  });

  describe('createTransaction', () => {
    it('gets acceptance tokens and posts a signed transaction with the private key', async () => {
      fetchMock.mockResolvedValueOnce(merchantResponse()).mockResolvedValueOnce(
        jsonResponse(201, {
          data: { id: 'wompi-1', status: 'PENDING', status_message: null },
        }),
      );

      const result = await adapter.createTransaction(createInput);

      expect(result.isOk() && result.value).toEqual({
        gatewayTransactionId: 'wompi-1',
        status: 'PENDING',
        statusMessage: null,
      });
      expect(call(0)[0]).toBe('https://wompi.test/v1/merchants/pub_test');
      expect(call(0)[1].method).toBe('GET');
      expect(headersOf(0).Authorization).toBeUndefined();

      expect(call(1)[0]).toBe('https://wompi.test/v1/transactions');
      expect(headersOf(1).Authorization).toBe('Bearer prv_test');
      expect(bodyOf(1)).toEqual({
        amount_in_cents: 10490000,
        currency: 'COP',
        signature: createHash('sha256')
          .update('TX-20261216-AB12CD3410490000COPintegrity_secret')
          .digest('hex'),
        customer_email: 'ana@example.com',
        reference: 'TX-20261216-AB12CD34',
        acceptance_token: 'acc-token',
        accept_personal_auth: 'personal-token',
        payment_method: { type: 'CARD', token: 'tok_test_1', installments: 3 },
      });
    });

    it('fails without calling /transactions when acceptance tokens are missing', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: {} }));

      const result = await adapter.createTransaction(createInput);

      expect(result.isFail() && result.error.code).toBe('GATEWAY_UNAVAILABLE');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('fails when the merchant endpoint is down', async () => {
      fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));

      const result = await adapter.createTransaction(createInput);

      expect(result.isFail() && result.error.code).toBe('GATEWAY_UNAVAILABLE');
    });

    it.each([400, 401, 404, 409, 422, 429])(
      'fails with GATEWAY_REJECTED when /transactions responds %i',
      async (status) => {
        fetchMock
          .mockResolvedValueOnce(merchantResponse())
          .mockResolvedValueOnce(jsonResponse(status, {}));

        const result = await adapter.createTransaction(createInput);

        expect(result.isFail() && result.error.code).toBe('GATEWAY_REJECTED');
      },
    );

    it.each([
      ['408', () => Promise.resolve(jsonResponse(408, {}))],
      ['500', () => Promise.resolve(jsonResponse(500, {}))],
      ['503', () => Promise.resolve(jsonResponse(503, {}))],
      ['network error', () => Promise.reject(new TypeError('fetch failed'))],
      [
        'timeout',
        () => Promise.reject(new DOMException('timed out', 'TimeoutError')),
      ],
      [
        'invalid JSON',
        () => Promise.resolve(new Response('<html>', { status: 201 })),
      ],
      ['no id', () => Promise.resolve(jsonResponse(201, { data: {} }))],
    ])(
      'fails with GATEWAY_OUTCOME_UNKNOWN when /transactions ends in: %s',
      async (_label, answer) => {
        fetchMock
          .mockResolvedValueOnce(merchantResponse())
          .mockImplementationOnce(answer);

        const result = await adapter.createTransaction(createInput);

        expect(result.isFail() && result.error.code).toBe(
          'GATEWAY_OUTCOME_UNKNOWN',
        );
      },
    );
  });

  describe('getTransaction', () => {
    it('queries the transaction with the private key and maps the status', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(200, {
          data: {
            id: 'wompi-1',
            status: 'DECLINED',
            status_message: 'Fondos insuficientes',
          },
        }),
      );

      const result = await adapter.getTransaction('wompi-1');

      expect(result.isOk() && result.value).toEqual({
        gatewayTransactionId: 'wompi-1',
        status: 'DECLINED',
        statusMessage: 'Fondos insuficientes',
      });
      expect(call(0)[0]).toBe('https://wompi.test/v1/transactions/wompi-1');
      expect(call(0)[1].method).toBe('GET');
      expect(headersOf(0).Authorization).toBe('Bearer prv_test');
    });

    it('fails when the response has no transaction id', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { data: null }));

      const result = await adapter.getTransaction('wompi-1');

      expect(result.isFail() && result.error.code).toBe('GATEWAY_UNAVAILABLE');
    });
  });
});

describe('WompiPaymentGatewayAdapter.findTransactionByReference', () => {
  const REFERENCE = 'TX-20261216-AB12CD34';
  const adapter = new WompiPaymentGatewayAdapter({
    getOrThrow: () => config,
  } as unknown as ConfigService);
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(global, 'fetch');
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });
  afterEach(() => jest.restoreAllMocks());

  it('searches with the private key and returns the exact match', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        data: [
          { id: 'other', reference: 'TX-OTHER', status: 'DECLINED' },
          { id: 'wompi-1', reference: REFERENCE, status: 'APPROVED' },
        ],
      }),
    );

    const result = await adapter.findTransactionByReference(REFERENCE);

    expect(result.isOk() && result.value).toEqual({
      gatewayTransactionId: 'wompi-1',
      status: 'APPROVED',
      statusMessage: null,
    });
    const [url, init] = fetchMock.mock.calls[0] as FetchCall;
    expect(url).toBe(
      `https://wompi.test/v1/transactions?reference=${REFERENCE}`,
    );
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer prv_test',
    );
  });

  it('returns null for an empty list', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { data: [] }));

    const result = await adapter.findTransactionByReference(REFERENCE);

    expect(result.isOk() && result.value).toBeNull();
  });

  it.each([
    ['404', 404, {}],
    ['401', 401, {}],
    ['500', 500, {}],
    ['a list that ignores the filter', 200, { data: [{ id: 'x' }] }],
    ['an object instead of a list', 200, { data: { id: 'x' } }],
    ['a match without id', 200, { data: [{ reference: REFERENCE }] }],
    ['a null body', 200, null],
  ])('fails, never "not found", on %s', async (_label, status, body) => {
    fetchMock.mockResolvedValue(jsonResponse(status, body));

    const result = await adapter.findTransactionByReference(REFERENCE);

    expect(result.isFail() && result.error.code).toBe('GATEWAY_UNAVAILABLE');
  });
});

describe('mapWompiStatus', () => {
  it.each(['PENDING', 'APPROVED', 'DECLINED', 'VOIDED', 'ERROR'])(
    'keeps %s',
    (status) => {
      expect(mapWompiStatus(status)).toBe(status);
    },
  );

  it.each(['WHATEVER', undefined, 3])('maps %p to PENDING', (status) => {
    expect(mapWompiStatus(status)).toBe('PENDING');
  });
});

describe('integritySignature', () => {
  it('is sha256(reference + amountInCents + currency + secret) in hex', () => {
    expect(integritySignature('ref', 100, 'COP', 'secret')).toBe(
      createHash('sha256').update('ref100COPsecret').digest('hex'),
    );
  });
});
