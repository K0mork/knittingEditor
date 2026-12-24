import { normalizeGuideLines, type GuideLine } from '../model/guideLines';
import { BackupLimitError, InvalidBackupError } from './backupErrors';
import { openDB, unwrap, type DBSchema, type IDBPDatabase } from 'idb';
import { Board, cellStitchId, packCell, type PatternBlock } from '../model/Board';
import type { KnitRows } from '../model/knitProgress';
import { STITCH_BY_ID } from '../stitches/catalog';
import { isRepresentableDateTime } from '../util/dateTime';
import { compareDocuments } from './documentOrder';
import { BACKUP_LIMITS } from './backupCodec';
import { runBackupTask } from './backupTask';
export { BACKUP_LIMITS, UNREADABLE_BACKUP_MESSAGE } from './backupCodec';

export interface ChartDocument {
  id: string;
  name: string;
  rows: number;
  cols: number;
  cells: ArrayBuffer;
  /**
   * 盤面の地の色（`#rrggbb`）。選んでいない編み図には無く、白として描く（`backgroundColorOf`）。
   * `.knit`にもそのまま入る。この項目を知らない古い版で読み込んでも、白い地で表示されるだけになる。
   */
  backgroundColor?: string;
  guideLines?: GuideLine[];
  createdAt: number;
  updatedAt: number;
}

interface SettingsRecord { key: string; value: string | boolean | number }

interface KnittingDB extends DBSchema {
  documents: { key: string; value: ChartDocument; indexes: { updatedAt: number } };
  blocks: { key: string; value: PatternBlock; indexes: { createdAt: number } };
  settings: { key: string; value: SettingsRecord };
}

export interface ImportBackupResult {
  count: number;
  documents: ChartDocument[];
}

const DB_NAME = 'knitting-editor-v2';
let databasePromise: Promise<IDBPDatabase<KnittingDB>> | undefined;

/**
 * 接続は1つを使い回す。ブラウザが接続を閉じた場合（`terminated`）、別の接続が版の変更や
 * 削除を待っている場合（`blocking`）、開けなかった場合は覚えた接続を捨て、次の操作で開き直す。
 * 書き込みの自動再送はしない。失敗した操作は呼び出し元へそのまま返す。
 */
function database(): Promise<IDBPDatabase<KnittingDB>> {
  databasePromise ??= openDatabase();
  return databasePromise;
}

function openDatabase(): Promise<IDBPDatabase<KnittingDB>> {
  // 古い接続の通知が、開き直した新しい接続を捨てないよう、同じ試行かを確かめてから忘れる。
  const forget = () => { if (databasePromise === opening) databasePromise = undefined; };
  const opening: Promise<IDBPDatabase<KnittingDB>> = openDB<KnittingDB>(DB_NAME, 1, {
    upgrade(db) {
      const documents = db.createObjectStore('documents', { keyPath: 'id' });
      documents.createIndex('updatedAt', 'updatedAt');
      const blocks = db.createObjectStore('blocks', { keyPath: 'id' });
      blocks.createIndex('createdAt', 'createdAt');
      db.createObjectStore('settings', { keyPath: 'key' });
    },
    blocking(_currentVersion, _blockedVersion, event) {
      forget();
      // 閉じないと相手の版の変更や削除が止まったままになる。実行中のトランザクションは閉じる前に完了する。
      (event.target as IDBDatabase).close();
    },
    terminated: forget,
  });
  opening.catch(forget);
  return opening;
}

export function boardFromDocument(document: ChartDocument): Board {
  const cells = new Uint32Array(document.cells.slice(0));
  for (let index = 0; index < cells.length; index++) {
    const value = cells[index];
    if (value !== 0 && cellStitchId(value) === 0 && STITCH_BY_ID.has(value)) {
      cells[index] = packCell(value, 0);
    }
  }
  return new Board(document.rows, document.cols, cells, document.guideLines);
}

export async function listDocuments(): Promise<ChartDocument[]> {
  const values = await (await database()).getAll('documents');
  return values.sort(compareDocuments);
}

/** 新しく作る編み図の大きさ。既存の編み図は保存済みの段数・目数のまま開く。 */
export const DEFAULT_CHART_ROWS = 150;
export const DEFAULT_CHART_COLS = 60;

export async function createDocument(name = '新しい編み図', rows = DEFAULT_CHART_ROWS, cols = DEFAULT_CHART_COLS): Promise<ChartDocument> {
  const document = documentFromBoard(name, new Board(rows, cols));
  const db = await database();
  const transaction = db.transaction(['documents', 'settings'], 'readwrite');
  await finishTransaction(transaction, async () => {
    await transaction.objectStore('documents').put(document);
    await transaction.objectStore('settings').put({ key: 'activeDocumentId', value: document.id });
  });
  return document;
}

/**
 * 設定`markerKey`がまだ無ければ、盤面を新しい編み図として追加して開く編み図にし、`markerKey`をtrueにする。
 * 設定の確認と3件の書き込みを1つのトランザクションで行う。途中で失敗すれば何も残らず、
 * 同時に呼ばれても（別のタブからでも）追加は1件だけになる。追加しなかったときは`undefined`を返す。
 */
export async function createDocumentOnce(markerKey: string, name: string, board: Board): Promise<ChartDocument | undefined> {
  const document = documentFromBoard(name, board);
  const db = await database();
  const transaction = db.transaction(['documents', 'settings'], 'readwrite');
  let created = false;
  await finishTransaction(transaction, async () => {
    const settings = transaction.objectStore('settings');
    if ((await settings.get(markerKey))?.value) return;
    await transaction.objectStore('documents').put(document);
    await settings.put({ key: 'activeDocumentId', value: document.id });
    await settings.put({ key: markerKey, value: true });
    created = true;
  });
  return created ? document : undefined;
}

function documentFromBoard(name: string, board: Board): ChartDocument {
  const now = Date.now();
  return {
    id: crypto.randomUUID(), name, rows: board.rows, cols: board.cols,
    cells: board.cells.slice().buffer as ArrayBuffer, createdAt: now, updatedAt: now,
    ...(board.lines.length ? { guideLines: board.lines.map((line) => ({ ...line })) } : {}),
  };
}

/**
 * 保存・改名後の更新日時。既存の値より後になるよう1ミリ秒進めるが、日時として表せない値
 * （修正前に復元した`Number.MAX_VALUE`など）や、1ミリ秒進めるとDateの範囲を超える値では
 * 現在時刻にする。保存・改名のたびに古い記録が直る。
 */
function nextUpdatedAt(previous: number): number {
  const next = previous + 1;
  return isRepresentableDateTime(previous) && isRepresentableDateTime(next) ? Math.max(Date.now(), next) : Date.now();
}

export type SaveKnitRows = (storedRows: KnitRows | undefined, isNewDocument: boolean) => KnitRows | undefined;

export interface SaveKnitOptions {
  /** 保存済みの段番号を同じトランザクションで読む必要があるか。 */
  needsStoredRows: () => boolean;
  /** 保存する段番号を返す。読む必要が無いときと、読めなかったときは、`storedRows`は`undefined`。 */
  rows: SaveKnitRows;
}

/**
 * 盤面を保存する。`knitRows`を渡すと、編んでいる段の番号も同じトランザクションで保存する。
 * 段を追加・削除した盤面と段番号の片方だけが残ると、違う段から再開してしまうため。
 * `SaveKnitOptions`を渡すと、必要なら`settings`から保存済みの段番号を同じトランザクションで読む。
 * 段番号を読めなくても、編み図は保存する。段番号の記録は変えず、次に読めたときに段の増減へ追従させる。
 */
export async function saveDocument(
  document: Pick<ChartDocument, 'id' | 'name' | 'createdAt' | 'updatedAt'> & Partial<Pick<ChartDocument, 'backgroundColor'>>,
  board: Board,
  knitRows?: SaveKnitRows | SaveKnitOptions,
): Promise<ChartDocument> {
  const knit = typeof knitRows === 'function' ? { needsStoredRows: () => false, rows: knitRows } : knitRows;
  const db = await database();
  const transaction = db.transaction(['documents', 'settings'], 'readwrite');
  let saved!: ChartDocument;
  await finishTransaction(transaction, () => new Promise<void>((resolve, reject) => {
    const store = transaction.objectStore('documents');
    const settings = transaction.objectStore('settings');
    // 段番号を先に読んでおき、盤面を写すのと同じ時点で段番号を決める。結果は要求した順に届く。
    let storedRows: KnitRows | undefined;
    const readStoredRow = (access: keyof KnitRows, key: string) => {
      const read = unwrap(settings).get(key);
      read.onerror = (event) => {
        event.preventDefault();
        storedRows = undefined;
      };
      read.onsuccess = () => {
        const value = (read.result as SettingsRecord | undefined)?.value;
        if (storedRows && typeof value === 'number') storedRows[access] = value;
      };
    };
    if (knit?.needsStoredRows()) {
      storedRows = {};
      readStoredRow('pro', knitProgressKey(document.id));
      readStoredRow('trial', knitTrialProgressKey(document.id));
    }
    const request = unwrap(store).get(document.id);
    request.onerror = () => reject(request.error);
    // 読み出しのイベント内で書き込みを予約し、トランザクションが有効な間に判定と保存を行う。
    request.onsuccess = () => {
      try {
        const current = request.result as ChartDocument | undefined;
        const conflict = !current || current.updatedAt !== document.updatedAt;
        const now = nextUpdatedAt(current?.updatedAt ?? document.updatedAt);
        saved = {
          ...document, rows: board.rows, cols: board.cols,
          cells: board.cells.slice().buffer as ArrayBuffer, updatedAt: now,
          ...(conflict ? { id: crypto.randomUUID(), name: `${document.name}（別のタブの編集）`, createdAt: now } : {}),
        };
        delete saved.guideLines;
        if (board.lines.length) saved.guideLines = board.lines.map((line) => ({ ...line }));
        const rows = knitRowRecords(saved.id, knit?.rows(storedRows, conflict) ?? {});
        const writes = [store.put(saved), ...rows.map((record) => settings.put(record))];
        if (conflict) writes.push(settings.put({ key: 'activeDocumentId', value: saved.id }));
        void Promise.all(writes).then(() => resolve(), reject);
      } catch (error) { reject(error); }
    };
  }));
  return saved;
}

export async function renameDocument(id: string, name: string): Promise<ChartDocument> {
  const db = await database();
  const transaction = db.transaction('documents', 'readwrite');
  let renamed!: ChartDocument;
  await finishTransaction(transaction, async () => {
    const document = await transaction.store.get(id);
    if (!document) throw new Error('編み図が見つかりません');
    renamed = { ...document, name, updatedAt: nextUpdatedAt(document.updatedAt) };
    await transaction.store.put(renamed);
  });
  return renamed;
}

export async function duplicateDocument(id: string, snapshot?: ChartDocument): Promise<ChartDocument> {
  const source = snapshot ?? await (await database()).get('documents', id);
  if (!source) throw new Error('編み図が見つかりません');
  const now = Date.now();
  const { guideLines: rawLines, ...rest } = source;
  const lines = normalizeGuideLines(rawLines, source.rows, source.cols);
  const copy: ChartDocument = {
    ...rest, id: crypto.randomUUID(), name: `${source.name}のコピー`,
    ...(lines.length ? { guideLines: lines } : {}),
    cells: source.cells.slice(0), createdAt: now, updatedAt: now,
  };
  await (await database()).put('documents', copy);
  return copy;
}

/** doneの拒否を直ちに受け取り、書き込みが失敗した場合はその元の理由を返す。 */
async function finishTransaction(transaction: { done: Promise<void>; abort: () => void }, write: () => Promise<void>): Promise<void> {
  const completed = transaction.done.then(() => ({ ok: true as const }), (error: unknown) => ({ ok: false as const, error }));
  try {
    await write();
  } catch (error) {
    try { transaction.abort(); } catch { /* すでに中断済み。 */ }
    await completed;
    throw error;
  }
  const result = await completed;
  if (!result.ok) throw result.error;
}

export async function deleteDocument(id: string, nextActiveId?: string): Promise<void> {
  await deleteDocuments([id], nextActiveId);
}

/**
 * 編み図をまとめて削除する。1つのトランザクションで消すので、途中で失敗したら1件も消えない。
 */
export async function deleteDocuments(ids: readonly string[], nextActiveId?: string): Promise<void> {
  const db = await database();
  // 最後のバックアップ日時と編んでいた段も一緒に消し、消した編み図の記録を設定に残さない。
  const transaction = db.transaction(['documents', 'settings'], 'readwrite');
  await finishTransaction(transaction, async () => {
    for (const id of ids) {
      await transaction.objectStore('documents').delete(id);
      await transaction.objectStore('settings').delete(lastBackupKey(id));
      await transaction.objectStore('settings').delete(knitProgressKey(id));
      await transaction.objectStore('settings').delete(knitTrialProgressKey(id));
    }
    if (nextActiveId) await transaction.objectStore('settings').put({ key: 'activeDocumentId', value: nextActiveId });
  });
}

export async function listBlocks(): Promise<PatternBlock[]> {
  const values = await (await database()).getAll('blocks');
  return values.map((block) => {
    const { lines: rawLines, ...rest } = block;
    const lines = normalizeGuideLines(rawLines, block.rows, block.cols);
    return { ...rest, ...(lines.length ? { lines } : {}) };
  }).sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveBlock(block: PatternBlock): Promise<void> { await (await database()).put('blocks', block); }
export async function deleteBlock(id: string): Promise<void> { await (await database()).delete('blocks', id); }

export async function getSetting<T extends SettingsRecord['value']>(key: string): Promise<T | undefined> {
  return (await (await database()).get('settings', key))?.value as T | undefined;
}

export async function setSetting(key: string, value: SettingsRecord['value']): Promise<void> {
  await (await database()).put('settings', { key, value });
}

/**
 * 最後に`.knit`を書き出した日時の設定キー。編み図ごとに1件持つ。
 *
 * 編み図の記録（`ChartDocument`）には入れない。入れると`.knit`へ書き出され、復元した
 * 編み図が「書き出し済み」の日時を持ち込んでしまう。設定に置けば保存形式も`.knit`も
 * 変わらず、記録の無い既存の編み図は「まだバックアップしていない」として読める。
 */
export function lastBackupKey(documentId: string): string {
  return `lastBackupAt:${documentId}`;
}

/** 編み図を最後に`.knit`へ書き出した日時。まだ書き出していなければ`undefined`。 */
export async function getLastBackupAt(documentId: string): Promise<number | undefined> {
  const value = await getSetting(lastBackupKey(documentId));
  return isRepresentableDateTime(value) ? value : undefined;
}

/**
 * `.knit`へ書き出した編み図の日時を記録する。`documentIds`を省くと、今ある全編み図を記録する。
 * 全データの書き出しでも1回の書き込みで済むよう、1つのトランザクションにまとめる。
 *
 * 実際に保存した日時を返す。日時として表せない`at`は現在時刻に置き換えるので、
 * 呼び出し側はこの戻り値を最後のバックアップ日時として使う。
 */
export async function recordBackup(documentIds: string[] | undefined, at: number): Promise<number> {
  const db = await database();
  const transaction = db.transaction(['documents', 'settings'], 'readwrite');
  // 書き出しの記録にも日時として表せない値を保存しない。書き出した直後の記録なので現在時刻にする。
  const recordedAt = isRepresentableDateTime(at) ? at : Date.now();
  await finishTransaction(transaction, async () => {
    const ids = documentIds ?? await transaction.objectStore('documents').getAllKeys();
    for (const id of ids) await transaction.objectStore('settings').put({ key: lastBackupKey(id), value: recordedAt });
  });
  return recordedAt;
}

/**
 * 編み進めモードで編んでいた段の設定キー。編み図ごとに、購入済みの記録と試用の記録を分けて持つ。
 * 編み図の記録には入れないので、`.knit`の書き出しと複製には引き継がれない。
 */
export function knitProgressKey(documentId: string): string {
  return `knitProgress:${documentId}`;
}
export function knitTrialProgressKey(documentId: string): string {
  return `knitTrialProgress:${documentId}`;
}

function knitRowRecords(documentId: string, rows: KnitRows): SettingsRecord[] {
  return [
    ...(rows.pro === undefined ? [] : [{ key: knitProgressKey(documentId), value: rows.pro }]),
    ...(rows.trial === undefined ? [] : [{ key: knitTrialProgressKey(documentId), value: rows.trial }]),
  ];
}

/** 編み図で編んでいた段。まだ編んでいなければ空。 */
export async function getKnitRows(documentId: string): Promise<KnitRows> {
  const settings = (await database()).transaction('settings').store;
  const [pro, trial] = await Promise.all([settings.get(knitProgressKey(documentId)), settings.get(knitTrialProgressKey(documentId))]);
  return {
    ...(typeof pro?.value === 'number' ? { pro: pro.value } : {}),
    ...(typeof trial?.value === 'number' ? { trial: trial.value } : {}),
  };
}

/**
 * 段番号だけを保存する。渡さなかった方の記録は変えない。編み図があるかを同じトランザクションで
 * 確かめ、段送りの直後に編み図が削除されても、消した記録を書き戻さない。
 */
export async function saveKnitRows(documentId: string, rows: KnitRows): Promise<void> {
  const transaction = (await database()).transaction(['documents', 'settings'], 'readwrite');
  await finishTransaction(transaction, async () => {
    if (await transaction.objectStore('documents').getKey(documentId) === undefined) return;
    for (const record of knitRowRecords(documentId, rows)) await transaction.objectStore('settings').put(record);
  });
}

export async function initializeStorage(): Promise<{ documents: ChartDocument[]; activeId: string }> {
  let documents = await listDocuments();
  if (documents.length === 0) documents = [await createDocument()];
  const remembered = await getSetting<string>('activeDocumentId');
  const activeId = documents.some((item) => item.id === remembered) ? remembered! : documents[0].id;
  await setSetting('activeDocumentId', activeId);
  return { documents, activeId };
}

export async function exportBackup(documentIds?: string[], snapshot?: ChartDocument, onSnapshot?: (documentIds: string[]) => void): Promise<Blob> {
  const db = await database();
  const documents = documentIds
    ? (await Promise.all([...new Set(documentIds)].map((id) => id === snapshot?.id ? snapshot : db.get('documents', id))))
      .filter((item): item is ChartDocument => item !== undefined)
    : await listDocuments();
  if (snapshot && !documentIds) {
    const index = documents.findIndex((item) => item.id === snapshot.id);
    if (index >= 0) documents[index] = snapshot;
    else documents.push(snapshot);
  }
  onSnapshot?.(documents.map((item) => item.id));
  const blocks = documentIds ? [] : await listBlocks();
  const bytes = await runBackupTask({ operation: 'encode', documents, blocks });
  return new Blob([bytes], { type: 'application/gzip' });
}

export async function importBackup(file: Blob): Promise<ImportBackupResult> {
  if (file.size > BACKUP_LIMITS.maxCompressedBytes) throw new BackupLimitError('バックアップファイルが大きすぎます');
  let buffer: ArrayBuffer;
  try { buffer = await file.arrayBuffer(); }
  catch (error) { throw new InvalidBackupError(error instanceof Error ? error.message : 'バックアップを処理できませんでした。'); }
  const result = await runBackupTask({ operation: 'decode', data: new Uint8Array(buffer) });
  const db = await database();
  const transaction = db.transaction(['documents', 'blocks'], 'readwrite');
  await finishTransaction(transaction, async () => {
    for (const document of result.documents) await transaction.objectStore('documents').put(document);
    for (const block of result.blocks) await transaction.objectStore('blocks').put(block);
  });
  return { count: result.count, documents: result.documents };
}
