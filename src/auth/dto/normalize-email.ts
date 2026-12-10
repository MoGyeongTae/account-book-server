import { TransformFnParams } from 'class-transformer';

/** 같은 주소가 대소문자·공백 차이로 따로 가입되지 않게 정규화합니다. */
export function normalizeEmail({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}
