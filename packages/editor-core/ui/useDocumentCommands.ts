import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { boardSizeBucket, type EditorAnalytics } from '../analytics';
import { failureReason } from '../analyticsFailure';
import type { CanvasMode } from '../canvas/BoardCanvas';
import { backgroundColorOf } from '../model/boardColors';
import type { Board, PatternBlock, Rect } from '../model/Board';
import type { SaveOutcome, SwitchOutcome } from '../state/useEditorSession';
import {
  boardFromDocument, createDocument, deleteBlock, deleteDocuments, duplicateDocument,
  renameDocument, saveBlock, type ChartDocument,
} from '../storage/database';
import type { NotificationAction } from './hooks';
import type { ConfirmOptions, EditorPanel } from './useEditorController';
import type { Metric } from './useEditorAnalytics';

// 保存の書き込み中に次の編集が入ると、直前の変更が盤面にしか無い状態になる。
// 盤面を差し替える操作はそこで止めるので、止めた理由を利用者へ伝える。
const PENDING_SWITCH_MESSAGE = '編集中のため切り替えできませんでした。もう一度お試しください。';

export interface DocumentCommandsOptions {
  analytics: EditorAnalytics;
  metric: Metric;
  notify: (text: string, action?: NotificationAction) => void;
  askText: (title: string, defaultValue?: string) => Promise<string | null>;
  askConfirm: (title: string, options?: ConfirmOptions) => Promise<boolean>;
  board: Board | undefined;
  selection: Rect | undefined;
  activeDocument: ChartDocument | undefined;
  documents: ChartDocument[];
  setSelection: Dispatch<SetStateAction<Rect | undefined>>;
  setMode: Dispatch<SetStateAction<CanvasMode>>;
  setPanel: Dispatch<SetStateAction<EditorPanel | undefined>>;
  switchSessionDocument: (document: ChartDocument, saveCurrent?: boolean, remember?: boolean) => Promise<SwitchOutcome>;
  saveNow: () => Promise<SaveOutcome>;
  updateDocument: (document: ChartDocument) => void;
  removeDocument: (id: string) => void;
  updateBlock: (block: PatternBlock) => void;
  removeSessionBlock: (id: string) => void;
  activeSnapshot: () => ChartDocument | undefined;
  applyActiveDocumentName: (id: string, name: string, updatedAt?: number) => void;
}

export interface DocumentCommands {
  switchDocument: (document: ChartDocument, saveCurrent?: boolean, remember?: boolean, keepPanel?: boolean) => Promise<SwitchOutcome | undefined>;
  createNewDocument: () => Promise<void>;
  renameChart: (document: ChartDocument) => Promise<void>;
  duplicateChart: (document: ChartDocument) => Promise<void>;
  deleteCharts: (targets: readonly ChartDocument[]) => Promise<void>;
  deleteChart: (document: ChartDocument) => Promise<void>;
  saveSelectionAsBlock: () => Promise<void>;
  removeBlock: (block: PatternBlock) => Promise<void>;
}

/** 編み図とブロックの作成・切り替え・名前変更・複製・削除を扱う。 */
export function useDocumentCommands(options: DocumentCommandsOptions): DocumentCommands {
  const {
    analytics, metric, notify, askText, askConfirm, board, selection, activeDocument, documents,
    setSelection, setMode, setPanel, switchSessionDocument, saveNow,
    updateDocument, removeDocument, updateBlock, removeSessionBlock, activeSnapshot, applyActiveDocumentName,
  } = options;

  const runManagementOperation = async (operation: string, label: string, action: () => Promise<void>) => {
    try { await action(); }
    catch (error) {
      analytics.track('operation_failed', { operation_name: operation, failure_reason: failureReason(error) });
      notify(`${label}に失敗しました。もう一度お試しください。`);
    }
  };

  // 書き込み中の自動保存を待つ。次の編集が残る場合は、管理操作を始めない。
  const saveBeforeManagement = async (label: string) => {
    const outcome = await saveNow();
    if (outcome === 'failed' || outcome === 'pending') {
      notify(`${label}できませんでした。変更を保存してから、もう一度お試しください。`);
      return false;
    }
    return true;
  };

  const saveSelectionAsBlock = () => runManagementOperation('block_save', 'ブロックの保存', async () => {
    if (!board || !selection) return;
    const name = (await askText('ブロック名を入力してください', '新しいパターン'))?.trim();
    if (!name) return;
    const block = board.createBlock(selection, name);
    await saveBlock(block);
    updateBlock(block);
    // 続けて別の範囲を選べるよう、範囲選択のまま選択だけを外す。
    setSelection(undefined);
    analytics.track('block_saved', { board_size_bucket: boardSizeBucket(block.rows, block.cols) });
    notify('ブロックを保存しました');
  });

  const removeBlock = (block: PatternBlock) => runManagementOperation('block_delete', 'ブロックの削除', async () => {
    // 削除は元に戻せないので、編み図の削除と同じく確認する。
    if (!(await askConfirm(`ブロック「${block.name}」を削除しますか？`, { destructive: true }))) return;
    await deleteBlock(block.id);
    removeSessionBlock(block.id);
  });

  /**
   * 編み図を切り替える。一覧から選んだときはパネルを閉じて盤面を見せる。
   * 削除に伴う切り替えでは`keepPanel`を立て、続けて一覧を操作できるよう開いたままにする（#267）。
   */
  const switchDocument = useCallback(async (document: ChartDocument, saveCurrent = true, remember = true, keepPanel = false) => {
    if (document.id === activeDocument?.id) { if (!keepPanel) setPanel(undefined); return 'switched' as const; }
    let outcome;
    try { outcome = await switchSessionDocument(document, saveCurrent, remember); }
    catch {
      notify('編み図を開けませんでした。もう一度お試しください。');
      return;
    }
    // failedは`onSaveError`が通知済み。pendingは通知が出ないので、ここで理由を伝える。
    // 黙って何も起きないと、切り替えを押したつもりの利用者が変化に気づけない。
    if (outcome === 'pending') notify(PENDING_SWITCH_MESSAGE);
    if (outcome !== 'switched') return outcome;
    setSelection(undefined);
    setMode('draw');
    if (!keepPanel) setPanel(undefined);
    return outcome;
  }, [switchSessionDocument, activeDocument?.id, notify, setSelection, setMode, setPanel]);

  const createNewDocument = () => runManagementOperation('chart_create', '編み図の作成', async () => {
    const name = (await askText('編み図名を入力してください', '新しい編み図'))?.trim();
    if (!name || !(await saveBeforeManagement('編み図を作成'))) return;
    const document = await createDocument(name);
    metric((tracker) => tracker.registerOrigin(document.id, 'new'));
    updateDocument(document);
    // 作成の待機中に入った編集も保存してから開く。
    await switchDocument(document);
    analytics.track('chart_created');
  });

  const renameChart = (document: ChartDocument) => runManagementOperation('chart_rename', '編み図の名前変更', async () => {
    const name = (await askText('新しい名前', document.name))?.trim();
    if (!name) return;
    if (document.id === activeDocument?.id && !(await saveBeforeManagement('編み図の名前を変更'))) return;
    const renamed = await renameDocument(document.id, name);
    updateDocument(renamed);
    applyActiveDocumentName(renamed.id, renamed.name, renamed.updatedAt);
  });

  const duplicateChart = (document: ChartDocument) => runManagementOperation('chart_duplicate', '編み図の複製', async () => {
    // 保存の成否や書き込み中の編集に依存せず、押した時点の盤面を独立した配列へコピーする。
    const snapshot = document.id === activeDocument?.id ? activeSnapshot() : undefined;
    const copy = await duplicateDocument(document.id, snapshot?.id === document.id ? snapshot : undefined);
    metric((tracker) => tracker.registerOrigin(copy.id, 'duplicated', boardFromDocument(copy), backgroundColorOf(copy)));
    updateDocument(copy);
    notify('編み図を複製しました');
  });

  /**
   * 選んだ編み図をまとめて削除する。編み図は最低1件残す。開いている編み図を含むときは残りの
   * 先頭へ切り替え、続けて操作できるよう一覧は開いたままにする（#267、#268）。
   */
  const deleteCharts = (targets: readonly ChartDocument[]) => runManagementOperation('chart_delete', '編み図の削除', async () => {
    const ids = new Set(targets.map((document) => document.id));
    const remaining = documents.filter((item) => !ids.has(item.id));
    if (!ids.size || !remaining.length) return;
    const title = ids.size === 1 ? `「${targets[0].name}」を削除しますか？` : `選んだ${ids.size}件の編み図を削除しますか？`;
    if (!(await askConfirm(title, { destructive: true }))) return;
    const active = activeDocument !== undefined && ids.has(activeDocument.id);
    if (active && !(await saveBeforeManagement('編み図を削除'))) return;
    // 削除が失敗したら、開いている編み図も一覧も変えない。
    await deleteDocuments([...ids], active ? remaining[0].id : undefined);
    metric((tracker) => tracker.forget(ids));
    for (const id of ids) removeDocument(id);
    if (active) await switchDocument(remaining[0], false, false, true);
  });

  const deleteChart = (document: ChartDocument) => deleteCharts([document]);

  return { switchDocument, createNewDocument, renameChart, duplicateChart, deleteCharts, deleteChart, saveSelectionAsBlock, removeBlock };
}
