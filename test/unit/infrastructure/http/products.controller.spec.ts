import { HttpException, HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListProductsUseCase } from '@application/use-cases/list-products.use-case';
import {
  PRODUCT_REPOSITORY_PORT,
  type ProductRepositoryPort,
} from '@domain/ports/product-repository.port';
import { ListProductsQueryDto } from '@infrastructure/http/list-products.query.dto';
import { ProductsController } from '@infrastructure/http/products.controller';

const toQuery = (plain: Record<string, unknown>) =>
  plainToInstance(ListProductsQueryDto, plain);

describe('ProductsController', () => {
  let controller: ProductsController;
  let findPage: jest.MockedFunction<ProductRepositoryPort['findPage']>;

  beforeEach(async () => {
    findPage = jest.fn();
    const port: ProductRepositoryPort = { findPage, findById: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      controllers: [ProductsController],
      providers: [
        { provide: PRODUCT_REPOSITORY_PORT, useValue: port },
        {
          provide: ListProductsUseCase,
          inject: [PRODUCT_REPOSITORY_PORT],
          useFactory: (products: ProductRepositoryPort) =>
            new ListProductsUseCase(products),
        },
      ],
    }).compile();

    controller = moduleRef.get(ProductsController);
  });

  it('returns the page of products using the default pagination', async () => {
    findPage.mockResolvedValue({ items: [], totalItems: 0 });

    await expect(controller.list(toQuery({}))).resolves.toEqual({
      items: [],
      meta: { page: 1, limit: 5, totalItems: 0, totalPages: 0 },
    });
    expect(findPage).toHaveBeenCalledWith({}, { page: 1, limit: 5 });
  });

  it('passes filters and pagination to the use case', async () => {
    findPage.mockResolvedValue({ items: [], totalItems: 0 });

    await controller.list(
      toQuery({ page: '2', limit: '10', filter: 'camisa' }),
    );

    expect(findPage).toHaveBeenCalledWith(
      { filter: 'camisa' },
      { page: 2, limit: 10 },
    );
  });

  it('throws a 503 HttpException when the repository fails', async () => {
    findPage.mockRejectedValue(new Error('ECONNREFUSED'));

    const error = await controller.list(toQuery({})).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    expect((error as HttpException).getResponse()).toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });
  });
});

describe('ListProductsQueryDto', () => {
  const errorsFor = async (plain: Record<string, unknown>) =>
    (await validate(toQuery(plain))).map((error) => error.property);

  it('applies defaults page 1 and limit 5', () => {
    expect(toQuery({})).toMatchObject({ page: 1, limit: 5 });
  });

  it('converts numeric strings and trims the filter', async () => {
    const query = toQuery({ page: '3', limit: '50', filter: '  camisa ' });

    expect(query).toMatchObject({ page: 3, limit: 50, filter: 'camisa' });
    expect(
      await errorsFor({ page: '3', limit: '50', filter: 'x'.repeat(200) }),
    ).toEqual([]);
  });

  it.each([
    [{ page: '0' }, 'page'],
    [{ page: 'abc' }, 'page'],
    [{ page: '1.5' }, 'page'],
    [{ limit: '0' }, 'limit'],
    [{ limit: '51' }, 'limit'],
    [{ filter: 'x'.repeat(201) }, 'filter'],
    [{ filter: ['a', 'b'] }, 'filter'],
  ])('rejects %p', async (plain, property) => {
    expect(await errorsFor(plain)).toContain(property);
  });
});
