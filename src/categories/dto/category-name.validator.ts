import { ValidateBy, ValidationOptions } from 'class-validator';
import { CATEGORY_NAME_MAX_LENGTH, CATEGORY_NAME_MIN_LENGTH } from '../categories.constants';

/** 문자열이면 앞뒤 공백을 지웁니다. 문자열이 아니면 그대로 두어 검증에서 걸리게 합니다. */
export const trimName = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * 이름 길이를 글자(코드 포인트) 수로 검사합니다. DB의 VARCHAR(12)와 char_length()가 세는 방식과 같습니다.
 * 앞뒤 공백은 trimName으로 먼저 지웁니다.
 */
export function IsCategoryName(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isCategoryName',
      validator: {
        validate: (value: unknown): boolean => {
          if (typeof value !== 'string') return false;
          const length = [...value].length;
          return length >= CATEGORY_NAME_MIN_LENGTH && length <= CATEGORY_NAME_MAX_LENGTH;
        },
      },
    },
    options,
  );
}
