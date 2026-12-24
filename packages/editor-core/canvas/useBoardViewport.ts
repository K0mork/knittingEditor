import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, type RefObject } from 'react';
import type { Board, Point } from '../model/Board';
import type { BoardCanvasProps } from './BoardCanvas';
import { measureCanvasLabels } from './boardDrawing';
import {
  EDGE_MARGIN,
  LABEL_SIZE,
  canvasCellAt,
  clampViewport,
  fillBoard,
  initialViewport,
  isRowVisible,
  resizeViewport,
  revealRow,
  zoomViewportAt,
  type CanvasLayout,
  type PointerPosition,
  type Viewport,
} from './viewportGeometry';

export interface BoardViewportOptions {
  props: BoardCanvasProps;
  propsRef: RefObject<BoardCanvasProps>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  requestDraw: () => void;
}

export interface BoardViewport {
  viewportRef: RefObject<Viewport>;
  setViewport: (next: Viewport) => void;
  syncViewport: (width: number, height: number, band: number, board: Board) => Viewport;
  cellAt: (position: PointerPosition) => Point | undefined;
}

/** 編み進めモードで今の段の行index（上から数える）。モードの外と、範囲の外の段では無い。 */
function knitRowIndex({ mode, knitRow, board }: BoardCanvasProps): number | undefined {
  return mode === 'knit' && knitRow !== undefined && knitRow >= 1 && knitRow <= board.rows ? board.rows - knitRow : undefined;
}

/**
 * 編んでいる段を見せるとき、盤面の下に空ける幅。画面の下端やボタンに隠れないよう、CSSの`scroll-padding-bottom`で
 * 指定する（セーフエリアの`env()`を含む値を、計算後のpxで読める）。
 */
function revealBottomMargin(canvas: HTMLElement): number {
  const margin = Number.parseFloat(getComputedStyle(canvas).scrollPaddingBottom);
  return Number.isFinite(margin) ? margin : EDGE_MARGIN;
}

/** 盤面の大きさを左右するセーフエリア（`base.css`の`--safe-left`・`--safe-right`・`--safe-bottom`）。 */
function readSafeInsets(): string {
  const style = getComputedStyle(document.documentElement);
  return ['--safe-left', '--safe-right', '--safe-bottom'].map((name) => style.getPropertyValue(name)).join(' ');
}

/** `layoutWidth`はページの幅。画面が回るとき、WKWebViewの`innerWidth`は、ページと盤面より少し遅れて変わることがある。 */
type MeasuredLayout = CanvasLayout & { layoutWidth: number };

function measureLayout(width: number, height: number): MeasuredLayout {
  return {
    width, height, windowWidth: window.innerWidth, windowHeight: window.innerHeight,
    layoutWidth: document.documentElement.clientWidth,
  };
}

/** キャンバスの表示位置と倍率の状態を持ち、初期配置・大きさの追従・ホイール操作を担当する。 */
export function useBoardViewport({ props, propsRef, canvasRef, requestDraw }: BoardViewportOptions): BoardViewport {
  const canvasSizeRef = useRef<MeasuredLayout | undefined>(undefined);
  const keyboardResizeRef = useRef(false);
  // キーボードで盤面が縮んでいる間に、編んでいる段が変わったか。元の大きさに戻ったときに見せ直す。
  const revealAfterKeyboardRef = useRef(false);
  const viewportRef = useRef<Viewport>({ x: LABEL_SIZE + 8, y: LABEL_SIZE + 8, cell: 30 });
  const initializedBoardRef = useRef<Board | undefined>(undefined);
  const initialViewportRecoveryRef = useRef<{ width: number; height: number } | undefined>(undefined);
  const bandRef = useRef(LABEL_SIZE);
  // 初期位置に置いたときのセーフエリア。利用者が操作を始めたら消す。
  const placedInsetsRef = useRef<string | undefined>(undefined);

  /**
   * 初めて表示する編み図を、表示領域の大きさが分かった時点で編み始めの右下が見える位置に置く。
   * 一時的に縮んだ領域で置いた場合だけ、利用者が動かす前の復帰時に一度置き直す。
   */
  const placeInitialViewport = useCallback((width: number, height: number, band: number) => {
    const board = propsRef.current.board;
    if (initializedBoardRef.current === board || width <= band || height <= band) return;
    const previous = canvasSizeRef.current;
    // キーボード中はkeyboardResizeRefにより縮む前のサイズが残る。上書き前に比較し、
    // innerHeightとcanvasのどちらが先に戻っても、canvas自体の復帰を待つ。
    initialViewportRecoveryRef.current = previous && (width < previous.width || height < previous.height)
      ? { width: previous.width, height: previous.height } : undefined;
    viewportRef.current = initialViewport(viewportRef.current.cell, board, { width, height }, band);
    initializedBoardRef.current = board;
    placedInsetsRef.current = readSafeInsets();
    canvasSizeRef.current = measureLayout(width, height);
  }, [propsRef]);

  const syncViewport = useCallback((width: number, height: number, band: number, board: Board): Viewport => {
    bandRef.current = band;
    // 画面の大きさ（回転・可変ウィンドウ）や段数・列数、編み図が変わると、
    // 今の位置が範囲の外になることがあるので、描くたびに範囲へ戻す。
    placeInitialViewport(width, height, band);
    const next = measureLayout(width, height);
    const previous = canvasSizeRef.current;
    const editing = document.activeElement?.matches('input, textarea, [contenteditable="true"]') ?? false;
    // WKWebViewのキーボードはinnerHeightも縮める。閉じる途中のblur後も元の高さまで待ち、
    // 一時的なclampでpan位置が失われるのを防ぐ。幅が変わる回転等は通常のリサイズに戻す。
    keyboardResizeRef.current = !!previous && previous.windowWidth === next.windowWidth
      && next.windowHeight < previous.windowHeight && (editing || keyboardResizeRef.current);
    if (!keyboardResizeRef.current) {
      if (width > band && height > band) {
        if (previous) {
          const rowIndex = knitRowIndex(propsRef.current);
          const recovery = initialViewportRecoveryRef.current;
          if (recovery && width >= recovery.width && height >= recovery.height) {
            viewportRef.current = initialViewport(viewportRef.current.cell, board, { width, height }, band);
            initialViewportRecoveryRef.current = undefined;
          } else if (placedInsetsRef.current !== undefined && (width !== previous.width || height !== previous.height) && placedInsetsRef.current !== readSafeInsets()) {
            // アプリでは、セーフエリアが最初の配置より後に届くことがあり、盤面だけが小さくなる（#574）。
            // 操作する前なら置き直し、編み始めを画面の外に残さない。
            placedInsetsRef.current = readSafeInsets();
            viewportRef.current = initialViewport(viewportRef.current.cell, board, { width, height }, band);
          } else {
            const follow = rowIndex !== undefined || previous.layoutWidth !== next.layoutWidth;
            viewportRef.current = resizeViewport(viewportRef.current, previous, next, board, band, follow);
          }
          // 回転と全画面の出入りで大きさが変わっても、編んでいる段を見失わず、前の大きさで空けた余白を残さない。
          const resized = previous.width !== width || previous.height !== height;
          if (rowIndex !== undefined && (resized || revealAfterKeyboardRef.current)) {
            const margin = canvasRef.current ? revealBottomMargin(canvasRef.current) : EDGE_MARGIN;
            const revealed = revealRow(viewportRef.current, rowIndex, board, { width, height }, band, margin);
            viewportRef.current = fillBoard(revealed, board, { width, height }, band, margin);
          }
        }
        revealAfterKeyboardRef.current = false;
        canvasSizeRef.current = next;
      }
      viewportRef.current = clampViewport(viewportRef.current, board, { width, height }, band);
    }
    return viewportRef.current;
  }, [canvasRef, placeInitialViewport, propsRef]);

  /** 移動・拡大の結果を範囲に収めて反映する。 */
  const setViewport = useCallback((next: Viewport) => {
    const canvas = canvasRef.current;
    initialViewportRecoveryRef.current = undefined;
    placedInsetsRef.current = undefined;
    revealAfterKeyboardRef.current = false;
    viewportRef.current = canvas
      ? clampViewport(next, propsRef.current.board, { width: canvas.clientWidth, height: canvas.clientHeight }, bandRef.current)
      : next;
    requestDraw();
  }, [canvasRef, propsRef, requestDraw]);

  const cellAt = (position: PointerPosition): Point | undefined => canvasCellAt(position, viewportRef.current, bandRef.current);

  // 初期位置は最初の描画（次のフレーム）を待たずに決める。描画より先に届いたスクロールや
  // タッチが、後から初期位置で上書きされて失われたり、違うマスに入ったりしないようにする。
  // 表示前で大きさが無いときは、描画のたびに置き直しを試みる。
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || initializedBoardRef.current === props.board || !canvas.clientWidth || !canvas.clientHeight) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const { band } = measureCanvasLabels(context, props.board.rows);
    bandRef.current = band;
    placeInitialViewport(canvas.clientWidth, canvas.clientHeight, band);
  }, [canvasRef, placeInitialViewport, props.board]);

  // 編み進めモードに入ったときと段を送ったとき、今の段が画面の上下の端に近ければ縦だけ動かす。
  // 利用者が自分で動かした位置は、段が変わるまでそのままにする。
  const knitRow = props.mode === 'knit' ? props.knitRow : undefined;
  useEffect(() => {
    const canvas = canvasRef.current;
    const rowIndex = knitRowIndex(propsRef.current);
    if (rowIndex === undefined || !canvas || !canvas.clientWidth || !canvas.clientHeight) return;
    const board = propsRef.current.board;
    const size = { width: canvas.clientWidth, height: canvas.clientHeight };
    // モードの切り替えで盤面の大きさも変わる。描画より先に反映し、合わせた位置を後からずらさない。
    syncViewport(size.width, size.height, bandRef.current, board);
    const next = revealRow(viewportRef.current, rowIndex, board, size, bandRef.current, revealBottomMargin(canvas));
    if (next !== viewportRef.current) setViewport(next);
    revealAfterKeyboardRef.current = keyboardResizeRef.current;
  }, [knitRow, canvasRef, propsRef, setViewport, syncViewport]);

  // 操作を始めた後は、セーフエリアが変わっても、見ている場所を動かさない。
  useEffect(() => {
    const touch = () => { placedInsetsRef.current = undefined; };
    window.addEventListener('pointerdown', touch, true);
    window.addEventListener('keydown', touch, true);
    return () => {
      window.removeEventListener('pointerdown', touch, true);
      window.removeEventListener('keydown', touch, true);
    };
  }, []);

  useImperativeHandle(props.zoomRef, () => ({
    zoom(factor, clientPosition) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      // client座標を盤面内へ変換する。道具列など盤面の外の位置は受け付けない。
      if (clientPosition && (clientPosition.x < rect.left || clientPosition.x >= rect.right || clientPosition.y < rect.top || clientPosition.y >= rect.bottom)) return;
      const position = clientPosition
        ? { x: clientPosition.x - rect.left, y: clientPosition.y - rect.top }
        : { x: (bandRef.current + canvas.clientWidth) / 2, y: (bandRef.current + canvas.clientHeight) / 2 };
      const zoomed = zoomViewportAt(viewportRef.current, position, factor);
      // メニューとキーボードの拡大は表示領域の中央を基準にするので、端に寄せた今の段が外へ出ることがある。
      // 見えていた段は見えるままにする。利用者が別の場所を見ているときは、そこを動かさない。
      const size = { width: canvas.clientWidth, height: canvas.clientHeight };
      const rowIndex = clientPosition ? undefined : knitRowIndex(propsRef.current);
      setViewport(rowIndex !== undefined && isRowVisible(viewportRef.current, rowIndex, size, bandRef.current)
        ? revealRow(zoomed, rowIndex, propsRef.current.board, size, bandRef.current, revealBottomMargin(canvas))
        : zoomed);
    },
  }), [canvasRef, propsRef, setViewport]);

  // ReactのonWheelはpassiveで登録されるためpreventDefaultが効かず、
  // トラックパッドのピンチが盤面ではなくページ全体を拡大してしまう。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const position = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const view = viewportRef.current;
      if (event.ctrlKey || event.metaKey) {
        setViewport(zoomViewportAt(view, position, Math.exp(-event.deltaY * 0.002)));
      } else {
        setViewport({ ...view, x: view.x - event.deltaX, y: view.y - event.deltaY });
      }
    };
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [canvasRef, setViewport]);

  return { viewportRef, setViewport, syncViewport, cellAt };
}
