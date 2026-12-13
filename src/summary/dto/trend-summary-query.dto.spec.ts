import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { MESSAGES } from '../../transactions/transactions.constants';
import { TrendSummaryQueryDto } from './trend-summary-query.dto';

function validate(query: object): { dto: TrendSummaryQueryDto; messages: string[] } {
  const dto = plainToInstance(TrendSummaryQueryDto, query);
  const errors = validateSync(dto);
  return { dto, messages: errors.flatMap((error) => Object.values(error.constraints ?? {})) };
}

describe('TrendSummaryQueryDto', () => {
  it('months가 없으면 통과하고 undefined(서비스 기본 6)', () => {
    const { dto, messages } = validate({ month: '2026-12' });
    expect(messages).toEqual([]);
    expect(dto.months).toBeUndefined();
  });

  it.each(['2', '6', '12'])('months=%p는 통과하고 숫자가 된다', (months) => {
    const { dto, messages } = validate({ month: '2026-12', months });
    expect(messages).toEqual([]);
    expect(dto.months).toBe(Number(months));
  });

  it.each(['1', '13', '0', '-6', '6.5', 'abc', '', 'six'])('months=%p는 400', (months) => {
    expect(validate({ month: '2026-12', months }).messages).toEqual([MESSAGES.months]);
  });

  it('월별 요약과 같은 month, 필터, today 검증을 쓴다', () => {
    expect(validate({}).messages).toContain(MESSAGES.month);
    expect(validate({ month: '2026-13' }).messages).toContain(MESSAGES.month);
    expect(
      validate({
        month: '2026-12',
        includeUpcoming: 'yes',
        includeRecurringExpense: '1',
        includeRecurringIncome: 'TRUE',
        today: '2026-02-30',
      }).messages.sort(),
    ).toEqual(
      [
        MESSAGES.includeUpcoming,
        MESSAGES.includeRecurringExpense,
        MESSAGES.includeRecurringIncome,
        MESSAGES.today,
      ].sort(),
    );
    const { dto } = validate({
      month: '2026-12',
      includeUpcoming: 'false',
      includeRecurringExpense: 'false',
      includeRecurringIncome: 'true',
    });
    expect(dto).toMatchObject({
      includeUpcoming: false,
      includeRecurringExpense: false,
      includeRecurringIncome: true,
    });
  });
});
