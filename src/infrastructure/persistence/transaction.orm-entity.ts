import { Column, Entity, PrimaryColumn } from 'typeorm';
import type { CardBrand, TransactionStatus } from '@domain/models/transaction';
import { bigintToNumberTransformer } from './product.orm-entity';

export const TRANSACTION_STATUS_VALUES: TransactionStatus[] = [
  'PENDING',
  'APPROVED',
  'DECLINED',
  'VOIDED',
  'ERROR',
];

export const CARD_BRAND_VALUES: CardBrand[] = ['VISA', 'MASTERCARD'];

@Entity('transactions')
export class TransactionOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 40, unique: true })
  reference!: string;

  @Column({ name: 'customer_id', type: 'uuid' })
  customerId!: string;

  @Column({ name: 'product_id', type: 'uuid' })
  productId!: string;

  @Column({ type: 'integer' })
  quantity!: number;

  @Column({
    name: 'product_amount',
    type: 'bigint',
    transformer: bigintToNumberTransformer,
  })
  productAmount!: number;

  @Column({
    name: 'base_fee',
    type: 'bigint',
    transformer: bigintToNumberTransformer,
  })
  baseFee!: number;

  /** Delivery fee; the column is named `delivery`. */
  @Column({
    name: 'delivery',
    type: 'bigint',
    transformer: bigintToNumberTransformer,
  })
  deliveryFee!: number;

  @Column({
    name: 'total_amount',
    type: 'bigint',
    transformer: bigintToNumberTransformer,
  })
  totalAmount!: number;

  @Column({ type: 'varchar', length: 3 })
  currency!: 'COP';

  @Column({
    type: 'enum',
    enum: TRANSACTION_STATUS_VALUES,
    enumName: 'transaction_status',
  })
  status!: TransactionStatus;

  @Column({ name: 'status_message', type: 'varchar', nullable: true })
  statusMessage!: string | null;

  @Column({
    name: 'gateway_transaction_id',
    type: 'varchar',
    nullable: true,
    unique: true,
  })
  gatewayTransactionId!: string | null;

  @Column({ name: 'payment_method_type', type: 'varchar', length: 20 })
  paymentMethodType!: string;

  @Column({
    name: 'card_brand',
    type: 'enum',
    enum: CARD_BRAND_VALUES,
    enumName: 'card_brand',
  })
  cardBrand!: CardBrand;

  @Column({ name: 'card_last_four', type: 'varchar', length: 4 })
  cardLastFour!: string;

  @Column({ type: 'integer' })
  installments!: number;

  @Column({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @Column({ name: 'finalized_at', type: 'timestamptz', nullable: true })
  finalizedAt!: Date | null;
}
