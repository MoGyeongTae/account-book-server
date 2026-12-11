import { BadRequestException } from '@nestjs/common';
import { ParseMonthPipe } from './budgets.controller';

describe('ParseMonthPipe', () => {
  const pipe = new ParseMonthPipe();

  it.each(['2026-01', '2026-12', '0001-01'])('%s는 그대로 통과', (value) => {
    expect(pipe.transform(value)).toBe(value);
  });

  it.each(['2026-13', '2026-00', '2026-1', '202612', '2026-12-01', 'abcd-ef', ''])(
    '%p는 400',
    (value) => {
      expect(() => pipe.transform(value)).toThrow(BadRequestException);
    },
  );
});
