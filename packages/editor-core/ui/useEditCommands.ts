import { useCallback, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { EditorAnalytics } from '../analytics';
import type { Board, Rect } from '../model/Board';
import { useHistoryShortcuts, type NotificationAction } from './hooks';
import type { Metric } from './useEditorAnalytics';

export interface EditCommandsOptions {
  analytics: EditorAnalytics;
  metric: Metric;
  markChanged: () => void;
  commitEdit: () => boolean;
  board: Board | undefined;
  recordedCellsRef: RefObject<Uint32Array | undefined>;
  countEdit: () => void;
  sessionUndo: () => boolean;
  sessionRedo: () => boolean;
  notify: (text: string, action?: NotificationAction) => void;
  setSelection: Dispatch<SetStateAction<Rect | undefined>>;
  /** 編み進めモードの間は真。元に戻す・やり直すを、ボタン・メニュー・ショートカットのどれからも行わない。 */
  locked: boolean;
}

export interface EditCommands {
  strokeChanged: () => void;
  commitStroke: () => void;
  changed: () => void;
  undo: () => void;
  redo: () => void;
}

/** なぞり描きの途中と確定の履歴、盤面設定の書き換え、元に戻す・やり直しの操作を扱う。 */
export function useEditCommands(options: EditCommandsOptions): EditCommands {
  const {
    analytics, metric, markChanged, commitEdit, board, recordedCellsRef, countEdit,
    sessionUndo, sessionRedo, notify, setSelection, locked,
  } = options;
  // 指を離すたびに盤面全体を比べないよう、書き換えがあったときだけ履歴へ積む。
  const strokePendingRef = useRef(false);
  /** なぞり描きの途中の書き換え。指を離したときの`commitStroke`で1件の履歴になる。 */
  const strokeChanged = useCallback(() => {
    strokePendingRef.current = true;
    metric((tracker) => tracker.activity());
    analytics.trackFirstEdit();
    markChanged();
  }, [analytics, markChanged, metric]);
  const commitStroke = useCallback(() => {
    if (!strokePendingRef.current) return;
    strokePendingRef.current = false;
    recordedCellsRef.current = undefined;
    if (commitEdit() && board) metric((tracker) => tracker.forwardEdit(board, recordedCellsRef.current));
    countEdit();
  }, [commitEdit, countEdit, board, metric, recordedCellsRef]);
  /** 1回で終わる書き換え（貼り付け、盤面設定）。すぐ1件の履歴にする。 */
  const changed = useCallback(() => {
    strokePendingRef.current = false;
    analytics.trackFirstEdit();
    markChanged();
    recordedCellsRef.current = undefined;
    if (commitEdit() && board) metric((tracker) => tracker.forwardEdit(board, recordedCellsRef.current));
    countEdit();
  }, [analytics, markChanged, commitEdit, countEdit, board, metric, recordedCellsRef]);

  const stepHistory = useCallback((direction: 'undo' | 'redo') => {
    if (locked) return;
    const moved = direction === 'undo' ? sessionUndo() : sessionRedo();
    if (!moved) return;
    if (board) metric((tracker) => tracker.historyStep(board));
    countEdit();
    // 寸法が戻ると選択範囲が盤面の外を指しうるので、選択は解除する。
    setSelection(undefined);
    notify(direction === 'undo' ? '元に戻しました' : 'やり直しました');
  }, [locked, sessionUndo, sessionRedo, notify, countEdit, board, metric, setSelection]);
  const undo = useCallback(() => stepHistory('undo'), [stepHistory]);
  const redo = useCallback(() => stepHistory('redo'), [stepHistory]);
  useHistoryShortcuts({ onUndo: undo, onRedo: redo });

  return { strokeChanged, commitStroke, changed, undo, redo };
}
