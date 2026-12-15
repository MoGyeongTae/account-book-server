import { CATEGORY_REF_INCLUDE } from '../categories/category-ref';
import { withCategory } from '../categories/category.fixtures';
import { resolveBudgetPeriod } from '../common/date-only';
import { PrismaService } from '../prisma/prisma.service';
import {
  isMonthInRule,
  loadProjectedOccurrences,
  occurrenceKey,
  ProjectableRule,
  projectOccurrences,
  virtualOccurrenceId,
} from './recurring-projection';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const RULE_ID = '33333333-3333-4333-8333-333333333333';
const RULE_ID_2 = '44444444-4444-4444-8444-444444444444';

function makeRule(overrides: Partial<ProjectableRule> = {}): ProjectableRule {
  return {
    id: RULE_ID,
    type: 'income',
    ...withCategory('SALARY'),
    amount: 1_200_000,
    memo: '월급',
    dayOfMonth: 10,
    startMonth: '2026-01',
    endMonth: null,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

const dates = (items: { date: string }[]) => items.map((item) => item.date);

describe('projectOccurrences', () => {
  const DEC = { from: '2026-12-01', to: '2026-12-31', today: '2026-12-15' };

  it('그 달의 반복일에 예정 항목 하나를 만든다', () => {
    expect(projectOccurrences([makeRule()], DEC)).toEqual([
      {
        id: `recurring:${RULE_ID}:2026-12`,
        ruleId: RULE_ID,
        month: '2026-12',
        type: 'income',
        date: '2026-12-10',
        ...withCategory('SALARY'),
        amount: 1_200_000,
        memo: '월급',
        createdAt: new Date('2026-01-01T00:00:00Z'),
        isUpcoming: false,
      },
    ]);
  });

  it.each([
    ['2026-02', '2026-02-28'],
    ['2028-02', '2028-02-29'],
    ['2026-04', '2026-04-30'],
    ['2026-05', '2026-05-31'],
  ])('반복일 31은 %s에 %s (말일로 당긴다)', (month, expected) => {
    const [y, m] = month.split('-');
    const range = { from: `${y}-${m}-01`, to: expected, today: '2000-01-01' };
    expect(dates(projectOccurrences([makeRule({ dayOfMonth: 31 })], range))).toEqual([expected]);
  });

  describe('예산 시작일 25의 2026-12 기간 (2026-11-25 ~ 2026-12-24)', () => {
    const period = { ...resolveBudgetPeriod('2026-12', 25), today: '2026-11-01' };

    it.each([
      [24, ['2026-12-24']],
      [25, ['2026-11-25']],
      [26, ['2026-11-26']],
      [1, ['2026-12-01']],
    ])('반복일 %i → %j', (dayOfMonth, expected) => {
      expect(dates(projectOccurrences([makeRule({ dayOfMonth })], period))).toEqual(expected);
    });

    it('반복일 25는 다음 예산 월(2027-01)의 첫날에 들어간다', () => {
      const next = { ...resolveBudgetPeriod('2027-01', 25), today: '2026-11-01' };
      expect(dates(projectOccurrences([makeRule({ dayOfMonth: 25 })], next))).toEqual([
        '2026-12-25',
      ]);
    });
  });

  it('isUpcoming은 날짜가 today보다 뒤일 때만 true (오늘은 false)', () => {
    const rules = [
      makeRule({ id: RULE_ID, dayOfMonth: 15 }),
      makeRule({ id: RULE_ID_2, dayOfMonth: 16 }),
    ];
    const result = projectOccurrences(rules, DEC);
    expect(result.map((item) => [item.date, item.isUpcoming])).toEqual([
      ['2026-12-15', false],
      ['2026-12-16', true],
    ]);
  });

  it('startMonth 전과 endMonth 뒤의 달은 만들지 않는다', () => {
    const range = { from: '2026-01-01', to: '2026-12-31', today: '2026-01-01' };
    const result = projectOccurrences(
      [makeRule({ startMonth: '2026-03', endMonth: '2026-05' })],
      range,
    );
    expect(result.map((item) => item.month)).toEqual(['2026-03', '2026-04', '2026-05']);
  });

  it('범위 안에 날짜가 없는 달은 빠진다 (from/to가 달 중간)', () => {
    const range = { from: '2026-11-15', to: '2026-12-05', today: '2026-11-01' };
    expect(projectOccurrences([makeRule({ dayOfMonth: 10 })], range)).toEqual([]);
  });

  it('건너뛰었거나 저장한 달(excluded)과 비활성 규칙은 만들지 않는다', () => {
    const range = { from: '2026-10-01', to: '2026-12-31', today: '2026-10-01' };
    const excluded = new Set([occurrenceKey(RULE_ID, '2026-11')]);
    const rules = [makeRule(), makeRule({ id: RULE_ID_2, isActive: false })];
    expect(projectOccurrences(rules, range, excluded).map((item) => item.id)).toEqual([
      virtualOccurrenceId(RULE_ID, '2026-10'),
      virtualOccurrenceId(RULE_ID, '2026-12'),
    ]);
  });

  it('날짜 오름차순, 같은 날짜는 규칙 생성 순서', () => {
    const rules = [
      makeRule({ id: RULE_ID_2, createdAt: new Date('2026-02-01T00:00:00Z') }),
      makeRule({ id: RULE_ID, dayOfMonth: 5 }),
      makeRule({ id: '55555555-5555-4555-8555-555555555555' }),
    ];
    expect(projectOccurrences(rules, DEC).map((item) => item.ruleId)).toEqual([
      RULE_ID,
      '55555555-5555-4555-8555-555555555555',
      RULE_ID_2,
    ]);
  });
});

describe('isMonthInRule', () => {
  it('시작 월 ~ 종료 월(양 끝 포함), 종료 월이 없으면 끝없음', () => {
    const rule = { startMonth: '2026-03', endMonth: '2026-05' };
    expect(['2026-02', '2026-03', '2026-05', '2026-06'].map((m) => isMonthInRule(rule, m))).toEqual(
      [false, true, true, false],
    );
    expect(isMonthInRule({ startMonth: '2026-03', endMonth: null }, '2099-12')).toBe(true);
  });
});

describe('loadProjectedOccurrences', () => {
  let recurringRule: { findMany: jest.Mock };
  let transaction: { findMany: jest.Mock };
  let recurringSkip: { findMany: jest.Mock };
  let prisma: PrismaService;

  beforeEach(() => {
    recurringRule = { findMany: jest.fn() };
    transaction = { findMany: jest.fn().mockResolvedValue([]) };
    recurringSkip = { findMany: jest.fn().mockResolvedValue([]) };
    prisma = { recurringRule, transaction, recurringSkip } as unknown as PrismaService;
  });

  const range = { from: '2026-11-25', to: '2026-12-24', today: '2026-12-01' };

  it('기간에 걸치는 본인의 활성 규칙만 읽는다', async () => {
    recurringRule.findMany.mockResolvedValue([]);
    await expect(loadProjectedOccurrences(prisma, USER_ID, range)).resolves.toEqual([]);
    expect(recurringRule.findMany).toHaveBeenCalledWith({
      where: {
        userId: USER_ID,
        isActive: true,
        startMonth: { lte: '2026-12' },
        OR: [{ endMonth: null }, { endMonth: { gte: '2026-11' } }],
      },
      include: CATEGORY_REF_INCLUDE,
    });
    // 규칙이 없으면 저장된 발생분과 건너뛰기는 읽지 않습니다.
    expect(transaction.findMany).not.toHaveBeenCalled();
    expect(recurringSkip.findMany).not.toHaveBeenCalled();
  });

  it('저장된 발생분과 건너뛴 달을 뺀다', async () => {
    recurringRule.findMany.mockResolvedValue([
      makeRule({ id: RULE_ID, dayOfMonth: 26 }),
      makeRule({ id: RULE_ID_2, dayOfMonth: 1 }),
    ]);
    transaction.findMany.mockResolvedValue([
      { recurringRuleId: RULE_ID, recurringMonth: '2026-11' },
    ]);
    recurringSkip.findMany.mockResolvedValue([{ ruleId: RULE_ID_2, month: '2026-12' }]);

    await expect(loadProjectedOccurrences(prisma, USER_ID, range)).resolves.toEqual([]);
    expect(transaction.findMany).toHaveBeenCalledWith({
      where: {
        userId: USER_ID,
        recurringRuleId: { in: [RULE_ID, RULE_ID_2] },
        recurringMonth: { in: ['2026-11', '2026-12'] },
      },
      select: { recurringRuleId: true, recurringMonth: true },
    });
    expect(recurringSkip.findMany).toHaveBeenCalledWith({
      where: {
        userId: USER_ID,
        ruleId: { in: [RULE_ID, RULE_ID_2] },
        month: { in: ['2026-11', '2026-12'] },
      },
      select: { ruleId: true, month: true },
    });
  });
});
