import { describe, expect, it } from 'vitest';
import { Board } from '../model/Board';
import { STITCHES } from '../stitches/catalog';
import {
  KNIT_ROW_STYLE,
  LIGHT_CANVAS_CHROME,
  canvasLabelMetrics,
  canvasLabels,
  drawBoard,
  drawKnitRow,
  fitCanvasLabels,
  glyphSearchStart,
  readCanvasChrome,
  type BoardDrawingInput,
} from './boardDrawing';
import { LABEL_SIZE, canvasCellAt, type Viewport } from './viewportGeometry';

interface DrawCall { name: string; args: unknown[]; fillStyle?: unknown; font?: unknown }

/** 呼ばれた描画命令と、そのときの塗りの色・文字の書体を記録するコンテキスト。 */
function recordingContext() {
  const calls: DrawCall[] = [];
  const state: Record<string | symbol, unknown> = {};
  const context = new Proxy(state, {
    get(target, property) {
      if (property in target) return target[property];
      if (property === 'measureText') return (text: string) => ({ width: text.length * 6 });
      return (...args: unknown[]) => { calls.push({ name: String(property), args, fillStyle: target.fillStyle, font: target.font }); };
    },
    set(target, property, value) {
      target[property] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { context, calls };
}

function drawingInput(board: Board, viewport: Viewport, extra: Partial<BoardDrawingInput> = {}): BoardDrawingInput {
  return {
    board, viewport, band: LABEL_SIZE, fontSize: 11, colExtent: 12, width: 400, height: 600,
    chrome: LIGHT_CANVAS_CHROME, background: '#ffffff', mode: 'knit', ...extra,
  };
}

const fills = (calls: DrawCall[], style: string) => calls.filter((call) => call.name === 'fillRect' && call.fillStyle === style).map((call) => call.args);
const texts = (calls: DrawCall[]) => calls.filter((call) => call.name === 'fillText').map((call) => ({ text: call.args[0], font: call.font }));

describe('glyphSearchStart', () => {
  it('includes off-screen anchors whose multi-cell glyph overlaps the viewport', () => {
    const maxWidth = Math.max(...STITCHES.map((stitch) => stitch.width));
    const maxHeight = Math.max(...STITCHES.map((stitch) => stitch.height));

    expect(glyphSearchStart(8, 9)).toEqual({
      row: 8 - maxHeight + 1,
      col: 9 - maxWidth + 1,
    });
    expect(glyphSearchStart(0, 0)).toEqual({ row: 0, col: 0 });
  });
});

describe('readCanvasChrome', () => {
  it('falls back to the light colors when the stylesheet defines no canvas colors', () => {
    expect(readCanvasChrome(document.createElement('div'))).toEqual(LIGHT_CANVAS_CHROME);
  });

  it('reads the surround, the number band and the numbers from the stylesheet variables', () => {
    const element = document.createElement('div');
    element.style.setProperty('--canvas-surround', '#1c221f');
    element.style.setProperty('--canvas-label-band', 'rgba(28, 34, 31, .96)');
    element.style.setProperty('--canvas-label', '#b6c2ba');
    document.body.append(element);
    expect(readCanvasChrome(element)).toEqual({ surround: '#1c221f', labelBand: 'rgba(28, 34, 31, .96)', label: '#b6c2ba' });
    element.remove();
  });
});

describe('screen label layout and hit testing', () => {
  it('excludes both bands after scrolling and at enlarged text sizes', () => {
    const view = { x: -24, y: -24, cell: 30 };
    expect(canvasCellAt({ x: 50, y: 12 }, view)).toBeUndefined();
    expect(canvasCellAt({ x: 12, y: 50 }, view)).toBeUndefined();
    expect(canvasCellAt({ x: 50, y: 50 }, view)).toEqual({ row: 2, col: 2 });
    expect(canvasCellAt({ x: 50, y: 50 }, view, 56)).toBeUndefined();
  });

  it('scales the font and band with the root font and leaves room for wide numbers', () => {
    expect(canvasLabelMetrics(24)).toEqual({ fontSize: 16.5, band: 42 });
    expect(canvasLabelMetrics(16, 25)).toEqual({ fontSize: 11, band: 33 });
  });

  it('caps the band and shrinks the font until the widest row number fits', () => {
    expect(canvasLabelMetrics(32)).toEqual({ fontSize: 22, band: LABEL_SIZE * 1.5 });
    expect(canvasLabelMetrics(64, 200)).toEqual({ fontSize: 44 * 34 / 200, band: LABEL_SIZE * 1.5 });
    // 文字の幅は大きさに比例するので、縮めた文字で測った幅に8pxを足しても帯を超えない。
    for (const [rootFontSize, digits] of [[24, 4], [32, 3], [32, 4], [48, 4], [53, 2], [64, 4]]) {
      const natural = canvasLabelMetrics(rootFontSize).fontSize;
      const widthAt = (size: number) => digits * 0.6 * size;
      const { fontSize, band } = canvasLabelMetrics(rootFontSize, widthAt(natural));
      expect(band).toBeLessThanOrEqual(LABEL_SIZE * 1.5);
      expect(fontSize).toBeLessThanOrEqual(natural);
      expect(widthAt(fontSize) + 8).toBeLessThanOrEqual(band + 1e-9);
    }
  });

  it('measures again when the real text width does not scale exactly with the font size', () => {
    // 小さい文字ほど相対的に幅が広くなる、比例しない測り方。
    const measure = (size: number) => 4 * 0.6 * size + 3;
    const { fontSize, band } = fitCanvasLabels(32, measure);
    expect(band).toBe(LABEL_SIZE * 1.5);
    expect(measure(fontSize) + 8).toBeLessThanOrEqual(band);
    expect(fitCanvasLabels(16, (size) => 2 * 0.6 * size)).toEqual({ fontSize: 11, band: LABEL_SIZE });
  });

  it('thins four-pixel cells and keeps all label extents outside the corner', () => {
    const labels = canvasLabels(1000, 0, 999, -20, 4, 28, 28, 700);
    expect(labels.length).toBeGreaterThan(0);
    labels.forEach((label, index) => {
      expect(label.number % 10).toBe(0);
      expect(label.position - 14).toBeGreaterThanOrEqual(28);
      if (index) expect(label.position - labels[index - 1].position).toBeGreaterThanOrEqual(32);
    });
  });
});

describe('knit row drawing', () => {
  it('dims the rows above and below and lifts the current row without tinting it', () => {
    const { context, calls } = recordingContext();
    drawKnitRow(context, { rows: 10, cols: 5 }, { x: 40, y: 40, cell: 10 }, 3);
    expect(fills(calls, KNIT_ROW_STYLE.dim)).toEqual([[40, 40, 50, 30], [40, 80, 50, 60]]);
    expect(fills(calls, KNIT_ROW_STYLE.lift)).toEqual([[40, 70, 50, 10]]);
    // 色味を足さず、黒と白の半透明だけで明暗を変える。
    expect(KNIT_ROW_STYLE.dim).toMatch(/^rgba\(0, 0, 0, /);
    expect(KNIT_ROW_STYLE.lift).toMatch(/^rgba\(255, 255, 255, /);
  });

  it('turns the knit row from the bottom-up number into the drawn row', () => {
    const { context, calls } = recordingContext();
    drawBoard(context, drawingInput(new Board(20, 5), { x: 40, y: 40, cell: 30 }, { knitRow: 1 }));
    // 1段目はいちばん下（上から20行目）。その上の19行を暗くし、下には暗くする行がない。
    expect(fills(calls, KNIT_ROW_STYLE.dim)).toEqual([[40, 40, 150, 570], [40, 640, 150, 0]]);
    expect(fills(calls, KNIT_ROW_STYLE.lift)).toEqual([[40, 610, 150, 30]]);
  });

  it('emphasizes the row number even when thinning would hide it and drops the numbers it covers', () => {
    const { context, calls } = recordingContext();
    // 8pxのマスでは偶数の段番号だけを描く。11段目の番号は間引かれるが、強調して描く。
    drawBoard(context, drawingInput(new Board(40, 5), { x: 40, y: 40, cell: 8 }, { knitRow: 11 }));
    const rowNumbers = texts(calls).filter((text) => text.font === '11px system-ui' && Number(text.text) > 5).map((text) => text.text);
    expect(texts(calls)).toContainEqual({ text: '11', font: 'bold 11px system-ui' });
    // 11段目から1マス（8px）しか離れていない10・12段目は描かず、3マス離れた8・14段目は描く。
    expect(rowNumbers).not.toContain('10');
    expect(rowNumbers).not.toContain('12');
    expect(rowNumbers).toContain('8');
    expect(rowNumbers).toContain('14');
    // 札は番号の文字色で塗り、番号は帯の外側の色で書く。
    const badge = calls.find((call) => call.name === 'fillRect' && call.fillStyle === LIGHT_CANVAS_CHROME.label);
    expect(badge?.args).toEqual([2, 40 + (40 - 11 + 0.5) * 8 - 19 / 2, LABEL_SIZE - 4, 19]);
  });

  it('skips the number when the current row is scrolled under the bands or off the screen', () => {
    // 12段目は上から9行目。中心は y + 8.5 × 30 で、帯の下（15px）と画面の外（655px）に置く。
    for (const y of [-240, 400]) {
      const { context, calls } = recordingContext();
      drawBoard(context, drawingInput(new Board(20, 5), { x: 40, y, cell: 30 }, { knitRow: 12 }));
      expect(texts(calls).some((text) => String(text.font).startsWith('bold'))).toBe(false);
    }
  });

  it('keeps the current row tag inside the band when the row is visible near the top or bottom edge', () => {
    const labelHeight = 19;
    for (const [y, expectedTop, expectedCenter, visibleNeighbour] of [
      // 12段目の中心は帯のすぐ下（33px）。札の上端が帯の内側へ収まるよう下げる。
      [-222, LABEL_SIZE, LABEL_SIZE + labelHeight / 2, '11'],
      // 中心は画面の下端のすぐ上（597px）。札の下端を画面の内側へ収める。
      [342, 600 - labelHeight, 600 - labelHeight / 2, '13'],
    ] as const) {
      const { context, calls } = recordingContext();
      drawBoard(context, drawingInput(new Board(20, 5), { x: 40, y, cell: 30 }, { knitRow: 12 }));
      expect(texts(calls)).toContainEqual({ text: '12', font: 'bold 11px system-ui' });
      const boldText = calls.find((call) => call.name === 'fillText' && call.font === 'bold 11px system-ui');
      expect(boldText?.args[2]).toBeCloseTo(expectedCenter, 6);
      const badge = calls.find((call) => call.name === 'fillRect' && call.fillStyle === LIGHT_CANVAS_CHROME.label);
      expect(badge?.args).toEqual([2, expectedTop, LABEL_SIZE - 4, labelHeight]);
      // 帯のすぐ隣に見えている段番号は残す。
      expect(texts(calls)).toContainEqual({ text: visibleNeighbour, font: '11px system-ui' });
    }
  });

  it('drops a neighbouring number only when it overlaps the highlighted tag', () => {
    // 8pxのマスでは偶数の段番号を描く。10段目の札は11段目の高さ19px。16px離れた8・12段目の
    // 文字（11px）は札と重ならないので残し、8px離れた札と同じ段の番号だけを省く。
    const { context, calls } = recordingContext();
    drawBoard(context, drawingInput(new Board(40, 5), { x: 40, y: 40, cell: 8 }, { knitRow: 10 }));
    const rowNumbers = texts(calls).filter((text) => text.font === '11px system-ui' && Number(text.text) > 5).map((text) => text.text);
    expect(rowNumbers).toContain('8');
    expect(rowNumbers).toContain('12');
    expect(rowNumbers).not.toContain('10');
    expect(texts(calls)).toContainEqual({ text: '10', font: 'bold 11px system-ui' });

    // 上端に寄った札の内側へ入る隣の番号（16px）は、札と重なるので省く。
    const bottom = recordingContext();
    drawBoard(bottom.context, drawingInput(new Board(40, 5), { x: 40, y: 352, cell: 8 }, { knitRow: 10 }));
    const bottomNumbers = texts(bottom.calls).filter((text) => text.font === '11px system-ui' && Number(text.text) > 5).map((text) => text.text);
    expect(bottomNumbers).not.toContain('12');
    expect(bottomNumbers).toContain('14');
  });

  it('draws nothing extra outside knit mode or for a row outside the board', () => {
    for (const knitRow of [undefined, 0, 21, 2.5]) {
      const { context, calls } = recordingContext();
      drawBoard(context, drawingInput(new Board(20, 5), { x: 40, y: 40, cell: 30 }, { knitRow }));
      expect(fills(calls, KNIT_ROW_STYLE.dim), String(knitRow)).toEqual([]);
      expect(fills(calls, KNIT_ROW_STYLE.lift), String(knitRow)).toEqual([]);
      expect(texts(calls).some((text) => String(text.font).startsWith('bold')), String(knitRow)).toBe(false);
    }
  });
});
