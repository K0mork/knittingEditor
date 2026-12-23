import { describe, expect, it } from 'vitest';
import { MAX_DATE_TIME } from '../util/dateTime';
import {
  DOCUMENT_ACTION_LABELS, UNKNOWN_UPDATED_AT_TEXT, documentAccessibleName, documentActionName, formatUpdatedAt, msUntilNextDay,
  updatedAtDateTime,
} from './documentListText';

// 端末の時刻で書くので、期待値も端末の時刻で組み立てる。
const at = (year: number, month: number, day: number, hours = 0, minutes = 0) => new Date(year, month - 1, day, hours, minutes).getTime();
const now = at(2026, 10, 7, 15, 30);

describe('formatUpdatedAt', () => {
  it('shows only the time for today, with zero-padded minutes', () => {
    expect(formatUpdatedAt(at(2026, 10, 7, 14, 5), now)).toBe('今日 14:05');
    expect(formatUpdatedAt(at(2026, 10, 7, 0, 0), now)).toBe('今日 0:00');
  });

  it('says yesterday for the previous calendar day', () => {
    expect(formatUpdatedAt(at(2026, 10, 6, 23, 59), now)).toBe('昨日 23:59');
    expect(formatUpdatedAt(at(2026, 10, 6, 0, 1), now)).toBe('昨日 0:01');
  });

  it('omits the year within the same year', () => {
    expect(formatUpdatedAt(at(2026, 10, 5, 9, 3), now)).toBe('10月5日 9:03');
    expect(formatUpdatedAt(at(2026, 1, 1, 12, 0), now)).toBe('1月1日 12:00');
  });

  it('includes the year for earlier years', () => {
    expect(formatUpdatedAt(at(2025, 12, 31, 18, 45), now)).toBe('2025年12月31日 18:45');
  });

  it('treats the last day of the previous year as yesterday on New Year’s Day', () => {
    expect(formatUpdatedAt(at(2026, 12, 31, 22, 0), at(2027, 1, 1, 8, 0))).toBe('昨日 22:00');
  });

  it('shows a neutral text instead of throwing for values Date cannot represent', () => {
    for (const time of [MAX_DATE_TIME + 1, -MAX_DATE_TIME - 1, Number.MAX_VALUE, -Number.MAX_VALUE, NaN, Infinity]) {
      expect(() => formatUpdatedAt(time, now)).not.toThrow();
      expect(formatUpdatedAt(time, now)).toBe(UNKNOWN_UPDATED_AT_TEXT);
    }
  });

  it('keeps the boundaries of the Date range', () => {
    expect(() => formatUpdatedAt(MAX_DATE_TIME, now)).not.toThrow();
    expect(() => formatUpdatedAt(-MAX_DATE_TIME, now)).not.toThrow();
    expect(formatUpdatedAt(MAX_DATE_TIME, now)).not.toBe(UNKNOWN_UPDATED_AT_TEXT);
    expect(formatUpdatedAt(-MAX_DATE_TIME, now)).not.toBe(UNKNOWN_UPDATED_AT_TEXT);
  });
});

describe('updatedAtDateTime', () => {
  it('returns the ISO string for representable values, including zero and the boundaries', () => {
    expect(updatedAtDateTime(0)).toBe('1970-01-01T00:00:00.000Z');
    expect(updatedAtDateTime(MAX_DATE_TIME)).toBe(new Date(MAX_DATE_TIME).toISOString());
    expect(updatedAtDateTime(-MAX_DATE_TIME)).toBe(new Date(-MAX_DATE_TIME).toISOString());
  });

  it('omits the attribute for values Date cannot represent', () => {
    for (const time of [MAX_DATE_TIME + 1, -MAX_DATE_TIME - 1, Number.MAX_VALUE, -Number.MAX_VALUE, NaN, Infinity]) {
      expect(updatedAtDateTime(time)).toBeUndefined();
    }
  });
});

describe('documentAccessibleName', () => {
  it('starts with the chart name and reads the size and the update time', () => {
    expect(documentAccessibleName({ name: 'ケーブル模様', rows: 40, cols: 30, updatedAt: at(2026, 10, 7, 9, 0) }, now))
      .toBe('ケーブル模様、40段×30目、更新 今日 9:00');
  });

  it('uses the neutral update text for values Date cannot represent', () => {
    expect(documentAccessibleName({ name: 'ケーブル模様', rows: 40, cols: 30, updatedAt: Number.MAX_VALUE }, now))
      .toBe(`ケーブル模様、40段×30目、更新 ${UNKNOWN_UPDATED_AT_TEXT}`);
  });
});

describe('documentActionName', () => {
  it('names the target chart and the action', () => {
    expect(documentActionName('rename', 'ケーブル模様')).toBe('ケーブル模様の名前を変更');
    expect(documentActionName('duplicate', 'ケーブル模様')).toBe('ケーブル模様を複製');
    expect(documentActionName('delete', 'ケーブル模様')).toBe('ケーブル模様を削除');
  });

  it('contains the visible label of each button', () => {
    for (const action of ['rename', 'duplicate', 'delete'] as const) {
      expect(documentActionName(action, '地模様')).toContain(DOCUMENT_ACTION_LABELS[action]);
    }
  });
});

describe('msUntilNextDay', () => {
  it('counts down to the next local midnight', () => {
    expect(msUntilNextDay(at(2026, 10, 7, 23, 59))).toBe(60 * 1000);
    expect(msUntilNextDay(at(2026, 10, 7, 0, 0))).toBe(at(2026, 10, 8) - at(2026, 10, 7));
    expect(msUntilNextDay(at(2026, 12, 31, 12, 0))).toBe(at(2027, 1, 1) - at(2026, 12, 31, 12, 0));
  });
});
