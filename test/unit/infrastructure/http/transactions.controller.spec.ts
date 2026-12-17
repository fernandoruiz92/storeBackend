import { HttpException, HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import { CreateTransactionUseCase } from '@application/use-cases/create-transaction.use-case';
import { GetTransactionUseCase } from '@application/use-cases/get-transaction.use-case';
import {
  NotFoundError,
  ValidationError as DomainValidationError,
} from '@domain/errors';
import type { Transaction } from '@domain/models/transaction';
import { Result } from '@domain/result';
import { CreateTransactionRequestDto } from '@infrastructure/http/create-transaction.request.dto';
import { TransactionsController } from '@infrastructure/http/transactions.controller';

const TX_ID = '0b7e0000-0000-4000-8000-000000000001';

const transaction: Transaction = {
  id: TX_ID,
  reference: 'TX-20261216-AB12CD34',
  customerId: 'c1',
  productId: '6f1c0000-0000-4000-8000-000000000001',
  quantity: 1,
  amounts: {
    productAmount: 89900,
    baseFee: 3000,
    deliveryFee: 12000,
    totalAmount: 104900,
  },
  currency: 'COP',
  status: 'APPROVED',
  statusMessage: null,
  gatewayTransactionId: 'wompi-1',
  cardBrand: 'VISA',
  cardLastFour: '4242',
  installments: 1,
  createdAt: new Date('2026-12-16T15:00:00.000Z'),
  finalizedAt: new Date('2026-12-16T15:00:05.000Z'),
  delivery: {
    id: 'd1',
    status: 'ASSIGNED',
    recipientName: 'Ana',
    phoneNumber: '3001234567',
    addressLine1: 'Calle 1',
    city: 'Bogotá',
    region: 'Cundinamarca',
    country: 'CO',
  },
};

const expectedResponse = {
  id: TX_ID,
  reference: 'TX-20261216-AB12CD34',
  status: 'APPROVED',
  statusMessage: null,
  productId: '6f1c0000-0000-4000-8000-000000000001',
  quantity: 1,
  amounts: {
    productAmount: 89900,
    baseFee: 3000,
    deliveryFee: 12000,
    totalAmount: 104900,
  },
  currency: 'COP',
  cardBrand: 'VISA',
  cardLastFour: '4242',
  installments: 1,
  createdAt: '2026-12-16T15:00:00.000Z',
  finalizedAt: '2026-12-16T15:00:05.000Z',
  delivery: { id: 'd1', status: 'ASSIGNED' },
};

const validBody = (): Record<string, unknown> => ({
  productId: '6f1c0000-0000-4000-8000-000000000001',
  quantity: 1,
  amounts: {
    productAmount: 89900,
    baseFee: 3000,
    deliveryFee: 12000,
    totalAmount: 104900,
  },
  customer: {
    fullName: 'Ana Pérez',
    email: ' Ana@Example.com ',
    phoneNumber: '3001234567',
    legalIdType: 'CC',
    legalId: '1020304050',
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
    phoneNumber: '+573001234567',
    addressLine1: 'Calle 10 # 20-30',
    city: 'Bogotá',
    region: 'Cundinamarca',
    country: 'CO',
    postalCode: '110111',
  },
});

const toDto = (plain: Record<string, unknown>) =>
  plainToInstance(CreateTransactionRequestDto, plain);

describe('TransactionsController', () => {
  let controller: TransactionsController;
  let create: jest.Mock;
  let get: jest.Mock;

  beforeEach(async () => {
    create = jest.fn();
    get = jest.fn();
    const moduleRef = await Test.createTestingModule({
      controllers: [TransactionsController],
      providers: [
        { provide: CreateTransactionUseCase, useValue: { execute: create } },
        { provide: GetTransactionUseCase, useValue: { execute: get } },
      ],
    }).compile();

    controller = moduleRef.get(TransactionsController);
  });

  it('create passes the command to the use case and maps the response', async () => {
    create.mockResolvedValue(Result.ok(transaction));

    const response = await controller.create(toDto(validBody()));

    expect(response).toEqual(expectedResponse);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        productId: '6f1c0000-0000-4000-8000-000000000001',
        quantity: 1,
        customer: expect.objectContaining({
          email: 'ana@example.com',
        }) as unknown,
        card: expect.objectContaining({
          number: '4242424242424242',
        }) as unknown,
      }),
    );
  });

  it('create throws a 400 HttpException for a domain validation error', async () => {
    create.mockResolvedValue(
      Result.fail(new DomainValidationError('bad', 'AMOUNT_MISMATCH')),
    );

    const error = await controller
      .create(toDto(validBody()))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect((error as HttpException).getResponse()).toMatchObject({
      code: 'AMOUNT_MISMATCH',
    });
  });

  it('findOne returns the mapped transaction', async () => {
    get.mockResolvedValue(Result.ok({ ...transaction, finalizedAt: null }));

    await expect(controller.findOne(TX_ID)).resolves.toEqual({
      ...expectedResponse,
      finalizedAt: null,
    });
    expect(get).toHaveBeenCalledWith(TX_ID);
  });

  it('findOne throws a 404 HttpException when it does not exist', async () => {
    get.mockResolvedValue(
      Result.fail(new NotFoundError('nope', 'TRANSACTION_NOT_FOUND')),
    );

    const error = await controller.findOne(TX_ID).catch((e: unknown) => e);

    expect((error as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND);
  });
});

describe('CreateTransactionRequestDto', () => {
  const flatten = (errors: ValidationError[], prefix = ''): string[] =>
    errors.flatMap((error) => {
      const path = `${prefix}${error.property}`;
      return error.children?.length
        ? flatten(error.children, `${path}.`)
        : [path];
    });

  const errorsFor = async (plain: Record<string, unknown>) =>
    flatten(await validate(toDto(plain)));

  const withPart = (
    part: 'amounts' | 'customer' | 'card' | 'delivery',
    patch: Record<string, unknown>,
  ) => {
    const body = validBody();
    body[part] = { ...(body[part] as Record<string, unknown>), ...patch };
    return body;
  };

  it('accepts a valid body and normalizes the email', async () => {
    expect(await errorsFor(validBody())).toEqual([]);
    expect(toDto(validBody()).customer.email).toBe('ana@example.com');
  });

  it('accepts a body without the optional fields', async () => {
    const body = validBody();
    body.customer = {
      fullName: 'Ana',
      email: 'ana@example.com',
      phoneNumber: '3001234567',
    };
    body.delivery = {
      recipientName: 'Ana',
      phoneNumber: '3001234567',
      addressLine1: 'Calle 1',
      city: 'Bogotá',
      region: 'Cundinamarca',
    };

    expect(await errorsFor(body)).toEqual([]);
  });

  it.each([
    [{ productId: 'not-a-uuid' }, 'productId'],
    [{ quantity: 0 }, 'quantity'],
    [{ quantity: 11 }, 'quantity'],
    [{ quantity: 1.5 }, 'quantity'],
    [{ amounts: undefined }, 'amounts'],
    [{ card: undefined }, 'card'],
  ])('rejects %p', async (patch, property) => {
    expect(await errorsFor({ ...validBody(), ...patch })).toContain(property);
  });

  it.each([
    ['amounts', { productAmount: 0 }, 'amounts.productAmount'],
    ['amounts', { baseFee: -1 }, 'amounts.baseFee'],
    ['amounts', { deliveryFee: 1.5 }, 'amounts.deliveryFee'],
    ['amounts', { totalAmount: '104900' }, 'amounts.totalAmount'],
    ['customer', { fullName: '' }, 'customer.fullName'],
    ['customer', { fullName: 'x'.repeat(151) }, 'customer.fullName'],
    ['customer', { email: 'not-an-email' }, 'customer.email'],
    ['customer', { phoneNumber: '123456' }, 'customer.phoneNumber'],
    ['customer', { phoneNumber: '300-123-4567' }, 'customer.phoneNumber'],
    ['customer', { legalIdType: 'XX' }, 'customer.legalIdType'],
    ['customer', { legalId: undefined }, 'customer.legalId'],
    ['customer', { legalId: 'x'.repeat(31) }, 'customer.legalId'],
    ['card', { number: '424242424242424' }, 'card.number'],
    ['card', { number: '4242 4242 4242 4242' }, 'card.number'],
    ['card', { cvc: '12' }, 'card.cvc'],
    ['card', { expMonth: '13' }, 'card.expMonth'],
    ['card', { expMonth: '8' }, 'card.expMonth'],
    ['card', { expYear: '2028' }, 'card.expYear'],
    ['card', { cardHolder: 'ANA' }, 'card.cardHolder'],
    ['card', { installments: 0 }, 'card.installments'],
    ['card', { installments: 37 }, 'card.installments'],
    ['delivery', { addressLine1: 'x'.repeat(201) }, 'delivery.addressLine1'],
    ['delivery', { city: '' }, 'delivery.city'],
    ['delivery', { region: 'x'.repeat(101) }, 'delivery.region'],
    ['delivery', { country: 'co' }, 'delivery.country'],
    ['delivery', { country: 'COL' }, 'delivery.country'],
    ['delivery', { postalCode: 'x'.repeat(11) }, 'delivery.postalCode'],
  ] as const)('rejects %s %p', async (part, patch, path) => {
    expect(await errorsFor(withPart(part, patch))).toContain(path);
  });

  it('requires legalId only when legalIdType is present', async () => {
    const body = withPart('customer', {
      legalIdType: undefined,
      legalId: undefined,
    });

    expect(await errorsFor(body)).toEqual([]);
  });

  it('never echoes the card number or CVC in validation messages', async () => {
    const errors = await validate(
      toDto(withPart('card', { number: '4242424242424241X', cvc: '9999' })),
    );

    const messages = JSON.stringify(
      errors.flatMap((e) => e.children?.map((c) => c.constraints) ?? []),
    );
    expect(messages).not.toContain('4242424242424241X');
    expect(messages).not.toContain('9999');
  });
});
