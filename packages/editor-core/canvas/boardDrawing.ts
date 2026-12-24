import type { Board, PatternBlock, Point, Rect } from '../model/Board';
import { boardSurface, DEFAULT_BACKGROUND_COLOR } from '../model/boardColors';
import { STITCHES } from '../stitches/catalog';
import { drawCell } from '../drawing/drawCell';
import { labelStride, showsLabel } from '../drawing/labels';
import type { CanvasMode } from './BoardCanvas';
import { drawGuideLine } from '../drawing/guideLines';
import { strokeGrid, type GridLineStyle } from '../drawing/strokeGrid';
import { LABEL_SIZE, type Viewport } from './viewportGeometry';

/**
 * 画面の罫線。10目・10段ごとの太線は、拡大しているときは太く、縮小しているときは濃さだけで区別する。
 * 最小の4pxまで縮小しても濃さで見分けられるので、通常の線も残してマスを数えられるようにする。
 * 線の色は地の色から作り、暗い地では地より明るい線にする。
 */
export function boardGridStyles(cell: number, background: string = DEFAULT_BACKGROUND_COLOR): { minor: GridLineStyle; major: GridLineStyle } {
  const surface = boardSurface(background, 'screen');
  return {
    minor: { color: surface.minorLine, width: 1 },
    major: { color: surface.majorLine, width: cell >= 12 ? 2 : 1 },
  };
}

/**
 * 番号の文字と帯の幅。帯は文字に合わせて広げるが、既定の1.5倍で止める。
 * 止めたときは、最も長い段番号（labelWidthは既定の文字の大きさで測った幅）が帯に収まるまで文字を縮める。
 */
export function canvasLabelMetrics(rootFontSize: number, labelWidth = 0): { fontSize: number; band: number } {
  const fontSize = 11 * rootFontSize / 16;
  const band = Math.min(LABEL_SIZE * 1.5, Math.max(LABEL_SIZE * rootFontSize / 16, labelWidth + 8));
  return { fontSize: labelWidth + 8 > band ? fontSize * (band - 8) / labelWidth : fontSize, band };
}

/**
 * 実際の文字幅は大きさに正確には比例しないので、縮めた大きさで測り直し、
 * 最も長い段番号の幅に8pxを足しても帯を超えなくなるまで縮める。
 */
export function fitCanvasLabels(rootFontSize: number, measure: (fontSize: number) => number): { fontSize: number; band: number } {
  const metrics = canvasLabelMetrics(rootFontSize, measure(canvasLabelMetrics(rootFontSize).fontSize));
  let fontSize = metrics.fontSize;
  for (let attempt = 0; attempt < 8; attempt++) {
    const width = measure(fontSize);
    if (width + 8 <= metrics.band) break;
    fontSize = Math.min(fontSize * (metrics.band - 8) / width, fontSize - 0.25);
  }
  return { fontSize, band: metrics.band };
}

/** 表示範囲に描く段・目の番号と、その中心位置を求める。 */
export function canvasLabels(total: number, first: number, last: number, origin: number, cell: number, extent: number, band: number, limit: number): { number: number; position: number }[] {
  const stride = labelStride(cell, extent, 4);
  const labels: { number: number; position: number }[] = [];
  for (let index = first; index <= last; index++) {
    const number = total - index;
    const position = origin + (index + 0.5) * cell;
    if (showsLabel(number, stride) && position - extent / 2 >= band && position + extent / 2 <= limit) labels.push({ number, position });
  }
  return labels;
}

// 複数セルを占める記号は、起点セルが表示範囲の外にあっても一部が画面へかかる。
// 起点の探索範囲を最大記号の寸法だけ広げ、端で記号が丸ごと消えないようにする。
const MAX_STITCH_WIDTH = Math.max(...STITCHES.map((stitch) => stitch.width));
const MAX_STITCH_HEIGHT = Math.max(...STITCHES.map((stitch) => stitch.height));

/** 表示範囲の起点から、複数セルを占める記号の起点を探し始める位置を求める。 */
export function glyphSearchStart(firstRow: number, firstCol: number): Point {
  return {
    row: Math.max(0, firstRow - MAX_STITCH_HEIGHT + 1),
    col: Math.max(0, firstCol - MAX_STITCH_WIDTH + 1),
  };
}

/** マスの外側と段・目番号の帯の色。端末の外観で変わるので、共通CSSの変数から読む。 */
export interface CanvasChrome { surround: string; labelBand: string; label: string }

export const LIGHT_CANVAS_CHROME: CanvasChrome = { surround: '#f7f4ed', labelBand: 'rgba(247,244,237,.96)', label: '#53605a' };

/** 共通CSS（`--canvas-*`）の色を読む。変数が無いとき（テストなど）は明るい配色の色を使う。 */
export function readCanvasChrome(element: Element = document.documentElement): CanvasChrome {
  const style = getComputedStyle(element);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    surround: read('--canvas-surround', LIGHT_CANVAS_CHROME.surround),
    labelBand: read('--canvas-label-band', LIGHT_CANVAS_CHROME.labelBand),
    label: read('--canvas-label', LIGHT_CANVAS_CHROME.label),
  };
}

/** 番号の文字の大きさと帯の幅。最も長い段番号を実際の文字で測って決める。 */
export function measureCanvasLabels(context: CanvasRenderingContext2D, rows: number): { fontSize: number; band: number } {
  const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return fitCanvasLabels(rootFontSize, (size) => {
    context.font = `${size}px system-ui`;
    return context.measureText(String(rows)).width;
  });
}

export interface BoardDrawingInput {
  board: Board;
  viewport: Viewport;
  band: number;
  fontSize: number;
  colExtent: number;
  width: number;
  height: number;
  chrome: CanvasChrome;
  background: string;
  mode: CanvasMode;
  selection?: Rect;
  pasteBlock?: PatternBlock;
  lineStart?: Point;
  lineDrag?: Point;
  lastCell?: Point;
  /** 編み進めモードで今編んでいる段（下から数えた段番号）。ほかの段を少し暗くし、その段の番号を強調する。 */
  knitRow?: number;
}

/**
 * 今編んでいる段の見分け方。記号の色と地の色を読み違えないよう、色味は変えずに明暗だけで見分ける。
 * ほかの段は少し暗くし、今の段は少し明るくする。
 */
export const KNIT_ROW_STYLE = {
  dim: 'rgba(0, 0, 0, .14)',
  lift: 'rgba(255, 255, 255, .2)',
} as const;

/** 今編んでいる段のほかを少し暗くし、今の段を少し明るくする。番号は`drawKnitRowLabel`で帯の上に描く。 */
export function drawKnitRow(context: CanvasRenderingContext2D, board: Pick<Board, 'rows' | 'cols'>, view: Viewport, rowIndex: number): void {
  const left = view.x;
  const width = board.cols * view.cell;
  const top = view.y + rowIndex * view.cell;
  context.fillStyle = KNIT_ROW_STYLE.dim;
  context.fillRect(left, view.y, width, rowIndex * view.cell);
  context.fillRect(left, top + view.cell, width, (board.rows - rowIndex - 1) * view.cell);
  context.fillStyle = KNIT_ROW_STYLE.lift;
  context.fillRect(left, top, width, view.cell);
}

/** 段番号の帯で、今編んでいる段の番号を強調する札の高さ。 */
export function knitRowLabelHeight(fontSize: number): number {
  return fontSize + 8;
}

/**
 * 今の段の札を置く縦位置。行の中心が見えている（行の半分以上が表示領域にある）間は、
 * 札の上下が帯と画面の端からはみ出さないよう内側へ寄せる。行の中心が画面の外なら描かない。
 */
export function knitRowLabelPosition(position: number, height: number, band: number, fontSize: number): number | undefined {
  if (position < band || position > height) return undefined;
  const half = knitRowLabelHeight(fontSize) / 2;
  if (height - band < half * 2) return undefined;
  return Math.min(Math.max(position, band + half), height - half);
}

/**
 * 段番号の帯に、今編んでいる段の番号を間引きに関係なく強調して描く。帯の外（画面外）なら描かない。
 * 番号の文字色と帯の色を入れ替えた札にし、明るい外観でも暗い外観でも色味を足さずに目立たせる。
 */
export function drawKnitRowLabel(context: CanvasRenderingContext2D, row: number, position: number, band: number, fontSize: number, height: number, chrome: CanvasChrome): void {
  const labelHeight = knitRowLabelHeight(fontSize);
  if (position - labelHeight / 2 < band || position + labelHeight / 2 > height) return;
  context.fillStyle = chrome.label;
  context.fillRect(2, position - labelHeight / 2, band - 4, labelHeight);
  context.fillStyle = chrome.surround;
  context.font = `bold ${fontSize}px system-ui`;
  context.fillText(String(row), band / 2, position);
}

/** 表示範囲の盤面・記号・罫線・線のプレビュー・選択と貼り付けの枠・番号を描く。 */
export function drawBoard(context: CanvasRenderingContext2D, input: BoardDrawingInput): void {
  const { board, viewport: view, band, fontSize, colExtent, width, height, chrome, background, mode, selection, pasteBlock, lineStart, lineDrag, lastCell, knitRow } = input;
  // 段番号（下から数える）を上から数えた行に直す。盤面の外を指していたら強調しない。
  const knitIndex = knitRow !== undefined && Number.isInteger(knitRow) && knitRow >= 1 && knitRow <= board.rows ? board.rows - knitRow : undefined;
  const surface = boardSurface(background, 'screen');
  const firstCol = Math.max(0, Math.floor((-view.x + band) / view.cell));
  const firstRow = Math.max(0, Math.floor((-view.y + band) / view.cell));
  const lastCol = Math.min(board.cols - 1, Math.ceil((width - view.x) / view.cell));
  const lastRow = Math.min(board.rows - 1, Math.ceil((height - view.y) / view.cell));

  for (let row = firstRow; row <= lastRow; row++) {
    const y = view.y + row * view.cell;
    context.fillStyle = row % 2 === 0 ? surface.stripe : surface.background;
    context.fillRect(view.x + firstCol * view.cell, y, (lastCol - firstCol + 1) * view.cell, view.cell);
  }
  const grid = boardGridStyles(view.cell, background);
  strokeGrid(context, { x: view.x, y: view.y, cell: view.cell, rows: board.rows, cols: board.cols, firstRow, lastRow, firstCol, lastCol }, grid.minor, grid.major);

  const { row: firstGlyphRow, col: firstGlyphCol } = glyphSearchStart(firstRow, firstCol);
  for (let row = firstGlyphRow; row <= lastRow; row++) {
    for (let col = firstGlyphCol; col <= lastCol; col++) {
      const value = board.valueAt(row, col);
      if (value) drawCell(context, value, view.x + col * view.cell, view.y + row * view.cell, view.cell);
    }
  }

  for (const line of board.lines) {
    if (line.col < firstCol || line.col > lastCol || line.bottom < firstRow || line.top > lastRow) continue;
    drawGuideLine(context, view.x + (line.col + 0.5) * view.cell, view.y + (line.top + 1) * view.cell, view.y + line.bottom * view.cell, view.cell, background);
  }
  if (mode === 'line') {
    const start = lineDrag ?? lineStart;
    if (start) {
      context.fillStyle = 'rgba(45, 125, 72, .2)';
      context.strokeStyle = '#2d7d48';
      context.lineWidth = 2;
      context.fillRect(view.x + start.col * view.cell, view.y + start.row * view.cell, view.cell, view.cell);
      context.strokeRect(view.x + start.col * view.cell, view.y + start.row * view.cell, view.cell, view.cell);
      const end = lineDrag && lastCell;
      if (end && end.row >= start.row + 2) drawGuideLine(context, view.x + (start.col + 0.5) * view.cell, view.y + (start.row + 1) * view.cell, view.y + end.row * view.cell, view.cell, background);
    }
  }

  if (knitIndex !== undefined) drawKnitRow(context, board, view, knitIndex);

  const preview = mode === 'paste' && pasteBlock && lastCell
    ? { top: lastCell.row, left: lastCell.col, bottom: lastCell.row + pasteBlock.rows - 1, right: lastCell.col + pasteBlock.cols - 1 }
    : selection;
  if (preview) {
    const valid = preview.top >= 0 && preview.left >= 0 && preview.bottom < board.rows && preview.right < board.cols;
    context.fillStyle = valid ? 'rgba(45, 125, 72, .18)' : 'rgba(190, 50, 50, .2)';
    context.strokeStyle = valid ? '#2d7d48' : '#bf3232';
    context.lineWidth = 2;
    const x = view.x + preview.left * view.cell;
    const y = view.y + preview.top * view.cell;
    const rectWidth = (preview.right - preview.left + 1) * view.cell;
    const rectHeight = (preview.bottom - preview.top + 1) * view.cell;
    context.fillRect(x, y, rectWidth, rectHeight);
    context.strokeRect(x, y, rectWidth, rectHeight);
  }

  context.fillStyle = chrome.labelBand;
  context.fillRect(0, 0, width, band);
  context.fillRect(0, 0, band, height);
  context.fillStyle = chrome.label;
  context.font = `${fontSize}px system-ui`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  for (const label of canvasLabels(board.cols, firstCol, lastCol, view.x, view.cell, colExtent, band, width)) {
    context.fillText(String(label.number), label.position, band / 2);
  }
  const knitLabelPosition = knitIndex === undefined
    ? undefined
    : knitRowLabelPosition(view.y + (knitIndex + 0.5) * view.cell, height, band, fontSize);
  const tagHalf = knitRowLabelHeight(fontSize) / 2;
  for (const label of canvasLabels(board.rows, firstRow, lastRow, view.y, view.cell, fontSize, band, height)) {
    // 強調する番号の札と文字が重なる番号だけを描かない。
    if (knitLabelPosition !== undefined && Math.abs(label.position - knitLabelPosition) < tagHalf + fontSize / 2) continue;
    context.fillText(String(label.number), band / 2, label.position);
  }
  if (knitRow !== undefined && knitLabelPosition !== undefined) drawKnitRowLabel(context, knitRow, knitLabelPosition, band, fontSize, height, chrome);
}
