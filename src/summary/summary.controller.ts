import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { MonthlySummaryQueryDto } from './dto/monthly-summary-query.dto';
import { MonthlySummaryResponseDto } from './dto/monthly-summary-response.dto';
import { TrendSummaryQueryDto } from './dto/trend-summary-query.dto';
import { TrendSummaryResponseDto } from './dto/trend-summary-response.dto';
import { SummaryService } from './summary.service';

@ApiTags('summary')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('summary')
export class SummaryController {
  constructor(private readonly summary: SummaryService) {}

  @Get('monthly')
  @ApiOperation({
    summary: '월별 요약: 수입/지출 합계, 카테고리별·날짜별 합계',
    description:
      '사용자의 예산 시작일(cycleStartDay)로 정한 예산 월 기간(period: from ~ to, 양 끝 포함)을 집계합니다. ' +
      '시작일 1이면 그 달 1일 ~ 말일, 25면 전달 25일 ~ 그 달 24일입니다. ' +
      '기간 안의 반복 규칙 예정 항목(아직 저장하지도 건너뛰지도 않은 발생분)도 합계에 들어갑니다. ' +
      'includeUpcoming=false면 날짜가 today(기본 KST 오늘) 뒤인 예정 항목을 모든 합계에서 뺍니다. ' +
      'includeRecurringExpense=false면 반복 지출을, includeRecurringIncome=false면 반복 수입을 날짜(지난 날, 오늘, 예정)와 관계없이 모든 합계에서 뺍니다. ' +
      '수정해서 저장한 발생분도 빠지고, 규칙이 지워져 일반 내역(isRecurring: false)이 된 발생분은 남습니다. 세 조건은 AND로 겹칩니다.',
  })
  @ApiOkResponse({ type: MonthlySummaryResponseDto })
  @ApiBadRequestResponse({
    description:
      'month가 없거나 YYYY-MM 형식이 아님, includeUpcoming/includeRecurringExpense/includeRecurringIncome이 true/false가 아님, today 형식 오류',
  })
  @ApiUnauthorizedResponse({ description: 'access 토큰 없음/만료/위조' })
  monthly(
    @CurrentUser('id') userId: string,
    @Query() query: MonthlySummaryQueryDto,
  ): Promise<MonthlySummaryResponseDto> {
    return this.summary.monthly(userId, query.month, {
      includeUpcoming: query.includeUpcoming,
      includeRecurringExpense: query.includeRecurringExpense,
      includeRecurringIncome: query.includeRecurringIncome,
      today: query.today,
    });
  }

  @Get('trend')
  @ApiOperation({
    summary: '월별 추이: month로 끝나는 최근 months개 예산 월의 합계와 통계',
    description:
      'month(마지막 예산 월)로 끝나는 months개(기본 6, 2 ~ 12) 예산 월을 오래된 달부터 돌려줍니다. ' +
      '예: month=2026-02, months=6 → 2025-09 ~ 2026-02. ' +
      '각 달의 period, incomeTotal, expenseTotal, balance, byCategory는 같은 쿼리의 GET /api/summary/monthly?month=그 달과 같습니다 ' +
      '(예산 시작일 기간, 반복 예정 항목, includeUpcoming, includeRecurringExpense, includeRecurringIncome, today 모두 같은 규칙). ' +
      'budgetAmount는 GET /api/budgets와 같은 이월 규칙으로 정한 그 달 예산이고, 해제했거나 기록이 없으면 null입니다. ' +
      'stats.averageExpense는 모든 달 expenseTotal의 평균(반올림), maxExpenseMonth/minExpenseMonth는 지출이 0보다 큰 달 중 최대/최소(같으면 최근 달, 없으면 null), ' +
      'budgetTrackedMonths는 예산이 있는 달 수, budgetAchievedMonths는 그중 expenseTotal <= budgetAmount인 달 수입니다.',
  })
  @ApiOkResponse({ type: TrendSummaryResponseDto })
  @ApiBadRequestResponse({
    description:
      'month가 없거나 YYYY-MM 형식이 아님, months가 2 ~ 12 정수가 아님, includeUpcoming/includeRecurringExpense/includeRecurringIncome이 true/false가 아님, today 형식 오류',
  })
  @ApiUnauthorizedResponse({ description: 'access 토큰 없음/만료/위조' })
  trend(
    @CurrentUser('id') userId: string,
    @Query() query: TrendSummaryQueryDto,
  ): Promise<TrendSummaryResponseDto> {
    return this.summary.trend(userId, query.month, query.months, {
      includeUpcoming: query.includeUpcoming,
      includeRecurringExpense: query.includeRecurringExpense,
      includeRecurringIncome: query.includeRecurringIncome,
      today: query.today,
    });
  }
}
