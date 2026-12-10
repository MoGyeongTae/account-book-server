import { ValidateBy, ValidationOptions } from 'class-validator';
import { parseDateOnly, parseMonth } from './date-only';

/** 실제로 있는 날짜의 "YYYY-MM-DD" 문자열인지 검사합니다. */
export function IsDateOnly(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isDateOnly',
      validator: {
        validate: (value: unknown) => typeof value === 'string' && parseDateOnly(value) !== null,
      },
    },
    options,
  );
}

/** "YYYY-MM" 문자열인지 검사합니다. */
export function IsMonth(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isMonth',
      validator: {
        validate: (value: unknown) => typeof value === 'string' && parseMonth(value) !== null,
      },
    },
    options,
  );
}
