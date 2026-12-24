import { listDocuments } from './database';

/** database.tsは接続を保持するため、DBを削除せず全ストアを空にする。 */
export async function clearStorage(): Promise<void> {
  // database.tsにDBを作らせる。
  await listDocuments();
  const request = indexedDB.open('knitting-editor-v2');
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    const stores = Array.from(db.objectStoreNames);
    const transaction = db.transaction(stores, 'readwrite');
    for (const store of stores) transaction.objectStore(store).clear();
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}
