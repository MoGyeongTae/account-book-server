import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { ListTransactionsQueryDto } from './dto/list-transactions-query.dto';
import { TransactionResponseDto } from './dto/transaction-response.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { MESSAGES } from './transactions.constants';
import { TransactionsService } from './transactions.service';

const ParseIdPipe = new ParseUUIDPipe({
  exceptionFactory: () => new BadRequestException(MESSAGES.id),
});

@ApiTags('transactions')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'access 토큰 없음/만료/위조' })
@UseGuards(JwtAuthGuard)
@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactions: TransactionsService) {}

  @Get()
  @ApiOperation({
    summary: '내 거래 내역 목록',
    description:
      'month(YYYY-MM) 또는 from과 to(YYYY-MM-DD, 양 끝 포함, 최대 1년) 중 하나로 조회합니다. 날짜 내림차순, 같은 날짜는 최근에 만든 순서입니다.',
  })
  @ApiOkResponse({ type: [TransactionResponseDto] })
  @ApiBadRequestResponse({
    description: '날짜 형식 오류, from > to, 1년 초과, month와 from/to 동시 사용 등',
  })
  list(
    @CurrentUser('id') userId: string,
    @Query() query: ListTransactionsQueryDto,
  ): Promise<TransactionResponseDto[]> {
    return this.transactions.list(userId, query);
  }

  @Post()
  @ApiOperation({ summary: '거래 내역 생성' })
  @ApiCreatedResponse({ type: TransactionResponseDto })
  @ApiBadRequestResponse({ description: '형식 오류, type과 category 조합 불일치' })
  create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateTransactionDto,
  ): Promise<TransactionResponseDto> {
    return this.transactions.create(userId, dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: '거래 내역 수정',
    description:
      '보낸 필드만 바꿉니다. type이나 category 하나만 바꿔도 기존 값과 합쳐 조합을 검사합니다.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: TransactionResponseDto })
  @ApiBadRequestResponse({
    description: 'id가 UUID가 아님, 형식 오류, type과 category 조합 불일치',
  })
  @ApiNotFoundResponse({ description: '없거나 다른 사용자의 내역' })
  update(
    @CurrentUser('id') userId: string,
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: UpdateTransactionDto,
  ): Promise<TransactionResponseDto> {
    return this.transactions.update(userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '거래 내역 삭제' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'id가 UUID가 아님' })
  @ApiNotFoundResponse({ description: '없거나 다른 사용자의 내역' })
  remove(@CurrentUser('id') userId: string, @Param('id', ParseIdPipe) id: string): Promise<void> {
    return this.transactions.remove(userId, id);
  }
}
