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
  PipeTransform,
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
import { SearchTransactionsQueryDto } from './dto/search-transactions-query.dto';
import { SearchTransactionsResponseDto } from './dto/search-transactions-response.dto';
import { TransactionResponseDto } from './dto/transaction-response.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { VIRTUAL_ID_PREFIX } from '../recurring/recurring.constants';
import { MESSAGES } from './transactions.constants';
import { TransactionsService } from './transactions.service';

const ParseUuidPipe = new ParseUUIDPipe({
  exceptionFactory: () => new BadRequestException(MESSAGES.id),
});

/**
 * :id가 UUID인지 검사합니다.
 * 반복 예정 항목 id("recurring:...")면 occurrences API를 쓰라는 400을 줍니다.
 */
export class ParseTransactionIdPipe implements PipeTransform<string, Promise<string>> {
  transform(value: string): Promise<string> {
    if (value.startsWith(VIRTUAL_ID_PREFIX)) {
      throw new BadRequestException(MESSAGES.virtualId);
    }
    return ParseUuidPipe.transform(value, { type: 'param' });
  }
}

const ParseIdPipe = new ParseTransactionIdPipe();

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
      'month(YYYY-MM) 또는 from과 to(YYYY-MM-DD, 양 끝 포함, 최대 1년) 중 하나로 조회합니다. 날짜 내림차순, 같은 날짜는 최근에 만든 순서입니다. ' +
      '활성 반복 규칙의 발생분 중 아직 저장(수정)하지도 건너뛰지도 않은 것은 예정 항목(id "recurring:<ruleId>:<YYYY-MM>")으로 함께 들어갑니다. ' +
      'includeUpcoming=false면 날짜가 today(기본 KST 오늘) 뒤인 예정 항목을 뺍니다. ' +
      'includeRecurringExpense=false면 반복 지출을, includeRecurringIncome=false면 반복 수입을 날짜(지난 날, 오늘, 예정)와 관계없이 모두 뺍니다. ' +
      '수정해서 저장한 발생분도 빠지고, 규칙이 지워져 일반 내역(isRecurring: false)이 된 발생분은 남습니다. 세 조건은 AND로 겹칩니다.',
  })
  @ApiOkResponse({ type: [TransactionResponseDto] })
  @ApiBadRequestResponse({
    description:
      '날짜 형식 오류, from > to, 1년 초과, month와 from/to 동시 사용, include* 값이 true/false가 아님 등',
  })
  list(
    @CurrentUser('id') userId: string,
    @Query() query: ListTransactionsQueryDto,
  ): Promise<TransactionResponseDto[]> {
    return this.transactions.list(userId, query);
  }

  // ':id' 라우트보다 위에 두어 search가 id로 잡히지 않게 합니다.
  @Get('search')
  @ApiOperation({
    summary: '내 거래 내역 검색',
    description:
      'from ~ to(양 끝 포함)의 저장된 내역과 반복 규칙의 예정 항목을 목록 조회와 같은 방식으로 합친 뒤, 보낸 조건을 AND로 겹쳐 거릅니다. ' +
      'items는 page/limit으로 자른 결과이고, totalCount와 summary는 조건에 일치하는 전체 항목 기준입니다. ' +
      'isUpcoming은 한국 시간(KST) 오늘 기준입니다.',
  })
  @ApiOkResponse({ type: SearchTransactionsResponseDto })
  @ApiBadRequestResponse({
    description:
      'from/to 누락 또는 형식 오류, from > to, 732일 초과, q 100자 초과, type/kind/sort 값 오류, categoryIds가 UUID가 아니거나 20개 초과, page/limit 범위 밖',
  })
  search(
    @CurrentUser('id') userId: string,
    @Query() query: SearchTransactionsQueryDto,
  ): Promise<SearchTransactionsResponseDto> {
    return this.transactions.search(userId, query);
  }

  @Post()
  @ApiOperation({ summary: '거래 내역 생성' })
  @ApiCreatedResponse({ type: TransactionResponseDto })
  @ApiBadRequestResponse({
    description: '형식 오류, categoryId가 내 카테고리가 아님, type과 카테고리 유형 불일치',
  })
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
      '보낸 필드만 바꿉니다. type이나 categoryId 하나만 바꿔도 기존 값과 합쳐 조합을 검사합니다.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: TransactionResponseDto })
  @ApiBadRequestResponse({
    description:
      'id가 UUID가 아님(반복 예정 항목 id면 occurrences API 안내), 형식 오류, categoryId가 내 카테고리가 아님, type과 카테고리 유형 불일치',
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
  @ApiOperation({
    summary: '거래 내역 삭제',
    description:
      '반복 규칙의 발생분을 수정해서 저장한 내역을 지우면 그 달은 건너뛴 것으로 기록되어 예정 항목으로 다시 나타나지 않습니다.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({
    description: 'id가 UUID가 아님(반복 예정 항목 id면 occurrences API 안내)',
  })
  @ApiNotFoundResponse({ description: '없거나 다른 사용자의 내역' })
  remove(@CurrentUser('id') userId: string, @Param('id', ParseIdPipe) id: string): Promise<void> {
    return this.transactions.remove(userId, id);
  }
}
