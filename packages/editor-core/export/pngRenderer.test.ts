import { afterEach, describe, expect, it, vi } from 'vitest';
import { Board } from '../model/Board';
import { pngHeader, whitePixel } from './pngCanvas.test-helper';
import { PngCanvasError } from './pngErrors';
import { minimumPngBytes, pngDimensions, renderPng } from './pngRenderer';
import { validatePngSize } from './pngLayout';

describe('renderPng with real symbols', () => {
  it('draws colored single and multi-cell glyphs and whiteout on a dark ground', async () => {
    // Canvasの描画命令を記録する。drawCellとdrawGlyphは実装をそのまま通す。
    const strokes: Array<{ color: string; origin: number[]; path: number[][] }> = [];
    const fills: Array<{ color: string; rect: number[] }> = [];
    let origin = [0, 0];
    let path: number[][] = [];
    const context = {
      fillStyle: '', strokeStyle: '',
      fillRect: (...rect: number[]) => fills.push({ color: context.fillStyle, rect }),
      fillText: vi.fn(), save: vi.fn(), restore: vi.fn(), scale: vi.fn(), getImageData: whitePixel,
      translate: (x: number, y: number) => { origin = [x, y]; },
      beginPath: () => { path = []; },
      moveTo: (...point: number[]) => path.push(point),
      lineTo: (...point: number[]) => path.push(point),
      ellipse: vi.fn(), bezierCurveTo: vi.fn(),
      stroke: () => strokes.push({ color: context.strokeStyle, origin: [...origin], path: [...path] }),
    };
    const canvas = {
      width: 0, height: 0, getContext: () => context,
      toBlob: (callback: BlobCallback) => callback(pngHeader(canvas.width, canvas.height)),
    };
    vi.stubGlobal('document', { createElement: () => canvas });
    try {
      const board = new Board(2, 4);
      board.place(0, 0, 'knit', '#c83264', false);
      board.place(1, 1, 'right_up_two_one', '#2468ac', false);
      board.place(1, 3, 'erase', '#abcdef', false);
      expect((await renderPng(board, 24, '#1e1e1e')).type).toBe('image/png');
      const knit = strokes.filter((stroke) => stroke.color === '#c83264');
      expect(knit).toEqual([expect.objectContaining({ origin: [24, 24] })]);
      expect(knit[0].path.length).toBeGreaterThan(1);
      const wide = strokes.find((stroke) => stroke.color === '#2468ac')!;
      expect(wide.origin).toEqual([48, 48]);
      expect(Math.max(...wide.path.map((point) => point[0]))).toBeGreaterThan(100);
      expect(fills).toContainEqual({ color: '#fff', rect: [96, 48, 24, 24] });
      strokes.length = 0;
      fills.length = 0;
      await renderPng(new Board(2, 4), 24, '#1e1e1e');
      expect(strokes.some((stroke) => ['#c83264', '#2468ac'].includes(stroke.color))).toBe(false);
      expect(fills).not.toContainEqual({ color: '#fff', rect: [96, 48, 24, 24] });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('renderPng canvas release', () => {
  /** 描画命令を何もしない関数で受けるCanvasの代わり。 */
  function fakeCanvas(overrides: { context?: object | null; toBlob?: (callback: BlobCallback) => void } = {}) {
    const context = overrides.context === undefined
      ? new Proxy({ getImageData: whitePixel } as Record<string | symbol, unknown>, {
        get: (target, key) => key in target ? target[key] : (target[key] = vi.fn()),
        set: (target, key, value) => { target[key] = value; return true; },
      })
      : overrides.context;
    const canvas = {
      width: 0, height: 0,
      getContext: () => context,
      toBlob: overrides.toBlob ?? ((callback: BlobCallback) => callback(pngHeader(canvas.width, canvas.height))),
    };
    vi.stubGlobal('document', { createElement: () => canvas });
    return canvas;
  }
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the canvas until encoding completes and then shrinks it', async () => {
    let complete!: BlobCallback;
    const canvas = fakeCanvas({ toBlob: (callback) => { complete = callback; } });
    const board = new Board(2, 2);
    const size = validatePngSize(board, 24);
    const pending = renderPng(board, 24);
    await Promise.resolve();
    // エンコード中は描画面を縮めない。
    expect([canvas.width, canvas.height]).toEqual([size.width, size.height]);
    const blob = pngHeader(size.width, size.height);
    complete(blob);
    expect(await pending).toBe(blob);
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  it.each([
    ['an empty blob', () => fakeCanvas({ toBlob: (callback) => callback(null) }), 'PNG生成に失敗しました'],
    ['no 2D context', () => fakeCanvas({ context: null }), 'Canvasを利用できません'],
    ['a toBlob exception', () => fakeCanvas({ toBlob: () => { throw new Error('toBlob失敗'); } }), 'toBlob失敗'],
    ['a drawing exception', () => fakeCanvas({ context: { fillRect: () => { throw new Error('描画失敗'); } } }), '描画失敗'],
  ] as const)('shrinks the canvas after %s', async (_name, create, message) => {
    const canvas = create();
    await expect(renderPng(new Board(2, 2), 24)).rejects.toThrow(message);
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  /** 左上を`pixel`として読み戻す描画面。 */
  function cornerCanvas(pixel: readonly number[]) {
    return fakeCanvas({ context: new Proxy({ getImageData: () => ({ data: new Uint8ClampedArray(pixel) }) } as Record<string | symbol, unknown>, {
      get: (target, key) => key in target ? target[key] : (target[key] = vi.fn()),
      set: (target, key, value) => { target[key] = value; return true; },
    }) });
  }

  // 指紋採取対策のあるブラウザは、読み戻しに小さな揺らぎを加える。
  it.each([
    [[254, 255, 253, 254]],
    [[240, 240, 240, 250]],
  ])('accepts a white corner read back with noise %o', async (pixel) => {
    const canvas = cornerCanvas(pixel);
    const { width, height } = validatePngSize(new Board(2, 2), 24);
    expect(await pngDimensions(await renderPng(new Board(2, 2), 24))).toEqual({ width, height });
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  // iOSのWebKitは描画面を確保できなくても例外を出さず、透明のまま描画を捨て、小さな画像を返す（iPhone 13 miniで163 bytes）。
  it.each([
    ['a canvas that reads back transparent', () => cornerCanvas([0, 0, 0, 0])],
    ['a corner darker than the paper', () => cornerCanvas([239, 255, 255, 255])],
    ['a corner less opaque than the paper', () => cornerCanvas([255, 255, 255, 249])],
    ['an encoded image smaller than the canvas', () => fakeCanvas({ toBlob: (callback) => callback(pngHeader(1, 1)) })],
    ['an encoded image cut short', () => fakeCanvas({ toBlob: (callback) => callback(new Blob([pngHeader(96, 96).slice(0, 40)], { type: 'image/png' })) })],
    ['an encoded image that is not a PNG', () => fakeCanvas({ toBlob: (callback) => callback(new Blob(['x'.repeat(163)], { type: 'image/png' })) })],
  ] as const)('reports a failed canvas allocation for %s and shrinks the canvas', async (_name, create) => {
    const canvas = create();
    const result = renderPng(new Board(2, 2), 24);
    await expect(result).rejects.toBeInstanceOf(PngCanvasError);
    await expect(result).rejects.toThrow('1マスの画素数を下げるか、PDFで保存してください');
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });
});

describe('minimumPngBytes', () => {
  it('is far below what the iPhone 17 produced and above the broken 163-byte output', () => {
    // 1000×1000・1セル7px。iPhone 17とiPadでは19,249,226 bytes、iPhone 13 miniでは163 bytesだった。
    expect(minimumPngBytes(7052, 7028)).toBeGreaterThan(163);
    expect(minimumPngBytes(7052, 7028)).toBeLessThan(19_249_226 / 100);
    expect(minimumPngBytes(1, 1)).toBe(58);
  });
});

describe('pngDimensions', () => {
  it('reads the IHDR width and height', async () => {
    expect(await pngDimensions(pngHeader(7052, 7028))).toEqual({ width: 7052, height: 7028 });
  });

  it.each([
    ['too short', new Blob([new Uint8Array(23)])],
    ['not a PNG signature', new Blob([new Uint8Array(24)])],
  ])('returns undefined when %s', async (_name, blob) => {
    expect(await pngDimensions(blob)).toBeUndefined();
  });
});

it.each(['#ffffff', '#1e1e1e'])('PNGの点線を両端の縁の間に描き、一覧にも線を加える（%s）', async (background) => {
  const paths: Array<{ color: string; points: number[][]; dash: number[]; width: number }> = [];
  const fills: number[][][] = [];
  let points: number[][] = [];
  let dash: number[] = [];
  const context = {
    fillStyle: '', strokeStyle: '', lineWidth: 0,
    fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), restore: vi.fn(), getImageData: whitePixel,
    beginPath: () => { points = []; },
    moveTo: (...point: number[]) => points.push(point),
    lineTo: (...point: number[]) => points.push(point),
    setLineDash: (value: number[]) => { dash = value; },
    closePath: vi.fn(), fill: () => fills.push([...points]),
    stroke: () => paths.push({ color: context.strokeStyle, points: [...points], dash: [...dash], width: context.lineWidth }),
  };
  const canvas = { width: 0, height: 0, getContext: () => context, toBlob: (callback: BlobCallback) => callback(pngHeader(canvas.width, canvas.height)) };
  vi.stubGlobal('document', { createElement: () => canvas });
  try {
    const board = new Board(6, 3);
    board.addLine(1, 0, 4);
    await renderPng(board, 24, background);
    const line = paths.find((path) => path.dash.length)!;
    expect(line.color).toBe(background === '#ffffff' ? '#333333' : '#e6e6e6');
    // 線は編み目記号の線と同じマスの9%、矢印は長さ46%・幅52%。
    expect(line.width).toBeCloseTo(24 * 0.09);
    expect(line.dash.map((value) => value / 24)).toEqual([expect.closeTo(0.14), expect.closeTo(0.1)]);
    expect(line.points).toEqual([[60, 48], [60, expect.closeTo(120 - 24 * 0.46)]]);
    const arrow = fills.find((fill) => fill.length === 3 && fill[0][1] === 120)!;
    expect(arrow[0]).toEqual([60, 120]);
    expect(arrow[2][0] - arrow[1][0]).toBeCloseTo(24 * 0.52);
    expect(arrow[1][1]).toBeCloseTo(120 - 24 * 0.46);
    await renderPng(board, 24, background, { includeTitleAndLegend: true });
    expect(context.fillText).toHaveBeenCalledWith('線', expect.any(Number), expect.any(Number), expect.any(Number));
    expect(validatePngSize(board, 24, { includeTitleAndLegend: true }).height).toBeGreaterThan(validatePngSize(new Board(6, 3), 24, { includeTitleAndLegend: true }).height);
  } finally { vi.unstubAllGlobals(); }
});
