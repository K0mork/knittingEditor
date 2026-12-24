import { useRef } from 'react';
import { TAP_MAX_DURATION_MS, TAP_SLOP } from '../canvas/useBoardPointers';

export interface KnitFullScreenControlsProps {
  /** 今編んでいる段（下から数えた段番号）。 */
  row: number;
  onNext: () => void;
  onPrevious: () => void;
  onExit: () => void;
}

/**
 * 横向きのiPhoneで、盤面の左右に空くセーフエリア。持っている親指がここに来るので、近い側の盤面と同じくタップで段を送る。
 * 同じ操作のボタンが別にあるので、読み上げの対象にはしない。
 */
function TapMargin({ side, onTap }: { side: 'previous' | 'next'; onTap: () => void }) {
  const tapRef = useRef<{ x: number; y: number; time: number } | undefined>(undefined);
  // なぞった後に元の位置へ戻しても、タップには戻さない。
  const cancelIfMoved = (event: { clientX: number; clientY: number }) => {
    const tap = tapRef.current;
    if (tap && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > TAP_SLOP) tapRef.current = undefined;
  };
  return <div className={`knit-full-screen-margin ${side}`} aria-hidden="true"
    onPointerDown={(event) => { tapRef.current = { x: event.clientX, y: event.clientY, time: event.timeStamp }; }}
    onPointerMove={cancelIfMoved}
    onClick={(event) => {
      cancelIfMoved(event);
      if (tapRef.current && event.timeStamp - tapRef.current.time <= TAP_MAX_DURATION_MS) onTap();
    }} />;
}

/**
 * 全画面で盤面に重ねる操作。見えるのは、段と目の番号の帯が交わる左上の角の×だけ。
 *
 * 左右のタップは盤面（`BoardCanvas`の`onTapSide`）が受け取る。左右の領域のボタンはVoiceOverのためのもので、
 * 指の操作は下の盤面へ通す。
 */
export function KnitFullScreenControls({ row, onNext, onPrevious, onExit }: KnitFullScreenControlsProps) {
  return <>
    <button type="button" className="knit-full-screen-exit" aria-label="全画面を終える" onClick={onExit}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
        <path d="M5 5l14 14M19 5 5 19" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    </button>
    <button type="button" className="knit-full-screen-side previous" aria-label="前の段へ" tabIndex={-1} onClick={onPrevious} />
    <button type="button" className="knit-full-screen-side next" aria-label="次の段へ" tabIndex={-1} onClick={onNext} />
    <TapMargin side="previous" onTap={onPrevious} />
    <TapMargin side="next" onTap={onNext} />
    <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{row}段目</p>
  </>;
}
