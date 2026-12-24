import { drawGuideLine } from '../drawing/guideLines';
import { drawCell } from '../drawing/drawCell';
import { strokeGrid } from '../drawing/strokeGrid';
import { showsLabel } from '../drawing/labels';
import { packCell, type Board } from '../model/Board';
import { boardSurface, DEFAULT_BACKGROUND_COLOR } from '../model/boardColors';
import { annotationHeights, exportLegend, type ExportAnnotations } from './annotations';
import { PngCanvasError } from './pngErrors';
import { CREDIT_NAME, CREDIT_URL, creditQr } from './credit';
import { pngCreditLayout, pngGridStyles, pngLabelLayout, pngLegendRowHeight, validatePngSize, type PngCreditLayout } from './pngLayout';

/** クレジットの帯を描く。QRは白い地に黒で描き、読み取りやすくする。 */
function drawCredit(context: CanvasRenderingContext2D, width: number, height: number, layout: PngCreditLayout): void {
  const top = height - layout.height;
  context.fillStyle = '#fff';
  context.fillRect(0, top, width, layout.height);
  context.fillStyle = '#d5dbd3';
  context.fillRect(0, top, width, 1);
  const { size, modules } = creditQr();
  // `pngCreditLayout`がQRの一辺をモジュール数の倍数にするので、各モジュールは整数ピクセルになる。
  const module = layout.qr / size;
  const qrLeft = width - layout.gap - layout.qr;
  const qrTop = top + layout.gap;
  context.fillStyle = '#000';
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!modules[row][col]) continue;
      context.fillRect(qrLeft + col * module, qrTop + row * module, module, module);
    }
  }
  const x = layout.gap * 2;
  const maxWidth = qrLeft - layout.gap - x;
  const textTop = top + Math.max(layout.gap, (layout.height - (layout.fontSize * 2 + 4)) / 2);
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  context.fillStyle = '#26322c';
  context.font = `700 ${layout.fontSize}px system-ui`;
  context.fillText(CREDIT_NAME, x, textTop + layout.fontSize, maxWidth);
  context.fillStyle = '#52625a';
  context.font = `${Math.max(9, layout.fontSize - 2)}px system-ui`;
  context.fillText(CREDIT_URL, x, textTop + layout.fontSize * 2 + 4, maxWidth);
}

/**
 * 盤面をPNGにする。地の色（`background`）は盤面のマスにだけ塗り、段・目番号の帯は白い紙のままにする。
 */
export async function renderPng(board: Board, cellSize: number, background: string = DEFAULT_BACKGROUND_COLOR, options: ExportAnnotations = {}): Promise<Blob> {
  const legend = options.includeTitleAndLegend ? exportLegend(board.cells, board.lines.length > 0) : [];
  const size = validatePngSize(board, cellSize, { ...options, legendCount: legend.length });
  if (!size.valid) throw new Error(size.reason);
  const canvas = document.createElement('canvas');
  try {
    return await paintPng(canvas, size, board, cellSize, background, options, legend);
  } finally {
    // 大きな描画面はGCを待たずに縮める。続けて書き出すとき、前の描画面がメモリの上限に数えられないようにする。
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * 描き終えた左上の画素を白い紙とみなす下限。Safari・Firefox・Braveの指紋採取対策は読み戻しに小さな揺らぎを
 * 加えるため、完全な白でなくても通す。確保に失敗した描画面は透明（0,0,0,0）なので、これで足りる。
 */
const PNG_PAPER_MIN_RGB = 240;
const PNG_PAPER_MIN_ALPHA = 250;

/** `canvas`へPNGの内容を描き、エンコードを終えたBlobを返す。 */
async function paintPng(canvas: HTMLCanvasElement, size: { width: number; height: number }, board: Board, cellSize: number, background: string, options: ExportAnnotations, legend: ReturnType<typeof exportLegend>): Promise<Blob> {
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvasを利用できません');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const labels = pngLabelLayout(board, cellSize);
  // 盤面の左上。四辺の番号の帯の内側に盤面を置く。
  const offsetX = (canvas.width - board.cols * cellSize - labels.rowLabelWidth * 2) / 2;
  const left = offsetX + labels.rowLabelWidth;
  const { titleHeight } = annotationHeights({ ...options, legendCount: legend.length }, 40);
  const top = labels.colLabelHeight + titleHeight;
  const right = left + board.cols * cellSize;
  const bottom = top + board.rows * cellSize;
  context.font = `${labels.fontSize}px system-ui`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#555';
  for (let col = 0; col < board.cols; col++) {
    const number = board.cols - col;
    if (!showsLabel(number, labels.colStride)) continue;
    const x = left + (col + 0.5) * cellSize;
    context.fillText(String(number), x, titleHeight + labels.colLabelHeight / 2);
    context.fillText(String(number), x, bottom + labels.colLabelHeight / 2);
  }
  for (let row = 0; row < board.rows; row++) {
    const number = board.rows - row;
    if (!showsLabel(number, labels.rowStride)) continue;
    const y = top + (row + 0.5) * cellSize;
    context.fillText(String(number), offsetX + labels.rowLabelWidth / 2, y);
    context.fillText(String(number), right + labels.rowLabelWidth / 2, y);
  }
  const surface = boardSurface(background, 'png');
  for (let row = 0; row < board.rows; row++) {
    context.fillStyle = row % 2 === 0 ? surface.stripe : surface.background;
    context.fillRect(left, top + row * cellSize, board.cols * cellSize, cellSize);
  }
  const grid = pngGridStyles(cellSize, background);
  strokeGrid(
    context,
    { x: left, y: top, cell: cellSize, rows: board.rows, cols: board.cols, firstRow: 0, lastRow: board.rows - 1, firstCol: 0, lastCol: board.cols - 1 },
    grid.minor,
    grid.major,
  );
  for (let row = 0; row < board.rows; row++) {
    for (let col = 0; col < board.cols; col++) {
      const value = board.valueAt(row, col);
      if (value) drawCell(context, value, left + col * cellSize, top + row * cellSize, cellSize);
    }
  }
  for (const line of board.lines) drawGuideLine(context, left + (line.col + 0.5) * cellSize, top + (line.top + 1) * cellSize, top + line.bottom * cellSize, cellSize, background);
  if (options.includeTitleAndLegend) {
    context.fillStyle = '#111';
    context.font = '20px system-ui';
    context.textAlign = 'left';
    context.fillText(options.title ?? '', 12, 20, canvas.width - 24);
    legend.forEach((stitch, index) => {
      const x = 12 + (index % 2) * (canvas.width / 2);
      const legendCell = Math.max(20, cellSize);
      const rowHeight = pngLegendRowHeight(cellSize);
      const centerY = bottom + labels.colLabelHeight + 6 + Math.floor(index / 2) * rowHeight + (rowHeight - 12) / 2;
      const y = centerY - stitch.height * legendCell / 2;
      if (stitch.key === 'guide-line') {
        drawGuideLine(context, x + legendCell / 2, centerY - legendCell * 0.75, centerY + legendCell * 0.75, legendCell, '#ffffff');
      } else {
        strokeGrid(context, { x, y, cell: legendCell, rows: stitch.height, cols: stitch.width, firstRow: 0, lastRow: stitch.height - 1, firstCol: 0, lastCol: stitch.width - 1 }, grid.minor, grid.minor);
        drawCell(context, packCell(stitch.id, 0x111111), x, y, legendCell);
      }
      context.fillStyle = '#111';
      context.font = '14px system-ui';
      const nameX = x + legendCell * 6 + 12;
      context.fillText(stitch.name, nameX, centerY, canvas.width / 2 - legendCell * 6 - 36);
    });
  }
  if (options.includeCredit) drawCredit(context, canvas.width, canvas.height, pngCreditLayout(canvas.width));
  // 左上の角は番号の帯の白い紙で、題名もここには掛からない。確保に失敗した描画面は描いても透明のまま読める。
  const corner = context.getImageData(0, 0, 1, 1).data;
  if (corner[0] < PNG_PAPER_MIN_RGB || corner[1] < PNG_PAPER_MIN_RGB || corner[2] < PNG_PAPER_MIN_RGB || corner[3] < PNG_PAPER_MIN_ALPHA) throw new PngCanvasError();
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error('PNG生成に失敗しました')), 'image/png'));
  const encoded = await pngDimensions(blob);
  if (encoded?.width !== size.width || encoded.height !== size.height || blob.size < minimumPngBytes(size.width, size.height)) throw new PngCanvasError();
  return blob;
}

/**
 * その寸法のPNGが取りうる最小のバイト数。1画素1ビットの最も小さい形式を最大の圧縮率（1032:1）で縮めても、
 * これより小さくはならない。署名とIHDR・IDAT・IENDのチャンクの枠の57 bytesを含む。
 */
export function minimumPngBytes(width: number, height: number): number {
  return 57 + Math.ceil(height * (1 + Math.ceil(width / 8)) / 1032);
}

/** PNGの先頭のIHDRから寸法を読む。PNGでなければ`undefined`。 */
export async function pngDimensions(blob: Blob): Promise<{ width: number; height: number } | undefined> {
  if (blob.size < 24) return undefined;
  const view = new DataView(await blob.slice(0, 24).arrayBuffer());
  // 8 bytesの署名の後の最初のチャンクがIHDRで、長さと種類の後に幅と高さが続く。
  if (view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a || view.getUint32(12) !== 0x49484452) return undefined;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}
