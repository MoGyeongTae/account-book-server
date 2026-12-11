/**
 * 쿼리 문자열 "true"/"false"를 boolean으로 바꿉니다.
 * 다른 값은 그대로 두어 @IsBoolean 검증에서 400이 나게 합니다("1", "yes" 등은 받지 않습니다).
 */
export const toBooleanQuery = ({ value }: { value: unknown }): unknown => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
};
