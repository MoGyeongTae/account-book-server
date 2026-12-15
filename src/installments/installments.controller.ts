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
import { CreateInstallmentDto } from './dto/create-installment.dto';
import {
  InstallmentListResponseDto,
  InstallmentPlanResponseDto,
  PrepayInstallmentResponseDto,
} from './dto/installment-response.dto';
import { ListInstallmentsQueryDto } from './dto/list-installments-query.dto';
import { PrepayInstallmentDto } from './dto/prepay-installment.dto';
import { INSTALLMENT_MESSAGES } from './installments.constants';
import { InstallmentsService } from './installments.service';

const ParseIdPipe = new ParseUUIDPipe({
  exceptionFactory: () => new BadRequestException(INSTALLMENT_MESSAGES.id),
});

const ID_PARAM = { name: 'id', format: 'uuid', description: '할부 계획 id' } as const;

@ApiTags('installments')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'access 토큰 없음/만료/위조' })
@UseGuards(JwtAuthGuard)
@Controller('installments')
export class InstallmentsController {
  constructor(private readonly installments: InstallmentsService) {}

  @Get()
  @ApiOperation({
    summary: '내 무이자 할부 목록',
    description:
      '날짜가 today(기본 KST 오늘) 이전(포함)이거나 선결제한 회차를 낸 회차로 셉니다. ' +
      'active(남은 회차 있음)와 completed(matured: 만기, settled: 선결제로 완납)로 나누고, ' +
      'summary(이번 달 합계, 남은 금액)와 today가 속한 달부터 6개월 timeline을 함께 줍니다.',
  })
  @ApiOkResponse({ type: InstallmentListResponseDto })
  @ApiBadRequestResponse({ description: 'today 형식 오류' })
  list(
    @CurrentUser('id') userId: string,
    @Query() query: ListInstallmentsQueryDto,
  ): Promise<InstallmentListResponseDto> {
    return this.installments.list(userId, query);
  }

  @Post()
  @ApiOperation({
    summary: '무이자 할부 생성',
    description:
      '계획과 함께 회차마다 실제 지출 내역(/api/transactions)을 만듭니다. 회차 금액은 floor(totalAmount / totalMonths)이고 나머지는 1회차에 더합니다. ' +
      '회차 날짜는 startDate부터 매달 같은 날(그 달에 없으면 말일)입니다. ' +
      '회차 내역은 반복 항목이 아니므로 includeRecurringExpense=false여도 합계, 예산, 통계에 항상 들어갑니다.',
  })
  @ApiCreatedResponse({ type: InstallmentPlanResponseDto })
  @ApiBadRequestResponse({
    description:
      'categoryId가 내 카테고리가 아니거나 지출 카테고리가 아님, 개월 수 2 ~ 36 밖, 총액 1 ~ 1,000,000,000 밖, 총액 < 개월 수, 날짜 형식 오류, 메모 200자 초과',
  })
  create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateInstallmentDto,
  ): Promise<InstallmentPlanResponseDto> {
    return this.installments.create(userId, dto);
  }

  @Post(':id/prepay')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '선결제',
    description:
      '남은 회차(날짜가 today 뒤이고 선결제하지 않은 것) 중 앞에서부터 count개를 date(기본 today)에 한 번에 냅니다. ' +
      '1개면 그 회차 내역의 날짜만 바꾸고, 여러 개면 첫 회차 내역에 금액을 합쳐(installmentIndex ~ installmentEndIndex) 나머지 내역을 지웁니다. ' +
      '남은 회차를 모두 내면 status가 settled가 됩니다.',
  })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: PrepayInstallmentResponseDto })
  @ApiBadRequestResponse({
    description:
      'id가 UUID가 아님, count가 1 이상 정수가 아님, 남은 회차가 없음, count > 남은 회차 수, 날짜 형식 오류',
  })
  @ApiNotFoundResponse({ description: '없거나 다른 사용자의 할부' })
  prepay(
    @CurrentUser('id') userId: string,
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: PrepayInstallmentDto,
  ): Promise<PrepayInstallmentResponseDto> {
    return this.installments.prepay(userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: '할부 삭제',
    description: '계획과 모든 회차 내역(이미 낸 회차 포함)을 함께 지웁니다.',
  })
  @ApiParam(ID_PARAM)
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'id가 UUID가 아님' })
  @ApiNotFoundResponse({ description: '없거나 다른 사용자의 할부' })
  remove(@CurrentUser('id') userId: string, @Param('id', ParseIdPipe) id: string): Promise<void> {
    return this.installments.remove(userId, id);
  }
}
