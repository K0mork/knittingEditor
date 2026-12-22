/**
 * 操作が`delayMs`を過ぎても終わらなければ、`onDelay`を一度だけ呼ぶ。
 * 操作は打ち切らず、後から終わっても、その結果や失敗をそのまま返す。
 */
export function notifyWhenDelayed<T>(operation: Promise<T>, delayMs: number, onDelay: () => void): Promise<T> {
  const timeoutId = window.setTimeout(onDelay, delayMs);
  return operation.finally(() => window.clearTimeout(timeoutId));
}
