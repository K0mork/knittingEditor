import type { MouseEvent } from 'react';

export interface KnitRowControlsProps {
  /** 今編んでいる段（下から数えた段番号）。 */
  row: number;
  total: number;
  /** 無料体験の範囲など、段送りのそばに出す小さな案内。 */
  note?: string;
  /** 段送りの位置。左のときは段番号の帯の右に置き、左揃えにする。 */
  side?: 'left' | 'right';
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

/** WebKitはクリックしたボタンへフォーカスを移さないので、案内を閉じたあと戻せるよう明示的に移す。 */
function focusThen(event: MouseEvent<HTMLButtonElement>, action: () => void) {
  event.currentTarget.focus();
  action();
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
    <button type="button" className="knit-row-current" onClick={(event) => focusThen(event, onChooseRow)} aria-label={`${row}段目、全${total}段。段番号を入力して移動`}>
      <strong>{row}</strong>段 / {total}段
    </button>
    <div className="knit-row-steps">
      <button type="button" className="knit-row-step" aria-label="次の段へ" aria-disabled={atLast || undefined} onClick={(event) => focusThen(event, () => { if (!atLast) onNext(); })}><Chevron direction="up" /></button>
      <button type="button" className="knit-row-step" aria-label="前の段へ" aria-disabled={atFirst || undefined} onClick={(event) => focusThen(event, () => { if (!atFirst) onPrevious(); })}><Chevron direction="down" /></button>
    </div>
    <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{row}段目</p>
  </div>;
}
