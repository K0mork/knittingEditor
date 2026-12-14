import { expect, test } from './fixtures';

/**
 * 修正前に復元された編み図など、日時として表せない`updatedAt`が端末に残っている状態を再現する。
 * アプリを読み込む前に、アプリと同じoriginでDBを作り、範囲外の更新日時を1件だけ置く。
 */
test('lists a stored chart whose update date Date cannot represent, after reload', async ({ page }) => {
  const response = await page.goto('/robots.txt');
  expect(response?.ok()).toBe(true);
  expect(await page.locator('script').count()).toBe(0);
  await page.evaluate(async () => {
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
    });
    try {
      // アプリが先にDBを作っていたら、既存の状態を消さずに失敗させる。
      if (!created) throw new Error('アプリ起動前にDBを作成できませんでした');
      const transaction = db.transaction(['documents', 'settings'], 'readwrite');
      const completed = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error ?? new Error('保存に失敗しました'));
        transaction.onerror = () => reject(transaction.error);
      });
      transaction.objectStore('documents').add({
        id: 'invalid-updated-at', name: '壊れた日時', rows: 1, cols: 1,
        cells: new Uint32Array(1).buffer, createdAt: 1_760_000_000_000, updatedAt: Number.MAX_VALUE,
      });
      transaction.objectStore('settings').add({ key: 'activeDocumentId', value: 'invalid-updated-at' });
      await completed;
    } finally { db.close(); }
  });

  await page.goto('/');
  await expect(page.getByLabel('編み図編集盤面')).toBeVisible();
  await page.getByRole('button', { name: '編み図', exact: true }).click();

  const item = page.locator('.document').first();
  await expect(item.locator('.document-name')).toHaveText('壊れた日時');
  // 日時が表せなくても一覧を描き、`<time>`の日時属性だけを省く。
  await expect(item.locator('time')).toHaveText('更新 日時不明');
  await expect(item.locator('time')).not.toHaveAttribute('datetime');
  await expect(page.getByRole('button', { name: '壊れた日時、1段×1目、更新 日時不明' })).toBeVisible();
});
