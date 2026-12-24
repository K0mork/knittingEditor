import type { KnitFullScreenOrientation } from '@knitting-editor/editor-core/ui/useKnitFullScreen';
import { observeFoldOverlays } from './nativeFoldLayout';
import type { SaveFileOutcome } from '@knitting-editor/editor-core/platform';
import { bytesToBase64 } from '@knitting-editor/editor-core/util/base64';

export interface NativeBackupDetail {
  filename: string;
  dataBase64: string;
}

interface NativeBridgeMessage {
  version: 1;
  type: 'exportFile' | 'openBackup' | 'webReady' | 'commandState' | 'knitMode' | 'knitFullScreen'
    | 'knitOrientation' | 'storeStatus' | 'storePurchasePro' | 'storeRestore';
  /** `exportFile`の要求ID。ネイティブ側は書き出しを終えたら`knittingEditorNativeExportFinished`で返す。 */
  id?: string;
  filename?: string;
  mimeType?: string;
  dataBase64?: string;
  canUndo?: boolean;
  canRedo?: boolean;
  /** 範囲を選んでいて、入力欄の編集中でもモーダル表示中でもないときだけ真（#428）。 */
  canEraseSelection?: boolean;
  /** `knitMode`では編み進めモードに、`knitFullScreen`では全画面に入っているか。 */
  active?: boolean;
  /** `knitOrientation`で固定する画面の向き。省くと端末の向きに従う。 */
  orientation?: KnitFullScreenOrientation;
}

/**
 * メニューバーとキーボードショートカット、Apple Pencilのダブルタップ（`toggleEraser`）からネイティブ側が送る操作。
 * `App/EditorCommands.swift`と対応する。
 */
export const NATIVE_COMMANDS = [
  'newDocument', 'restoreBackup', 'exportBackup', 'exportAllBackup', 'exportPng', 'exportPdf', 'undo', 'redo',
  'eraseSelection', 'openGuide', 'toggleEraser', 'zoomIn', 'zoomOut',
  'knitNextRow', 'knitPreviousRow', 'exitKnitFullScreen',
] as const;
export type NativeCommand = typeof NATIVE_COMMANDS[number];

export function isNativeCommand(value: unknown): value is NativeCommand {
  return typeof value === 'string' && (NATIVE_COMMANDS as readonly string[]).includes(value);
}

interface NativeMessageHandler {
  postMessage(message: NativeBridgeMessage): void;
}

declare global {
  interface Window {
    webkit?: {
      messageHandlers?: {
        knittingEditor?: NativeMessageHandler;
      };
    };
  }
}

function nativeHandler(): NativeMessageHandler | undefined {
  return window.webkit?.messageHandlers?.knittingEditor;
}

/** ネイティブ側へ送る。受け口が無い、または送れなかったときは`false`を返す。 */
function post(message: NativeBridgeMessage): boolean {
  const handler = nativeHandler();
  if (!handler) return false;
  try {
    handler.postMessage(message);
    return true;
  } catch {
    return false;
  }
}

export const NATIVE_EXPORT_FINISHED_EVENT = 'knittingEditorNativeExportFinished';

/** 結果を待っている書き出し。ページを読み直すと、待っていた処理ごと消える。 */
const pendingExports = new Map<string, (saved: boolean | undefined) => void>();
let exportSequence = 0;

function nextExportRequestId(): string {
  exportSequence += 1;
  // 読み直したページの番号と重ならないよう、時刻と乱数を添える。Swift側は英数字・`-`・`_`の64文字までを受け付ける。
  return `export-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${exportSequence}`;
}

function settleExport(id: string, saved: boolean | undefined) {
  const resolve = pendingExports.get(id);
  if (!resolve) return;
  pendingExports.delete(id);
  resolve(saved);
}

let listeningExportFinished = false;

function listenExportFinished() {
  if (listeningExportFinished) return;
  listeningExportFinished = true;
  window.addEventListener(NATIVE_EXPORT_FINISHED_EVENT, (event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (!detail || typeof detail !== 'object') return;
    const { id, saved, status, message, guideSection } = detail as {
      id?: unknown; saved?: unknown; status?: unknown; message?: unknown; guideSection?: unknown;
    };
    if (typeof id !== 'string' || !pendingExports.has(id)) return;
    // 失敗は取りやめと区別して通知するが、バックアップ日時の記録はどちらも行わない。
    settleExport(id, status === 'error' ? false : typeof saved === 'boolean' ? saved : undefined);
    if (status === 'error') {
      // 写真への追加を拒否されたときなど、ネイティブ側が失敗の理由に合う案内と、使い方の節を添えることがある（#208）。
      const notice = typeof message === 'string' && message ? message : '共有に失敗しました。もう一度共有を試してください。';
      window.dispatchEvent(new CustomEvent('knittingEditorNativeError', {
        detail: isGuideSection(guideSection) ? { message: notice, guideSection } : notice,
      }));
    }
  });
}

/** 編み図名やファイル内容は変えず、Swiftのファイル名検査に通る出力名を作る。 */
function safeExportFilename(filename: string): string {
  // 名前の末尾の点が拡張子の点とつながって置換されないよう、拡張子を先に分ける。
  const extension = filename.match(/\.(png|pdf|knit)$/i)?.[0] ?? '';
  // FoundationのcontrolCharactersはCcに加えてCf（不可視の書式制御文字）も含む。
  const stem = filename.slice(0, filename.length - extension.length)
    .replace(/[\/\\\p{Cc}\p{Cf}]/gu, '_').replace(/\.{2,}/g, '_').trim() || 'chart';
  // SwiftのString.countと同様に、結合文字や絵文字を途中で分割しない。
  const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(stem);
  let truncated = '';
  let count = 0;
  for (const { segment } of segments) {
    if (count >= 180 - extension.length) break;
    truncated += segment;
    count += 1;
  }
  // 名前（切り詰めた場合はその結果）の末尾の点と拡張子の点が、`..`にならないようにする。
  return truncated.replace(/\.+$/, '_') + extension;
}

/**
 * ネイティブの保存画面・共有シートへファイルを渡す。受け口が無い、または送れなかったときは`undefined`を返す。
 *
 * `saved`は、保存・共有を終えたら`true`、保存画面・共有シート・確認アラートを取りやめたら`false`になる（#122）。
 * 前の書き出しの結果を待っている間に次を送ると、ネイティブ側は前の書き出しを取りやめとして返す。
 */
export async function saveBlobWithNativeBridge(blob: Blob, filename: string): Promise<SaveFileOutcome | undefined> {
  // 受け口が無いときはBlobを読み出さずに返し、呼び出し側のダウンロードへ任せる。
  if (!nativeHandler()) return undefined;
  listenExportFinished();
  const id = nextExportRequestId();
  const saved = new Promise<boolean | undefined>((resolve) => pendingExports.set(id, resolve));
  try {
    const posted = post({
      version: 1,
      type: 'exportFile',
      id,
      filename: safeExportFilename(filename),
      mimeType: blob.type || 'application/octet-stream',
      dataBase64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())),
    });
    if (posted) return { saved };
  } catch {
    // 送れなかったときは下で待ちを片付け、ダウンロードへ任せる。
  }
  settleExport(id, undefined);
  return undefined;
}

export function requestNativeBackupOpen(): boolean {
  return post({ version: 1, type: 'openBackup' });
}

export function notifyNativeReady(): boolean {
  return post({ version: 1, type: 'webReady' });
}

/**
 * 編み進めモードに入った・抜けたことをネイティブ側へ伝える。ネイティブ側は、モード中でアプリが前面にある間だけ
 * 画面の自動消灯を止める。使い方ページへの移動やWebの読み直しでは、ネイティブ側が自分で止めるのをやめる。
 */
export function notifyNativeKnitMode(active: boolean): boolean {
  return post({ version: 1, type: 'knitMode', active });
}

/**
 * 編み進めモードの全画面に入った・終えたことをネイティブ側へ伝える。ネイティブ側は全画面の間だけ、
 * ステータスバーとホームインジケータを隠し、WebViewを画面の上端まで広げる。
 */
export function notifyNativeKnitFullScreen(active: boolean): boolean {
  return post({ version: 1, type: 'knitFullScreen', active });
}

/**
 * 編み進めモードで固定する画面の向きをネイティブ側へ伝える。省くと端末の向きに従う。
 * ネイティブ側は編み進めモードを抜けたとき、読み直したとき、ページを置き換えたときにも固定を解く。
 */
export function notifyNativeKnitOrientation(orientation?: KnitFullScreenOrientation): boolean {
  return post({ version: 1, type: 'knitOrientation', ...(orientation ? { orientation } : {}) });
}

const NATIVE_STORE_STATES = ['loading', 'ready', 'purchasing', 'restoring', 'pending', 'failed'] as const;
const NATIVE_STORE_FAILURES = ['productUnavailable', 'purchaseFailed', 'unverified', 'restoreFailed'] as const;

/** Proの購入状態。`App/ProStore.swift`の`ProStoreStatus`と対応する。 */
export interface NativeStoreStatus {
  /** Proを使えるか。確認が終わるまでは`null`。`state`ではなくこの値だけで決める。`false`は、購入済みでも読めていないことがある。 */
  pro: boolean | null;
  /** App Storeが返した価格の表記。取得する前と、取得できなかったときは`null`。 */
  displayPrice: string | null;
  state: typeof NATIVE_STORE_STATES[number];
  /** `state`が`failed`のときの理由。 */
  failure?: typeof NATIVE_STORE_FAILURES[number];
}

/** Proの購入状態を送り直してもらう。未購入なら確かめ直し、価格をまだ取得していなければ取得も始まる。 */
export function requestNativeStoreStatus(): boolean {
  return post({ version: 1, type: 'storeStatus' });
}

/** Proの購入を始める。結果は`listenNativeStore`で届く。 */
export function requestNativeProPurchase(): boolean {
  return post({ version: 1, type: 'storePurchasePro' });
}

/** 購入を復元する。利用者が押したときだけ呼ぶ（App Storeへのサインインを求められることがある）。 */
export function requestNativeProRestore(): boolean {
  return post({ version: 1, type: 'storeRestore' });
}

/** Proの購入状態を受け取る。`webReady`の後に一度届き、以降は変わったときに届く。形の合わないものは無視する。 */
export function listenNativeStore(listener: (status: NativeStoreStatus) => void): () => void {
  const handler = (event: Event) => {
    const detail: unknown = (event as CustomEvent<unknown>).detail;
    if (!detail || typeof detail !== 'object') return;
    const { pro, displayPrice, state, failure } = detail as Record<string, unknown>;
    if (pro !== null && typeof pro !== 'boolean') return;
    if (displayPrice !== null && (typeof displayPrice !== 'string' || !displayPrice)) return;
    const knownState = NATIVE_STORE_STATES.find((known) => known === state);
    const knownFailure = NATIVE_STORE_FAILURES.find((known) => known === failure);
    if (!knownState || (knownState === 'failed') !== (knownFailure !== undefined)) return;
    listener({ pro, displayPrice, state: knownState, ...(knownFailure ? { failure: knownFailure } : {}) });
  };
  window.addEventListener('knittingEditorNativeStoreChanged', handler);
  return () => window.removeEventListener('knittingEditorNativeStoreChanged', handler);
}

/** 元に戻す・やり直す・選んだ範囲の消去をメニューで選べるかどうかをネイティブ側へ伝える。 */
export function notifyNativeCommandState(
  state: { canUndo: boolean; canRedo: boolean; canEraseSelection: boolean },
): boolean {
  return post({
    version: 1,
    type: 'commandState',
    canUndo: state.canUndo,
    canRedo: state.canRedo,
    canEraseSelection: state.canEraseSelection,
  });
}

export function listenNativeBackupSelected(listener: (detail: NativeBackupDetail) => void): () => void {
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (!detail || typeof detail !== 'object') return;
    const candidate = detail as Partial<NativeBackupDetail>;
    if (typeof candidate.filename !== 'string' || typeof candidate.dataBase64 !== 'string') return;
    listener({ filename: candidate.filename, dataBase64: candidate.dataBase64 });
  };
  window.addEventListener('knittingEditorNativeBackupSelected', handler);
  return () => window.removeEventListener('knittingEditorNativeBackupSelected', handler);
}

/** 使い方ページの節のID（`/guide/#…`）。ページ内の移動にしか使えない形だけを受け付ける。 */
function isGuideSection(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value);
}

/**
 * ネイティブ側のエラーの案内を受け取る。`guideSection`があれば、使い方ページのその節に詳しいやり方がある。
 * 案内は文字列、または`{ message, guideSection }`で届く。
 */
export function listenNativeError(listener: (message: string, guideSection?: string) => void): () => void {
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (typeof detail === 'string' && detail) {
      listener(detail);
      return;
    }
    if (!detail || typeof detail !== 'object') return;
    const { message, guideSection } = detail as { message?: unknown; guideSection?: unknown };
    if (typeof message !== 'string' || !message) return;
    if (isGuideSection(guideSection)) listener(message, guideSection);
    else listener(message);
  };
  window.addEventListener('knittingEditorNativeError', handler);
  return () => window.removeEventListener('knittingEditorNativeError', handler);
}

export function listenNativeCommand(listener: (command: NativeCommand) => void): () => void {
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (isNativeCommand(detail)) listener(detail);
  };
  window.addEventListener('knittingEditorNativeCommand', handler);
  return () => window.removeEventListener('knittingEditorNativeCommand', handler);
}

/** 間接ピンチの倍率と画面内座標。SwiftとWebの両側で数値を検証する。 */
export function listenNativeZoom(listener: (zoom: { factor: number; x: number; y: number }) => void): () => void {
  const handler = (event: Event) => {
    const detail: unknown = (event as CustomEvent<unknown>).detail;
    if (!detail || typeof detail !== 'object') return;
    const { factor, x, y } = detail as Record<string, unknown>;
    if (typeof factor !== 'number' || !Number.isFinite(factor) || factor <= 0 ||
        typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y)) return;
    listener({ factor, x, y });
  };
  window.addEventListener('knittingEditorNativeZoom', handler);
  return () => window.removeEventListener('knittingEditorNativeZoom', handler);
}


export interface NativeFoldDetail {
  axis: 'vertical' | 'horizontal';
  start: number;
  end: number;
}

/** WebView座標の操作禁止帯（余白込み）。nullは展開・旧OSを表す。 */
export function listenNativeFold(): () => void {
  const root = document.documentElement;
  let layout: ReturnType<typeof observeFoldOverlays> | undefined;
  let fold: NativeFoldDetail | undefined;
  const handler = (event: Event) => {
    const detail: unknown = (event as CustomEvent<unknown>).detail;
    if (detail === null) {
      layout?.stop();
      layout = undefined;
      fold = undefined;
      root.removeAttribute('data-fold');
      root.style.removeProperty('--fold-start');
      root.style.removeProperty('--fold-end');
      return;
    }
    if (!detail || typeof detail !== 'object') return;
    const { axis, start, end } = detail as Partial<NativeFoldDetail>;
    if ((axis !== 'vertical' && axis !== 'horizontal') ||
        typeof start !== 'number' || !Number.isFinite(start) ||
        typeof end !== 'number' || !Number.isFinite(end) || end <= start) return;
    if (fold?.axis === axis && fold.start === start && fold.end === end) return;
    fold = { axis, start, end };
    root.dataset.fold = axis;
    root.style.setProperty('--fold-start', `${start}px`);
    root.style.setProperty('--fold-end', `${end}px`);
    if (layout) layout.update();
    else layout = observeFoldOverlays();
  };
  window.addEventListener('knittingEditorNativeFoldChanged', handler);
  return () => {
    window.removeEventListener('knittingEditorNativeFoldChanged', handler);
    layout?.stop();
  };
}
