import { act, createElement, createRef, type RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { Board } from '../model/Board';
import { type BoardZoom, BoardCanvas, type CanvasMode } from './BoardCanvas';
import { LABEL_SIZE } from './viewportGeometry';

// 描画APIは使わず、Reactの実際のポインタ処理を検証する。

function pointerTest(mode: CanvasMode, run: (board: Board, send: (type: string, x: number, y: number, button: number, buttons: number) => void, canvas: HTMLCanvasElement) => void, zoomRef?: RefObject<BoardZoom | null>, board: Board = new Board(20, 20)) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(createElement(BoardCanvas, {
    zoomRef, board, revision: 0, mode, stitchKey: 'knit', color: '#000000',
    onChange: () => {}, onSelectionChange: () => {}, onPasteComplete: () => {},
  })));
  const canvas = host.querySelector('canvas')!;
  canvas.setPointerCapture = () => {};
  const send = (type: string, x: number, y: number, button: number, buttons: number) => act(() => {
    const event = new Event(type, { bubbles: true });
    Object.assign(event, { pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y, button, buttons });
    canvas.dispatchEvent(event);
  });
  try { run(board, send, canvas); }
  finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
}

describe('canvas mouse sequences', () => {
  it('erases only the right-down cell and never draws during right drag or release', () => pointerTest('draw', (board, send) => {
    board.place(0, 0, 'knit', '#000000');
    board.place(0, 1, 'knit', '#000000');
    send('pointerdown', 50, 50, 2, 2);
    expect(board.valueAt(0, 0)).toBe(0);
    send('pointermove', 80, 50, -1, 2);
    send('pointermove', 110, 50, -1, 2);
    send('pointerup', 110, 50, 2, 0);
    expect(board.valueAt(0, 0)).toBe(0);
    expect(board.valueAt(0, 1)).not.toBe(0);
    expect(board.valueAt(0, 2)).toBe(0);
    send('pointerdown', 110, 50, 0, 1);
    send('pointerup', 110, 50, 0, 0);
    expect(board.valueAt(0, 2)).not.toBe(0);
  }));

  it('keeps erasing along a right-button drag in erase mode', () => pointerTest('erase', (board, send) => {
    for (let col = 0; col < 5; col++) board.place(0, col, 'knit', '#000000');
    send('pointerdown', 50, 50, 2, 2);
    expect(board.valueAt(0, 0)).toBe(0);
    send('pointermove', 80, 50, -1, 2);
    send('pointermove', 110, 50, -1, 2);
    send('pointerup', 110, 50, 2, 0);
    for (const col of [0, 1, 2]) expect(board.valueAt(0, col)).toBe(0);
    for (const col of [3, 4]) expect(board.valueAt(0, col)).not.toBe(0);
  }));

  for (const mode of ['draw', 'erase'] as const) {
    it(`keeps left-button ${mode} and resumes at band re-entry without bridging the gap`, () => pointerTest(mode, (board, send) => {
      if (mode === 'erase') for (let col = 0; col < 5; col++) board.place(0, col, 'knit', '#000000');
      send('pointerdown', 50, 50, 0, 1);
      send('pointermove', 80, 50, -1, 1);
      send('pointermove', 12, 50, -1, 1);
      send('pointermove', 170, 50, -1, 1);
      send('pointerup', 170, 50, 0, 0);
      for (const col of [0, 1, 4]) expect(board.valueAt(0, col) !== 0).toBe(mode === 'draw');
      for (const col of [2, 3]) expect(board.valueAt(0, col) !== 0).toBe(mode === 'erase');
    }));
  }

  it('keeps the accessible name and description without a keyboard stop', () => pointerTest('draw', (_board, _send, canvas) => {
    expect(canvas.getAttribute('role')).toBe('region');
    expect(canvas.hasAttribute('tabindex')).toBe(false);
    expect(canvas.getAttribute('aria-label')).toContain('20段、20目');
    // 線を引いていない盤面では、読み上げを伸ばさない。
    expect(canvas.getAttribute('aria-label')).not.toContain('ガイド線');
    expect(document.getElementById(canvas.getAttribute('aria-describedby')!)?.textContent).toContain('タップまたはドラッグ');
  }));

  it('reads out the guide-line count after the stitch count', () => {
    const board = new Board(20, 20);
    board.place(2, 2, 'knit', '#000000');
    board.addLine(4, 3, 10);
    return pointerTest('draw', (_board, _send, canvas) => {
      expect(canvas.getAttribute('aria-label')).toBe('編み図編集盤面。20段、20目。記号1個。ガイド線1本。描画モード。選択範囲なし');
    }, undefined, board);
  });
});

describe('initial view timing', () => {
  it('keeps a scroll that arrives before the first frame instead of replacing it with the initial view', () => {
    // 390×477はwebkit-mobile（iPhone 14）の盤面の大きさ。初期位置では表示領域の中央が段13・目15付近になる。
    const size = { clientWidth: 390, clientHeight: 477 };
    for (const [key, value] of Object.entries(size)) Object.defineProperty(HTMLCanvasElement.prototype, key, { configurable: true, get: () => value });
    const context = new Proxy({}, { get: (_target, key) => (key === 'measureText' ? () => ({ width: 10 }) : () => undefined), set: () => true });
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as CanvasRenderingContext2D);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const board = new Board(20, 20);
    try {
      act(() => root.render(createElement(BoardCanvas, {
        board, revision: 0, mode: 'draw', stitchKey: 'knit', color: '#000000',
        onChange: () => {}, onSelectionChange: () => {}, onPasteComplete: () => {},
      })));
      const canvas = host.querySelector('canvas')!;
      canvas.setPointerCapture = () => {};
      // 最初の描画より前に、盤面を右下へ大きく動かす。左上のマスが表示領域の中央で止まる。
      act(() => { canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: -100_000, deltaY: -100_000 })); });
      act(() => { while (frames.length) frames.shift()!(0); });
      const center = { x: LABEL_SIZE + (size.clientWidth - LABEL_SIZE) / 2, y: LABEL_SIZE + (size.clientHeight - LABEL_SIZE) / 2 };
      for (const [type, buttons] of [['pointerdown', 1], ['pointerup', 0]] as const) act(() => {
        const event = new Event(type, { bubbles: true });
        Object.assign(event, { pointerId: 1, pointerType: 'mouse', clientX: center.x, clientY: center.y, button: 0, buttons });
        canvas.dispatchEvent(event);
      });
      expect([...board.cells.keys()].filter((index) => board.cells[index])).toEqual([0]);
    } finally {
      act(() => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
      getContext.mockRestore();
      // 上書きした大きさを消し、HTMLElementの本来の定義へ戻す。
      for (const key of Object.keys(size)) delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>)[key];
    }
  });
});

describe('initial view resizing', () => {
  type Interaction = 'pan' | 'wheel zoom' | 'host zoom' | 'touch gesture';
  const recoveryOrders = ['innerHeight first', 'canvas first', 'together'] as const;

  const withCanvas = (width: number, test: (canvas: {
    size: { width: number; height: number };
    labels: { text: string; x: number; y: number }[];
    input: HTMLInputElement;
    render: (board: Board) => void;
    resize: () => void;
    interact: (interaction: Interaction) => void;
    expectStart: () => void;
  }) => void) => {
    const size = { width, height: 540 };
    for (const [key, dimension] of [['clientWidth', 'width'], ['clientHeight', 'height']] as const) {
      Object.defineProperty(HTMLCanvasElement.prototype, key, { configurable: true, get: () => size[dimension] });
    }
    const labels: { text: string; x: number; y: number }[] = [];
    const context = new Proxy({}, {
      get: (_target, key) => key === 'measureText' ? () => ({ width: 10 })
        : key === 'clearRect' ? () => { labels.length = 0; }
        : key === 'fillText' ? (text: string, x: number, y: number) => labels.push({ text, x, y }) : () => undefined,
      set: () => true,
    });
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as CanvasRenderingContext2D);
    const frames: FrameRequestCallback[] = [];
    let notifyResize = () => {};
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', 874);
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { notifyResize = callback; }
      observe() {}
      disconnect() {}
    });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const draw = () => act(() => { while (frames.length) frames.shift()!(0); });
    const host = document.createElement('div');
    const input = document.createElement('input');
    document.body.append(host, input);
    const root = createRoot(host);
    const zoomRef = createRef<BoardZoom>();
    const render = (board: Board) => {
      act(() => root.render(createElement(BoardCanvas, {
        zoomRef, board, revision: 0, mode: 'draw', stitchKey: 'knit', color: '#000000',
        onChange: () => {}, onSelectionChange: () => {}, onPasteComplete: () => {},
      })));
      draw();
    };
    try {
      render(new Board(20, 20));
      const canvas = host.querySelector('canvas')!;
      canvas.setPointerCapture = () => {};
      vi.spyOn(canvas, 'getBoundingClientRect').mockImplementation(() => ({
        left: 0, top: 0, right: size.width, bottom: size.height, width: size.width, height: size.height,
      } as DOMRect));
      test({
        size, labels, input, render,
        resize: () => { act(notifyResize); draw(); },
        expectStart: () => expect(labels.filter(({ text }) => text === '1')).toEqual([
          { text: '1', x: size.width - 23, y: LABEL_SIZE / 2 },
          { text: '1', x: LABEL_SIZE / 2, y: size.height - 23 },
        ]),
        interact: (interaction) => {
          if (interaction === 'pan' || interaction === 'wheel zoom') {
            act(() => canvas.dispatchEvent(new WheelEvent('wheel', {
              bubbles: true, cancelable: true, clientX: width - 40, clientY: 200,
              deltaX: 45, deltaY: 30, ctrlKey: interaction === 'wheel zoom',
            })));
          } else if (interaction === 'host zoom') {
            act(() => zoomRef.current!.zoom(0.8, { x: width - 40, y: 200 }));
          } else {
            const pointer = (type: string, id: number, x: number) => act(() => {
              const event = new Event(type, { bubbles: true });
              Object.assign(event, { pointerId: id, pointerType: 'touch', clientX: x, clientY: 150, button: 0 });
              canvas.dispatchEvent(event);
            });
            pointer('pointerdown', 1, width - 180);
            pointer('pointerdown', 2, width - 80);
            pointer('pointermove', 2, width - 100);
            pointer('pointerup', 2, width - 100);
            pointer('pointerup', 1, width - 180);
          }
          draw();
        },
      });
    } finally {
      act(() => root.unmount());
      host.remove();
      input.remove();
      vi.unstubAllGlobals();
      getContext.mockRestore();
      delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientWidth;
      delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientHeight;
    }
  };

  it('keeps the cast-on corner when window.innerWidth follows the turned page late', () => withCanvas(402, ({ size, resize, expectStart }) => {
    const page = { width: 402 };
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, get: () => page.width });
    try {
      resize();
      for (const [width, height, windowHeight] of [[760, 260, 402], [402, 540, 874], [760, 260, 402], [402, 540, 874]] as const) {
        page.width = width;
        Object.assign(size, { width, height });
        resize();
        vi.stubGlobal('innerWidth', width);
        vi.stubGlobal('innerHeight', windowHeight);
        resize();
      }
      expectStart();
    } finally {
      delete (document.documentElement as unknown as Record<string, unknown>).clientWidth;
    }
  }));

  it.each([402, 1000].flatMap((width) => recoveryOrders.map((order) => ({ width, order }))))(
    'places board B at the recovered bottom-right at $width px with $order', ({ width, order }) => {
      withCanvas(width, ({ size, labels, input, render, resize, expectStart }) => {
        // Aを全高で描いてから名前入力で縮める。新規Bは同じcanvasで初期配置される。
        input.focus();
        vi.stubGlobal('innerHeight', 574);
        size.height = 240;
        resize();
        render(new Board(150, 60));
        expectStart();
        input.blur();
        if (order === 'innerHeight first') {
          vi.stubGlobal('innerHeight', 874);
          resize();
          expectStart();
        } else if (order === 'canvas first') {
          size.height = 540;
          resize();
          expectStart();
        }
        vi.stubGlobal('innerHeight', 874);
        // 途中の高さでは復帰待ちを解除しない。
        if (order === 'innerHeight first') { size.height = 340; resize(); }
        size.height = 540;
        resize();
        expectStart();
        const recovered = [...labels];
        // 再配置は一度だけ。その後のcanvasだけの拡大では段1の位置を保つ。
        size.height = 600;
        resize();
        expect(labels).toEqual(recovered);
        size.height = 540;
        resize();
        expectStart();
      });
    },
  );

  it.each(recoveryOrders.flatMap((order) =>
    (['pan', 'wheel zoom', 'host zoom', 'touch gesture'] as const).map((interaction) => ({ order, interaction })),
  ))('keeps the user view after $interaction with $order', ({ order, interaction }) => {
    withCanvas(402, ({ size, labels, input, render, resize, interact }) => {
      input.focus();
      vi.stubGlobal('innerHeight', 574);
      size.height = 240;
      resize();
      render(new Board(150, 60));
      interact(interaction);
      const before = [...labels];
      expect(before.filter(({ text }) => text === '1')).toHaveLength(2);
      input.blur();
      if (order === 'innerHeight first') {
        vi.stubGlobal('innerHeight', 874);
        resize();
      } else if (order === 'canvas first') {
        size.height = 540;
        resize();
      }
      vi.stubGlobal('innerHeight', 874);
      size.height = 540;
      resize();
      // 同時復帰では高さ差だけ移動し、別々の復帰では既存clampの中央制限だけを適用する。
      // 上側に新しく見える番号は増えるため、操作時に見えた番号の座標と間隔を比較する。
      const firstRow = before.find(({ text, x }) => text === '1' && x === LABEL_SIZE / 2)!;
      const dy = order === 'together' ? 300 : Math.max(0, (LABEL_SIZE + size.height) / 2 - firstRow.y);
      for (const label of before) {
        const actual = labels.find(({ text, x, y }) => text === label.text
          && (label.x === LABEL_SIZE / 2 ? x === LABEL_SIZE / 2 : y === LABEL_SIZE / 2));
        expect(actual).toBeDefined();
        expect(actual!.x).toBeCloseTo(label.x);
        expect(actual!.y).toBeCloseTo(label.y + (label.x === LABEL_SIZE / 2 ? dy : 0));
      }
      expect(firstRow.y + dy).not.toBe(size.height - 23);
    });
  });

  it.each([402, 1000].flatMap((width) => [150, 1000].map((rows) => ({ width, rows }))))(
    'keeps local coordinates when only selection bars or panels resize a $rows-row canvas at $width px', ({ width, rows }) => {
      withCanvas(width, ({ size, labels, render, resize }) => {
        render(new Board(rows, 60));
        // 段10・目10は帯が出ても表示内に残るため、クリップの変化と移動を区別できる。
        const tenthLabels = () => labels.filter(({ text }) => text === '10');
        const before = [...tenthLabels()];
        expect(before).toHaveLength(2);
        for (const next of [
          { width, height: 468 }, { width, height: 540 },
          { width: width - 64, height: 540 }, { width, height: 540 },
        ]) {
          Object.assign(size, next);
          resize();
          expect(tenthLabels()).toEqual(before);
        }
      });
    },
  );
});

describe('host board zoom', () => {
  it.each(['point', 'center'] as const)('zooms around a client %s without editing the board', (anchor) => {
    const zoomRef = createRef<BoardZoom>();
    pointerTest('draw', (board, send, canvas) => {
      Object.defineProperty(canvas, 'clientWidth', { value: 400, configurable: true });
      Object.defineProperty(canvas, 'clientHeight', { value: 400, configurable: true });
      vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 150, right: 500, bottom: 550, width: 400, height: 400 } as DOMRect);
      zoomRef.current!.zoom(2, anchor === 'point' ? { x: 250, y: 300 } : undefined);
      expect(board.cells.some(Boolean)).toBe(false);
      // 盤面外からのズームは無視する。
      zoomRef.current!.zoom(0.5, { x: 99, y: 300 });
      const local = anchor === 'point' ? 230 : 330;
      send('pointerdown', 100 + local, 150 + local, 0, 1);
      send('pointerup', 100 + local, 150 + local, 0, 0);
      const cell = anchor === 'point' ? 5 : 7;
      expect([...board.cells.keys()].filter(index => board.cells[index])).toEqual([cell * board.cols + cell]);
    }, zoomRef);
    expect(zoomRef.current).toBeNull();
  });
});


describe('keyboard viewport resizing', () => {
  it('restores the same pan after keyboard height changes, including blur before dismissal', () => {
    const size = { width: 390, height: 477 };
    for (const [key, dimension] of [['clientWidth', 'width'], ['clientHeight', 'height']] as const) {
      Object.defineProperty(HTMLCanvasElement.prototype, key, { configurable: true, get: () => size[dimension] });
    }
    const labels: unknown[][] = [];
    const context = new Proxy({}, {
      get: (_target, key) => key === 'measureText' ? () => ({ width: 10 })
        : key === 'clearRect' ? () => { labels.length = 0; }
        : key === 'fillText' ? (...args: unknown[]) => labels.push(args) : () => undefined,
      set: () => true,
    });
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as CanvasRenderingContext2D);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('innerWidth', 390);
    vi.stubGlobal('innerHeight', 844);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const draw = () => act(() => {
      labels.length = 0;
      while (frames.length) frames.shift()!(0);
    });
    const host = document.createElement('div');
    const input = document.createElement('input');
    document.body.append(host, input);
    const root = createRoot(host);
    try {
      act(() => root.render(createElement(BoardCanvas, {
        board: new Board(20, 20), revision: 0, mode: 'draw', stitchKey: 'knit', color: '#000000',
        onChange: () => {}, onSelectionChange: () => {}, onPasteComplete: () => {},
      })));
      const canvas = host.querySelector('canvas')!;
      // clamp上限付近のpanで、キーボード中にclampすると復元不能になるケース。
      act(() => { canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: -100_000, deltaY: -100_000 })); });
      draw();
      const before = [...labels];
      expect(before.length).toBeGreaterThan(0);
      input.focus();
      for (const height of [544, 644, 844]) {
        if (height === 644) input.blur();
        vi.stubGlobal('innerHeight', height);
        size.height = height - 367;
        act(() => window.dispatchEvent(new Event('resize')));
        draw();
      }
      expect(labels).toEqual(before);
    } finally {
      act(() => root.unmount());
      host.remove();
      input.remove();
      vi.unstubAllGlobals();
      getContext.mockRestore();
      delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientWidth;
      delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientHeight;
    }
  });
});
