import type { ReactElement } from 'react';

/** 元に戻す・やり直すの矢印。文字の↶↷は書体によって細く小さく見えるので描く。 */
function HistoryIcon({ direction }: { direction: 'undo' | 'redo' }) {
  return <svg className="history-icon" viewBox="0 0 24 24" aria-hidden="true" style={direction === 'redo' ? { transform: 'scaleX(-1)' } : undefined}>
    <path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </svg>;
}

export interface HistoryButtonsProps {
  className: string;
  undoTitle: string;
  redoTitle: string;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** 操作メニューでは、矢印に加えて読み上げない文字のラベルも出す。 */
  showLabels?: boolean;
}

/** 元に戻す・やり直すのボタン。操作メニューでは文字も添え、ドロワーでは矢印だけにする。 */
export function HistoryButtons({
  className, undoTitle, redoTitle, canUndo, canRedo, onUndo, onRedo, showLabels = false,
}: HistoryButtonsProps): ReactElement {
  return <div className={className} role="group" aria-label="編集履歴">
    <button aria-label="元に戻す" title={undoTitle} disabled={!canUndo} onClick={onUndo}><HistoryIcon direction="undo" />{showLabels && <span className="history-label" aria-hidden="true">元に戻す</span>}</button>
    <button aria-label="やり直す" title={redoTitle} disabled={!canRedo} onClick={onRedo}><HistoryIcon direction="redo" />{showLabels && <span className="history-label" aria-hidden="true">やり直す</span>}</button>
  </div>;
}
