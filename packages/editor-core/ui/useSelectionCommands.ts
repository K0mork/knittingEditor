import { useCallback, type Dispatch, type SetStateAction } from 'react';
import type { EditorAnalytics } from '../analytics';
import type { EditMode } from '../canvas/BoardCanvas';
import type { Board, PatternBlock, Rect } from '../model/Board';
import { useClipboardShortcuts, useEraseShortcuts, type NotificationAction } from './hooks';
import type { EditorPanel } from './useEditorController';

export interface SelectionCommandsOptions {
  analytics: EditorAnalytics;
  board: Board | undefined;
  selection: Rect | undefined;
  copiedBlock: PatternBlock | undefined;
  changed: () => void;
  notify: (text: string, action?: NotificationAction) => void;
  /** 画面には出さず、読み上げで伝える。 */
  announce: (text: string) => void;
  startPaste: (block: PatternBlock) => void;
  setSelection: Dispatch<SetStateAction<Rect | undefined>>;
  setMode: Dispatch<SetStateAction<EditMode>>;
  setPanel: Dispatch<SetStateAction<EditorPanel | undefined>>;
  /** 編み進めモードの間は真。コピー・貼付・消去のショートカットを止める。 */
  locked: boolean;
}

export interface SelectionCommands {
  startSelecting: () => void;
  copySelection: () => void;
  choosePasteBlock: (block: PatternBlock) => void;
  handlePasteComplete: (ok: boolean) => void;
  eraseSelection: () => void;
}

/** 範囲の選択・コピー・貼付・消去と、そのキーボードショートカットを扱う。 */
export function useSelectionCommands(options: SelectionCommandsOptions): SelectionCommands {
  const {
    analytics, board, selection, copiedBlock, changed, notify, announce, startPaste, setSelection, setMode, setPanel, locked,
  } = options;

  const startSelecting = () => { setMode('select'); setPanel(undefined); };

  const copySelection = useCallback(() => {
    if (!board || !selection) return;
    startPaste(board.createBlock(selection, 'コピーした範囲'));
  }, [board, selection, startPaste]);

  const choosePasteBlock = (block: PatternBlock) => { startPaste(block); setPanel(undefined); };

  const handlePasteComplete = (ok: boolean) => {
    if (!ok) { notify('盤面からはみ出すため貼付できません'); return; }
    changed();
    // 同じ模様を続けて何か所にも貼れるよう、「やめる」を押すまで貼付を続ける。
    analytics.track('block_pasted');
    announce('ブロックを貼付しました');
  };

  /** 選択範囲の記号と線を消す。1回の消去で1件の履歴にする。 */
  const eraseSelection = useCallback(() => {
    if (!board || !selection || locked) return;
    if (!board.eraseSelection(selection)) { notify('選択範囲に消すものがありません'); return; }
    changed();
    // 続けて別の範囲を選べるよう、範囲選択のまま選択だけを外す。
    setSelection(undefined);
    notify('選択範囲を消去しました');
  }, [board, selection, locked, changed, notify, setSelection]);
  useEraseShortcuts({ canErase: selection !== undefined && !locked, onErase: eraseSelection });

  const pasteCopiedBlock = useCallback(() => { if (copiedBlock) startPaste(copiedBlock); }, [copiedBlock, startPaste]);
  useClipboardShortcuts({
    canCopy: selection !== undefined && !locked,
    canPaste: copiedBlock !== undefined && !locked,
    onCopy: copySelection,
    onPaste: pasteCopiedBlock,
  });

  return { startSelecting, copySelection, choosePasteBlock, handlePasteComplete, eraseSelection };
}
