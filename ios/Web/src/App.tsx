import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { initializeStorage, listBlocks } from '@knitting-editor/editor-core/storage/database';
import { base64ToBytes } from '@knitting-editor/editor-core/util/base64';
import { EditorView, type EditorKnitting } from '@knitting-editor/editor-core/ui/EditorView';
import { useEditorController } from '@knitting-editor/editor-core/ui/useEditorController';
import { createGuideNavigation } from '@knitting-editor/editor-core/ui/guideNavigation';
import { useAppDialog } from './AppDialog';
import { notifyWhenDelayed } from './async';
import { useNotifyWhenEditorShown } from './editorReady';
import {
  listenNativeBackupSelected, listenNativeCommand, listenNativeZoom, listenNativeError, notifyNativeCommandState, notifyNativeKnitFullScreen, notifyNativeKnitMode, notifyNativeKnitOrientation,
  notifyNativeReady, requestNativeBackupOpen,
} from './nativeBridge';
import {
  KNIT_MODE_LOCKED_MESSAGE, nativeCommandHandlers, nativeEraseSelectionState, nativeInteractionBlocked, nativeHistoryState,
  runNativeCommand, watchTextEditing,
} from './nativeCommands';
import { nativeAutosaveDelayMs } from './nativeEditorConfiguration';
import { iosPlatform } from './platform';
import { ProDialogs } from './ProDialogs';
import { useProStore, type ProRestoreResult } from './proStore';
import { useCanFixOrientation } from './screenOrientation';

declare global {
  interface Window {
    knittingEditorFlushPendingSave?: () => Promise<boolean>;
  }
}

export const STORAGE_INITIALIZATION_TIMEOUT_MS = 10_000;

export { GUIDE_NAVIGATION_SAVE_TIMEOUT_MS } from '@knitting-editor/editor-core/ui/guideNavigation';

/** 案内を開いたきっかけ。「編む」から開いたときだけ、Proを確認した後に同じ編み図の編み進めモードへ入る。 */
type ProDialogOrigin =
  | { origin: 'entry'; documentId: string | undefined }
  | { origin: 'locked' | 'documents' };
type ProDialogState = ProDialogOrigin & (
  | { kind: 'start' | 'restore' }
  | { kind: 'purchase'; explicitPurchase?: boolean }
  | { kind: 'restoreResult'; result: ProRestoreResult }
);

function initialize(onDelayed: (message: string) => void) {
  return notifyWhenDelayed(
    (async () => {
      if (import.meta.env.VITE_BRIDGE_IO_DEBUG === '1') {
        const size = window.knittingEditorDebugConfiguration?.bridgeIOSize;
        if (typeof size === 'string') {
          await (await import('./debugBridgeIO')).seedBridgeMeasurement(size);
        }
        // アプリ更新シミュレーションの更新前アプリが、fixtureを端末内データとして書き込む。
        // 通常の読み出しと同じ形の文書になるよう、初期化より前に入れる。
        if (window.knittingEditorDebugConfiguration?.appUpdateFixture === true) {
          await (await import('./debugAppUpdateSeed')).seedAppUpdateFixture();
        }
      }
      const storage = await initializeStorage();
      return { ...storage, blocks: await listBlocks() };
    })(),
    import.meta.env.VITE_BRIDGE_IO_DEBUG === '1' && window.knittingEditorDebugConfiguration?.bridgeIOSize
      ? 180_000 : STORAGE_INITIALIZATION_TIMEOUT_MS,
    () => onDelayed('準備に時間がかかっています。再読み込みを試してください。'),
  );
}

export default function App() {
  const pro = useProStore();
  const {
    status: proStatus, requestStatus: requestProStatus, requestPurchase: requestProPurchase, requestRestore: requestProRestore,
  } = pro;
  const { askText, askConfirm, dialog } = useAppDialog();
  // 分析は渡さない。アプリ版は製品イベントを一切送らない。
  const editor = useEditorController({ initialize, pointerZoomGesture: 'pinch', platform: iosPlatform, askText, askConfirm, autosaveDelayMs: nativeAutosaveDelayMs(), knitAccess: pro.access });
  const { saveNow } = editor.session;
  const { saveRow } = editor.knitting;
  const { lockedRow, dismissLockedRow } = editor.knitting;
  const activeDocumentId = editor.session.activeDocument?.id;
  const [proDialog, setProDialog] = useState<ProDialogState>();
  const editorRef = useRef(editor);
  const activeDocumentIdRef = useRef(activeDocumentId);
  const proDialogRef = useRef(proDialog);
  const previousProRef = useRef<boolean | null>(proStatus.pro);
  const proStatusRef = useRef(proStatus);
  const { restoreResult } = pro;
  const paymentRequestedRef = useRef(false);
  // 復元の結果は、その復元を始めた案内にだけ見せる。
  const restoreOwnerRef = useRef<ProDialogState | undefined>(undefined);
  editorRef.current = editor;
  activeDocumentIdRef.current = activeDocumentId;
  proDialogRef.current = proDialog;
  proStatusRef.current = proStatus;
  const openStartDialog = useCallback(() => {
    setProDialog({ kind: 'start', origin: 'entry', documentId: activeDocumentIdRef.current });
  }, []);
  const openPurchaseFromDocuments = useCallback(() => setProDialog({ kind: 'purchase', origin: 'documents' }), []);
  // 開始前の案内からは復元か購入の案内へ、復元の結果からは購入の案内へ進む。
  const openPurchase = useCallback(() => {
    setProDialog((current) => {
      if (!current) return current;
      if (current.kind === 'restoreResult') return { ...current, kind: 'purchase', explicitPurchase: true };
      return { ...current, kind: 'purchase' };
    });
  }, []);
  const enterFromProDialog = useCallback((from: ProDialogState) => {
    if (from.origin === 'entry' && from.documentId !== undefined && from.documentId === activeDocumentIdRef.current) {
      void editorRef.current.knitting.enter();
    }
  }, []);
  const closeProDialog = useCallback(() => {
    const closing = proDialogRef.current;
    setProDialog(undefined);
    restoreOwnerRef.current = undefined;
    dismissLockedRow();
    if (closing?.kind === 'restoreResult' && closing.result === 'restored' && proStatusRef.current.pro === true) {
      enterFromProDialog(closing);
    }
  }, [dismissLockedRow, enterFromProDialog]);
  const startTrial = useCallback(() => {
    setProDialog(undefined);
    restoreOwnerRef.current = undefined;
    void editorRef.current.knitting.enter();
  }, []);
  const purchasePro = useCallback(() => {
    paymentRequestedRef.current = true;
    requestProPurchase();
  }, [requestProPurchase]);
  const restorePro = useCallback(() => {
    paymentRequestedRef.current = true;
    restoreOwnerRef.current = proDialogRef.current;
    requestProRestore();
  }, [requestProRestore]);
  const proDocumentsNote = useMemo(() => <p><button type="button" onClick={(event) => {
    // WebKitはクリックしたボタンへフォーカスを移さないので、案内を閉じたあと戻せるよう明示的に移す。
    event.currentTarget.focus();
    openPurchaseFromDocuments();
  }}>Pro（購入・復元）</button></p>, [openPurchaseFromDocuments]);
  // 編み進めモード（Pro）の入口を出し、出入りをネイティブ側へ伝えて、画面の自動消灯・ステータスバー・向きを切り替える。
  const canFixOrientation = useCanFixOrientation();
  const isPro = proStatus.pro === true;
  const entryNote = proStatus.pro === false ? '10段まで無料' : undefined;
  const trialNote = isPro ? undefined : '無料体験：10段まで';
  const knittingHost = useMemo<EditorKnitting>(() => ({
    onActiveChange: notifyNativeKnitMode, onFullScreenChange: notifyNativeKnitFullScreen, onOrientationChange: notifyNativeKnitOrientation,
    canFixOrientation,
    ...(entryNote !== undefined ? { entryNote } : {}),
    ...(!isPro ? { onEnter: openStartDialog } : {}),
    ...(trialNote !== undefined ? { trialNote } : {}),
  }), [canFixOrientation, entryNote, isPro, openStartDialog, trialNote]);

  // ネイティブ側からの通知は一度だけ購読し、最新の復元・通知処理をrefで参照する。
  const restoreRef = useRef(editor.backups.restore);
  const notifyRef = useRef(editor.notices.notify);
  restoreRef.current = editor.backups.restore;
  notifyRef.current = editor.notices.notify;

  useEffect(() => {
    if (lockedRow === undefined) return;
    setProDialog((current) => current?.origin === 'locked' ? current : { kind: 'purchase', origin: 'locked' });
  }, [lockedRow]);

  // 復元が終わったら、その結果だけを示す。案内を閉じた後に終わったときは出さない。
  useEffect(() => {
    if (restoreResult === undefined) return;
    const owner = restoreOwnerRef.current;
    restoreOwnerRef.current = undefined;
    if (owner === undefined) return;
    setProDialog((current) => current === owner && (current.kind === 'restore' || current.kind === 'purchase')
      ? { ...current, kind: 'restoreResult', result: restoreResult }
      : current);
  }, [restoreResult]);

  // 失効などでProを使えなくなったら、復元できた結果を残さず閉じる。
  useEffect(() => {
    if (proStatus.pro === true) return;
    const current = proDialogRef.current;
    if (current?.kind !== 'restoreResult' || current.result !== 'restored') return;
    setProDialog(undefined);
    restoreOwnerRef.current = undefined;
    dismissLockedRow();
  }, [dismissLockedRow, proStatus.pro]);

  // Proが確認できたら案内を閉じ、「編む」から開いた場合は同じ編み図のままならモードへ入る。
  // 復元で確認できたときは、結果の画面を閉じてから続ける。
  // 起動時の未確認から確認済みへの変化では、購入・復元を押していなければ知らせない。
  useEffect(() => {
    const previous = previousProRef.current;
    previousProRef.current = proStatus.pro;
    if (proStatus.pro !== true || previous === true) return;
    const openDialog = proDialogRef.current;
    if (restoreResult === 'restored' && (openDialog?.kind === 'restore' || openDialog?.kind === 'purchase')) {
      paymentRequestedRef.current = false;
      return;
    }
    if (openDialog) {
      setProDialog(undefined);
      restoreOwnerRef.current = undefined;
      enterFromProDialog(openDialog);
    }
    if (previous === false || paymentRequestedRef.current) {
      paymentRequestedRef.current = false;
      notifyRef.current('Proを使えるようになりました');
    }
  }, [enterFromProDialog, proStatus.pro, restoreResult]);

  // アプリがバックグラウンドへ移るときは待たずに書き込む。共通の保存経路を通すので、
  // 書き込み中に入った編集は未保存のまま残り、「保存済み」表示にはならない。
  // 段を送った直後に移っても残るよう、編んでいる段の書き込みも終わるまで待つ。
  const flushPendingSave = useCallback(async () => {
    const outcome = await saveNow('background');
    return (outcome === 'saved' || outcome === 'idle') && await saveRow();
  }, [saveNow, saveRow]);

  useEffect(() => {
    const handler = () => { void flushPendingSave(); };
    window.addEventListener('knittingEditorAppWillResignActive', handler);
    const nativeFlush = async () => flushPendingSave();
    window.knittingEditorFlushPendingSave = nativeFlush;
    return () => {
      window.removeEventListener('knittingEditorAppWillResignActive', handler);
      if (window.knittingEditorFlushPendingSave === nativeFlush) delete window.knittingEditorFlushPendingSave;
    };
  }, [flushPendingSave]);

  // 使い方ページへの遷移でReactは破棄される。WKWebViewはbeforeunloadの確認を
  // 表示しないため、保留中の自動保存を完了させてから移動する。
  const navigateToGuide = useMemo(() => createGuideNavigation({
    save: async () => {
      const outcome = await saveNow();
      // 段番号を保存できなくても、使い方は開く。保存の失敗は段を送ったときに知らせている。
      if (outcome === 'saved' || outcome === 'idle') await saveRow();
      return outcome;
    },
    notify: editor.notices.notify,
    navigate: (destination) => window.location.assign(destination),
  }), [saveNow, saveRow, editor.notices.notify]);
  const navigateToGuideRef = useRef(navigateToGuide);
  navigateToGuideRef.current = navigateToGuide;
  const openGuide = useCallback((event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    void navigateToGuide(event.currentTarget.href, '使い方');
  }, [navigateToGuide]);

  // メニューバーとキーボードショートカットの操作。購読は一度だけにし、最新の操作をrefで参照する。
  const commands = nativeCommandHandlers(editor, {
    requestRestore: () => { if (!requestNativeBackupOpen()) editor.backups.fileInputRef.current?.click(); },
    openGuide: () => navigateToGuide(new URL('/guide/', window.location.href).href, '使い方'),
  });
  const commandsRef = useRef(commands);
  commandsRef.current = commands;
  const zoomRef = useRef(editor.canvas.zoomBoard);
  zoomRef.current = editor.canvas.zoomBoard;
  const busyRef = useRef(editor.notices.busy);
  busyRef.current = editor.notices.busy;
  const knittingRef = useRef(editor.knitting.active);
  knittingRef.current = editor.knitting.active;

  useEffect(() => {
    const removeBackupListener = listenNativeBackupSelected(({ filename, dataBase64 }) => {
      try {
        void restoreRef.current(new File([base64ToBytes(dataBase64)], filename, { type: 'application/gzip' }));
      } catch {
        notifyRef.current('バックアップを読み込めませんでした');
      }
    });
    const removeErrorListener = listenNativeError((message, guideSection) => {
      if (guideSection === undefined) {
        notifyRef.current(message);
        return;
      }
      // 写真への追加を拒否されたときなど、使い方ページに詳しいやり方がある案内には、その節を開くボタンを添える（#208）。
      notifyRef.current(message, {
        label: 'やり方を見る',
        run: () => { void navigateToGuideRef.current(new URL(`/guide/#${guideSection}`, window.location.href).href, '使い方'); },
      });
    });
    const removeZoomListener = listenNativeZoom(({ factor, x, y }) => {
      if (!nativeInteractionBlocked({ busy: busyRef.current !== undefined })) zoomRef.current(factor, { x, y });
    });
    const removeCommandListener = listenNativeCommand((command) => {
      const outcome = runNativeCommand(command, commandsRef.current, { busy: busyRef.current !== undefined, knitting: knittingRef.current });
      // Apple Pencilのダブルタップは編むあいだに触れてしまうことがあるので、案内せずに無視する。
      if (outcome === 'knitting' && command !== 'toggleEraser') notifyRef.current(KNIT_MODE_LOCKED_MESSAGE);
    });
    return () => {
      removeBackupListener();
      removeErrorListener();
      removeCommandListener();
      removeZoomListener();
    };
  }, []);

  // 準備中の表示（ネイティブ）は、端末内データを読み込んで盤面を描いてから消す。読み込みに失敗したときは、
  // 理由を出してから消す。`.knit`の受け渡しとメニューの操作も、この`webReady`のあとに始まる。
  // 上の購読は最初の描画で済んでいるので、`webReady`より前に購読が終わっている。
  useNotifyWhenEditorShown(editor.session.board !== undefined || editor.notices.initializationError !== undefined, notifyNativeReady);

  // メニューの「元に戻す」「やり直す」を、画面のボタンと同じ条件で選べるようにする。
  // 入力欄で文字を打っている間は、文字の取り消しのために常に選べるようにする。
  const [textEditing, setTextEditing] = useState(false);
  useEffect(() => watchTextEditing(setTextEditing), []);
  // 編み進めモードの間は盤面の履歴を動かさないので、メニューでも選べなくする。
  const knitting = editor.knitting.active;
  const { canUndo, canRedo } = nativeHistoryState({
    canUndo: editor.session.canUndo && !knitting,
    canRedo: editor.session.canRedo && !knitting,
  }, textEditing);
  // 範囲の消去は、モーダルの開閉のようにReactの状態だけでは追えないDOMの変化でも
  // 有効・無効が変わる。描画のたびに、反映後のDOMを読んで変わったときだけ送る。
  const lastCommandStateRef = useRef('');
  useEffect(() => {
    const state = {
      canUndo,
      canRedo,
      canEraseSelection: nativeEraseSelectionState(editor.range.selection !== undefined),
    };
    const serialized = JSON.stringify(state);
    if (lastCommandStateRef.current === serialized) return;
    lastCommandStateRef.current = serialized;
    notifyNativeCommandState(state);
  });

  return <EditorView
    editor={editor}
    renderTitle={(documentStatus) => <div className="app-title"><h1>棒針編み図エディタ</h1><p className="app-document-name" aria-live="polite" aria-atomic="true">{documentStatus}</p></div>}
    onGuideClick={openGuide}
    requestRestore={requestNativeBackupOpen}
    backupNote="アプリを削除すると端末内のデータも消えます。定期的にバックアップを保存してください。"
    documentsNote={proDocumentsNote}
    knitting={knittingHost}
  >
    {dialog}
    {/* 開始前の案内から購入の案内へ移るときも、開き直したものとして中のボタンへフォーカスを移す。 */}
    {proDialog && <ProDialogs
      key={proDialog.kind}
      kind={proDialog.kind}
      status={proStatus}
      seenBefore={pro.seenBefore}
      purchaseChosen={proDialog.kind === 'purchase' && proDialog.explicitPurchase === true}
      restoreResult={proDialog.kind === 'restoreResult' ? proDialog.result : undefined}
      onClose={closeProDialog}
      onStartTrial={startTrial}
      onOpenPurchase={openPurchase}
      onRequestStatus={requestProStatus}
      onPurchase={purchasePro}
      onRestore={restorePro}
    />}
  </EditorView>;
}
