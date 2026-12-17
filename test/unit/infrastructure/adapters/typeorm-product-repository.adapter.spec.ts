import type { Repository } from 'typeorm';
import {
  TypeOrmProductRepositoryAdapter,
  escapeLikePattern,
} from '@infrastructure/adapters/typeorm-product-repository.adapter';
import type { ProductOrmEntity } from '@infrastructure/persistence/product.orm-entity';

const entity = (overrides: Partial<ProductOrmEntity> = {}): ProductOrmEntity =>
  Object.assign(
    {
      id: '6f1c0000-0000-4000-8000-000000000001',
      sku: 'CAM-001',
      name: 'Camisa algodón',
      description: 'Camisa 100% algodón',
      price: 89900,
      stock: 12,
      imageUrl: 'https://example.com/cam-001.png',
    },
    overrides,
  );

const createQueryBuilderMock = (result: [ProductOrmEntity[], number]) => {
  const qb = {
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    addOrderBy: jest.fn(),
    skip: jest.fn(),
    take: jest.fn(),
    getManyAndCount: jest.fn().mockResolvedValue(result),
  };
  qb.andWhere.mockReturnValue(qb);
  qb.orderBy.mockReturnValue(qb);
  qb.addOrderBy.mockReturnValue(qb);
  qb.skip.mockReturnValue(qb);
  qb.take.mockReturnValue(qb);
  return qb;
};

describe('TypeOrmProductRepositoryAdapter', () => {
  const setup = (result: [ProductOrmEntity[], number] = [[], 0]) => {
    const qb = createQueryBuilderMock(result);
    const createQueryBuilder = jest.fn().mockReturnValue(qb);
    const adapter = new TypeOrmProductRepositoryAdapter({
      createQueryBuilder,
    } as unknown as Repository<ProductOrmEntity>);
    return { adapter, qb, createQueryBuilder };
  };

  it('applies no filter when none is present', async () => {
    const { adapter, qb, createQueryBuilder } = setup();

    await adapter.findPage({}, { page: 1, limit: 5 });

    expect(createQueryBuilder).toHaveBeenCalledWith('product');
    expect(qb.andWhere).not.toHaveBeenCalled();
  });

  const FILTER_CONDITION =
    "(product.sku ILIKE :filter ESCAPE '\\' OR " +
    "product.name ILIKE :filter ESCAPE '\\' OR " +
    "product.description ILIKE :filter ESCAPE '\\')";

  it('applies one parameterized ILIKE over sku, name and description combined with OR', async () => {
    const { adapter, qb } = setup();

    await adapter.findPage({ filter: 'camisa' }, { page: 1, limit: 5 });

    expect(qb.andWhere).toHaveBeenCalledTimes(1);
    expect(qb.andWhere).toHaveBeenCalledWith(FILTER_CONDITION, {
      filter: '%camisa%',
    });
  });

  it('escapes LIKE wildcards in the filter', async () => {
    const { adapter, qb } = setup();

    await adapter.findPage({ filter: '50%_off\\' }, { page: 1, limit: 5 });

    expect(qb.andWhere).toHaveBeenCalledWith(FILTER_CONDITION, {
      filter: '%50\\%\\_off\\\\%',
    });
  });

  it('orders by name and id and paginates with the right offset', async () => {
    const { adapter, qb } = setup();

    await adapter.findPage({}, { page: 3, limit: 5 });

    expect(qb.orderBy).toHaveBeenCalledWith('product.name', 'ASC');
    expect(qb.addOrderBy).toHaveBeenCalledWith('product.id', 'ASC');
    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(qb.take).toHaveBeenCalledWith(5);
  });

  it('maps entities to domain products and returns the total count', async () => {
    const { adapter } = setup([[entity()], 12]);

    const result = await adapter.findPage({}, { page: 1, limit: 5 });

    expect(result).toEqual({
      items: [
        {
          id: '6f1c0000-0000-4000-8000-000000000001',
          sku: 'CAM-001',
          name: 'Camisa algodón',
          description: 'Camisa 100% algodón',
          price: 89900,
          stock: 12,
          imageUrl: 'https://example.com/cam-001.png',
        },
      ],
      totalItems: 12,
    });
  });

  it('propagates database errors', async () => {
    const { adapter, qb } = setup();
    qb.getManyAndCount.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(adapter.findPage({}, { page: 1, limit: 5 })).rejects.toThrow(
      'ECONNREFUSED',
    );
  });
});

describe('escapeLikePattern', () => {
  it.each([
    ['%', '\\%'],
    ['_', '\\_'],
    ['\\', '\\\\'],
    ['camisa', 'camisa'],
  ])('escapes %p as %p', (input, expected) => {
    expect(escapeLikePattern(input)).toBe(expected);
  });
});

describe('TypeOrmProductRepositoryAdapter.findById', () => {
  const setup = (found: ProductOrmEntity | null) => {
    const findOneBy = jest.fn().mockResolvedValue(found);
    const adapter = new TypeOrmProductRepositoryAdapter({
      findOneBy,
    } as unknown as Repository<ProductOrmEntity>);
    return { adapter, findOneBy };
  };

  it('returns the mapped product when it exists', async () => {
    const { adapter, findOneBy } = setup(entity());

    await expect(
      adapter.findById('6f1c0000-0000-4000-8000-000000000001'),
    ).resolves.toMatchObject({ sku: 'CAM-001', price: 89900, stock: 12 });
    expect(findOneBy).toHaveBeenCalledWith({
      id: '6f1c0000-0000-4000-8000-000000000001',
    });
  });

  it('returns null when it does not exist', async () => {
    const { adapter } = setup(null);

    await expect(adapter.findById('missing')).resolves.toBeNull();
  });
});
