import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsOptional, Min } from 'class-validator';
import { IsDateOnly } from '../../common/date-only.validators';
import { INSTALLMENT_MESSAGES } from '../installments.constants';

/** 선결제 요청 본문. 남은 회차 중 앞에서부터 count개를 한 번에 냅니다. */
export class PrepayInstallmentDto {
  @ApiProperty({
    type: 'integer',
    example: 2,
    minimum: 1,
    description: '선결제할 회차 수. 남은 회차 수 이하여야 합니다(전부 내면 완납)',
  })
  @IsInt({ message: INSTALLMENT_MESSAGES.count })
  @Min(1, { message: INSTALLMENT_MESSAGES.count })
  count!: number;

  @ApiProperty({
    required: false,
    example: '2026-12-15',
    description: '선결제한 날짜 YYYY-MM-DD. 기본값은 today',
  })
  @IsOptional()
  @IsDateOnly({ message: INSTALLMENT_MESSAGES.date })
  date?: string;

  @ApiProperty({
    required: false,
    example: '2026-12-15',
    description: '남은 회차를 가르는 기준 날짜 YYYY-MM-DD. 기본값은 한국 시간(KST) 오늘',
  })
  @IsOptional()
  @IsDateOnly({ message: INSTALLMENT_MESSAGES.today })
  today?: string;
}
