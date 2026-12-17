import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsDefined,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { LEGAL_ID_TYPES, type LegalIdType } from '@domain/models/customer';
import {
  MAX_INSTALLMENTS,
  MIN_INSTALLMENTS,
} from '@domain/models/payment-card';
import { MAX_QUANTITY } from '@domain/models/transaction';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const trimLower = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

const PHONE_PATTERN = /^\+?\d+$/;
const PHONE_MESSAGE =
  'phoneNumber must contain digits and an optional leading +';

export class TransactionAmountsDto {
  @ApiProperty({ type: 'integer', minimum: 1, example: 89900 })
  @IsInt()
  @Min(1)
  productAmount!: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 3000 })
  @IsInt()
  @Min(0)
  baseFee!: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 12000 })
  @IsInt()
  @Min(0)
  deliveryFee!: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Must be productAmount + baseFee + deliveryFee',
    example: 104900,
  })
  @IsInt()
  @Min(0)
  totalAmount!: number;
}

export class CustomerDto {
  @ApiProperty({ minLength: 1, maxLength: 150, example: 'Ana Pérez' })
  @Transform(trim)
  @IsString()
  @Length(1, 150)
  fullName!: string;

  @ApiProperty({ maxLength: 150, example: 'ana@example.com' })
  @Transform(trimLower)
  @IsEmail()
  @MaxLength(150)
  email!: string;

  @ApiProperty({ minLength: 7, maxLength: 20, example: '3001234567' })
  @Transform(trim)
  @IsString()
  @Length(7, 20)
  @Matches(PHONE_PATTERN, { message: PHONE_MESSAGE })
  phoneNumber!: string;

  @ApiPropertyOptional({ enum: LEGAL_ID_TYPES, example: 'CC' })
  @IsOptional()
  @IsIn(LEGAL_ID_TYPES)
  legalIdType?: LegalIdType;

  @ApiPropertyOptional({
    maxLength: 30,
    description: 'Required when legalIdType is present',
    example: '1020304050',
  })
  @ValidateIf(
    (o: CustomerDto) => o.legalIdType !== undefined || o.legalId !== undefined,
  )
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  legalId?: string;
}

export class CardDto {
  @ApiProperty({
    description: '16 digits, valid Luhn, VISA or MASTERCARD',
    example: '4242424242424242',
  })
  @IsString()
  @Matches(/^\d{16}$/, { message: 'number must be 16 digits' })
  number!: string;

  @ApiProperty({ example: '123' })
  @IsString()
  @Matches(/^\d{3}$/, { message: 'cvc must be 3 digits' })
  cvc!: string;

  @ApiProperty({ example: '08', description: '01 to 12' })
  @IsString()
  @Matches(/^(0[1-9]|1[0-2])$/, { message: 'expMonth must be 01 to 12' })
  expMonth!: string;

  @ApiProperty({ example: '28', description: 'Two digit year' })
  @IsString()
  @Matches(/^\d{2}$/, { message: 'expYear must be 2 digits' })
  expYear!: string;

  @ApiProperty({ minLength: 5, maxLength: 100, example: 'ANA PEREZ' })
  @Transform(trim)
  @IsString()
  @Length(5, 100)
  cardHolder!: string;

  @ApiProperty({
    type: 'integer',
    minimum: MIN_INSTALLMENTS,
    maximum: MAX_INSTALLMENTS,
    example: 1,
  })
  @IsInt()
  @Min(MIN_INSTALLMENTS)
  @Max(MAX_INSTALLMENTS)
  installments!: number;
}

export class DeliveryDto {
  @ApiProperty({ minLength: 1, maxLength: 150, example: 'Ana Pérez' })
  @Transform(trim)
  @IsString()
  @Length(1, 150)
  recipientName!: string;

  @ApiProperty({ minLength: 7, maxLength: 20, example: '3001234567' })
  @Transform(trim)
  @IsString()
  @Length(7, 20)
  @Matches(PHONE_PATTERN, { message: PHONE_MESSAGE })
  phoneNumber!: string;

  @ApiProperty({ maxLength: 200, example: 'Calle 10 # 20-30' })
  @Transform(trim)
  @IsString()
  @Length(1, 200)
  addressLine1!: string;

  @ApiProperty({ maxLength: 100, example: 'Bogotá' })
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  city!: string;

  @ApiProperty({ maxLength: 100, example: 'Cundinamarca' })
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  region!: string;

  @ApiPropertyOptional({
    description: 'ISO 3166-1 alpha-2',
    default: 'CO',
    example: 'CO',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{2}$/, { message: 'country must be 2 uppercase letters' })
  country?: string;

  @ApiPropertyOptional({ maxLength: 10, example: '110111' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(10)
  postalCode?: string;
}

export class CreateTransactionRequestDto {
  @ApiProperty({
    format: 'uuid',
    example: '6f1c2a4e-3b7d-4c1a-9f2e-8d5b6a7c9e01',
  })
  @IsUUID()
  productId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: MAX_QUANTITY,
    example: 1,
  })
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity!: number;

  @ApiProperty({ type: TransactionAmountsDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => TransactionAmountsDto)
  amounts!: TransactionAmountsDto;

  @ApiProperty({ type: CustomerDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => CustomerDto)
  customer!: CustomerDto;

  @ApiProperty({ type: CardDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => CardDto)
  card!: CardDto;

  @ApiProperty({ type: DeliveryDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => DeliveryDto)
  delivery!: DeliveryDto;
}
