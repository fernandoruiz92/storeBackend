import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CreateTransactionUseCase } from '@application/use-cases/create-transaction.use-case';
import { GetTransactionUseCase } from '@application/use-cases/get-transaction.use-case';
import { CreateTransactionRequestDto } from './create-transaction.request.dto';
import { unwrapOrThrowHttp } from './domain-error.mapper';
import { ErrorResponse } from './error-response';
import {
  TransactionResponse,
  toTransactionResponse,
} from './transaction.response';

@ApiTags('transactions')
@Controller('transactions')
export class TransactionsController {
  constructor(
    private readonly createTransaction: CreateTransactionUseCase,
    private readonly getTransaction: GetTransactionUseCase,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Create a PENDING transaction with its customer and delivery and charge the card in Wompi',
    description:
      'Wompi usually answers PENDING: poll GET /transactions/:id until the status is final. Idempotent by id: a known id returns the stored transaction without charging again, or 409 TRANSACTION_ID_CONFLICT if productId or totalAmount differ. If Wompi rejects the charge it responds 201 with status ERROR; if the outcome is unknown, 201 with status PENDING.',
  })
  @ApiCreatedResponse({ type: TransactionResponse })
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  @ApiServiceUnavailableResponse({ type: ErrorResponse })
  async create(
    @Body() body: CreateTransactionRequestDto,
  ): Promise<TransactionResponse> {
    const result = await this.createTransaction.execute({
      id: body.id,
      productId: body.productId,
      quantity: body.quantity,
      amounts: { ...body.amounts },
      customer: { ...body.customer },
      card: { ...body.card },
      delivery: { ...body.delivery },
    });
    return toTransactionResponse(unwrapOrThrowHttp(result));
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Get a transaction; if it is PENDING, poll Wompi (by id, or by reference when the outcome of the charge is unknown) and finalize it when Wompi has a final status',
  })
  @ApiOkResponse({ type: TransactionResponse })
  @ApiBadRequestResponse({ type: ErrorResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiServiceUnavailableResponse({ type: ErrorResponse })
  async findOne(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<TransactionResponse> {
    return toTransactionResponse(
      unwrapOrThrowHttp(await this.getTransaction.execute(id)),
    );
  }
}
