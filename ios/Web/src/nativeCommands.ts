import { BOARD_ZOOM_FACTOR } from '@knitting-editor/editor-core/canvas/BoardCanvas';
import { defaultPngCellSize } from '@knitting-editor/editor-core/export/pngLayout';
import type { PdfLayoutOptions } from '@knitting-editor/editor-core/export/pdfLayout';
import { hasOpenModal, isEditableTarget } from '@knitting-editor/editor-core/ui/hooks';
import type { EditorController } from '@knitting-editor/editor-core/ui/useEditorController';
import type { NativeCommand } from './nativeBridge';

export type NativeCommandHandlers = Record<NativeCommand, () => void>;

/**
 * メニューから書き出すPDFの設定。出力パネルを初めて開いたときの既定値と同じにする。
 * 分割や用紙の向きを変えたいときは、パネルから書き出す。
 */
export const MENU_PDF_OPTIONS: PdfLayoutOptions = { layout: 'single', orientation: 'portrait', cellMillimeters: 5 };

type CommandEditor = Pick<EditorController,
  'session' | 'charts' | 'backups' | 'exports' | 'edits' | 'range' | 'tools' | 'canvas' | 'knitting'>;

/** ネイティブのメニュー項目を、画面のボタンと同じ編集画面の操作へ対応づける。 */
export function nativeCommandHandlers(editor: CommandEditor, actions: {
  /** 復元のファイル選択。アプリではネイティブのDocument Pickerを開く。 */
  requestRestore: () => void;
  openGuide: () => void;
}): NativeCommandHandlers {
  return {
    newDocument: () => { void editor.charts.createNewDocument(); },
    restoreBackup: actions.requestRestore,
    exportBackup: () => { void editor.backups.backup(false); },
    exportAllBackup: () => { void editor.backups.backup(true); },
    // PNGの画素数も、パネルを初めて開いたときの既定値を使う。
    exportPng: () => {
      const { board } = editor.session;
      if (board) void editor.exports.runPngExport(defaultPngCellSize(board));
    },
    exportPdf: () => { void editor.exports.runPdfExport(MENU_PDF_OPTIONS); },
    zoomIn: () => editor.canvas.zoomBoard(BOARD_ZOOM_FACTOR),
    zoomOut: () => editor.canvas.zoomBoard(1 / BOARD_ZOOM_FACTOR),
    undo: editor.edits.undo,
    redo: editor.edits.redo,
    // 画面の「消去」ボタンと同じ処理。1回の消去で1件だけ履歴に積む。
    eraseSelection: editor.range.eraseSelection,
    openGuide: actions.openGuide,
    // Apple Pencilのダブルタップ（#269）。「消す」なら「描く」へ、それ以外（描く・範囲・貼付）なら「消す」へ。
    // 画面の「描く」「消す」ボタンと同じく、選択範囲と貼付を解除する。
    toggleEraser: () => { editor.tools.chooseMode(editor.tools.mode === 'erase' ? 'draw' : 'erase'); },
    // 編み進めモードのハードウェアキーボード（↑・↓・Esc）。モードを抜けた直後に届いたキーでは段を動かさない。
    knitNextRow: () => { if (editor.knitting.active) editor.knitting.nextRow(); },
    knitPreviousRow: () => { if (editor.knitting.active) editor.knitting.previousRow(); },
    exitKnitFullScreen: () => editor.knitting.fullScreen.exit(),
  };
}

export type NativeCommandOutcome = 'performed' | 'textEditing' | 'blocked' | 'knitting';

/**
 * 編み進めモードの間は受け付けない操作。盤面・履歴を書き換える操作と、編み図を作る・差し替える操作。
 * 書き出し・拡大縮小・使い方は盤面を変えないので、モード中も行える。
 */
export const KNIT_MODE_LOCKED_COMMANDS: ReadonlySet<NativeCommand> = new Set<NativeCommand>([
  'newDocument', 'restoreBackup', 'undo', 'redo', 'eraseSelection', 'toggleEraser',
]);

/** 編み進めモードで止めた操作のうち、黙って何も起きないと迷うものに出す案内。 */
export const KNIT_MODE_LOCKED_MESSAGE = '編み進めモードでは使えません。「編集に戻る」を押してから操作してください。';

/**
 * ネイティブから届いた操作を実行する。
 *
 * - 元に戻す・やり直すはWeb版のキー操作（`useHistoryShortcuts`）と同じ扱いにする。入力欄
 *   （`isEditableTarget`）にフォーカスがある間は盤面ではなく入力中の文字に効かせ、
 *   それ以外ではダイアログ・記号の一覧を開いている間は盤面の履歴を動かさない。
 *   出力や復元などの処理中でも、Web版と同じく履歴だけは操作できる。
 * - 範囲の消去も、入力欄にフォーカスがある間は盤面ではなく入力中の文字へDeleteを送る。
 *   メニューの有効状態が入力欄のフォーカスより遅れて届いても、盤面を書き換えない。
 * - ほかの操作は、出力や復元などの処理中と、ダイアログ・記号の一覧を開いている間は始めない。
 *   範囲の消去は画面の「消去」ボタンと同じく処理中でも実行し、モーダル表示中だけ始めない。
 * - 編み進めモードの間は、`KNIT_MODE_LOCKED_COMMANDS`の操作を行わず`knitting`を返す。
 */
export function runNativeCommand(command: NativeCommand, handlers: NativeCommandHandlers, state: { busy: boolean; knitting?: boolean }, doc: Document = document): NativeCommandOutcome {
  const history = command === 'undo' || command === 'redo';
  const textEditing = isEditableTarget(doc.activeElement);
  if (history && textEditing) {
    // 標準の「取り消す」をメニューで置き換えたため、入力欄の取り消しもここから行う。
    if (typeof doc.execCommand === 'function') doc.execCommand(command);
    return 'textEditing';
  }
  if (command === 'eraseSelection' && textEditing) {
    // メニューが無効になる前にキーを受け取った場合の保険。入力欄の文字だけを1文字消し、盤面は触らない。
    if (typeof doc.execCommand === 'function') doc.execCommand('delete');
    return 'textEditing';
  }
  // 編み進めモードでは盤面を書き換えない。入力欄の文字の取り消しは上で済ませている。
  if (state.knitting && KNIT_MODE_LOCKED_COMMANDS.has(command)) return 'knitting';
  if (command === 'eraseSelection') {
    // 画面の「消去」ボタンと同じく、出力・復元の処理中でも消せる。モーダル表示中だけ止める。
    if (hasOpenModal(doc)) return 'blocked';
    handlers.eraseSelection();
    return 'performed';
  }
  if (history ? hasOpenModal(doc) : nativeInteractionBlocked(state, doc)) return 'blocked';
  handlers[command]();
  return 'performed';
}

/**
 * メニューの「元に戻す」「やり直す」を選べるか。
 *
 * 入力欄にフォーカスがある間は、盤面の履歴にかかわらず選べるようにする。選べない項目のキーは
 * メニューを素通りしてページへ届くが、ページのキー操作は入力欄では何もしないため、
 * ⌘Zでの文字の取り消しが効かなくなる。選べる状態にして、常に`runNativeCommand`を通す。
 */
export function nativeHistoryState(history: { canUndo: boolean; canRedo: boolean }, textEditing: boolean) {
  return { canUndo: history.canUndo || textEditing, canRedo: history.canRedo || textEditing };
}

/**
 * メニューの「選んだ範囲を消去」を選べるか。Web版のキー操作（`useEraseShortcuts`）が効く条件に
 * 合わせ、範囲があり、入力欄の編集中でもモーダル表示中でもないときだけ有効にする（#428）。
 * 画面の「消去」ボタンと同じく、出力・復元の処理中でも有効にする。
 * フォーカスとモーダルは、状態の反映が遅れても実際のDOMで判定する。
 */
export function nativeEraseSelectionState(hasSelection: boolean, doc: Document = document): boolean {
  return hasSelection && !isEditableTarget(doc.activeElement) && !hasOpenModal(doc);
}

/**
 * 入力欄にフォーカスがあるかを見張り、変わったときに知らせる。
 * `focusout`の時点では移動先がまだ決まっていないことがあるため、次のタスクで読み直す。
 * 返した関数で見張りをやめると、読み直しの予約も取り消し、以後は知らせない。
 */
export function watchTextEditing(listener: (editing: boolean) => void, doc: Document = document): () => void {
  let editing = isEditableTarget(doc.activeElement);
  let timer: number | undefined;
  const check = () => {
    const next = isEditableTarget(doc.activeElement);
    if (next === editing) return;
    editing = next;
    listener(next);
  };
  // 予約のIDは、予約したタイマー自身が実行されたときだけ捨てる。`focusin`の読み直しで
  // 捨てると、まだ実行されていないタイマーを見張りの終了時に取り消せなくなる。
  const runScheduledCheck = () => {
    timer = undefined;
    check();
  };
  const scheduleCheck = () => {
    if (timer === undefined) timer = window.setTimeout(runScheduledCheck, 0);
  };
  doc.addEventListener('focusin', check);
  doc.addEventListener('focusout', scheduleCheck);
  listener(editing);
  return () => {
    doc.removeEventListener('focusin', check);
    doc.removeEventListener('focusout', scheduleCheck);
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
  };
}

/** メニューと間接ピンチで共通の、編集画面の操作を始めない条件。 */
export function nativeInteractionBlocked(state: { busy: boolean }, doc: Document = document): boolean {
  return state.busy || hasOpenModal(doc);
}
