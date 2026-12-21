import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { Board } from '../model/Board';
import { DEFAULT_BACKGROUND_COLOR } from '../model/boardColors';
import type { BoardCanvasProps } from './BoardCanvas';
import { LIGHT_CANVAS_CHROME, drawBoard, measureCanvasLabels, readCanvasChrome, type CanvasChrome } from './boardDrawing';
import type { PointerOverlayState } from './useBoardPointers';
import type { Viewport } from './viewportGeometry';

export interface DrawScheduler {
  frameRef: RefObject<number>;
  drawRef: RefObject<() => void>;
  requestDraw: () => void;
}

/** 次のフレームに再描画を1回だけ予約する。 */
export function useDrawScheduler(): DrawScheduler {
  const frameRef = useRef(0);
  const drawRef = useRef<() => void>(() => {});
  const requestDraw = useCallback(() => {
    cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => drawRef.current());
  }, []);
  return { frameRef, drawRef, requestDraw };
}

export interface BoardRendererOptions {
  props: BoardCanvasProps;
  propsRef: RefObject<BoardCanvasProps>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  scheduler: DrawScheduler;
  syncViewport: (width: number, height: number, band: number, board: Board) => Viewport;
  readOverlay: () => PointerOverlayState;
}

/** キャンバスの再描画の予約と、見た目・大きさの変化を監視して盤面を描く処理。 */
export function useBoardRenderer({ props, propsRef, canvasRef, scheduler, syncViewport, readOverlay }: BoardRendererOptions): void {
  const { frameRef, drawRef, requestDraw } = scheduler;
  // 描くたびに計算済みスタイルを読まないよう、外観が変わったときだけ読み直す。
  const chromeRef = useRef<CanvasChrome>(LIGHT_CANVAS_CHROME);

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const ratio = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const chrome = chromeRef.current;
    context.fillStyle = chrome.surround;
    context.fillRect(0, 0, width, height);

    const { selection, pasteBlock, mode, background = DEFAULT_BACKGROUND_COLOR, knitRow } = propsRef.current;
    const overlay = readOverlay();
    const board = overlay.provisional ?? propsRef.current.board;
    const { fontSize, band } = measureCanvasLabels(context, board.rows);
    context.font = `${fontSize}px system-ui`;
    const colExtent = context.measureText(String(board.cols)).width;
    const view = syncViewport(width, height, band, board);
    drawBoard(context, {
      board,
      viewport: view,
      band,
      fontSize,
      colExtent,
      width,
      height,
      chrome,
      background,
      mode,
      selection,
      pasteBlock,
      lineStart: overlay.lineStart,
      lineDrag: overlay.lineDrag,
      lastCell: overlay.lastCell,
      knitRow: mode === 'knit' ? knitRow : undefined,
    });
  };
  drawRef.current = draw;

  useEffect(() => {
    const canvas = canvasRef.current;
    const frame = frameRef;
    if (!canvas) return;
    const observer = new ResizeObserver(requestDraw);
    observer.observe(canvas);
    observer.observe(document.documentElement);
    window.addEventListener('resize', requestDraw);
    const fontObserver = new MutationObserver(requestDraw);
    fontObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
    const scheme = window.matchMedia?.('(prefers-color-scheme: dark)');
    const updateChrome = () => { chromeRef.current = readCanvasChrome(); requestDraw(); };
    updateChrome();
    scheme?.addEventListener?.('change', updateChrome);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', requestDraw);
      fontObserver.disconnect();
      scheme?.removeEventListener?.('change', updateChrome);
      cancelAnimationFrame(frame.current);
    };
  }, [canvasRef, frameRef, requestDraw]);

  useEffect(requestDraw, [props.board, props.background, props.revision, props.selection, props.mode, props.pasteBlock, props.knitRow, requestDraw]);
}
