import { vi } from 'vitest';

type CanvasDraw = Record<string, (...args: never[]) => unknown>;

/** jsdomにはCanvas描画が無い。盤面の描画を確かめないテストで使う。 */
export function disableCanvas() {
  return vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
}

/**
 * Canvasの大きさと描画を置き換える。描画命令は受け流し、確かめる命令だけを`draw`で受け取る。
 * 大きさは描くたびに`size`から読むので、テストの途中で書き換えられる。戻り値を呼ぶと元に戻る。
 */
export function stubCanvas(size: { width: number; height: number }, draw: CanvasDraw = {}) {
  for (const [key, dimension] of [['clientWidth', 'width'], ['clientHeight', 'height']] as const) {
    Object.defineProperty(HTMLCanvasElement.prototype, key, { configurable: true, get: () => size[dimension] });
  }
  const context = new Proxy({}, {
    get: (_target, key) => {
      if (typeof key === 'string' && key in draw) return draw[key];
      return key === 'measureText' ? () => ({ width: 10 }) : () => undefined;
    },
    set: () => true,
  });
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as CanvasRenderingContext2D);
  return () => {
    getContext.mockRestore();
    for (const key of ['clientWidth', 'clientHeight'] as const) {
      delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>)[key];
    }
  };
}

/** `requestAnimationFrame`の処理をためて、`flush`で順に呼ぶ。`vi.unstubAllGlobals`で元に戻す。 */
export function stubAnimationFrames() {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  return {
    flush() {
      while (frames.length) frames.shift()!(0);
    },
  };
}
