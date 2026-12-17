import { Column, Entity, PrimaryColumn, type ValueTransformer } from 'typeorm';

/** `pg` returns BIGINT as string; COP prices fit in Number.MAX_SAFE_INTEGER. */
export const bigintToNumberTransformer: ValueTransformer = {
  to: (value: number | null | undefined) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};

@Entity('products')
export class ProductOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 40, unique: true })
  sku!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'text' })
  description!: string;

  @Column({ type: 'bigint', transformer: bigintToNumberTransformer })
  price!: number;

  @Column({ type: 'integer', default: 0 })
  stock!: number;

  @Column({ name: 'image_url', type: 'varchar', length: 500 })
  imageUrl!: string;
}
