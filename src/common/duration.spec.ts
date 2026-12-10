import { parseDurationMs } from './duration';

describe('parseDurationMs', () => {
  it.each([
    ['500ms', 500],
    ['30s', 30_000],
    ['15m', 15 * 60_000],
    ['2h', 2 * 3_600_000],
    ['14d', 14 * 86_400_000],
  ])('%s → %d', (input, expected) => {
    expect(parseDurationMs(input)).toBe(expected);
  });

  it.each(['', '15', 'm', '1.5h', '15 m', '-1d', '1w', '0s', '0ms', '00m', '015m'])(
    '"%s"는 실패한다',
    (input) => {
      expect(() => parseDurationMs(input)).toThrow(/Invalid duration/);
    },
  );
});
