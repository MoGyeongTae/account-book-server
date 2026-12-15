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
  Put,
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
import { parseMonth } from '../common/date-only';
import { TransactionResponseDto } from '../transactions/dto/transaction-response.dto';
import { CreateRecurringRuleDto } from './dto/create-recurring-rule.dto';
import { PutOccurrenceDto } from './dto/put-occurrence.dto';
import {
  RecurringRuleListResponseDto,
  RecurringRuleResponseDto,
} from './dto/recurring-rule-response.dto';
import { UpdateRecurringRuleDto } from './dto/update-recurring-rule.dto';
import { RECURRING_MESSAGES } from './recurring.constants';
import { RecurringService } from './recurring.service';

const ParseIdPipe = new ParseUUIDPipe({
  exceptionFactory: () => new BadRequestException(RECURRING_MESSAGES.id),
});

/** 경로의 :month가 "YYYY-MM"인지 검사합니다. */
class ParseOccurrenceMonthPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (parseMonth(value) === null) {
      throw new BadRequestException(RECURRING_MESSAGES.month);
    }
    return value;
  }
}

const ID_PARAM = { name: 'id', format: 'uuid', description: '반복 규칙 id' } as const;
const MONTH_PARAM = { name: 'month', example: '2026-12', description: 'YYYY-MM' } as const;

@ApiTags('recurring')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'access 토큰 없음/만료/위조' })
@UseGuards(JwtAuthGuard)
@Controller('recurring')
export class RecurringController {
  constructor(private readonly recurring: RecurringService) {}

  @Get()
  @ApiOperation({
    summary: '내 반복 수입/지출 규칙 목록',
    description:
      '반복일 오름차순(같은 날은 만든 순서)입니다. monthlyIncomeTotal/monthlyExpenseTotal은 활성(isActive) 규칙 금액의 한 달 합계입니다.',
  })
  @ApiOkResponse({ type: RecurringRuleListResponseDto })
  list(@CurrentUser('id') userId: string): Promise<RecurringRuleListResponseDto> {
    return this.recurring.list(userId);
  }

  @Post()
  @ApiOperation({
    summary: '반복 규칙 생성',
    description:
      '매달 dayOfMonth일(말일보다 크면 말일)에 내역이 있는 것처럼 /api/transactions와 /api/summary/monthly에 나타납니다. startMonth를 빼면 KST 이번 달입니다.',
  })
  @ApiCreatedResponse({ type: RecurringRuleResponseDto })
  @ApiBadRequestResponse({
    description:
      '형식 오류, categoryId가 내 카테고리가 아니거나 type과 유형 불일치, 반복일 1 ~ 31 밖, 종료 월 < 시작 월',
  })
  create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateRecurringRuleDto,
  ): Promise<RecurringRuleResponseDto> {
    return this.recurring.create(userId, dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: '반복 규칙 수정',
    description:
      '보낸 필드만 바꿉니다(isActive로 일시 중지/재개). 아직 저장(수정)하지도 건너뛰지도 않은 모든 달에 바로 적용됩니다. ' +
      'type/categoryId, startMonth/endMonth는 기존 값과 합쳐 검사합니다.',
  })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: RecurringRuleResponseDto })
  @ApiBadRequestResponse({
    description:
      'id가 UUID가 아님, 형식 오류, categoryId가 내 카테고리가 아니거나 type과 유형 불일치, 종료 월 < 시작 월',
  })
  @ApiNotFoundResponse({ description: '없거나 다른 사용자의 규칙' })
  update(
    @CurrentUser('id') userId: string,
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: UpdateRecurringRuleDto,
  ): Promise<RecurringRuleResponseDto> {
    return this.recurring.update(userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: '반복 규칙 삭제',
    description:
      '예정 항목은 사라지고, 수정해서 저장한 발생분은 일반 내역으로 남습니다(isRecurring: false).',
  })
  @ApiParam(ID_PARAM)
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'id가 UUID가 아님' })
  @ApiNotFoundResponse({ description: '없거나 다른 사용자의 규칙' })
  remove(@CurrentUser('id') userId: string, @Param('id', ParseIdPipe) id: string): Promise<void> {
    return this.recurring.remove(userId, id);
  }

  @Put(':id/occurrences/:month')
  @ApiOperation({
    summary: '한 달 발생분 수정(저장)',
    description:
      '그 달 발생분을 실제 내역으로 저장합니다(없으면 생성, 있으면 수정). 그 달을 건너뛴 기록이 있으면 지웁니다. ' +
      '본문에서 뺀 필드는 이미 저장한 발생분의 값, 없으면 규칙의 값(date는 그 달의 반복일)을 씁니다. type은 규칙을 따릅니다.',
  })
  @ApiParam(ID_PARAM)
  @ApiParam(MONTH_PARAM)
  @ApiOkResponse({ type: TransactionResponseDto })
  @ApiBadRequestResponse({
    description:
      'id/month 형식 오류, month가 규칙의 시작 월 ~ 종료 월 밖, date가 그 달 밖, categoryId가 내 카테고리가 아니거나 규칙 type과 유형 불일치',
  })
  @ApiNotFoundResponse({ description: '없거나 다른 사용자의 규칙' })
  putOccurrence(
    @CurrentUser('id') userId: string,
    @Param('id', ParseIdPipe) id: string,
    @Param('month', ParseOccurrenceMonthPipe) month: string,
    @Body() dto: PutOccurrenceDto,
  ): Promise<TransactionResponseDto> {
    return this.recurring.putOccurrence(userId, id, month, dto);
  }

  @Delete(':id/occurrences/:month')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: '한 달 발생분 건너뛰기',
    description:
      '그 달은 예정 항목을 만들지 않고, 저장해 둔 발생분이 있으면 지웁니다. 이미 건너뛴 달이어도 204입니다.',
  })
  @ApiParam(ID_PARAM)
  @ApiParam(MONTH_PARAM)
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'id/month 형식 오류, month가 규칙의 시작 월 ~ 종료 월 밖' })
  @ApiNotFoundResponse({ description: '없거나 다른 사용자의 규칙' })
  skipOccurrence(
    @CurrentUser('id') userId: string,
    @Param('id', ParseIdPipe) id: string,
    @Param('month', ParseOccurrenceMonthPipe) month: string,
  ): Promise<void> {
    return this.recurring.skipOccurrence(userId, id, month);
  }
}
