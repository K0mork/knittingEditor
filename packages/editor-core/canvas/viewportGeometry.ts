import type { Board, Point } from '../model/Board';

export interface Viewport { x: number; y: number; cell: number }
export interface PointerPosition { x: number; y: number }
export type CanvasLayout = { width: number; height: number; windowWidth: number; windowHeight: number };

export const LABEL_SIZE = 28;
/** 盤面の端と、番号の帯・表示領域の端との間に空ける幅。 */
export const EDGE_MARGIN = 8;
const MIN_CELL_SIZE = 4;
const MAX_CELL_SIZE = 72;
const clampCellSize = (cell: number): number => Math.min(MAX_CELL_SIZE, Math.max(MIN_CELL_SIZE, cell));
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** 指定位置にあるマス内の点を固定したまま倍率を変える。 */
export function zoomViewportAt(view: Viewport, position: PointerPosition, factor: number): Viewport {
  if (!Number.isFinite(factor) || factor <= 0 || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return view;
  const cell = clampCellSize(view.cell * factor);
  return {
    x: position.x - (position.x - view.x) / view.cell * cell,
    y: position.y - (position.y - view.y) / view.cell * cell,
    cell,
  };
}

/**
 * 盤面の位置を、端のマスの中心が表示領域（段・目の番号の帯を除いた部分）の中央に来るところまでに収める。
 * 盤面を画面の外へ動かして見失うことはなく、端のマスは中央に置いて編集できる。
 * 盤面が表示領域より小さいときも同じ規則にし、画面の端に張り付いて動かせなくならないようにする。
 */
export function clampViewport(view: Viewport, board: Pick<Board, 'rows' | 'cols'>, canvas: { width: number; height: number }, band = LABEL_SIZE): Viewport {
  const areaWidth = canvas.width - band;
  const areaHeight = canvas.height - band;
  // 配置前や非表示で大きさが無いときは、中央を決められないので位置を変えない。
  if (areaWidth <= 0 || areaHeight <= 0) return view;
  const centerX = band + areaWidth / 2;
  const centerY = band + areaHeight / 2;
  const x = clamp(view.x, centerX - (board.cols - 0.5) * view.cell, centerX - 0.5 * view.cell);
  const y = clamp(view.y, centerY - (board.rows - 0.5) * view.cell, centerY - 0.5 * view.cell);
  return x === view.x && y === view.y ? view : { ...view, x, y };
}

/**
 * 指定の行（上から数えた行index）が表示領域の上下の端に近いか外にあるとき、縦だけ動かして
 * 行の中心を表示領域（番号の帯を除いた部分）の中央に置く。端に近いとみなす幅は表示領域の高さの2割。
 * 盤面の端に近い行では、盤面の外に余白を作らず端を表示領域の端に合わせる。下端は`bottomMargin`だけ空ける。
 * 横の位置と倍率は変えない。十分内側にあるときは同じ値を返す。
 */
export function revealRow(view: Viewport, rowIndex: number, board: Pick<Board, 'rows' | 'cols'>, canvas: { width: number; height: number }, band = LABEL_SIZE, bottomMargin = EDGE_MARGIN): Viewport {
  const areaHeight = canvas.height - band;
  if (canvas.width - band <= 0 || areaHeight <= 0) return view;
  const margin = areaHeight * 0.2;
  const top = view.y + rowIndex * view.cell;
  if (top >= band + margin && top + view.cell <= canvas.height - margin) return view;
  // 盤面全体が収まるときは中央へ寄せず、はみ出している側だけを戻す。
  const fits = board.rows * view.cell <= areaHeight - EDGE_MARGIN - bottomMargin;
  const y = fits ? view.y : band + areaHeight / 2 - (rowIndex + 0.5) * view.cell;
  return clampViewport({ ...view, y: fillAxis(y, board.rows * view.cell, band + EDGE_MARGIN, canvas.height - bottomMargin) }, board, canvas, band);
}

/** 盤面の始端・終端より外に空いた余白を詰めた位置。盤面全体が収まるときは、はみ出さない範囲で今の位置のままにする。 */
function fillAxis(position: number, length: number, start: number, end: number): number {
  return clamp(position, Math.min(start, end - length), Math.max(start, end - length));
}

/** 盤面の四辺より外に空いた余白を詰める。下端は`bottomMargin`だけ空ける。 */
export function fillBoard(view: Viewport, board: Pick<Board, 'rows' | 'cols'>, canvas: { width: number; height: number }, band = LABEL_SIZE, bottomMargin = EDGE_MARGIN): Viewport {
  const start = band + EDGE_MARGIN;
  const x = fillAxis(view.x, board.cols * view.cell, start, canvas.width - EDGE_MARGIN);
  const y = fillAxis(view.y, board.rows * view.cell, start, canvas.height - bottomMargin);
  return x === view.x && y === view.y ? view : { ...view, x, y };
}

/** 指定の行が、表示領域（番号の帯を除いた部分）に一部でも見えているか。 */
export function isRowVisible(view: Viewport, rowIndex: number, canvas: { height: number }, band = LABEL_SIZE): boolean {
  const top = view.y + rowIndex * view.cell;
  return top + view.cell > band && top < canvas.height;
}

/**
 * ウィンドウが変わった場合だけ、キャンバス右下から編み始めまでの距離を保つ。
 * 縮小して右や下に空きがある盤面は、狭くなった画面では同じ距離の空きが大きな割合を占め、
 * 盤面の左や上が画面の外へ押し出される。その場合は狭くなった分までの空きを使って隠れた側を見せる。
 * `always`では、ウィンドウが同じでキャンバスだけが変わった場合（操作列が消えるなど）も同じように動かす。
 */
export function resizeViewport(view: Viewport, previous: CanvasLayout, next: CanvasLayout, board: Pick<Board, 'rows' | 'cols'>, band = LABEL_SIZE, always = false): Viewport {
  if (!always && previous.windowWidth === next.windowWidth && previous.windowHeight === next.windowHeight) return view;
  if (previous.width === next.width && previous.height === next.height) return view;
  const x = view.x + next.width - previous.width;
  const y = view.y + next.height - previous.height;
  return {
    ...view,
    x: x + revealHiddenStart(x, board.cols * view.cell, previous.width, next.width, band),
    y: y + revealHiddenStart(y, board.rows * view.cell, previous.height, next.height, band),
  };
}

/**
 * 狭くなった向きで、盤面の始端が帯の外側の余白（初期配置と同じ8px）より外に出た分を、
 * 終端側の空きの範囲で戻す量。広がった向きや大きさが同じ向きは、利用者の表示位置を変えない。
 */
function revealHiddenStart(start: number, length: number, previousSize: number, size: number, band: number): number {
  const hidden = band + 8 - start;
  const gap = size - 8 - (start + length);
  return size < previousSize && hidden > 0 && gap > 0 ? Math.min(hidden, gap, previousSize - size) : 0;
}

/** 初回は倍率を変えず、編み始めの右下まで見える位置に寄せる。 */
export function initialViewport(cell: number, board: Pick<Board, 'rows' | 'cols'>, canvas: { width: number; height: number }, band = LABEL_SIZE): Viewport {
  return clampViewport({
    x: Math.min(band + 8, canvas.width - 8 - board.cols * cell),
    y: Math.min(band + 8, canvas.height - 8 - board.rows * cell),
    cell,
  }, board, canvas, band);
}

/** キャンバス内の位置にあるマスを返す。段・目の番号の帯の中ではundefinedを返す。 */
export function canvasCellAt(position: PointerPosition, view: Viewport, band = LABEL_SIZE): Point | undefined {
  if (position.x < band || position.y < band) return undefined;
  return { row: Math.floor((position.y - view.y) / view.cell), col: Math.floor((position.x - view.x) / view.cell) };
}

/** 2本指のピンチを始めた時点の距離・中心と、そのときの表示位置。 */
export interface PinchGesture {
  distance: number;
  center: PointerPosition;
  viewport: Viewport;
}

/** 2本の指の位置から、ピンチ開始時の距離・中心・表示位置を作る。 */
export function pinchGestureStart(a: PointerPosition, b: PointerPosition, viewport: Viewport): PinchGesture {
  return {
    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    viewport: { ...viewport },
  };
}

/** ピンチ開始時からの2本の指の変化に合わせて、表示位置とマスの大きさを求める。 */
export function pinchViewport(start: PinchGesture, a: PointerPosition, b: PointerPosition): Viewport {
  const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const nextCell = clampCellSize(start.viewport.cell * distance / start.distance);
  const worldX = (start.center.x - start.viewport.x) / start.viewport.cell;
  const worldY = (start.center.y - start.viewport.y) / start.viewport.cell;
  return { x: center.x - worldX * nextCell, y: center.y - worldY * nextCell, cell: nextCell };
}
