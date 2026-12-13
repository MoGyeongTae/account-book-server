import { toIntegerQuery } from './query-integer';

describe('toIntegerQuery', () => {
  it.each([
    ['6', 6],
    ['12', 12],
    ['-1', -1],
    ['06', 6],
  ])('%p → %p', (value, expected) => {
    expect(toIntegerQuery({ value })).toBe(expected);
  });

  it.each(['6.5', 'abc', '', ' 6', '1e1', undefined, ['6']])('%p는 그대로 둔다', (value) => {
    expect(toIntegerQuery({ value })).toEqual(value);
  });
});
