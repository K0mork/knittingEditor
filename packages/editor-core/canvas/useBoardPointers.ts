import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { Board, type Point, type Rect } from '../model/Board';
import { STITCH_BY_KEY } from '../stitches/catalog';
import type { BoardCanvasProps } from './BoardCanvas';
import { rasterLine } from './strokeCells';
import {
  pinchGestureStart,
  pinchViewport,
  type PinchGesture,
  type PointerPosition,
} from './viewportGeometry';
import type { BoardViewport } from './useBoardViewport';

/** これより動いた接触は、タップではなくドラッグとみなす（CSS px）。 */
export const TAP_SLOP = 10;
/** これより長く触れていた接触は、タップとみなさない。 */
export const TAP_MAX_DURATION_MS = 500;

export interface PointerOverlayState {
  provisional?: Board;
  lineStart?: Point;
  lineDrag?: Point;
  lastCell?: Point;
}

export interface BoardPointers {
  handlePointerDown: (event: ReactPointerEvent<HTMLCanvasElement>) => void;
  handlePointerMove: (event: ReactPointerEvent<HTMLCanvasElement>) => void;
  handlePointerEnd: (event: ReactPointerEvent<HTMLCanvasElement>) => void;
  readOverlay: () => PointerOverlayState;
}

export interface BoardPointersOptions {
  props: BoardCanvasProps;
  propsRef: RefObject<BoardCanvasProps>;
  requestDraw: () => void;
  viewport: BoardViewport;
}

/** キャンバスのポインタ・タッチ操作の状態を持ち、描画・消去・選択・貼付・線の入力を処理する。 */
export function useBoardPointers({ props, propsRef, requestDraw, viewport }: BoardPointersOptions): BoardPointers {
  const { cellAt, setViewport, viewportRef } = viewport;
  const pointerButtonsRef = useRef(new Map<number, number>());
  const strokeStartedRef = useRef(false);
  const pointersRef = useRef(new Map<number, PointerPosition>());
  const gestureRef = useRef<PinchGesture | undefined>(undefined);
  const gestureBlockedRef = useRef(false);
  const lastCellRef = useRef<Point | undefined>(undefined);
  const selectionStartRef = useRef<Point | undefined>(undefined);
  const strokeFootprintRef = useRef(new Set<number>());
  // 1本指のタップは指を離すまで確定しない。触れた瞬間に置くと、2本指ジェスチャの
  // 開始時に先に触れた指の位置へ記号が入ってしまうため。
  const lineStartRef = useRef<Point | undefined>(undefined);
  const lineDragRef = useRef<Point | undefined>(undefined);
  const pendingTapRef = useRef<Point | undefined>(undefined);
  const provisionalRef = useRef<Board | undefined>(undefined);
  const touchChangedRef = useRef(false);
  const touchOriginRef = useRef<{ board: Board; revision: number } | undefined>(undefined);
  const previousSelectionRef = useRef<Rect | undefined>(undefined);
  // 編み進めモードで、1本指のドラッグの直前の位置。2本指の間と指が無い間は持たない。
  const panFromRef = useRef<PointerPosition | undefined>(undefined);
  // 全画面で、段送りのタップになりうる接触。動いた・2本目が触れた時点で消し、指がすべて離れるまで作り直さない。
  const knitTapRef = useRef<{ pointerId: number; start: PointerPosition; time: number } | undefined>(undefined);

  const eventPosition = (event: ReactPointerEvent<HTMLCanvasElement>): PointerPosition => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const changed = () => {
    if (provisionalRef.current) touchChangedRef.current = true;
    else propsRef.current.onChange();
  };

  const touchIsCurrent = () => {
    const origin = touchOriginRef.current;
    return !origin || (origin.board === propsRef.current.board && origin.revision === propsRef.current.revision);
  };

  // ピンチになる可能性のある接触だけでは、盤面全体を複製しない。
  const editableBoard = () => {
    if (touchOriginRef.current && !provisionalRef.current) {
      const board = touchOriginRef.current.board;
      provisionalRef.current = new Board(board.rows, board.cols, board.cells, board.lines);
    }
    return provisionalRef.current ?? propsRef.current.board;
  };

  const resetGesture = () => {
    const [a, b] = [...pointersRef.current.values()];
    gestureRef.current = a && b ? pinchGestureStart(a, b, viewportRef.current) : undefined;
  };

  const applyStroke = (from: Point, to: Point) => {
    if (!touchIsCurrent()) return;
    const { stitchKey, color } = propsRef.current;
    const board = provisionalRef.current ?? propsRef.current.board;
    const stitch = STITCH_BY_KEY.get(stitchKey);
    if (!stitch) return;
    let changed = false;
    for (const point of rasterLine(from, to)) {
      if (!board.inBounds(point.row, point.col)) continue;
      const footprint: number[] = [];
      for (let y = 0; y < stitch.height; y++) for (let x = 0; x < stitch.width; x++) footprint.push(board.index(point.row + y, point.col + x));
      if (footprint.some((index) => strokeFootprintRef.current.has(index))) continue;
      if (point.row + stitch.height > board.rows || point.col + stitch.width > board.cols) continue;
      if (editableBoard().place(point.row, point.col, stitchKey, color, false)) {
        footprint.forEach((index) => strokeFootprintRef.current.add(index));
        changed = true;
      }
    }
    if (changed) {
      if (provisionalRef.current) touchChangedRef.current = true;
      else propsRef.current.onChange();
    }
  };

  const applyErase = (from: Point, to: Point) => {
    if (!touchIsCurrent()) return;
    const board = provisionalRef.current ?? propsRef.current.board;
    let changed = false;
    for (const point of rasterLine(from, to)) {
      if (!board.inBounds(point.row, point.col)) continue;
      const current = provisionalRef.current ?? board;
      if (current.ownerAt(point.row, point.col) < 0 && !current.lineThrough(point.row, point.col)) continue;
      const target = editableBoard();
      const erasedLine = target.eraseLinesAt(point.row, point.col);
      if (target.clearAt(point.row, point.col) || erasedLine) changed = true;
    }
    if (changed) {
      if (provisionalRef.current) touchChangedRef.current = true;
      else propsRef.current.onChange();
    }
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const position = eventPosition(event);
    pointersRef.current.set(event.pointerId, position);
    pointerButtonsRef.current.set(event.pointerId, event.button);
    resetGesture();
    if (props.mode === 'knit') {
      // 表示専用。右クリックを含め、どのボタン・指でも盤面は書き換えない。
      const first = pointersRef.current.size === 1;
      panFromRef.current = first ? position : undefined;
      knitTapRef.current = first && event.button === 0 && props.onTapSide
        ? { pointerId: event.pointerId, start: position, time: event.timeStamp } : undefined;
      return;
    }
    const cell = cellAt(position);
    lastCellRef.current = cell;
    if (pointersRef.current.size === 2) {
      gestureBlockedRef.current = true;
      // 2本目が触れた時点で、1本目の保留タップと、前のタップで決めた線の始点を取り消す。
      pendingTapRef.current = undefined;
      lineDragRef.current = undefined;
      lineStartRef.current = undefined;
      provisionalRef.current = undefined;
      touchChangedRef.current = false;
      if (props.mode === 'select') props.onSelectionChange(previousSelectionRef.current);
      selectionStartRef.current = undefined;
      requestDraw();
      return;
    }
    if (pointersRef.current.size !== 1 || gestureBlockedRef.current) return;
    previousSelectionRef.current = props.selection;
    if (!cell) return;
    strokeStartedRef.current = true;
    if (event.pointerType === 'touch' && (props.mode === 'draw' || props.mode === 'erase')) {
      touchOriginRef.current = { board: props.board, revision: props.revision };
      touchChangedRef.current = false;
    }
    if (event.button === 2) {
      if (props.board.ownerAt(cell.row, cell.col) >= 0 && editableBoard().clearAt(cell.row, cell.col)) changed();
      return;
    }
    if (props.mode === 'line' && !props.board.inBounds(cell.row, cell.col)) return;
    if (props.mode === 'select') {
      if (!props.board.inBounds(cell.row, cell.col)) {
        props.onSelectionChange(undefined);
        requestDraw();
        return;
      }
      selectionStartRef.current = cell;
      props.onSelectionChange({ top: cell.row, left: cell.col, bottom: cell.row, right: cell.col });
    } else {
      if (props.mode !== 'paste') strokeFootprintRef.current.clear();
      pendingTapRef.current = cell;
    }
    requestDraw();
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const position = eventPosition(event);
    if (pointersRef.current.has(event.pointerId)) pointersRef.current.set(event.pointerId, position);
    if (props.mode === 'knit') {
      if (pointersRef.current.size >= 2 && gestureRef.current) {
        const [a, b] = [...pointersRef.current.values()];
        setViewport(pinchViewport(gestureRef.current, a, b));
        return;
      }
      const from = panFromRef.current;
      if (from && pointersRef.current.size === 1 && pointersRef.current.has(event.pointerId)) {
        // タップになりうる間は動かさない。タップのたびに盤面がわずかにずれるのを防ぐ。
        const tap = knitTapRef.current;
        if (tap) {
          if (Math.hypot(position.x - tap.start.x, position.y - tap.start.y) <= TAP_SLOP) return;
          knitTapRef.current = undefined;
          panFromRef.current = position;
          return;
        }
        // 前回の位置との差分だけ動かす。範囲の外へは`setViewport`が戻す。
        const view = viewportRef.current;
        setViewport({ ...view, x: view.x + position.x - from.x, y: view.y + position.y - from.y });
        panFromRef.current = position;
      }
      return;
    }
    const cell = cellAt(position);
    if (props.mode === 'paste' && !gestureBlockedRef.current) {
      lastCellRef.current = cell;
      // 貼り付けはプレビューの位置で確定させる。
      if (pendingTapRef.current) pendingTapRef.current = cell;
      requestDraw();
    }
    if (pointersRef.current.size >= 2 && gestureRef.current) {
      const [a, b] = [...pointersRef.current.values()];
      setViewport(pinchViewport(gestureRef.current, a, b));
      return;
    }
    if (gestureBlockedRef.current) return;
    if (!pointersRef.current.has(event.pointerId)) return;
    // 描くモードの右ボタンは押したマスを消すだけで、押したまま動かしても何もしない。
    if (props.mode === 'draw' && pointerButtonsRef.current.get(event.pointerId) === 2) return;
    if (!cell) {
      lastCellRef.current = undefined;
      pendingTapRef.current = undefined;
      return;
    }
    if (!lastCellRef.current) {
      if (!selectionStartRef.current && !strokeStartedRef.current) return;
      lastCellRef.current = cell;
    }
    if (props.mode === 'line' && pendingTapRef.current) {
      const start = pendingTapRef.current;
      if (cell.row !== start.row || cell.col !== start.col) lineDragRef.current = start;
    }
    if (props.mode === 'select' && selectionStartRef.current) {
      const start = selectionStartRef.current;
      props.onSelectionChange({ top: start.row, left: start.col, bottom: cell.row, right: cell.col });
    } else if (props.mode === 'draw') {
      pendingTapRef.current = undefined;
      applyStroke(lastCellRef.current, cell);
    } else if (props.mode === 'erase') {
      pendingTapRef.current = undefined;
      applyErase(lastCellRef.current, cell);
    }
    lastCellRef.current = cell;
    requestDraw();
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const button = pointerButtonsRef.current.get(event.pointerId);
    pointerButtonsRef.current.delete(event.pointerId);
    pointersRef.current.delete(event.pointerId);
    resetGesture();

    if (props.mode === 'knit') {
      // 2本指から1本指に戻ったときは、残った指の位置を起点にして盤面が飛ばないようにする。
      const remaining = [...pointersRef.current.values()];
      panFromRef.current = remaining.length === 1 ? remaining[0] : undefined;
      const tap = knitTapRef.current;
      knitTapRef.current = undefined;
      if (tap && tap.pointerId === event.pointerId && event.type === 'pointerup' && event.timeStamp - tap.time <= TAP_MAX_DURATION_MS) {
        props.onTapSide?.(eventPosition(event).x < event.currentTarget.clientWidth / 2 ? 'left' : 'right');
      }
      if (remaining.length === 0) {
        // 編集中にモードが変わった場合も、確定していない書き換えを残さない。`onEditEnd`は呼ばない。
        pendingTapRef.current = undefined;
        lineDragRef.current = undefined;
        provisionalRef.current = undefined;
        touchChangedRef.current = false;
        touchOriginRef.current = undefined;
        gestureBlockedRef.current = false;
        strokeStartedRef.current = false;
        lastCellRef.current = undefined;
        selectionStartRef.current = undefined;
        strokeFootprintRef.current.clear();
      }
      requestDraw();
      return;
    }

    // 1本指で触れて離した場合だけ、保留していたタップを確定する。
    const pendingTap = cellAt(eventPosition(event)) ? pendingTapRef.current : undefined;
    pendingTapRef.current = undefined;
    if (pendingTap && button !== 2 && !gestureBlockedRef.current && event.type !== 'pointercancel') {
      if (props.mode === 'line') {
        const end = cellAt(eventPosition(event));
        const drag = lineDragRef.current;
        const start = drag ?? lineStartRef.current;
        if (drag && end) {
          if (props.board.addLine(drag.col, drag.row, end.row)) props.onChange();
          lineStartRef.current = undefined;
        } else if (start && start.col === pendingTap.col && pendingTap.row >= start.row + 2) {
          if (props.board.addLine(start.col, start.row, pendingTap.row)) props.onChange();
          lineStartRef.current = undefined;
        } else if (props.board.eraseLinesAt(pendingTap.row, pendingTap.col)) {
          props.onChange();
          lineStartRef.current = undefined;
        } else {
          lineStartRef.current = start?.row === pendingTap.row && start.col === pendingTap.col ? undefined : pendingTap;
        }
      } else if (props.mode === 'paste' && props.pasteBlock) {
        props.onPasteComplete(props.board.pasteBlock(props.pasteBlock, pendingTap.row, pendingTap.col));
      } else if (props.mode === 'erase') {
        applyErase(pendingTap, pendingTap);
      } else if (props.mode === 'draw') {
        applyStroke(pendingTap, pendingTap);
      }
    }

    if (pointersRef.current.size === 0 && !gestureBlockedRef.current && selectionStartRef.current && props.mode === 'select' && props.selection) {
      // pointermoveのReact更新より先にpointerupが届いても、離した位置まで選択する。
      // 数字帯やキャンセルでは、これまでと同じく最後に反映された範囲を使う。
      const end = event.type === 'pointerup' ? cellAt(eventPosition(event)) : undefined;
      const start = selectionStartRef.current;
      const selection = end
        ? { top: start.row, left: start.col, bottom: end.row, right: end.col }
        : props.selection;
      props.onSelectionChange(props.board.normalizeSelection(selection));
    }
    if (pointersRef.current.size === 0) {
      if (provisionalRef.current && touchChangedRef.current && touchIsCurrent() && event.type !== 'pointercancel') {
        const temporary = provisionalRef.current;
        props.board.restore(temporary.rows, temporary.cols, temporary.cells, temporary.lines);
        props.onChange();
      }
      lineDragRef.current = undefined;
      provisionalRef.current = undefined;
      touchChangedRef.current = false;
      touchOriginRef.current = undefined;
      props.onEditEnd?.();
      gestureBlockedRef.current = false;
      strokeStartedRef.current = false;
      lastCellRef.current = undefined;
      selectionStartRef.current = undefined;
      strokeFootprintRef.current.clear();
    }
    requestDraw();
  };

  useEffect(() => {
    lineStartRef.current = undefined;
    lineDragRef.current = undefined;
    pendingTapRef.current = undefined;
    panFromRef.current = undefined;
    knitTapRef.current = undefined;
    requestDraw();
  }, [props.mode, props.board, requestDraw]);

  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      lineStartRef.current = undefined;
      lineDragRef.current = undefined;
      pendingTapRef.current = undefined;
      requestDraw();
    };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [requestDraw]);

  useEffect(() => {
    const origin = touchOriginRef.current;
    if (origin && (origin.board !== props.board || origin.revision !== props.revision)) {
      provisionalRef.current = undefined;
      touchChangedRef.current = false;
    }
  }, [props.board, props.revision]);

  const readOverlay = (): PointerOverlayState => ({
    provisional: provisionalRef.current,
    lineStart: lineStartRef.current,
    lineDrag: lineDragRef.current,
    lastCell: lastCellRef.current,
  });

  return { handlePointerDown, handlePointerMove, handlePointerEnd, readOverlay };
}
