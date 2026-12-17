import { ApiProperty } from '@nestjs/swagger';
import type { Page, PageMeta } from '@domain/models/pagination';
import type { Product } from '@domain/models/product';

export class ProductResponse implements Product {
  @ApiProperty({
    format: 'uuid',
    example: '6f1c2a4e-3b7d-4c1a-9f2e-8d5b6a7c9e01',
  })
  id!: string;

  @ApiProperty({ example: 'CAM-001' })
  sku!: string;

  @ApiProperty({ example: 'Camisa algodón' })
  name!: string;

  @ApiProperty({ example: 'Camisa 100% algodón' })
  description!: string;

  @ApiProperty({
    type: 'integer',
    description: 'Price in Colombian pesos (COP)',
    example: 89900,
  })
  price!: number;

  @ApiProperty({ type: 'integer', example: 12 })
  stock!: number;

  @ApiProperty({ example: 'https://example.com/images/cam-001.png' })
  imageUrl!: string;
}

export class PageMetaResponse implements PageMeta {
  @ApiProperty({ type: 'integer', example: 1 })
  page!: number;

  @ApiProperty({ type: 'integer', example: 5 })
  limit!: number;

  @ApiProperty({ type: 'integer', example: 12 })
  totalItems!: number;

  @ApiProperty({ type: 'integer', example: 3 })
  totalPages!: number;
}

export class ProductPageResponse implements Page<Product> {
  @ApiProperty({ type: [ProductResponse] })
  items!: ProductResponse[];

  @ApiProperty({ type: PageMetaResponse })
  meta!: PageMetaResponse;
}
