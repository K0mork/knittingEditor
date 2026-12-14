import { describe, expect, it } from 'vitest';
import { MAX_DATE_TIME, isRepresentableDateTime } from './dateTime';

describe('isRepresentableDateTime', () => {
  it('accepts the boundaries of the Date range, zero and fractional milliseconds', () => {
    expect(isRepresentableDateTime(MAX_DATE_TIME)).toBe(true);
    expect(isRepresentableDateTime(-MAX_DATE_TIME)).toBe(true);
    expect(isRepresentableDateTime(MAX_DATE_TIME - 1)).toBe(true);
    expect(isRepresentableDateTime(-MAX_DATE_TIME + 1)).toBe(true);
    expect(isRepresentableDateTime(0)).toBe(true);
    expect(isRepresentableDateTime(-0)).toBe(true);
    expect(isRepresentableDateTime(1.5)).toBe(true);
  });

  it('rejects values outside the Date range and non-finite values', () => {
    expect(isRepresentableDateTime(MAX_DATE_TIME + 1)).toBe(false);
    expect(isRepresentableDateTime(-MAX_DATE_TIME - 1)).toBe(false);
    expect(isRepresentableDateTime(Number.MAX_VALUE)).toBe(false);
    expect(isRepresentableDateTime(-Number.MAX_VALUE)).toBe(false);
    expect(isRepresentableDateTime(Infinity)).toBe(false);
    expect(isRepresentableDateTime(-Infinity)).toBe(false);
    expect(isRepresentableDateTime(NaN)).toBe(false);
  });

  it('rejects values that are not numbers', () => {
    expect(isRepresentableDateTime('0')).toBe(false);
    expect(isRepresentableDateTime(undefined)).toBe(false);
    expect(isRepresentableDateTime(null)).toBe(false);
    expect(isRepresentableDateTime({})).toBe(false);
  });

  it('matches what toISOString accepts at the boundaries', () => {
    for (const value of [MAX_DATE_TIME, -MAX_DATE_TIME, 0, -1.5]) {
      expect(() => new Date(value).toISOString()).not.toThrow();
    }
    for (const value of [MAX_DATE_TIME + 1, -MAX_DATE_TIME - 1, Number.MAX_VALUE, NaN]) {
      expect(() => new Date(value).toISOString()).toThrow(RangeError);
    }
  });
});
