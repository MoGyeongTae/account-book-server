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
      '시작일 1이면 그 달 1일 ~ 말일, 25면 전달 25일 ~ 그 달 24일입니다.',
  })
  @ApiOkResponse({ type: MonthlySummaryResponseDto })
  @ApiBadRequestResponse({ description: 'month가 없거나 YYYY-MM 형식이 아님' })
  @ApiUnauthorizedResponse({ description: 'access 토큰 없음/만료/위조' })
  monthly(
    @CurrentUser('id') userId: string,
    @Query() query: MonthlySummaryQueryDto,
  ): Promise<MonthlySummaryResponseDto> {
    return this.summary.monthly(userId, query.month);
  }
}
