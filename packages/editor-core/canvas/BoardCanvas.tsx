import { useRef, type Ref } from 'react';
import type { Board, PatternBlock, Rect } from '../model/Board';
import { useBoardPointers } from './useBoardPointers';
import { useBoardRenderer, useDrawScheduler } from './useBoardRenderer';
import { useBoardViewport } from './useBoardViewport';

export type CanvasMode = 'draw' | 'erase' | 'select' | 'paste' | 'line';

/** 画面の案内と読み上げで使うモード名。 */
export const CANVAS_MODE_LABELS: Record<CanvasMode, string> = {
  line: '線', draw: '描画', erase: '消去', select: '範囲選択', paste: '貼付',
};

/** ホストから盤面の表示だけを変更する。座標を省略すると表示領域の中央。 */
export interface BoardZoom {
  zoom: (factor: number, clientPosition?: { x: number; y: number }) => void;
}

export const BOARD_ZOOM_FACTOR = 1.25;

export interface BoardCanvasProps {
  zoomRef?: Ref<BoardZoom>;
  board: Board;
  /** 盤面の地の色（`#rrggbb`）。縞と罫線の色もここから作る。 */
  background?: string;
  revision: number;
  stitchKey: string;
  color: string;
  mode: CanvasMode;
  selection?: Rect;
  pasteBlock?: PatternBlock;
  /** 盤面を書き換えるたびに呼ぶ。なぞり描きでは1筆の間に何度も呼ばれる。 */
  onChange: () => void;
  /** すべての指を離したときに呼ぶ。直前の`onChange`までを元に戻す単位にまとめる。 */
  onEditEnd?: () => void;
  onSelectionChange: (rect?: Rect) => void;
  onPasteComplete: (ok: boolean) => void;
}

export function BoardCanvas(props: BoardCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const scheduler = useDrawScheduler();
  const viewport = useBoardViewport({ props, propsRef, canvasRef, requestDraw: scheduler.requestDraw });
  const pointers = useBoardPointers({ props, propsRef, requestDraw: scheduler.requestDraw, viewport });
  useBoardRenderer({ props, propsRef, canvasRef, scheduler, syncViewport: viewport.syncViewport, readOverlay: pointers.readOverlay });

  const modeLabel = CANVAS_MODE_LABELS[props.mode];
  const selectionLabel = props.selection
    ? `選択範囲は${props.selection.bottom - props.selection.top + 1}段、${props.selection.right - props.selection.left + 1}目`
    : '選択範囲なし';
  // ガイド線は盤面に残る内容なので、数を記号数のあとに読み上げる。線が無い盤面では読み上げを伸ばさない。
  const linesLabel = props.board.lines.length ? `ガイド線${props.board.lines.length}本。` : '';

  return <>
    <p id="board-instructions" className="visually-hidden">盤面をタップまたはドラッグして編集します。2本指またはトラックパッドで移動・拡大できます。現在は{modeLabel}モードです。</p>
    <canvas
      ref={canvasRef}
      className={`board-canvas mode-${props.mode}`}
      role="region"
      aria-label={`編み図編集盤面。${props.board.rows}段、${props.board.cols}目。記号${props.board.occupiedStitchCount}個。${linesLabel}${modeLabel}モード。${selectionLabel}`}
      aria-describedby="board-instructions"
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={pointers.handlePointerDown}
      onPointerMove={pointers.handlePointerMove}
      onPointerUp={pointers.handlePointerEnd}
      onPointerCancel={pointers.handlePointerEnd}
    />
  </>;
}
