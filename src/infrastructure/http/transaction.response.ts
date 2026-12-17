import { ApiProperty } from '@nestjs/swagger';
import type { DeliveryStatus } from '@domain/models/delivery';
import type {
  CardBrand,
  Transaction,
  TransactionStatus,
} from '@domain/models/transaction';

export class TransactionAmountsResponse {
  @ApiProperty({ type: 'integer', example: 89900 })
  productAmount!: number;

  @ApiProperty({ type: 'integer', example: 3000 })
  baseFee!: number;

  @ApiProperty({ type: 'integer', example: 12000 })
  deliveryFee!: number;

  @ApiProperty({ type: 'integer', example: 104900 })
  totalAmount!: number;
}

export class TransactionDeliveryResponse {
  @ApiProperty({
    format: 'uuid',
    example: '9a2d4c1e-0000-4000-8000-000000000001',
  })
  id!: string;

  @ApiProperty({
    enum: ['PENDING', 'ASSIGNED', 'SHIPPED', 'DELIVERED', 'CANCELLED'],
    example: 'PENDING',
  })
  status!: DeliveryStatus;
}

export class TransactionResponse {
  @ApiProperty({
    format: 'uuid',
    example: '0b7e3f2a-0000-4000-8000-000000000001',
  })
  id!: string;

  @ApiProperty({ example: 'TX-20261216-AB12CD34' })
  reference!: string;

  @ApiProperty({
    enum: ['PENDING', 'APPROVED', 'DECLINED', 'VOIDED', 'ERROR'],
    example: 'PENDING',
  })
  status!: TransactionStatus;

  @ApiProperty({ type: String, nullable: true, example: null })
  statusMessage!: string | null;

  @ApiProperty({
    format: 'uuid',
    example: '6f1c2a4e-3b7d-4c1a-9f2e-8d5b6a7c9e01',
  })
  productId!: string;

  @ApiProperty({ type: 'integer', example: 1 })
  quantity!: number;

  @ApiProperty({ type: TransactionAmountsResponse })
  amounts!: TransactionAmountsResponse;

  @ApiProperty({ enum: ['COP'], example: 'COP' })
  currency!: 'COP';

  @ApiProperty({ enum: ['VISA', 'MASTERCARD'], example: 'VISA' })
  cardBrand!: CardBrand;

  @ApiProperty({ example: '4242' })
  cardLastFour!: string;

  @ApiProperty({ type: 'integer', example: 1 })
  installments!: number;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: null,
  })
  finalizedAt!: string | null;

  @ApiProperty({ type: TransactionDeliveryResponse })
  delivery!: TransactionDeliveryResponse;
}

export const toTransactionResponse = (
  transaction: Transaction,
): TransactionResponse => ({
  id: transaction.id,
  reference: transaction.reference,
  status: transaction.status,
  statusMessage: transaction.statusMessage,
  productId: transaction.productId,
  quantity: transaction.quantity,
  amounts: { ...transaction.amounts },
  currency: transaction.currency,
  cardBrand: transaction.cardBrand,
  cardLastFour: transaction.cardLastFour,
  installments: transaction.installments,
  createdAt: transaction.createdAt.toISOString(),
  finalizedAt: transaction.finalizedAt?.toISOString() ?? null,
  delivery: {
    id: transaction.delivery.id,
    status: transaction.delivery.status,
  },
});
