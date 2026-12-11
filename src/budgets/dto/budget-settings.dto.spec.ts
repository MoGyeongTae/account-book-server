import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { BUDGET_MESSAGES } from '../budgets.constants';
import { UpdateBudgetSettingsDto } from './budget-settings.dto';

function messages(body: object): string[] {
  const errors = validateSync(plainToInstance(UpdateBudgetSettingsDto, body));
  return errors.flatMap((error) => Object.values(error.constraints ?? {}));
}

describe('UpdateBudgetSettingsDto', () => {
  it.each([1, 2, 25, 28])('%p는 통과', (cycleStartDay) => {
    expect(messages({ cycleStartDay })).toEqual([]);
  });

  it.each([0, 29, -1, 31, 1.5, '25', null, undefined, true])('%p는 400', (cycleStartDay) => {
    expect(messages({ cycleStartDay })).toContain(BUDGET_MESSAGES.cycleStartDay);
  });
});
