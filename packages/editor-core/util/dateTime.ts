/**
 * Dateとして表せる時刻かどうかの判定。復元した日時と、端末に保存済みの日時の両方で使う。
 */

/**
 * ECMAScriptのTimeClipが受け付ける時刻の絶対値の上限。これを超える値は`new Date()`で
 * Invalid Dateになり、`toISOString()`がRangeErrorを投げる。
 */
export const MAX_DATE_TIME = 8.64e15;

/**
 * `new Date(value).toISOString()`が例外を出さずに日時を表せるか。
 * 0は1970年1月1日として有効なので受け付ける。小数はDateが切り捨てて扱えるので受け付ける。
 */
export function isRepresentableDateTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_DATE_TIME;
}
