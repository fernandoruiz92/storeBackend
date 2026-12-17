import { Column, Entity, PrimaryColumn } from 'typeorm';
import type { DeliveryStatus } from '@domain/models/delivery';

export const DELIVERY_STATUS_VALUES: DeliveryStatus[] = [
  'PENDING',
  'ASSIGNED',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
];

@Entity('deliveries')
export class DeliveryOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'transaction_id', type: 'uuid', unique: true })
  transactionId!: string;

  @Column({ name: 'customer_id', type: 'uuid' })
  customerId!: string;

  @Column({ name: 'recipient_name', type: 'varchar', length: 150 })
  recipientName!: string;

  @Column({ name: 'phone_number', type: 'varchar', length: 20 })
  phoneNumber!: string;

  @Column({ name: 'address_line_1', type: 'varchar', length: 200 })
  addressLine1!: string;

  @Column({ type: 'varchar', length: 100 })
  city!: string;

  @Column({ type: 'varchar', length: 100 })
  region!: string;

  @Column({ type: 'varchar', length: 2 })
  country!: string;

  @Column({ name: 'postal_code', type: 'varchar', length: 10, nullable: true })
  postalCode!: string | null;

  @Column({
    type: 'enum',
    enum: DELIVERY_STATUS_VALUES,
    enumName: 'delivery_status',
  })
  status!: DeliveryStatus;

  @Column({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
