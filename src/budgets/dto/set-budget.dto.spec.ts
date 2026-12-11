import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { BUDGET_MESSAGES } from '../budgets.constants';
import { SetBudgetDto } from './set-budget.dto';

function messages(body: object): string[] {
  const errors = validateSync(plainToInstance(SetBudgetDto, body));
  return errors.flatMap((error) => Object.values(error.constraints ?? {}));
}

describe('SetBudgetDto', () => {
  it.each([1, 500000, 1_000_000_000, null])('%p는 통과', (amount) => {
    expect(messages({ amount })).toEqual([]);
  });

  it.each([
    [0, BUDGET_MESSAGES.amountMin],
    [-1, BUDGET_MESSAGES.amountMin],
    [1_000_000_001, BUDGET_MESSAGES.amountMax],
    [1.5, BUDGET_MESSAGES.amountInt],
    ['1000', BUDGET_MESSAGES.amountInt],
    [undefined, BUDGET_MESSAGES.amountInt],
  ])('%p는 400 (%s)', (amount, message) => {
    expect(messages({ amount })).toContain(message);
  });
});
