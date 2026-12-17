import { ServiceUnavailableError, ValidationError } from '@domain/errors';
import type { Product } from '@domain/models/product';
import type { ProductRepositoryPort } from '@domain/ports/product-repository.port';
import { ListProductsUseCase } from '@application/use-cases/list-products.use-case';

const product = (overrides: Partial<Product> = {}): Product => ({
  id: '6f1c0000-0000-4000-8000-000000000001',
  sku: 'CAM-001',
  name: 'Camisa algodón',
  description: 'Camisa 100% algodón',
  price: 89900,
  stock: 12,
  imageUrl: 'https://example.com/cam-001.png',
  ...overrides,
});

describe('ListProductsUseCase', () => {
  let findPage: jest.MockedFunction<ProductRepositoryPort['findPage']>;
  let useCase: ListProductsUseCase;

  beforeEach(() => {
    findPage = jest.fn();
    const port: ProductRepositoryPort = { findPage, findById: jest.fn() };
    useCase = new ListProductsUseCase(port);
  });

  it('returns the page of products with its meta', async () => {
    const items = [product()];
    findPage.mockResolvedValue({ items, totalItems: 12 });

    const result = await useCase.execute({}, { page: 1, limit: 5 });

    expect(result.isOk() && result.value).toEqual({
      items,
      meta: { page: 1, limit: 5, totalItems: 12, totalPages: 3 },
    });
    expect(findPage).toHaveBeenCalledWith({}, { page: 1, limit: 5 });
  });

  it('returns totalPages 0 when there are no results', async () => {
    findPage.mockResolvedValue({ items: [], totalItems: 0 });

    const result = await useCase.execute({}, { page: 1, limit: 5 });

    expect(result.isOk() && result.value.meta).toEqual({
      page: 1,
      limit: 5,
      totalItems: 0,
      totalPages: 0,
    });
  });

  it('returns an empty page when page is beyond totalPages', async () => {
    findPage.mockResolvedValue({ items: [], totalItems: 7 });

    const result = await useCase.execute({}, { page: 4, limit: 5 });

    expect(result.isOk() && result.value).toEqual({
      items: [],
      meta: { page: 4, limit: 5, totalItems: 7, totalPages: 2 },
    });
  });

  it('trims the filter before passing it to the port', async () => {
    findPage.mockResolvedValue({ items: [], totalItems: 0 });

    await useCase.execute({ filter: '  camisa ' }, { page: 2, limit: 10 });

    expect(findPage).toHaveBeenCalledWith(
      { filter: 'camisa' },
      { page: 2, limit: 10 },
    );
  });

  it.each(['', '   ', undefined])(
    'drops the filter when it is %p',
    async (filter) => {
      findPage.mockResolvedValue({ items: [], totalItems: 0 });

      await useCase.execute({ filter }, { page: 1, limit: 5 });

      expect(findPage).toHaveBeenCalledWith({}, { page: 1, limit: 5 });
    },
  );

  it.each([
    { page: 0, limit: 5 },
    { page: -1, limit: 5 },
    { page: 1.5, limit: 5 },
    { page: Number.NaN, limit: 5 },
    { page: 1, limit: 0 },
    { page: 1, limit: 51 },
    { page: 1, limit: 2.5 },
  ])('fails with INVALID_PAGINATION for %p', async (pageRequest) => {
    const result = await useCase.execute({}, pageRequest);

    expect(result.isFail()).toBe(true);
    if (result.isFail()) {
      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.code).toBe('INVALID_PAGINATION');
    }
    expect(findPage).not.toHaveBeenCalled();
  });

  it('accepts the maximum limit', async () => {
    findPage.mockResolvedValue({ items: [], totalItems: 0 });

    const result = await useCase.execute({}, { page: 1, limit: 50 });

    expect(result.isOk()).toBe(true);
  });

  it('returns DATABASE_UNAVAILABLE instead of throwing when the port throws', async () => {
    findPage.mockRejectedValue(new Error('ECONNREFUSED'));

    const result = await useCase.execute({}, { page: 1, limit: 5 });

    expect(result.isFail()).toBe(true);
    if (result.isFail()) {
      expect(result.error).toBeInstanceOf(ServiceUnavailableError);
      expect(result.error.code).toBe('DATABASE_UNAVAILABLE');
    }
  });
});
