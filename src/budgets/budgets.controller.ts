import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  PipeTransform,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { parseMonth } from '../common/date-only';
import { BUDGET_MESSAGES } from './budgets.constants';
import { BudgetsService } from './budgets.service';
import { BudgetQueryDto } from './dto/budget-query.dto';
import { BudgetResponseDto } from './dto/budget-response.dto';
import { SetBudgetDto } from './dto/set-budget.dto';

/** 경로의 :month가 "YYYY-MM"인지 검사합니다. */
export class ParseMonthPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (parseMonth(value) === null) {
      throw new BadRequestException(BUDGET_MESSAGES.month);
    }
    return value;
  }
}

const MONTH_PARAM = { name: 'month', example: '2026-12', description: 'YYYY-MM' } as const;

@ApiTags('budgets')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'access 토큰 없음/만료/위조' })
@UseGuards(JwtAuthGuard)
@Controller('budgets')
export class BudgetsController {
  constructor(private readonly budgets: BudgetsService) {}

  @Get()
  @ApiOperation({
    summary: '그 달에 적용되는 월 예산',
    description:
      '그 달 기록이 없으면 이전 달 중 가장 최근 예산을 이어받습니다(isInherited: true). 가장 최근 기록이 해제(null)면 amount는 null입니다.',
  })
  @ApiOkResponse({ type: BudgetResponseDto })
  @ApiBadRequestResponse({ description: 'month가 없거나 YYYY-MM 형식이 아님' })
  get(
    @CurrentUser('id') userId: string,
    @Query() query: BudgetQueryDto,
  ): Promise<BudgetResponseDto> {
    return this.budgets.get(userId, query.month);
  }

  @Put(':month')
  @ApiOperation({
    summary: '월 예산 설정/해제',
    description:
      '그 달 예산을 정합니다. 다음 달부터는 따로 정하기 전까지 이 값을 이어받습니다. amount: null이면 그 달부터 예산을 해제합니다.',
  })
  @ApiParam(MONTH_PARAM)
  @ApiOkResponse({ type: BudgetResponseDto })
  @ApiBadRequestResponse({
    description: 'month 형식 오류, amount가 정수 또는 null이 아님, 범위(1 ~ 1,000,000,000) 밖',
  })
  set(
    @CurrentUser('id') userId: string,
    @Param('month', ParseMonthPipe) month: string,
    @Body() dto: SetBudgetDto,
  ): Promise<BudgetResponseDto> {
    return this.budgets.set(userId, month, dto.amount);
  }

  @Delete(':month')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: '그 달 예산 기록 삭제',
    description:
      '그 달에 따로 정한 예산(또는 해제)을 지워 이전 달 예산을 다시 이어받게 합니다. 기록이 없어도 204입니다.',
  })
  @ApiParam(MONTH_PARAM)
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'month가 YYYY-MM 형식이 아님' })
  remove(
    @CurrentUser('id') userId: string,
    @Param('month', ParseMonthPipe) month: string,
  ): Promise<void> {
    return this.budgets.remove(userId, month);
  }
}
