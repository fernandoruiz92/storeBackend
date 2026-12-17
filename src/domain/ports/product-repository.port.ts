import type { PageRequest } from '../models/pagination';
import type { Product, ProductFilters } from '../models/product';

export const PRODUCT_REPOSITORY_PORT = Symbol('PRODUCT_REPOSITORY_PORT');

export interface ProductRepositoryPort {
  findPage(
    filters: ProductFilters,
    page: PageRequest,
  ): Promise<{ items: Product[]; totalItems: number }>;
  findById(id: string): Promise<Product | null>;
}
