import type { Board } from '../model/Board';
import { boardSurface, DEFAULT_BACKGROUND_COLOR } from '../model/boardColors';
import type { GridLineStyle } from '../drawing/strokeGrid';
import { labelStride } from '../drawing/labels';
import { annotationHeights, exportLegend, type ExportAnnotations } from './annotations';
import { creditQr } from './credit';

const PNG_MAX_SIDE = 16_384;
const PNG_MAX_PIXELS = 64_000_000;

export const PNG_CELL_SIZE_RANGE = { min: 2, max: 60 } as const;
/** 通常の盤面で印刷・共有に足りる既定の1セル画素数。 */
export const PNG_PREFERRED_CELL_SIZE = 24;

/**
 * 既定の1セル画素数を返す。
 *
 * 盤面が大きいと`PNG_PREFERRED_CELL_SIZE`では上限を超えるため、
 * その盤面で有効な最大値まで落とす。20×20なら24pxで528×528pxになる。
 * 出力パネルのクレジットは既定でオンなので、クレジットの帯も含めて有効な最大値を選ぶ。
 */
export function defaultPngCellSize(board: Board, preferred: number = PNG_PREFERRED_CELL_SIZE, options: ExportAnnotations = { includeCredit: true }): number {
  const start = Math.min(Math.max(preferred, PNG_CELL_SIZE_RANGE.min), PNG_CELL_SIZE_RANGE.max);
  for (let size = start; size > PNG_CELL_SIZE_RANGE.min; size -= 1) {
    if (validatePngSize(board, size, options).valid) return size;
  }
  return PNG_CELL_SIZE_RANGE.min;
}

/** 数字1文字の幅の見積もり（em）。描く前に帯の幅を決めるため、system-uiの数字より少し広めに取る。 */
const PNG_DIGIT_WIDTH = 0.62;
const PNG_LABEL_GAP = 3;

export interface PngLabelLayout {
  fontSize: number;
  /** 左右の段番号の帯の幅と、上下の目番号の帯の高さ（px）。 */
  rowLabelWidth: number;
  colLabelHeight: number;
  rowStride: number;
  colStride: number;
}

/**
 * 段・目番号の帯と間引き。帯は1セル分を基本にし、セルが小さくて番号が入らないときは番号の大きさまで広げる。
 * 隣の番号と重なるときは5・10などの倍数だけを書く。
 */
export function pngLabelLayout(board: Board, cellSize: number): PngLabelLayout {
  const fontSize = Math.max(8, cellSize * 0.34);
  const digitWidth = PNG_DIGIT_WIDTH * fontSize;
  return {
    fontSize,
    rowLabelWidth: Math.max(cellSize, Math.ceil(String(board.rows).length * digitWidth + PNG_LABEL_GAP * 2)),
    colLabelHeight: Math.max(cellSize, Math.ceil(fontSize + PNG_LABEL_GAP * 2)),
    rowStride: labelStride(cellSize, fontSize, PNG_LABEL_GAP),
    colStride: labelStride(cellSize, String(board.cols).length * digitWidth, PNG_LABEL_GAP),
  };
}

export const pngLegendRowHeight = (cellSize: number) => Math.max(20, cellSize) * 2 + 12;
export interface PngCreditLayout {
  /** QRコードの一辺（px）。 */
  qr: number;
  /** クレジットの帯の高さ（px）。 */
  height: number;
  gap: number;
  fontSize: number;
}

/**
 * PNGの右下に入れるクレジットの寸法。画像の幅に対する割合で決め、解像度が上がってもQRが小さくならないようにする。
 * QRはモジュールを整数ピクセルで描けるよう、一辺をモジュール数の倍数に丸める。
 * 幅528pxの20×20では99px、幅1440pxでは231pxになる。
 */
export function pngCreditLayout(width: number): PngCreditLayout {
  const { size } = creditQr();
  const target = Math.min(200, Math.max(72, Math.round(width * 0.15)));
  const qr = Math.ceil(target / size) * size;
  const gap = Math.max(8, Math.round(qr * 0.1));
  return { qr, gap, height: qr + gap * 2, fontSize: Math.min(22, Math.max(11, Math.round(qr * 0.2))) };
}

/**
 * クレジットを入れるときに確保する最小の幅。QRを整数モジュールで描くと最小でも99pxになるため、
 * サイト名とURLがQRの左に収まる幅まで広げる。
 */
export const PNG_CREDIT_MIN_WIDTH = 384;

export function validatePngSize(board: Board, cellSize: number, options: ExportAnnotations = {}): { width: number; height: number; valid: boolean; reason?: string } {
  const { rowLabelWidth, colLabelHeight } = pngLabelLayout(board, cellSize);
  const { titleHeight, legendHeight } = annotationHeights({ ...options, legendCount: options.includeTitleAndLegend ? (options.legendCount ?? exportLegend(board.cells, board.lines.length > 0).length) : 0 }, 40, pngLegendRowHeight(cellSize));
  let width = Math.max(board.cols * cellSize + rowLabelWidth * 2, options.includeTitleAndLegend ? Math.max(560, (Math.max(20, cellSize) * 6 + 200 + 36) * 2) : 0);
  if (options.includeCredit) width = Math.max(width, PNG_CREDIT_MIN_WIDTH);
  const creditHeight = options.includeCredit ? pngCreditLayout(width).height : 0;
  const height = board.rows * cellSize + colLabelHeight * 2 + titleHeight + legendHeight + creditHeight;
  if (width > PNG_MAX_SIDE || height > PNG_MAX_SIDE) return { width, height, valid: false, reason: `一辺が上限${PNG_MAX_SIDE}pxを超えます。画素数を下げるか、PDFで保存してください。` };
  if (width * height > PNG_MAX_PIXELS) return { width, height, valid: false, reason: '画像が大きすぎます。画素数を下げるか、PDFで保存してください。' };
  return { width, height, valid: true };
}

/**
 * PNGの罫線。10目・10段ごとの太線は、セルが小さいときは1pxにして記号の邪魔にならないようにする。
 * 線の色は地の色から作る。
 */
export function pngGridStyles(cellSize: number, background: string = DEFAULT_BACKGROUND_COLOR): { minor: GridLineStyle; major: GridLineStyle } {
  const surface = boardSurface(background, 'png');
  return {
    minor: { color: surface.minorLine, width: 1 },
    major: { color: surface.majorLine, width: cellSize >= 12 ? 2 : 1 },
  };
}
