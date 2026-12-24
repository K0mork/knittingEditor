import { canvasLabelMetrics, measureCanvasLabels } from '../canvas/boardDrawing';

export type KnitRowControlsSide = 'left' | 'right';

/** 段送りの位置の保存キー。左のときだけ`left`を入れ、右（既定）では消す。`.knit`には含めない。 */
export const KNIT_CONTROLS_SIDE_KEY = 'knitting-editor:knit-controls-side';

/** 保存された段送りの位置を読む。読めない環境では既定の右にする。 */
export function readKnitControlsSide(): KnitRowControlsSide {
  try {
    return window.localStorage.getItem(KNIT_CONTROLS_SIDE_KEY) === 'left' ? 'left' : 'right';
  } catch {
    // 端末内の記録を読めなくても、編み進めモードの操作は続けられる。
    return 'right';
  }
}

/** 段送りの位置を覚える。右へ戻したときと書けない環境では何もしない。 */
export function saveKnitControlsSide(side: KnitRowControlsSide): void {
  try {
    if (side === 'left') window.localStorage.setItem(KNIT_CONTROLS_SIDE_KEY, 'left');
    else window.localStorage.removeItem(KNIT_CONTROLS_SIDE_KEY);
  } catch {
    // 覚えられなくても、この画面の切り替えは続ける。
  }
}

/** 段番号の帯の幅（px）。左に置いた段送りを、帯に重ねず、その右に並べるために使う。Canvasで測れなければ文字の大きさから求める。 */
export function knitRowBandWidth(rows: number, rootFontSize: number): number {
  const context = document.createElement('canvas').getContext('2d');
  return (context ? measureCanvasLabels(context, rows) : canvasLabelMetrics(rootFontSize)).band;
}

export interface KnitRowControlsProps {
  /** 今編んでいる段（下から数えた段番号）。 */
  row: number;
  total: number;
  /** 無料体験の範囲など、段送りのそばに出す小さな案内。 */
  note?: string;
  /** 段送りの位置。左のときは段番号の帯の右に置き、左揃えにする。 */
  side?: KnitRowControlsSide;
  onNext: () => void;
  onPrevious: () => void;
  /** 「12段 / 80段」を押したとき。段番号を入力して移動する。 */
  onChooseRow: () => void;
}

function Chevron({ direction }: { direction: 'up' | 'down' }) {
  return <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false">
    <path d={direction === 'up' ? 'M5 15.5 12 8.5l7 7' : 'M5 8.5l7 7 7-7'} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

/**
 * 編み進めモードで盤面に重ねる段送りの操作。∧で次の段（上）、∨で前の段（下）へ送る。
 * 端に着いたボタンは無効の表示にするが、押した指やVoiceOverの位置を失わないよう`disabled`にはしない。
 */
export function KnitRowControls({ row, total, note, side = 'right', onNext, onPrevious, onChooseRow }: KnitRowControlsProps) {
  const atLast = row >= total;
  const atFirst = row <= 1;
  return <div className="knit-row-controls" data-side={side}>
    {note && <p className="knit-trial-note">{note}</p>}
    <button type="button" className="knit-row-current" onClick={onChooseRow} aria-label={`${row}段目、全${total}段。段番号を入力して移動`}>
      <strong>{row}</strong>段 / {total}段
    </button>
    <div className="knit-row-steps">
      <button type="button" className="knit-row-step" aria-label="次の段へ" aria-disabled={atLast || undefined} onClick={() => { if (!atLast) onNext(); }}><Chevron direction="up" /></button>
      <button type="button" className="knit-row-step" aria-label="前の段へ" aria-disabled={atFirst || undefined} onClick={() => { if (!atFirst) onPrevious(); }}><Chevron direction="down" /></button>
    </div>
    <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{row}段目</p>
  </div>;
}
