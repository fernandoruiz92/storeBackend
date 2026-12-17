import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ListProductsUseCase } from '@application/use-cases/list-products.use-case';
import type { Page } from '@domain/models/pagination';
import type { Product } from '@domain/models/product';
import { unwrapOrThrowHttp } from './domain-error.mapper';
import { ErrorResponse } from './error-response';
import { ListProductsQueryDto } from './list-products.query.dto';
import { ProductPageResponse } from './product.response';

@ApiTags('products')
@Controller('products')
export class ProductsController {
  constructor(private readonly listProducts: ListProductsUseCase) {}

  @Get()
  @ApiOperation({
    summary:
      'List products paginated, optionally filtered by text on sku, name or description',
  })
  @ApiOkResponse({ type: ProductPageResponse })
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiServiceUnavailableResponse({ type: ErrorResponse })
  async list(@Query() query: ListProductsQueryDto): Promise<Page<Product>> {
    const { page, limit, filter } = query;
    return unwrapOrThrowHttp(
      await this.listProducts.execute({ filter }, { page, limit }),
    );
  }
}
