import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { PageRequest } from '@domain/models/pagination';
import type { Product, ProductFilters } from '@domain/models/product';
import type { ProductRepositoryPort } from '@domain/ports/product-repository.port';
import { ProductOrmEntity } from '@infrastructure/persistence/product.orm-entity';

const SEARCHABLE_COLUMNS = ['sku', 'name', 'description'] as const;

/** Escapes LIKE wildcards so they are matched literally (used with ESCAPE '\'). */
export const escapeLikePattern = (value: string): string =>
  value.replace(/[\\%_]/g, (char) => `\\${char}`);

const toProduct = (entity: ProductOrmEntity): Product => ({
  id: entity.id,
  sku: entity.sku,
  name: entity.name,
  description: entity.description,
  price: entity.price,
  stock: entity.stock,
  imageUrl: entity.imageUrl,
});

@Injectable()
export class TypeOrmProductRepositoryAdapter implements ProductRepositoryPort {
  constructor(
    @InjectRepository(ProductOrmEntity)
    private readonly repository: Repository<ProductOrmEntity>,
  ) {}

  async findPage(
    filters: ProductFilters,
    { page, limit }: PageRequest,
  ): Promise<{ items: Product[]; totalItems: number }> {
    const query = this.repository.createQueryBuilder('product');

    if (filters.filter) {
      const condition = SEARCHABLE_COLUMNS.map(
        (column) => `product.${column} ILIKE :filter ESCAPE '\\'`,
      ).join(' OR ');
      query.andWhere(`(${condition})`, {
        filter: `%${escapeLikePattern(filters.filter)}%`,
      });
    }

    const [entities, totalItems] = await query
      .orderBy('product.name', 'ASC')
      .addOrderBy('product.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return { items: entities.map(toProduct), totalItems };
  }

  async findById(id: string): Promise<Product | null> {
    const entity = await this.repository.findOneBy({ id });
    return entity ? toProduct(entity) : null;
  }
}
