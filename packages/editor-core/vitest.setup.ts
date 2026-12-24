/**
 * Vitestのすべてのテストより先に読む準備。`vite.shared.ts`の`test.setupFiles`から、Web版とiOS版の両方で使う。
 * 個々のテストで値を変えるときは`vi.stubGlobal`を使い、`vi.unstubAllGlobals`でここの値へ戻す。
 */
declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

// 更新を`act`で囲むことをReactに知らせる。
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// jsdomにはResizeObserverが無い。`scripts/`などnode環境のテストには足さない。
if (typeof window !== 'undefined') {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
}

export {};
