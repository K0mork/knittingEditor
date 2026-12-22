import { describe, expect, it } from 'vitest';
import {
  LABEL_SIZE,
  clampViewport,
  fillBoard,
  initialViewport,
  pinchGestureStart,
  pinchViewport,
  resizeViewport,
  isRowVisible,
  revealRow,
  zoomViewportAt,
} from './viewportGeometry';

describe('clampViewport', () => {
  // 表示領域は番号の帯を除いた400×300。中央は(LABEL_SIZE + 200, LABEL_SIZE + 150)。
  const canvas = { width: LABEL_SIZE + 400, height: LABEL_SIZE + 300 };
  const centerX = LABEL_SIZE + 200;
  const centerY = LABEL_SIZE + 150;
  const board = { rows: 50, cols: 40 };

  it('keeps a position that is already within range', () => {
    const view = { x: 0, y: 0, cell: 20 };
    expect(clampViewport(view, board, canvas)).toBe(view);
  });

  it('stops when the top-left cell reaches the center of the visible area', () => {
    const view = clampViewport({ x: 10_000, y: 10_000, cell: 20 }, board, canvas);
    expect(view.x + 0.5 * view.cell).toBe(centerX);
    expect(view.y + 0.5 * view.cell).toBe(centerY);
  });

  it('stops when the bottom-right cell reaches the center of the visible area', () => {
    const view = clampViewport({ x: -10_000, y: -10_000, cell: 20 }, board, canvas);
    expect(view.x + (board.cols - 0.5) * view.cell).toBe(centerX);
    expect(view.y + (board.rows - 0.5) * view.cell).toBe(centerY);
  });

  it('lets a board smaller than the visible area move until either edge cell reaches the center', () => {
    const small = { rows: 3, cols: 2 };
    const right = clampViewport({ x: 10_000, y: 10_000, cell: 20 }, small, canvas);
    expect(right).toEqual({ x: centerX - 10, y: centerY - 10, cell: 20 });
    const left = clampViewport({ x: -10_000, y: -10_000, cell: 20 }, small, canvas);
    expect(left).toEqual({ x: centerX - 30, y: centerY - 50, cell: 20 });
    // 範囲の内側なら、画面の端へ寄せたりせずにそのまま置ける。
    const inside = { x: centerX - 20, y: centerY - 30, cell: 20 };
    expect(clampViewport(inside, small, canvas)).toBe(inside);
    // 左上の初期位置からは、右下のマスが中央に来るところまで寄せる。
    expect(clampViewport({ x: LABEL_SIZE + 8, y: LABEL_SIZE + 8, cell: 20 }, small, canvas)).toEqual(left);
  });

  it('uses the zoomed cell size for the limits', () => {
    const zoomedIn = clampViewport({ x: -10_000, y: 0, cell: 60 }, board, canvas);
    expect(zoomedIn.x).toBe(centerX - (board.cols - 0.5) * 60);
    expect(zoomedIn.cell).toBe(60);
    const zoomedOut = clampViewport({ x: -10_000, y: 0, cell: 4 }, board, canvas);
    expect(zoomedOut.x).toBe(centerX - (board.cols - 0.5) * 4);
  });

  it('pulls the board back when the canvas shrinks', () => {
    const wide = { width: LABEL_SIZE + 1000, height: LABEL_SIZE + 300 };
    const atRightLimit = clampViewport({ x: 10_000, y: 0, cell: 20 }, board, wide);
    const narrowed = clampViewport(atRightLimit, board, canvas);
    expect(narrowed.x + 0.5 * narrowed.cell).toBe(centerX);
  });

  it('does not move the board before the canvas has a size', () => {
    const view = { x: 10_000, y: -10_000, cell: 20 };
    expect(clampViewport(view, board, { width: 0, height: 0 })).toBe(view);
  });
});

describe('initialViewport', () => {
  for (const canvas of [{ width: 390, height: 400 }, { width: 1000, height: 800 }]) {
    it(`shows stitch 1 and row 1 at ${canvas.width}px without changing zoom`, () => {
      const board = { rows: 20, cols: 20 };
      const view = initialViewport(30, board, canvas);
      expect(view.cell).toBe(30);
      expect(view.x + 19.5 * view.cell).toBeGreaterThan(LABEL_SIZE);
      expect(view.y + 19.5 * view.cell).toBeGreaterThan(LABEL_SIZE);
      expect(view.x + 20 * view.cell).toBeLessThanOrEqual(canvas.width);
      expect(view.y + 20 * view.cell).toBeLessThanOrEqual(canvas.height);
    });
  }
  it('shows the bottom-right start of a board larger than the canvas', () => {
    const canvas = { width: 390, height: 400 };
    const view = initialViewport(30, { rows: 200, cols: 200 }, canvas);
    expect(view.cell).toBe(30);
    expect(view.x + 200 * view.cell).toBeLessThanOrEqual(canvas.width);
    expect(view.y + 200 * view.cell).toBeLessThanOrEqual(canvas.height);
    expect(view.x + 199.5 * view.cell).toBeGreaterThan(LABEL_SIZE);
    expect(view.y + 199.5 * view.cell).toBeGreaterThan(LABEL_SIZE);
    expect(view.x).toBeLessThan(0);
    expect(view.y).toBeLessThan(0);
  });
});

describe('zoomViewportAt', () => {
  const view = { x: -40, y: 10, cell: 30 };
  const position = { x: 240, y: 180 };
  it('keeps the world point under the anchor and reverses an incremental zoom', () => {
    const zoomed = zoomViewportAt(view, position, 1.25);
    expect(zoomed.cell).toBe(37.5);
    expect((position.x - zoomed.x) / zoomed.cell).toBeCloseTo((position.x - view.x) / view.cell);
    expect((position.y - zoomed.y) / zoomed.cell).toBeCloseTo((position.y - view.y) / view.cell);
    expect(zoomViewportAt(zoomed, position, 0.8)).toEqual(view);
  });
  it('clamps cell size while keeping the anchor', () => {
    for (const [factor, cell] of [[100, 72], [0.001, 4]]) {
      const next = zoomViewportAt(view, position, factor);
      expect(next.cell).toBe(cell);
      expect((position.x - next.x) / next.cell).toBeCloseTo((position.x - view.x) / view.cell);
    }
  });
  it('rejects invalid factors and positions', () => {
    for (const factor of [0, -1, NaN, Infinity]) expect(zoomViewportAt(view, position, factor)).toBe(view);
    expect(zoomViewportAt(view, { x: Infinity, y: 1 }, 1.25)).toBe(view);
  });
});

describe('resizeViewport', () => {
  const board = { rows: 20, cols: 20 };
  // 編み始め（右下）を初期配置と同じく、キャンバスの右下から8pxに置いた位置。
  const view = { x: -218, y: -131, cell: 30 };
  const narrow = { width: 390, height: 477, windowWidth: 390, windowHeight: 844 };
  const wide = { width: 850, height: 600, windowWidth: 951, windowHeight: 669 };
  it('anchors the bottom-right through growth and shrinkage without changing zoom', () => {
    const next = resizeViewport(view, narrow, wide, board);
    expect(next).toEqual({ x: 242, y: -8, cell: 30 });
    expect(wide.width - (next.x + 20 * next.cell)).toBe(narrow.width - (view.x + 20 * view.cell));
    expect(wide.height - (next.y + 20 * next.cell)).toBe(narrow.height - (view.y + 20 * view.cell));
    expect(resizeViewport(next, wide, narrow, board)).toEqual(view);
  });
  it('does not move on redraws, board edits or dimension changes at the same canvas size', () => {
    expect(resizeViewport(view, narrow, narrow, board)).toBe(view);
  });
  it('keeps the top-left when selection/paste bars or panels change only the canvas size', () => {
    const withBar = { ...narrow, height: narrow.height - 64 };
    expect(resizeViewport(view, narrow, withBar, board)).toBe(view);
    expect(resizeViewport(view, withBar, narrow, board)).toBe(view);
    expect(resizeViewport(view, narrow, { ...narrow, width: 300 }, board)).toBe(view);
  });
  it('anchors the bottom-right in knit mode even when only the canvas size changes', () => {
    // 横向きで右の操作列が消えて盤面が広がり、戻ると狭くなる。
    const full = { ...wide, width: wide.width + 101, height: wide.height + 69 };
    const start = resizeViewport(view, narrow, wide, board);
    const entered = resizeViewport(start, wide, full, board, undefined, true);
    expect(entered).toEqual({ x: start.x + 101, y: start.y + 69, cell: 30 });
    expect(resizeViewport(entered, full, wide, board, undefined, true)).toEqual(start);
  });
  it('still applies the existing clamp after a resize reaches the movement limit', () => {
    const next = resizeViewport({ x: 100, y: 100, cell: 30 }, narrow, wide, board);
    expect(clampViewport(next, board, wide)).toEqual({ x: 424, y: 223, cell: 30 });
  });
  it('uses the gap after a zoomed-out board to show its start when iPhone Duo closes', () => {
    // 内側の画面で縮小し、右と下に空きを残した32目の盤面。閉じても同じ長さの空きを保つと、
    // 外側の画面では左の約15目が画面の外へ出て、右に4割ほどの空きが残っていた（#367）。
    const inner = { width: 669, height: 649, windowWidth: 669, windowHeight: 869 };
    const outer = { width: 382, height: 458, windowWidth: 466, windowHeight: 678 };
    const zoomed = { rows: 150, cols: 32 };
    const next = resizeViewport({ x: 103, y: -1229, cell: 11 }, inner, outer, zoomed, LABEL_SIZE);
    expect(next).toEqual({ x: 22, y: -1229, cell: 11 });
    // 横は空きを詰めて編み始めを右端から8pxに寄せ、左の隠れていた目を見せる。
    expect(outer.width - (next.x + zoomed.cols * next.cell)).toBe(8);
    // 縦は狭くなった191px分だけ空きを詰め、上へ押し出さない。
    expect(outer.height - (next.y + zoomed.rows * next.cell)).toBe(inner.height - (-1229 + zoomed.rows * 11) - 191);
  });
  it('does not reveal on an axis that grows or keeps its size', () => {
    // キーボードが閉じて縦だけ広がる場合などは、右に空きがあっても利用者が動かした横の位置を保つ。
    const panned = { x: -1450, y: -4000, cell: 30 };
    const shorter = { width: 402, height: 240, windowWidth: 402, windowHeight: 574 };
    const taller = { width: 402, height: 540, windowWidth: 402, windowHeight: 874 };
    expect(resizeViewport(panned, shorter, taller, { rows: 150, cols: 60 })).toEqual({ x: -1450, y: -3700, cell: 30 });
  });
  it('keeps the gap when no part of the board is hidden by the resize', () => {
    // 狭い画面でも全体が見える小さな盤面は、空きを詰めずに右下からの距離を保つ。
    const small = { rows: 5, cols: 5 };
    expect(resizeViewport({ x: 600, y: 300, cell: 30 }, wide, narrow, small)).toEqual({ x: 140, y: 177, cell: 30 });
  });
});

describe('pinchGestureStart', () => {
  it('stores the distance, center and a copy of the viewport', () => {
    const viewport = { x: 36, y: 36, cell: 30 };
    const start = pinchGestureStart({ x: 100, y: 100 }, { x: 200, y: 100 }, viewport);
    expect(start).toEqual({
      distance: 100,
      center: { x: 150, y: 100 },
      viewport: { x: 36, y: 36, cell: 30 },
    });
    expect(start.viewport).not.toBe(viewport);
  });

  it('uses a distance of at least 1 when both pointers are at the same position', () => {
    const start = pinchGestureStart({ x: 50, y: 50 }, { x: 50, y: 50 }, { x: 0, y: 0, cell: 30 });
    expect(start.distance).toBe(1);
    expect(start.center).toEqual({ x: 50, y: 50 });
  });
});

describe('pinchViewport', () => {
  const start = {
    distance: 100,
    center: { x: 150, y: 100 },
    viewport: { x: 36, y: 36, cell: 30 },
  };

  it('keeps the viewport when the pointers keep the same distance and center', () => {
    expect(pinchViewport(start, { x: 100, y: 100 }, { x: 200, y: 100 })).toEqual(start.viewport);
  });

  it('scales the cell and keeps the world point under the center', () => {
    const next = pinchViewport(start, { x: 100, y: 100 }, { x: 220, y: 100 });
    expect(next.cell).toBe(36);
    expect((160 - next.x) / next.cell).toBeCloseTo((150 - start.viewport.x) / start.viewport.cell);
    expect((100 - next.y) / next.cell).toBeCloseTo((100 - start.viewport.y) / start.viewport.cell);
    expect(next.x).toBeCloseTo(23.2);
    expect(next.y).toBeCloseTo(23.2);
  });

  it('clamps the cell size to the supported range', () => {
    expect(pinchViewport(start, { x: 0, y: 100 }, { x: 1000, y: 100 }).cell).toBe(72);
    expect(pinchViewport(start, { x: 100, y: 100 }, { x: 100, y: 100 }).cell).toBe(4);
  });
});

describe('revealRow', () => {
  // 表示領域は番号の帯を除いた400×300。端に近いとみなす幅は高さの2割（60px）。
  const canvas = { width: LABEL_SIZE + 400, height: LABEL_SIZE + 300 };
  const centerY = LABEL_SIZE + 150;
  const board = { rows: 100, cols: 40 };
  const rowCenter = (view: { y: number; cell: number }, row: number) => view.y + (row + 0.5) * view.cell;

  it('leaves the view alone while the row is well inside', () => {
    const view = { x: -30, y: -200, cell: 20 };
    // 内側とみなすのは上辺が(LABEL_SIZE + 60)px以上、下辺が(LABEL_SIZE + 240)px以下。行15〜22はその中。
    expect(revealRow(view, 15, board, canvas)).toBe(view);
    expect(revealRow(view, 22, board, canvas)).toBe(view);
  });

  it('keeps the board edge at the edge of the visible area instead of leaving empty space beyond it', () => {
    const view = { x: -30, y: -200, cell: 20 };
    const bottom = (next: { y: number; cell: number }) => next.y + board.rows * next.cell;
    for (const row of [99, 95, 94]) expect(bottom(revealRow(view, row, board, canvas)), String(row)).toBe(canvas.height - 8);
    // 下端に余白を指定したときは、その分だけ上に置く。
    expect(bottom(revealRow(view, 99, board, canvas, LABEL_SIZE, 40))).toBe(canvas.height - 40);
    for (const row of [0, 3, 6]) expect(revealRow({ ...view, y: -900 }, row, board, canvas).y, String(row)).toBe(LABEL_SIZE + 8);
    // 端まで余裕がある段は、これまでどおり中央に置く。
    expect(rowCenter(revealRow(view, 90, board, canvas), 90)).toBe(centerY);
  });

  it('never moves a row past the center because of a large bottom margin', () => {
    const view = { x: -30, y: -200, cell: 20 };
    expect(rowCenter(revealRow(view, 99, board, canvas, LABEL_SIZE, 260), 99)).toBe(centerY);
  });

  it('keeps a board that fits entirely inside the visible area', () => {
    const small = { rows: 10, cols: 5 };
    // 10段×20px=200px。表示領域300pxに収まるので、はみ出している側だけを戻す。
    expect(revealRow({ x: 60, y: 200, cell: 20 }, 9, small, canvas).y).toBe(canvas.height - 8 - 200);
    expect(revealRow({ x: 60, y: LABEL_SIZE - 5, cell: 20 }, 0, small, canvas).y).toBe(LABEL_SIZE + 8);
    expect(revealRow({ x: 60, y: LABEL_SIZE + 50, cell: 20 }, 0, small, canvas).y).toBe(LABEL_SIZE + 50);
  });

  it('moves only vertically to center a row near the bottom or the top edge', () => {
    for (const row of [23, 14, 7, 50]) {
      const view = { x: -30, y: -200, cell: 20 };
      const next = revealRow(view, row, board, canvas);
      expect(next.x, String(row)).toBe(-30);
      expect(next.cell, String(row)).toBe(20);
      expect(rowCenter(next, row), String(row)).toBe(centerY);
    }
  });

  it('centers the row when zoomed in so far that no row fits between the margins', () => {
    const view = { x: 10, y: 0, cell: 72 };
    const small = { width: LABEL_SIZE + 400, height: LABEL_SIZE + 150 };
    const next = revealRow(view, 40, board, small);
    expect(rowCenter(next, 40)).toBe(LABEL_SIZE + 75);
    expect(next.x).toBe(10);
    // 中央に置いた後も、端に近いとみなして同じ位置へ置き直すだけで動かない。
    expect(rowCenter(revealRow(next, 40, board, small), 40)).toBe(LABEL_SIZE + 75);
  });

  it('leaves a first or last row alone after the user moved it to the center', () => {
    for (const row of [0, 99]) {
      const centered = clampViewport({ x: 0, y: row === 0 ? 5000 : -5000, cell: 20 }, board, canvas);
      expect(rowCenter(centered, row), String(row)).toBe(centerY);
      expect(revealRow(centered, row, board, canvas), String(row)).toBe(centered);
    }
  });

  it('closes the space left beyond every board edge without touching the other positions', () => {
    const { width, height } = canvas;
    // 盤面は800×2000px。右と下に空いた余白、左と上に空いた余白をそれぞれ詰める。
    expect(fillBoard({ x: width - 200 - 800, y: height - 176 - 2000, cell: 20 }, board, canvas)).toEqual({ x: width - 8 - 800, y: height - 8 - 2000, cell: 20 });
    expect(fillBoard({ x: 120, y: 90, cell: 20 }, board, canvas)).toEqual({ x: LABEL_SIZE + 8, y: LABEL_SIZE + 8, cell: 20 });
    expect(fillBoard({ x: -30, y: -1900, cell: 20 }, board, canvas, LABEL_SIZE, 40).y).toBe(height - 40 - 2000);
    const inside = { x: -30, y: -500, cell: 20 };
    expect(fillBoard(inside, board, canvas)).toBe(inside);
    const small = { x: 60, y: LABEL_SIZE + 50, cell: 20 };
    expect(fillBoard(small, { rows: 10, cols: 5 }, canvas)).toBe(small);
  });

  it('tells whether any part of a row is on screen', () => {
    const view = { x: 0, y: -200, cell: 20 };
    // 行11の下辺はLABEL_SIZEより上の40-28=12px、行26の上辺は320px、行27は340px。
    expect([10, 11, 26, 27].map((row) => isRowVisible(view, row, { height: 328 }))).toEqual([false, true, true, false]);
  });

  it('does not move before the canvas has a size', () => {
    const view = { x: 0, y: 0, cell: 20 };
    expect(revealRow(view, 99, board, { width: 0, height: 0 })).toBe(view);
  });
});
