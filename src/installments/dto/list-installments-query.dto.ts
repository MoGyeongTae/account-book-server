import { ApiProperty } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { IsDateOnly } from '../../common/date-only.validators';
import { INSTALLMENT_MESSAGES } from '../installments.constants';

export class ListInstallmentsQueryDto {
  @ApiProperty({
    required: false,
    example: '2026-12-15',
    description:
      '낸 회차/남은 회차를 가르는 기준 날짜 YYYY-MM-DD. 기본값은 한국 시간(KST) 오늘. 날짜가 today 이전(포함)이거나 선결제한 회차가 낸 회차입니다',
  })
  @IsOptional()
  @IsDateOnly({ message: INSTALLMENT_MESSAGES.today })
  today?: string;
}
