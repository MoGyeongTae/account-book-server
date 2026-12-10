const UNIT_MS = {
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
} as const;

/** `15m`, `14d`처럼 양의 정수와 단위(ms|s|m|h|d)로 된 기간 문자열 */
export const DURATION_PATTERN = /^([1-9]\d*)(ms|s|m|h|d)$/;

/** 기간 문자열을 밀리초로 바꿉니다. 형식이 틀리면 예외를 던집니다. */
export function parseDurationMs(value: string): number {
  const match = DURATION_PATTERN.exec(value);
  if (!match) {
    throw new Error(`Invalid duration: "${value}" (예: 15m, 14d)`);
  }
  return Number(match[1]) * UNIT_MS[match[2] as keyof typeof UNIT_MS];
}
