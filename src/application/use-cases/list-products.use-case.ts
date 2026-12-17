import { ServiceUnavailableError, ValidationError } from '@domain/errors';
import { Result } from '@domain/result';
import {
  MAX_PAGE_LIMIT,
  type Page,
  type PageRequest,
} from '@domain/models/pagination';
import type { Product, ProductFilters } from '@domain/models/product';
import type { ProductRepositoryPort } from '@domain/ports/product-repository.port';

type ListProductsError = ValidationError | ServiceUnavailableError;

export class ListProductsUseCase {
  constructor(private readonly products: ProductRepositoryPort) {}

  async execute(
    filters: ProductFilters,
    pageRequest: PageRequest,
  ): Promise<Result<Page<Product>, ListProductsError>> {
    return this.validatePageRequest(pageRequest).flatMapAsync((page) =>
      this.findPage(this.normalizeFilters(filters), page),
    );
  }

  private validatePageRequest(
    pageRequest: PageRequest,
  ): Result<PageRequest, ValidationError> {
    const { page, limit } = pageRequest;
    const validPage = Number.isInteger(page) && page >= 1;
    const validLimit =
      Number.isInteger(limit) && limit >= 1 && limit <= MAX_PAGE_LIMIT;

    if (!validPage || !validLimit) {
      return Result.fail(
        new ValidationError(
          `page must be an integer >= 1 and limit an integer between 1 and ${MAX_PAGE_LIMIT}`,
          'INVALID_PAGINATION',
        ),
      );
    }
    return Result.ok(pageRequest);
  }

  private normalizeFilters(filters: ProductFilters): ProductFilters {
    const filter = filters.filter?.trim();
    return filter ? { filter } : {};
  }

  private async findPage(
    filters: ProductFilters,
    pageRequest: PageRequest,
  ): Promise<Result<Page<Product>, ServiceUnavailableError>> {
    try {
      const { items, totalItems } = await this.products.findPage(
        filters,
        pageRequest,
      );
      return Result.ok({
        items,
        meta: {
          page: pageRequest.page,
          limit: pageRequest.limit,
          totalItems,
          totalPages: Math.ceil(totalItems / pageRequest.limit),
        },
      });
    } catch {
      return Result.fail(
        new ServiceUnavailableError(
          'Database is unavailable',
          'DATABASE_UNAVAILABLE',
        ),
      );
    }
  }
}
