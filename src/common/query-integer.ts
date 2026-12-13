/**
 * 쿼리 문자열의 정수("6", "-1")를 number로 바꿉니다.
 * 다른 값("6.5", "abc", "")은 그대로 두어 @IsInt 검증에서 400이 나게 합니다.
 */
export const toIntegerQuery = ({ value }: { value: unknown }): unknown => {
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return Number(value);
  return value;
};
