import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Board, type Rect } from '../model/Board';
import { BoardCanvas, type BoardZoom, type CanvasMode } from './BoardCanvas';
import { LABEL_SIZE } from './viewportGeometry';

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

function setup(mode: CanvasMode, selected?: Rect, onTapSide?: (side: 'left' | 'right') => void) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  let board = new Board(20, 20);
  let revision = 0;
  const onChange = vi.fn();
  const onPasteComplete = vi.fn();
  const onEditEnd = vi.fn();
  const source = new Board(1, 1);
  source.place(0, 0, 'knit', '#000000');
  const pasteBlock = mode === 'paste' ? source.createBlock({ top: 0, left: 0, bottom: 0, right: 0 }, 'test') : undefined;
  let selection = selected;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const render = () => root.render(<BoardCanvas board={board} revision={revision} mode={mode} stitchKey="knit" color="#000000"
    selection={selection} pasteBlock={pasteBlock} onChange={onChange} onSelectionChange={(next) => { selection = next; render(); }} onPasteComplete={onPasteComplete} onEditEnd={onEditEnd} onTapSide={onTapSide} />);
  act(render);
  const canvas = host.querySelector('canvas')!;
  canvas.setPointerCapture = () => {};
  const pointer = (type: string, id: number, x: number, y: number, pointerType = 'touch') => act(() => {
    const event = new Event(type, { bubbles: true });
    Object.assign(event, { pointerId: id, clientX: x, clientY: y, pointerType, button: 0 });
    canvas.dispatchEvent(event);
  });
  return { setBoard: (next: Board) => act(() => { board = next; render(); }), revise: () => act(() => { revision++; render(); }), board, onChange, onPasteComplete, onEditEnd, pointer, canvas, setMode: (next: CanvasMode) => act(() => { mode = next; render(); }), selection: () => selection, close: () => act(() => root.unmount()) };
}

describe('canvas touch editing', () => {
  for (const mode of ['draw', 'erase'] as const) {
    it(`discards provisional ${mode} after the first touch moves and a second arrives`, () => {
      const ui = setup(mode);
      if (mode === 'erase') ui.board.place(5, 5, 'knit', '#000000');
      const before = ui.board.cells.slice();
      ui.pointer('pointerdown', 1, 200, 200);
      ui.pointer('pointermove', 1, 203, 202);
      ui.pointer('pointerdown', 2, 260, 200);
      ui.pointer('pointerup', 2, 260, 200);
      ui.pointer('pointerup', 1, 203, 202);
      expect(ui.board.cells).toEqual(before);
      expect(ui.onChange).not.toHaveBeenCalled();
      ui.close();
    });

    it(`commits a single-finger ${mode} stroke`, () => {
      const ui = setup(mode);
      if (mode === 'erase') ui.board.place(5, 5, 'knit', '#000000');
      ui.pointer('pointerdown', 1, 200, 200);
      ui.pointer('pointermove', 1, 203, 202);
      ui.pointer('pointerup', 1, 203, 202);
      expect(ui.board.occupiedStitchCount).toBe(mode === 'draw' ? 1 : 0);
      expect(ui.onChange).toHaveBeenCalledTimes(1);
      ui.close();
    });
  }

  it('restores the previous selection including when the first touch starts outside the board', () => {
    const selected = { top: 2, left: 2, bottom: 6, right: 8 };
    for (const position of [200, 800]) {
      const ui = setup('select', selected);
      ui.pointer('pointerdown', 1, position, position);
      ui.pointer('pointerdown', 2, 260, 200);
      ui.pointer('pointerup', 2, 260, 200);
      ui.pointer('pointerup', 1, position, position);
      expect(ui.selection()).toEqual(selected);
      ui.close();
    }
  });

  for (const mode of ['draw', 'erase', 'select', 'paste', 'line'] as const) {
    it(`ignores band touches in ${mode} mode`, () => {
      const ui = setup(mode);
      // Fill the board so an erase under a band would change it.
      if (mode === 'erase') {
        for (let row = 0; row < ui.board.rows; row += 1) {
          for (let col = 0; col < ui.board.cols; col += 1) ui.board.place(row, col, 'knit', '#000000');
        }
      }
      const before = ui.board.cells.slice();
      ui.canvas.dispatchEvent(new WheelEvent('wheel', { deltaX: 60, deltaY: 60, cancelable: true }));
      ui.pointer('pointerdown', 1, 50, 12);
      ui.pointer('pointerup', 1, 50, 12);
      expect(ui.onChange).not.toHaveBeenCalled();
      expect(ui.onPasteComplete).not.toHaveBeenCalled();
      expect(ui.selection()).toBeUndefined();
      expect(ui.board.cells).toEqual(before);
      ui.close();
    });
  }
});

describe('knit mode', () => {
  /** 範囲選択に切り替えて同じ位置を押し、表示位置がどれだけ動いたかをマスで読む。 */
  const cellUnder = (ui: ReturnType<typeof setup>, x: number, y: number) => {
    ui.setMode('select');
    ui.pointer('pointerdown', 9, x, y, 'mouse');
    ui.pointer('pointerup', 9, x, y, 'mouse');
    return ui.selection();
  };

  it('never edits the board for taps, drags, right clicks or two fingers', () => {
    const ui = setup('knit');
    ui.board.place(1, 1, 'knit', '#000000');
    const before = ui.board.cells.slice();
    ui.pointer('pointerdown', 1, 75, 75);
    ui.pointer('pointerup', 1, 75, 75);
    ui.pointer('pointerdown', 1, 75, 75);
    ui.pointer('pointermove', 1, 135, 105);
    ui.pointer('pointerup', 1, 135, 105);
    act(() => {
      const event = new Event('pointerdown', { bubbles: true });
      Object.assign(event, { pointerId: 2, clientX: 75, clientY: 75, pointerType: 'mouse', button: 2 });
      ui.canvas.dispatchEvent(event);
    });
    ui.pointer('pointerup', 2, 75, 75, 'mouse');
    ui.pointer('pointerdown', 1, 75, 75);
    ui.pointer('pointerdown', 2, 135, 75);
    ui.pointer('pointerup', 2, 135, 75);
    ui.pointer('pointerup', 1, 75, 75);
    expect(ui.board.cells).toEqual(before);
    expect(ui.onChange).not.toHaveBeenCalled();
    expect(ui.onEditEnd).not.toHaveBeenCalled();
    expect(ui.onPasteComplete).not.toHaveBeenCalled();
    ui.close();
  });

  it('scrolls the board with one finger in both directions', () => {
    const ui = setup('knit');
    expect(cellUnder(ui, 75, 75)).toEqual({ top: 1, left: 1, bottom: 1, right: 1 });
    ui.setMode('knit');
    ui.pointer('pointerdown', 1, 200, 200);
    ui.pointer('pointermove', 1, 170, 140);
    ui.pointer('pointermove', 1, 140, 110);
    ui.pointer('pointerup', 1, 140, 110);
    // 横に60px（2マス）、縦に90px（3マス）動いた。
    expect(cellUnder(ui, 75, 75)).toEqual({ top: 4, left: 3, bottom: 4, right: 3 });
    ui.close();
  });

  for (const lifted of [1, 2]) {
    it(`continues one-finger scrolling from the remaining finger after finger ${lifted} lifts`, () => {
      const ui = setup('knit');
      ui.pointer('pointerdown', 1, 200, 200);
      ui.pointer('pointerdown', 2, 300, 200);
      ui.pointer('pointerup', lifted, lifted === 1 ? 200 : 300, 200);
      const remaining = lifted === 1 ? 2 : 1;
      const start = remaining === 1 ? 200 : 300;
      ui.pointer('pointermove', remaining, start - 30, 200);
      ui.pointer('pointerup', remaining, start - 30, 200);
      expect(cellUnder(ui, 75, 75)).toEqual({ top: 1, left: 2, bottom: 1, right: 2 });
      ui.close();
    });
  }

  it('drops an unfinished touch stroke when knit mode starts mid-stroke', () => {
    const ui = setup('draw');
    ui.pointer('pointerdown', 1, 75, 75);
    ui.pointer('pointermove', 1, 105, 75);
    ui.setMode('knit');
    ui.pointer('pointerup', 1, 105, 75);
    expect(ui.board.occupiedStitchCount).toBe(0);
    expect(ui.onChange).not.toHaveBeenCalled();
    expect(ui.onEditEnd).not.toHaveBeenCalled();
    ui.close();
  });

  it('describes the read-only board', () => {
    const ui = setup('knit');
    expect(ui.canvas.getAttribute('aria-label')).toContain('編み進めモード');
    expect(document.getElementById('board-instructions')?.textContent).toContain('編み進めモードでは盤面を編集できません');
    expect(ui.canvas.classList.contains('mode-knit')).toBe(true);
    ui.close();
  });
});

it('keeps single-finger selection working and ignores the band endpoint', () => {
  const ui = setup('select');
  ui.pointer('pointerdown', 1, 75, 75);
  ui.pointer('pointermove', 1, 165, 165);
  ui.pointer('pointermove', 1, 12, 165);
  ui.pointer('pointerup', 1, 12, 165);
  expect(ui.selection()).toEqual({ top: 1, left: 1, bottom: 4, right: 4 });
  ui.close();
});

it('expands the released selection from the pointerup endpoint without a committed move', () => {
  for (const [startX, endX] of [[51, 81], [81, 51]]) {
    const ui = setup('select');
    for (let row = 0; row < 3; row++) ui.board.place(row, row % 2, 'slip_stitch', '#000000');
    ui.pointer('pointerdown', 1, startX, 141, 'mouse');
    expect(ui.selection()).toEqual({ top: 3, left: startX === 51 ? 0 : 1, bottom: 3, right: startX === 51 ? 0 : 1 });
    // A continuous pointermove need not have rendered before the discrete pointerup.
    ui.pointer('pointerup', 1, endX, 141, 'mouse');
    expect(ui.selection()).toEqual({ top: 0, left: 0, bottom: 3, right: 1 });
    const block = ui.board.createBlock(ui.selection()!, 'chain');
    expect(block.anchors).toHaveLength(3);
    ui.close();
  }
});

it('uses the released endpoint when move and up arrive before React commits', () => {
  const ui = setup('select');
  for (let row = 0; row < 3; row++) ui.board.place(row, row % 2, 'slip_stitch', '#000000');
  ui.pointer('pointerdown', 1, 51, 141, 'mouse');
  act(() => {
    for (const type of ['pointermove', 'pointerup']) {
      const event = new Event(type, { bubbles: true });
      Object.assign(event, { pointerId: 1, clientX: 81, clientY: 141, pointerType: 'mouse', button: 0 });
      ui.canvas.dispatchEvent(event);
    }
  });
  expect(ui.selection()).toEqual({ top: 0, left: 0, bottom: 3, right: 1 });
  ui.close();
});

it('does not paste when a visible-cell tap ends in a number band', () => {
  const ui = setup('paste');
  ui.pointer('pointerdown', 1, 75, 75);
  ui.pointer('pointerup', 1, 12, 75);
  expect(ui.onPasteComplete).not.toHaveBeenCalled();
  expect(ui.board.occupiedStitchCount).toBe(0);
  ui.close();
});

it('does not begin drawing when a finger moves from the band into the board', () => {
  const ui = setup('draw');
  ui.pointer('pointerdown', 1, 12, 75);
  ui.pointer('pointermove', 1, 75, 75);
  ui.pointer('pointerup', 1, 75, 75);
  expect(ui.onChange).not.toHaveBeenCalled();
  ui.close();
});

it('線を2回のタップで作り、途中を押すと消す', () => {
  const ui = setup('line');
  for (const y of [75, 195]) {
    ui.pointer('pointerdown', 1, 75, y);
    ui.pointer('pointerup', 1, 75, y);
  }
  expect(ui.board.lines).toEqual([{ col: 1, top: 1, bottom: 5 }]);
  ui.pointer('pointerdown', 1, 75, 135);
  ui.pointer('pointerup', 1, 75, 135);
  expect(ui.board.lines).toEqual([]);
  expect(ui.onChange).toHaveBeenCalledTimes(2);
  ui.close();
});

it('線のドラッグは列を固定し、2本指やキャンセルでは作らない', () => {
  const ui = setup('line');
  ui.pointer('pointerdown', 1, 75, 75);
  ui.pointer('pointermove', 1, 165, 195);
  ui.pointer('pointerup', 1, 165, 195);
  expect(ui.board.lines).toEqual([{ col: 1, top: 1, bottom: 5 }]);
  ui.pointer('pointerdown', 1, 135, 75);
  ui.pointer('pointermove', 1, 135, 195);
  ui.pointer('pointerdown', 2, 195, 195);
  ui.pointer('pointerup', 2, 195, 195);
  ui.pointer('pointerup', 1, 135, 195);
  ui.pointer('pointerdown', 1, 195, 75);
  ui.pointer('pointermove', 1, 195, 195);
  ui.pointer('pointercancel', 1, 195, 195);
  expect(ui.board.lines).toHaveLength(1);
  ui.close();
});

it('2本指操作の後のタップは新しい始点にし、操作前の始点から線を引かない', () => {
  const ui = setup('line');
  const tap = (x: number, y: number) => {
    ui.pointer('pointerdown', 1, x, y);
    ui.pointer('pointerup', 1, x, y);
  };
  tap(75, 75);
  // 2本指で移動・拡大してから元の位置へ戻す。離した後の表示位置は操作前と同じ。
  ui.pointer('pointerdown', 1, 75, 75);
  ui.pointer('pointerdown', 2, 255, 75);
  ui.pointer('pointermove', 1, 95, 95);
  ui.pointer('pointermove', 2, 295, 105);
  ui.pointer('pointermove', 1, 75, 75);
  ui.pointer('pointermove', 2, 255, 75);
  ui.pointer('pointerup', 2, 255, 75);
  ui.pointer('pointerup', 1, 75, 75);
  // 同じ列の2段以上下を押しても、2本指操作の前の始点からは線を作らない。
  tap(75, 195);
  expect(ui.board.lines).toEqual([]);
  expect(ui.onChange).not.toHaveBeenCalled();
  // そのタップが新しい始点になり、さらに下のマスで線を作る。
  tap(75, 255);
  expect(ui.board.lines).toEqual([{ col: 1, top: 5, bottom: 7 }]);
  expect(ui.onChange).toHaveBeenCalledTimes(1);
  ui.close();
});

it('同じマスとEscapeで始点を取り消し、隣接マスは新しい始点にする', () => {
  const ui = setup('line');
  const tap = (y: number) => {
    ui.pointer('pointerdown', 1, 75, y);
    ui.pointer('pointerup', 1, 75, y);
  };
  tap(75);
  tap(75);
  tap(195);
  expect(ui.board.lines).toEqual([]);
  act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  tap(75);
  tap(105);
  expect(ui.board.lines).toEqual([]);
  tap(195);
  expect(ui.board.lines).toEqual([{ col: 1, top: 2, bottom: 5 }]);
  ui.close();
});

it('消去の1筆で記号と線を消し、タッチの暫定描画でも線を維持する', () => {
  const ui = setup('erase');
  ui.board.addLine(1, 0, 5);
  ui.board.place(2, 1, 'knit', '#ff0000');
  ui.pointer('pointerdown', 1, 75, 105);
  ui.pointer('pointermove', 1, 105, 105);
  ui.pointer('pointerup', 1, 105, 105);
  expect(ui.board.lines).toEqual([]);
  expect(ui.board.occupiedStitchCount).toBe(0);
  ui.close();
  const draw = setup('draw');
  draw.board.addLine(1, 0, 5);
  draw.pointer('pointerdown', 1, 200, 200);
  draw.pointer('pointerup', 1, 200, 200);
  expect(draw.board.lines).toHaveLength(1);
  draw.close();
});


it('モードの切り替えで始点を取り消し、端が接する線を続けて引く', () => {
  const ui = setup('line');
  const tap = (y: number) => {
    ui.pointer('pointerdown', 1, 75, y);
    ui.pointer('pointerup', 1, 75, y);
  };
  tap(75);
  ui.setMode('draw');
  ui.setMode('line');
  tap(195);
  expect(ui.board.lines).toEqual([]);
  tap(315);
  tap(315);
  tap(435);
  expect(ui.board.lines).toEqual([{ col: 1, top: 5, bottom: 9 }, { col: 1, top: 9, bottom: 13 }]);
  expect(ui.onChange).toHaveBeenCalledTimes(2);
  ui.close();
});

it('上の段や別の列を押すと新しい始点になり、作成条件を満たさなければ途中の線を消す', () => {
  const ui = setup('line');
  const tap = (x: number, y: number) => {
    ui.pointer('pointerdown', 1, x, y);
    ui.pointer('pointerup', 1, x, y);
  };
  tap(75, 195);
  tap(75, 75);
  tap(135, 105);
  tap(135, 225);
  expect(ui.board.lines).toEqual([{ col: 3, top: 2, bottom: 6 }]);
  tap(75, 75);
  tap(135, 165);
  expect(ui.board.lines).toEqual([]);
  ui.close();
});

it('始点から同じ列の2段以上下なら、既存の線の途中でも作成を優先する', () => {
  const ui = setup('line');
  ui.board.addLine(1, 2, 6);
  for (const y of [75, 135]) {
    ui.pointer('pointerdown', 1, 75, y);
    ui.pointer('pointerup', 1, 75, y);
  }
  expect(ui.board.lines).toEqual([{ col: 1, top: 1, bottom: 3 }]);
  expect(ui.onChange).toHaveBeenCalledTimes(1);
  ui.close();
});

for (const mode of ['draw', 'erase'] as const) {
  for (const moved of [false, true]) {
    it(`discards ${mode} touch after a board switch (moved: ${moved})`, () => {
      const ui = setup(mode);
      ui.board.place(1, 1, 'knit', '#000000');
      ui.pointer('pointerdown', 1, 75, 75);
      if (moved) ui.pointer('pointermove', 1, 105, 75);
      const next = new Board(10, 10);
      next.place(9, 9, 'knit', '#ff0000');
      const before = next.cells.slice();
      ui.setBoard(next);
      ui.pointer('pointermove', 1, 135, 75);
      ui.pointer('pointerup', 1, 135, 75);
      expect(next.rows).toBe(10);
      expect(next.cells).toEqual(before);
      expect(ui.onChange).not.toHaveBeenCalled();
      ui.close();
    });

    it(`discards ${mode} touch after an external revision (moved: ${moved})`, () => {
      const ui = setup(mode);
      ui.board.place(1, 1, 'knit', '#000000');
      ui.pointer('pointerdown', 1, 75, 75);
      if (moved) ui.pointer('pointermove', 1, 105, 75);
      ui.board.restore(10, 10, new Uint32Array(100));
      ui.revise();
      ui.pointer('pointerup', 1, 105, 75);
      expect(ui.board.rows).toBe(10);
      expect(ui.board.occupiedStitchCount).toBe(0);
      expect(ui.onChange).not.toHaveBeenCalled();
      ui.close();
    });
  }
}

it('does not copy the board for a pinch or an empty erase stroke', () => {
  for (const mode of ['draw', 'erase'] as const) {
    const ui = setup(mode);
    const copy = vi.spyOn(ui.board.cells, 'slice');
    ui.pointer('pointerdown', 1, 75, 75);
    expect(copy).not.toHaveBeenCalled();
    if (mode === 'draw') {
      ui.pointer('pointerdown', 2, 135, 75);
      ui.pointer('pointerup', 2, 135, 75);
    } else {
      ui.pointer('pointermove', 1, 105, 75);
    }
    ui.pointer('pointerup', 1, 105, 75);
    expect(copy).not.toHaveBeenCalled();
    copy.mockRestore();
    ui.close();
  }
});
it('keeps the viewport stable when the active pinch fingers change', () => {
  const frames: FrameRequestCallback[] = [];
  let rects: number[][] = [];
  const context = new Proxy({}, {
    get: (_target, key) => {
      if (key === 'measureText') return () => ({ width: 10 });
      if (key === 'clearRect') return () => { rects = []; };
      if (key === 'fillRect') return (...args: number[]) => rects.push(args);
      return () => {};
    },
    set: () => true,
  });
  const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as CanvasRenderingContext2D);
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', { configurable: true, get: () => 600 });
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', { configurable: true, get: () => 400 });
  const ui = setup('draw');
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
  const flush = () => act(() => { while (frames.length) frames.shift()!(0); });
  try {
    ui.pointer('pointerdown', 1, 100, 100);
    ui.pointer('pointerdown', 2, 200, 100);
    ui.pointer('pointermove', 2, 220, 100);
    flush();
    ui.pointer('pointerdown', 3, 300, 100);
    ui.pointer('pointerup', 1, 100, 100);
    flush();
    const before = rects.map((rect) => [...rect]);
    ui.pointer('pointermove', 2, 220, 100);
    flush();
    expect(rects).toHaveLength(before.length);
    rects.forEach((rect, i) => rect.forEach((value, j) => expect(value).toBeCloseTo(before[i][j], 8)));
    expect(before[1][3]).toBe(36);
    expect(rects[1][3]).toBe(36);
  } finally {
    ui.close();
    spy.mockRestore();
    delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientWidth;
    delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientHeight;
  }
});

it('scrolls only vertically to keep the knit row on screen after zooming in and jumping rows', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  // 今の段を明るくする矩形（`KNIT_ROW_STYLE.lift`）の位置を記録する。
  let lifted: number[] | undefined;
  const state: Record<string | symbol, unknown> = {};
  const context = new Proxy(state, {
    get: (target, key) => {
      if (key in target) return target[key];
      if (key === 'measureText') return () => ({ width: 10 });
      if (key === 'fillRect') return (...args: number[]) => { if (target.fillStyle === 'rgba(255, 255, 255, .2)') lifted = args; };
      return () => {};
    },
    set: (target, key, value) => { target[key] = value; return true; },
  });
  const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as CanvasRenderingContext2D);
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', { configurable: true, get: () => 600 });
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', { configurable: true, get: () => 400 });
  const board = new Board(150, 20);
  const zoomRef: { current: BoardZoom | null } = { current: null };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const render = (knitRow: number) => act(() => root.render(<BoardCanvas zoomRef={zoomRef} board={board} revision={0} mode="knit" stitchKey="knit" color="#000000"
    knitRow={knitRow} onChange={() => {}} onSelectionChange={() => {}} onPasteComplete={() => {}} />));
  const flush = () => act(() => { while (frames.length) frames.shift()!(0); });
  // 番号の帯（28px）を除いた表示領域の中央。
  const centerY = 28 + (400 - 28) / 2;
  try {
    render(1);
    flush();
    host.querySelector('canvas')!.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 600, height: 400 });
    // いちばん拡大し（1マス72px）、今の段が表示領域の中にあることを確かめる。
    act(() => zoomRef.current!.zoom(3));
    render(1);
    flush();
    const [x, y, , height] = lifted!;
    expect(height).toBe(72);
    expect(y).toBeGreaterThanOrEqual(28);
    expect(y + height).toBeLessThanOrEqual(400);

    // 今の段が画面の外になるまで動かしてから拡大・縮小しても、見ている場所を今の段へ戻さない。
    act(() => { host.querySelector('canvas')!.dispatchEvent(new WheelEvent('wheel', { deltaY: -3000, cancelable: true })); });
    act(() => zoomRef.current!.zoom(0.5));
    act(() => zoomRef.current!.zoom(3));
    flush();
    expect(lifted![1]).toBeGreaterThan(400);

    // 遠くの段へ移ると、横の位置と倍率は変えずに縦だけ動かし、段を中央に置く。
    render(80);
    flush();
    expect(lifted![0]).toBe(x);
    expect(lifted![3]).toBe(72);
    expect(lifted![1] + 36).toBeCloseTo(centerY, 6);

    // 1段送るだけなら画面の中にあるので動かさない。
    render(81);
    flush();
    expect(lifted![1] + 36).toBeCloseTo(centerY - 72, 6);
  } finally {
    act(() => root.unmount());
    spy.mockRestore();
    delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientWidth;
    delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientHeight;
  }
});

it('aligns the first row to the bottom when entering knit mode also changes the canvas size', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  let lifted: number[] | undefined;
  const state: Record<string | symbol, unknown> = {};
  const context = new Proxy(state, {
    get: (target, key) => {
      if (key in target) return target[key];
      if (key === 'measureText') return () => ({ width: 10 });
      if (key === 'fillRect') return (...args: number[]) => { if (target.fillStyle === 'rgba(255, 255, 255, .2)') lifted = args; };
      return () => {};
    },
    set: (target, key, value) => { target[key] = value; return true; },
  });
  const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as CanvasRenderingContext2D);
  // 段送りのボタンを避ける余白（CSSの`scroll-padding-bottom`）。
  const style = vi.spyOn(window, 'getComputedStyle').mockReturnValue({ scrollPaddingBottom: '150px', getPropertyValue: () => '' } as unknown as CSSStyleDeclaration);
  let size = { width: 500, height: 360 };
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', { configurable: true, get: () => size.width });
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', { configurable: true, get: () => size.height });
  const board = new Board(150, 60);
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const render = (mode: CanvasMode) => act(() => root.render(<BoardCanvas board={board} revision={0} mode={mode} stitchKey="knit" color="#000000"
    knitRow={mode === 'knit' ? 1 : undefined} onChange={() => {}} onSelectionChange={() => {}} onPasteComplete={() => {}} />));
  const flush = () => act(() => { while (frames.length) frames.shift()!(0); });
  try {
    render('draw');
    flush();
    // 道具列と操作列が消えて、ウィンドウは同じまま盤面だけが広がる。
    size = { width: 600, height: 400 };
    render('knit');
    flush();
    const [x, y, width, height] = lifted!;
    expect(y + height).toBe(400 - 150);
    expect(x + width).toBe(600 - 8);
  } finally {
    act(() => root.unmount());
    spy.mockRestore();
    style.mockRestore();
    delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientWidth;
    delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientHeight;
  }
});

describe('full-screen taps', () => {
  /** 幅400pxの盤面。`time`は接触の時刻（ms）。 */
  function setupTaps() {
    const onTapSide = vi.fn();
    const ui = setup('knit', undefined, onTapSide);
    Object.defineProperty(ui.canvas, 'clientWidth', { configurable: true, value: 400 });
    ui.board.place(1, 1, 'knit', '#000000');
    const before = ui.board.cells.slice();
    const touch = (type: string, id: number, x: number, y: number, time: number, button = 0, pointerType = 'touch') => act(() => {
      const event = new Event(type, { bubbles: true });
      Object.defineProperty(event, 'timeStamp', { value: time });
      Object.assign(event, { pointerId: id, clientX: x, clientY: y, pointerType, button });
      ui.canvas.dispatchEvent(event);
    });
    const finish = () => {
      // どの操作でも盤面は書き換えない。
      expect(ui.board.cells).toEqual(before);
      expect(ui.onChange).not.toHaveBeenCalled();
      expect(ui.onEditEnd).not.toHaveBeenCalled();
      ui.close();
    };
    return { onTapSide, touch, finish };
  }

  it('reports which half was tapped, including a finger that shakes a little', () => {
    const { onTapSide, touch, finish } = setupTaps();
    touch('pointerdown', 1, 300, 200, 0); touch('pointerup', 1, 300, 200, 80);
    touch('pointerdown', 2, 100, 200, 1000); touch('pointermove', 2, 106, 204, 1040); touch('pointerup', 2, 106, 204, 1090);
    expect(onTapSide.mock.calls).toEqual([['right'], ['left']]);
    finish();
  });

  it('ignores drags, long presses, cancelled touches and the secondary button', () => {
    const { onTapSide, touch, finish } = setupTaps();
    touch('pointerdown', 1, 300, 200, 0); touch('pointermove', 1, 300, 230, 50); touch('pointerup', 1, 300, 230, 90);
    // 遠くへ動かしてから元の位置へ戻しても、タップにはしない。
    touch('pointerdown', 1, 300, 200, 1000); touch('pointermove', 1, 300, 260, 1050); touch('pointermove', 1, 300, 200, 1100); touch('pointerup', 1, 300, 200, 1120);
    touch('pointerdown', 1, 300, 200, 2000); touch('pointerup', 1, 300, 200, 2700);
    touch('pointerdown', 1, 300, 200, 3000); touch('pointercancel', 1, 300, 200, 3050);
    touch('pointerdown', 1, 300, 200, 4000, 2); touch('pointerup', 1, 300, 200, 4050, 2);
    expect(onTapSide).not.toHaveBeenCalled();
    finish();
  });

  it('ignores every finger of a touch that had a second finger, then accepts the next tap', () => {
    const { onTapSide, touch, finish } = setupTaps();
    touch('pointerdown', 1, 300, 200, 0); touch('pointerdown', 2, 320, 200, 30);
    touch('pointerup', 2, 320, 200, 60); touch('pointerup', 1, 300, 200, 90);
    expect(onTapSide).not.toHaveBeenCalled();
    touch('pointerdown', 3, 300, 200, 500); touch('pointerup', 3, 300, 200, 560);
    expect(onTapSide.mock.calls).toEqual([['right']]);
    finish();
  });

  it('accepts exactly 10px and 500ms and rejects 11px or 501ms', () => {
    const { onTapSide, touch, finish } = setupTaps();
    touch('pointerdown', 1, 300, 200, 0);
    touch('pointermove', 1, 310, 200, 100);
    touch('pointerup', 1, 310, 200, 500);
    touch('pointerdown', 2, 300, 200, 1000);
    touch('pointermove', 2, 311, 200, 1100);
    touch('pointerup', 2, 311, 200, 1200);
    touch('pointerdown', 3, 300, 200, 2000);
    touch('pointerup', 3, 300, 200, 2501);
    expect(onTapSide.mock.calls).toEqual([['right']]);
    finish();
  });

  it('uses the side of the released point when the tap crosses the centre within the allowed movement', () => {
    const { onTapSide, touch, finish } = setupTaps();
    touch('pointerdown', 1, 198, 200, 0);
    touch('pointerup', 1, 202, 200, 100);
    touch('pointerdown', 2, 202, 200, 200);
    touch('pointerup', 2, 198, 200, 300);
    expect(onTapSide.mock.calls).toEqual([['right'], ['left']]);
    finish();
  });

  it('ignores a pinch with two fingers', () => {
    const { onTapSide, touch, finish } = setupTaps();
    touch('pointerdown', 1, 200, 200, 0);
    touch('pointerdown', 2, 300, 200, 0);
    touch('pointermove', 1, 190, 200, 50);
    touch('pointermove', 2, 310, 200, 50);
    touch('pointerup', 2, 310, 200, 100);
    touch('pointerup', 1, 190, 200, 100);
    expect(onTapSide).not.toHaveBeenCalled();
    finish();
  });

  it('moves the row for an Apple Pencil tap and a mouse click as well', () => {
    const { onTapSide, touch, finish } = setupTaps();
    touch('pointerdown', 1, 300, 200, 0, 0, 'pen');
    touch('pointerup', 1, 300, 200, 80, 0, 'pen');
    touch('pointerdown', 2, 100, 200, 200, 0, 'mouse');
    touch('pointerup', 2, 100, 200, 280, 0, 'mouse');
    expect(onTapSide.mock.calls).toEqual([['right'], ['left']]);
    finish();
  });
});

describe('knit row after keyboard', () => {
  const cases = [
    { name: 'portrait iPhone', width: 390, windowWidth: 390, fullHeight: 600, fullWindow: 844, smallHeight: 240, smallWindow: 574 },
    { name: 'landscape iPhone', width: 756, windowWidth: 874, fullHeight: 402, fullWindow: 402, smallHeight: 120, smallWindow: 160 },
    { name: 'iPad', width: 1000, windowWidth: 1000, fullHeight: 800, fullWindow: 844, smallHeight: 160, smallWindow: 250 },
  ] as const;

  function mountKnit(options: typeof cases[number]) {
    const { width, windowWidth, fullHeight, fullWindow } = options;
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('innerWidth', windowWidth);
    vi.stubGlobal('innerHeight', fullWindow);
    let lifted: number[] | undefined;
    const state: Record<string | symbol, unknown> = {};
    const context = new Proxy(state, {
      get: (target, key) => {
        if (key in target) return target[key];
        if (key === 'measureText') return () => ({ width: 10 });
        if (key === 'fillRect') return (...args: number[]) => {
          if (target.fillStyle === 'rgba(255, 255, 255, .2)') lifted = args;
        };
        return () => {};
      },
      set: (target, key, value) => { target[key] = value; return true; },
    });
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as CanvasRenderingContext2D);
    const size: { width: number; height: number } = { width, height: fullHeight };
    Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', { configurable: true, get: () => size.width });
    Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', { configurable: true, get: () => size.height });
    const board = new Board(150, 60);
    const host = document.createElement('div');
    const input = document.createElement('input');
    document.body.append(host, input);
    const root = createRoot(host);
    const render = (row: number) => act(() => root.render(<BoardCanvas board={board} revision={0} mode="knit" stitchKey="knit" color="#000000"
      knitRow={row} onChange={() => {}} onSelectionChange={() => {}} onPasteComplete={() => {}} />));
    const flush = () => act(() => { while (frames.length) frames.shift()!(0); });
    render(1);
    flush();
    const canvas = host.querySelector('canvas')!;
    canvas.setPointerCapture = () => {};
    const close = () => {
      act(() => root.unmount());
      host.remove();
      input.remove();
      spy.mockRestore();
      delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientWidth;
      delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientHeight;
    };
    const resize = (height: number, windowHeight: number) => {
      vi.stubGlobal('innerHeight', windowHeight);
      size.height = height;
      act(() => window.dispatchEvent(new Event('resize')));
      flush();
    };
    const rowCenter = () => lifted![1] + lifted![3] / 2;
    return { canvas, input, render, flush, resize, rowCenter, lifted: () => lifted!, close };
  }

  it.each(cases)('reveals the changed row again when the full height returns on $name', (options) => {
    const ui = mountKnit(options);
    try {
      ui.input.focus();
      ui.resize(options.smallHeight, options.smallWindow);
      ui.render(80);
      ui.flush();
      const smallCenter = LABEL_SIZE + (options.smallHeight - LABEL_SIZE) / 2;
      expect(ui.rowCenter()).toBeCloseTo(smallCenter, 6);
      ui.input.blur();
      ui.resize(options.fullHeight, options.fullWindow);
      const fullCenter = LABEL_SIZE + (options.fullHeight - LABEL_SIZE) / 2;
      expect(ui.rowCenter()).toBeCloseTo(fullCenter, 6);
    } finally {
      ui.close();
    }
  });

  it('keeps the user position when they moved the board while the keyboard was open', () => {
    const options = cases[0];
    const ui = mountKnit(options);
    try {
      ui.input.focus();
      ui.resize(options.smallHeight, options.smallWindow);
      ui.render(80);
      ui.flush();
      act(() => ui.canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 0, deltaY: -100 })));
      ui.flush();
      const movedCenter = ui.rowCenter();
      ui.input.blur();
      ui.resize(options.fullHeight, options.fullWindow);
      expect(ui.rowCenter()).toBeCloseTo(movedCenter, 6);
    } finally {
      ui.close();
    }
  });

  it('leaves the position exactly unchanged when no row changed while the keyboard was open', () => {
    const options = cases[1];
    const ui = mountKnit(options);
    try {
      const before = ui.lifted().slice();
      ui.input.focus();
      ui.resize(options.smallHeight, options.smallWindow);
      ui.input.blur();
      ui.resize(options.fullHeight, options.fullWindow);
      expect(ui.lifted()).toEqual(before);
    } finally {
      ui.close();
    }
  });
});

describe('initial position', () => {
  /** 表示位置は、右下の角を押したときに入力されるマスで確かめる。 */
  function setupSized() {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const context = new Proxy({} as Record<string | symbol, unknown>, {
      get: (target, key) => key in target ? target[key] : key === 'measureText' ? () => ({ width: 10 }) : () => {},
      set: (target, key, value) => { target[key] = value; return true; },
    });
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as CanvasRenderingContext2D);
    let size = { width: 864, height: 534 };
    Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', { configurable: true, get: () => size.width });
    Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', { configurable: true, get: () => size.height });
    const board = new Board(150, 60);
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    let revision = 0;
    const render = () => act(() => root.render(<BoardCanvas board={board} revision={revision++} mode="draw" stitchKey="knit" color="#000000"
      onChange={() => {}} onSelectionChange={() => {}} onPasteComplete={() => {}} />));
    const flush = () => act(() => { while (frames.length) frames.shift()!(0); });
    render();
    flush();
    const canvas = host.querySelector('canvas')!;
    canvas.setPointerCapture = () => {};
    return {
      /** 右か下のセーフエリアが後から届き、その分だけ盤面が小さくなる。 */
      receiveSafeArea: (edge: 'right' | 'bottom') => {
        document.documentElement.style.setProperty(`--safe-${edge}`, edge === 'right' ? '84px' : '34px');
        size = edge === 'right' ? { width: 780, height: 534 } : { width: 864, height: 500 };
        render();
        flush();
      },
      /** 右下の角から20pxの位置を押して、入力された段と目（下と右から数える）を返す。 */
      tapCorner: () => {
        for (const type of ['pointerdown', 'pointerup']) act(() => {
          const event = new Event(type, { bubbles: true });
          Object.assign(event, { pointerId: 1, clientX: size.width - 20, clientY: size.height - 20, pointerType: 'touch', button: 0 });
          canvas.dispatchEvent(event);
        });
        const index = board.cells.findIndex((cell) => cell !== 0);
        board.clear();
        return index < 0 ? undefined : { row: board.rows - Math.floor(index / board.cols), col: board.cols - index % board.cols };
      },
      close: () => {
        act(() => root.unmount());
        spy.mockRestore();
        document.documentElement.removeAttribute('style');
        delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientWidth;
        delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientHeight;
      },
    };
  }

  it.each(['right', 'bottom'] as const)('keeps the first stitch visible when the %s safe area arrives after the first placement', (edge) => {
    const ui = setupSized();
    ui.receiveSafeArea(edge);
    expect(ui.tapCorner()).toEqual({ row: 1, col: 1 });
    ui.close();
  });

  it('leaves the position alone once the user has touched the screen', () => {
    const ui = setupSized();
    expect(ui.tapCorner()).toEqual({ row: 1, col: 1 });
    ui.receiveSafeArea('right');
    // 狭くなった84pxの分だけ右が隠れたままで、同じ位置は4目めになる。
    expect(ui.tapCorner()).toEqual({ row: 1, col: 4 });
    ui.close();
  });
});
