import { expect, type Page } from './fixtures';

/*
 * 端末内（IndexedDB）の保存内容を、アプリの読み書きの処理を通さずに読み書きする。
 * 保存データを守るテスト（`stored-chart-preservation`・`overlapping-stitch-repair`・`legacy-migration`）の検査は、
 * ここの読み出しの誤りに左右されないよう、各ファイルに置いたままにする。
 */

const DB_NAME = 'knitting-editor-v2';

export interface StoredChart {
  id: string;
  name: string;
  rows: number;
  cols: number;
  cells: number[];
  createdAt: number;
  updatedAt: number;
  backgroundColor?: string;
  guideLines?: Array<{ col: number; top: number; bottom: number }>;
}

export type ChartSeed = Omit<StoredChart, 'cells'> & { cells?: number[]; fill?: number };

type StoreName = 'documents' | 'blocks' | 'settings';

type StorageOperation =
  | { type: 'clear'; store: StoreName }
  | { type: 'get'; store: StoreName; key: string }
  | { type: 'getAll'; store: StoreName }
  | { type: 'put'; store: StoreName; value: unknown }
  | { type: 'putChart'; chart: ChartSeed }
  | { type: 'updateFirstChart'; changes: Partial<StoredChart> };

/** 1つのトランザクションで操作を順に実行し、完了を待つ。`cells`は`page.evaluate`の境界を数値の配列で渡す。 */
async function runStorage(page: Page, operations: StorageOperation[]): Promise<unknown[]> {
  return page.evaluate(async ({ dbName, operations }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      let created = false;
      const request = indexedDB.open(dbName);
      // アプリより先に空のDBを作るとアプリが起動できなくなるので、作らずに失敗させる。
      request.onupgradeneeded = () => {
        created = true;
        request.transaction!.abort();
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(created
        ? new Error('端末内の保存領域がまだありません。アプリを先に開いてください。')
        : request.error);
    });
    try {
      const storeOf = (operation: StorageOperation) =>
        operation.type === 'putChart' || operation.type === 'updateFirstChart' ? 'documents' : operation.store;
      const storeNames = Array.from(new Set(operations.map(storeOf)));
      const mode = operations.some((operation) => operation.type !== 'get' && operation.type !== 'getAll') ? 'readwrite' : 'readonly';
      const transaction = db.transaction(storeNames, mode);
      const completed = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error ?? new Error('端末内の保存領域の操作が中止されました'));
        transaction.onerror = () => reject(transaction.error);
      });
      // 操作の途中で失敗したときは、その理由を先に投げる。
      completed.catch(() => {});
      const requestDone = <T,>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const toStoredChart = (chart: ChartSeed) => {
        const { cells, fill, ...rest } = chart;
        const values = cells ? Uint32Array.from(cells) : new Uint32Array(rest.rows * rest.cols).fill(fill ?? 0);
        return { ...rest, cells: values.buffer };
      };
      const results: unknown[] = [];
      for (const operation of operations) {
        const store = transaction.objectStore(storeOf(operation));
        if (operation.type === 'clear') {
          await requestDone(store.clear());
          results.push(null);
        } else if (operation.type === 'put') {
          await requestDone(store.put(operation.value));
          results.push(null);
        } else if (operation.type === 'putChart') {
          await requestDone(store.put(toStoredChart(operation.chart)));
          results.push(null);
        } else if (operation.type === 'get') {
          results.push(await requestDone(store.get(operation.key)));
        } else if (operation.type === 'getAll') {
          const items = await requestDone(store.getAll()) as Array<Record<string, unknown>>;
          results.push(operation.store === 'documents'
            ? items.map((item) => ({ ...item, cells: Array.from(new Uint32Array(item.cells as ArrayBuffer)) }))
            : items);
        } else {
          const items = await requestDone(store.getAll()) as Array<Record<string, unknown>>;
          const [first] = items;
          if (!first) throw new Error('更新する編み図が保存されていません');
          const { cells, ...changes } = operation.changes;
          const updated: Record<string, unknown> = { ...first, ...changes };
          if (cells !== undefined) updated.cells = new Uint32Array(cells).buffer;
          await requestDone(store.put(updated));
          results.push(null);
        }
      }
      await completed;
      return results;
    } finally {
      db.close();
    }
  }, { dbName: DB_NAME, operations });
}

/** 端末内（IndexedDB）に保存された全編み図を、ストア順（id順）で読む。 */
export async function storedCharts(page: Page): Promise<StoredChart[]> {
  const [charts] = await runStorage(page, [{ type: 'getAll', store: 'documents' }]);
  return charts as StoredChart[];
}

/** 編み図を追加または上書きする。`cells`を省くと`rows`×`cols`を`fill`（既定0）で埋める。 */
export async function putCharts(page: Page, charts: ChartSeed[]) {
  if (charts.length === 0) return;
  await runStorage(page, charts.map((chart): StorageOperation => ({ type: 'putChart', chart })));
}

/** 最初に保存された編み図の一部の項目だけを書き換える。 */
export async function updateFirstChart(page: Page, changes: Partial<StoredChart>) {
  await runStorage(page, [{ type: 'updateFirstChart', changes }]);
}

/** 編み図と設定を消してから、渡した編み図と選択中の編み図IDを入れる。 */
export async function replaceStoredCharts(page: Page, charts: ChartSeed[], activeId?: string) {
  const operations: StorageOperation[] = [
    { type: 'clear', store: 'documents' },
    { type: 'clear', store: 'settings' },
    ...charts.map((chart): StorageOperation => ({ type: 'putChart', chart })),
  ];
  if (activeId !== undefined) operations.push({ type: 'put', store: 'settings', value: { key: 'activeDocumentId', value: activeId } });
  await runStorage(page, operations);
}

/** 設定ストアの`key`のレコードの`value`を返す。無ければ`undefined`。 */
export async function readSetting(page: Page, key: string): Promise<unknown> {
  const [record] = await runStorage(page, [{ type: 'get', store: 'settings', key }]);
  return (record as { value?: unknown } | undefined)?.value;
}

/** 設定ストアに`key`と`value`のレコードを書く。 */
export async function writeSetting(page: Page, key: string, value: unknown) {
  await runStorage(page, [{ type: 'put', store: 'settings', value: { key, value } }]);
}

/** アプリを含まない同一originでDBを新規作成し、全レコードのコミットまで待つ。 */
export async function seedStoredCharts(
  page: Page,
  { documents, blocks, activeDocumentId }: { documents: Array<{ cells: number[] } & Record<string, unknown>>; blocks?: object[]; activeDocumentId: string },
) {
  const response = await page.goto('/robots.txt');
  expect(response?.ok()).toBe(true);
  // SPAへのフォールバックで先にアプリが起動してしまう構成になったら、ここで失敗させる。
  expect(response?.headers()['content-type']).toContain('text/plain');
  expect(await page.locator('script').count()).toBe(0);
  await page.evaluate(async ({ documents, blocks, activeDocumentId }) => {
    const request = indexedDB.open('knitting-editor-v2', 1);
    let created = false;
    request.onupgradeneeded = () => {
      created = true;
      const db = request.result;
      const documents = db.createObjectStore('documents', { keyPath: 'id' });
      documents.createIndex('updatedAt', 'updatedAt');
      const blocks = db.createObjectStore('blocks', { keyPath: 'id' });
      blocks.createIndex('createdAt', 'createdAt');
      db.createObjectStore('settings', { keyPath: 'key' });
    };
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('保存済みDBの作成がブロックされました'));
    });
    try {
      // fixtureが将来DBを先に作るようになっても、既存DBを消して隠さずに失敗させる。
      if (!created) throw new Error('アプリ起動前に新規DBを作成できませんでした');
      const transaction = db.transaction(['documents', 'blocks', 'settings'], 'readwrite');
      const completed = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error ?? new Error('固定レコードの保存が中止されました'));
        transaction.onerror = () => reject(transaction.error);
      });
      for (const document of documents) {
        transaction.objectStore('documents').add({ ...document, cells: new Uint32Array(document.cells).buffer });
      }
      for (const block of blocks) transaction.objectStore('blocks').add(block);
      transaction.objectStore('settings').add({ key: 'activeDocumentId', value: activeDocumentId });
      // バックアップ日時の設定は入れず、IndexedDBにしか原本がない利用者の状態を再現する。
      await completed;
    } finally { db.close(); }
  }, { documents, blocks: blocks ?? [], activeDocumentId });
}
