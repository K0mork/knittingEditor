import { useCallback, useRef, useState } from 'react';
import { CANVAS_MODE_LABELS, type BoardZoom } from '../canvas/BoardCanvas';
import { countBucket, type EditorAnalytics } from '../analytics';
import { failureReason } from '../analyticsFailure';
import type { KnitAccess } from '../model/knitProgress';
import type { EditorPlatform } from '../platform';
import type { KnitProgressStorage } from '../state/knitProgressStore';
import { useBackupReminder } from '../state/useBackupReminder';
import { useEditorSession, type EditorSessionInit, type SaveTrigger } from '../state/useEditorSession';
import { getKnitRows, saveKnitRows } from '../storage/database';
import { useNotifier } from './hooks';
import { createReportFailure } from './reportFailure';
import { useChartProgressEffects, useEditorAnalytics } from './useEditorAnalytics';
import { useDocumentCommands } from './useDocumentCommands';
import { useEditCommands } from './useEditCommands';
import { useEditorPanel } from './useEditorPanel';
import { useEditorTools } from './useEditorTools';
import { useExportCommands } from './useExportCommands';
import { useBackupCommands } from './useBackupCommands';
import { useKnitFullScreen } from './useKnitFullScreen';
import { useKnitMode } from './useKnitMode';
import { parseKnitRowInput, useKnitRow, useKnitRowShortcuts } from './useKnitRow';
import { useSelectionCommands } from './useSelectionCommands';

export type BusyTask = 'PNGを生成中' | 'PDFを生成中' | 'バックアップを処理中';
export type EditorPanel = 'documents' | 'grid' | 'blocks' | 'export';

export const EDITOR_PANEL_TITLES: Record<EditorPanel, string> = {
  documents: '編み図', grid: '盤面設定', blocks: 'ブロック', export: '出力',
};

const KNIT_PROGRESS_STORAGE: KnitProgressStorage = {
  read: (documentId) => getKnitRows(documentId),
  write: (documentId, rows) => saveKnitRows(documentId, rows),
};

/**
 * 保存に失敗したときの通知。自動保存と、アプリが裏へ回るときの保存では出さない。
 * その失敗はヘッダーの「保存失敗」と盤面の上の帯が知らせる。
 */
export function saveErrorMessage(trigger: SaveTrigger): string | undefined {
  return trigger === 'manual' ? '変更を保存できませんでした。バックアップを書き出してください。' : undefined;
}

export interface ConfirmOptions {
  destructive?: boolean;
  /** 確認ボタンの文字。Web版はブラウザ標準のダイアログなので使わない。 */
  confirmLabel?: string;
}

/** 入力ダイアログの補助。`window.prompt`では使えないので、受け付ける値の検証は呼ぶ側で行う。 */
export interface TextPromptOptions {
  /** 数字だけを入れる欄では`numeric`にし、iPhoneで数字のキーボードを出す。 */
  inputMode?: 'numeric';
}

export interface EditorControllerOptions {
  autosaveDelayMs?: number;
  /** ポインタ操作の案内。省略すると修飾キー＋ホイールを案内する。 */
  pointerZoomGesture?: 'pinch';
  /** 端末内データの読み出し。詳しくは`EditorSessionOptions`の`initialize`。 */
  initialize: (onDelayed: (message: string) => void) => Promise<EditorSessionInit>;
  platform: EditorPlatform;
  /** 省略すると何も送らない。iOS版は渡さない。 */
  analytics?: EditorAnalytics;
  /** 名前や位置の入力。Web版は`window.prompt`、iOS版はアプリ内ダイアログを渡す。 */
  askText: (title: string, defaultValue?: string, options?: TextPromptOptions) => Promise<string | null>;
  askConfirm: (title: string, options?: ConfirmOptions) => Promise<boolean>;
  /** 編み図の保存が成功するたびに呼ぶ。Web版は最初の保存後に端末内データの永続化を求める。省略時は何もしない。 */
  onSaveSuccess?: () => void;
  /** 編み進めモードの利用権限。渡したときだけ、編んでいる段を編み図ごとに保存する。Web版は渡さない。 */
  knitAccess?: KnitAccess;
}

/**
 * 編集画面の状態と操作をWeb版とiOS版で共有する。
 *
 * 画面の組み立ては`EditorView`が受け持ち、ここはReactの状態・保存・出力だけを持つ。
 * 環境で違う処理（入力ダイアログ、ファイルの受け渡し、分析）は`options`で受け取る。
 * 戻り値は道具・パネル・編集・範囲・編み図・ブロック・出力・バックアップ・通知などの役割ごとにまとめる。
 */
export function useEditorController(options: EditorControllerOptions) {
  const { platform, askText: hostAskText, askConfirm: hostAskConfirm } = options;
  // 開いている名前・確認のダイアログの数。編み進めモードへ入る処理が、その上に重ならないように見る。
  const openPromptsRef = useRef(0);
  const trackPrompt = useCallback(<T,>(answer: Promise<T>) => {
    openPromptsRef.current += 1;
    return answer.finally(() => { openPromptsRef.current -= 1; });
  }, []);
  const askText = useCallback<EditorControllerOptions['askText']>((...args) => trackPrompt(hostAskText(...args)), [hostAskText, trackPrompt]);
  const askConfirm = useCallback<EditorControllerOptions['askConfirm']>((...args) => trackPrompt(hostAskConfirm(...args)), [hostAskConfirm, trackPrompt]);
  const { analytics, metric, trackerRef } = useEditorAnalytics({ sender: options.analytics });
  const recordedCellsRef = useRef<Uint32Array | undefined>(undefined);
  const tools = useEditorTools({ analytics });
  const { message, notificationAction, spokenOnly, notify, announce } = useNotifier();
  const { panel, panelRef, setPanel, togglePanel, closePanel } = useEditorPanel({ analytics });
  const [busy, setBusy] = useState<BusyTask>();
  const [initializationError, setInitializationError] = useState<string>();
  const boardZoomRef = useRef<BoardZoom>(null);
  const zoomBoard = useCallback((...args: Parameters<BoardZoom['zoom']>) => boardZoomRef.current?.zoom(...args), []);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 保存成功までは、編集や保存のきっかけが変わっても失敗の計測を重ねない。
  const saveFailureTrackedRef = useRef(false);
  const session = useEditorSession({
    onCellsRecorded: (indices) => { recordedCellsRef.current = indices; },
    initialize: options.initialize,
    autosaveDelayMs: options.autosaveDelayMs,
    onInitialized: (initialized) => {
      // 遅れを知らせた後に読み込めたときは、案内を消して編集画面を出す。
      setInitializationError(undefined);
      analytics.track('editor_ready', { document_count_bucket: countBucket(initialized.documents.length) });
    },
    onInitializationError: (reason, error) => {
      analytics.track('operation_failed', { operation_name: 'editor_init', failure_reason: failureReason(error) });
      setInitializationError(reason);
    },
    onSaveError: (error, trigger) => {
      if (!saveFailureTrackedRef.current) {
        saveFailureTrackedRef.current = true;
        analytics.track('save_failed', { save_trigger: trigger, failure_reason: failureReason(error) });
      }
      const failure = saveErrorMessage(trigger);
      if (failure) notify(failure);
    },
    onSaveSuccess: () => { saveFailureTrackedRef.current = false; options.onSaveSuccess?.(); },
    knitProgressStorage: options.knitAccess ? KNIT_PROGRESS_STORAGE : undefined,
    onSaveConflict: (saved) => notify(`別のタブで変更されたため、この編集を「${saved.name}」として保存しました。`),
  });
  const {
    board, activeDocument, changed: markChanged, commitEdit, saveNow, switchDocument: switchSessionDocument,
    refreshDocuments, refreshBlocks, applyActiveDocumentName,
  } = session;
  const { undo: sessionUndo, redo: sessionRedo } = session;
  const activeDocumentId = activeDocument?.id;
  useChartProgressEffects({
    board,
    backgroundColor: session.backgroundColor,
    activeDocumentId,
    metric,
    trackerRef,
  });

  const saveFailedRef = useRef(session.saveFailed);
  saveFailedRef.current = session.saveFailed;
  const reportFailure = createReportFailure({ analytics, notify, saveFailedRef });
  const { knitProgress } = session;
  const loadKnitProgress = useCallback(() => knitProgress?.load() ?? Promise.resolve(true), [knitProgress]);
  const hasOpenPrompt = useCallback(() => openPromptsRef.current > 0, []);
  const knit = useKnitMode({ activeDocumentId, loadProgress: loadKnitProgress, saveNow, notify, hasOpenPrompt });
  const backupReminder = useBackupReminder(activeDocument, session.saveFailed && session.dirty, knit.active);
  const { countEdit } = backupReminder;
  const { strokeChanged, commitStroke, changed, undo, redo } = useEditCommands({
    analytics, metric, markChanged, commitEdit, board, recordedCellsRef, countEdit, sessionUndo, sessionRedo, announce,
    setSelection: tools.setSelection, locked: knit.active,
  });
  const { startSelecting, copySelection, choosePasteBlock, handlePasteComplete, eraseSelection } = useSelectionCommands({
    analytics, board, selection: tools.selection, copiedBlock: tools.copiedBlock, changed, notify, announce,
    startPaste: tools.startPaste, setSelection: tools.setSelection, setMode: tools.setMode, setPanel, locked: knit.active,
  });
  const knitRow = useKnitRow({
    store: knitProgress, total: board?.rows ?? 0, access: options.knitAccess ?? 'trial', active: knit.active, notify,
  });
  const { next: nextKnitRow, previous: previousKnitRow, goTo: goToKnitRow } = knitRow;
  const knitFullScreen = useKnitFullScreen(knit.active);
  useKnitRowShortcuts({ active: knit.active, next: nextKnitRow, previous: previousKnitRow });
  const knitRowRef = useRef(knitRow);
  knitRowRef.current = knitRow;
  /** 段番号を入力して、その段へ移る。入力の間に段数が変わっても、決定した時点の段数で確かめる。 */
  const chooseKnitRow = useCallback(async () => {
    const { row, total } = knitRowRef.current;
    const text = await askText(`何段目に移動しますか？（1〜${total}段）`, String(row), { inputMode: 'numeric' });
    if (text === null) return;
    const parsed = parseKnitRowInput(text, knitRowRef.current.total);
    if (parsed.ok) goToKnitRow(parsed.row);
    else notify(parsed.message);
  }, [askText, goToKnitRow, notify]);
  const { enter: enterKnit, exit: exitKnitMode } = knit;
  const { setSelection, setMode, setColorPickerOpen, setStitchPickerOpen } = tools;
  /**
   * 編み進めモードに入る。なぞり描きの途中の書き換えを履歴に確定し、盤面の保存を終えてから切り替える。
   * 入るときは、開いているパネル・選択範囲・貼り付け待ちを解除する。描画モードはそのまま残し、戻ると続きから描ける。
   */
  const enterKnitMode = useCallback(() => {
    commitStroke();
    return enterKnit(() => {
      setSelection(undefined);
      setMode((current) => (current === 'paste' ? 'draw' : current));
      setColorPickerOpen(false);
      setStitchPickerOpen(false);
      setPanel(undefined);
    });
  }, [commitStroke, enterKnit, setSelection, setMode, setColorPickerOpen, setStitchPickerOpen, setPanel]);
  const { switchDocument, createNewDocument, renameChart, duplicateChart, deleteCharts, deleteChart, saveSelectionAsBlock, removeBlock } = useDocumentCommands({
    analytics, metric, notify, askText, askConfirm, board, selection: tools.selection,
    activeDocument, documents: session.documents,
    setSelection: tools.setSelection, setMode: tools.setMode, setPanel,
    switchSessionDocument, saveNow, updateDocument: session.updateDocument, removeDocument: session.removeDocument,
    updateBlock: session.updateBlock, removeSessionBlock: session.removeBlock, activeSnapshot: session.activeSnapshot,
    applyActiveDocumentName,
  });
  const { runPngExport, runPdfExport } = useExportCommands({
    board, activeDocument, backgroundColor: session.backgroundColor, metric, analytics, platform, notify, setBusy,
    reportFailure,
  });
  const { backup, restore } = useBackupCommands({
    activeDocument, platform, analytics, metric, notify, setBusy, backupReminder,
    backupSnapshot: session.backupSnapshot, backupGeneration: session.backupGeneration,
    markBackupExported: session.markBackupExported, saveNow, refreshDocuments, refreshBlocks,
    switchDocument, reportFailure,
  });

  return {
    session: {
      ...session,
      setBackgroundColor: (color: string) => {
        const before = session.backupGeneration();
        session.setBackgroundColor(color);
        if (board && before !== session.backupGeneration()) metric((tracker) => tracker.forwardEdit(board));
      },
    },
    tools: {
      selectedStitch: tools.selectedStitch, currentStitch: tools.currentStitch, selectStitch: tools.selectStitch,
      stitchPickerOpen: tools.stitchPickerOpen, setStitchPickerOpen: tools.setStitchPickerOpen,
      selectedColor: tools.selectedColor, setSelectedColor: tools.setSelectedColor, selectColor: tools.selectColor,
      colorPickerOpen: tools.colorPickerOpen, setColorPickerOpen: tools.setColorPickerOpen,
      mode: tools.mode, modeLabel: CANVAS_MODE_LABELS[tools.mode], chooseMode: tools.chooseMode,
    },
    panels: { panel, panelRef, togglePanel, closePanel },
    edits: { changed, strokeChanged, commitStroke, undo, redo },
    range: {
      selection: tools.selection, setSelection: tools.setSelection, clearSelection: tools.clearSelection, startSelecting,
      copySelection, eraseSelection, copiedBlock: tools.copiedBlock, pasteBlock: tools.pasteBlock,
      startPaste: tools.startPaste, choosePasteBlock, handlePasteComplete,
    },
    charts: { createNewDocument, switchDocument, renameChart, duplicateChart, deleteChart, deleteCharts },
    blocks: { saveSelectionAsBlock, removeBlock },
    exports: { runPngExport, runPdfExport },
    backups: { backup, restore, backupReminder, fileInputRef },
    notices: { message, notificationAction, spokenOnly, notify, busy, initializationError },
    canvas: { boardZoomRef, zoomBoard, pointerZoomGesture: options.pointerZoomGesture },
    dialogs: { askText, askConfirm },
    knitting: {
      active: knit.active, enter: enterKnitMode, exit: exitKnitMode,
      row: knitRow.row, totalRows: knitRow.total, nextRow: nextKnitRow, previousRow: previousKnitRow, chooseRow: chooseKnitRow,
      lockedRow: knitRow.lockedRow, dismissLockedRow: knitRow.dismissLockedRow,
      saveRow: knitRow.save, fullScreen: knitFullScreen,
    },
  };
}

export type EditorController = ReturnType<typeof useEditorController>;
