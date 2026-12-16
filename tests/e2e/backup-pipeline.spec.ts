import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { delayAutosave, expectAutosaveDelayed, expectAutosaved, releaseAutosave } from './board-helpers';
import { downloadInsteadOfShare, expect, stubShareSheet, test, type Page } from './fixtures';

test.beforeEach(async ({ page }) => {
  await downloadInsteadOfShare(page);
  await page.goto('/');
  await expect(page.getByLabel('編み図編集盤面')).toBeVisible();
});

test('exports and restores the latest cells while storage keeps failing', async ({ page }) => {
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    Object.assign(window, { restorePut: () => { IDBObjectStore.prototype.put = original; } });
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === 'documents') throw new DOMException('full', 'QuotaExceededError');
      return original.call(this, value, key);
    };
  });
  const canvas = page.getByLabel('編み図編集盤面');
  const box = (await canvas.boundingBox())!;
  const notice = page.getByRole('region', { name: '保存の失敗' });
  await page.mouse.click(box.x + 75, box.y + 75);
  // 失敗はすぐ見出しに出すが、帯は手を止めるまで出さず、続けて描いても盤面をずらさない。
  await expect(page.locator('.app-header')).toContainText('保存失敗');
  await page.mouse.click(box.x + 75, box.y + 115);
  await expect(canvas).toHaveAttribute('aria-label', /記号2個/);
  await expect(notice).toHaveCount(0);
  expect((await canvas.boundingBox())!.y).toBe(box.y);
  await expect(notice.getByRole('alert')).toHaveText('端末内への保存に失敗しています。「出力」から.knitのバックアップを書き出してください。', { timeout: 10_000 });
  await page.waitForTimeout(5_000);
  await expect(notice).toBeVisible();
  await page.getByRole('button', { name: '出力', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'この編み図を書き出す', exact: true }).click();
  const file = await pending;
  const path = (await file.path())!;
  const payload = JSON.parse(gunzipSync(await readFile(path)).toString());
  const bytes = Buffer.from(payload.documents[0].cells, 'base64');
  expect(bytes.some((value: number) => value !== 0)).toBe(true);
  await page.evaluate(() => (window as unknown as { restorePut: () => void }).restorePut());
  await page.locator('input[type=file]').setInputFiles(path);
  await expect(page.getByText('1件の編み図を復元しました', { exact: true })).toBeVisible();
  const cells = await page.evaluate(async () => {
    const request = indexedDB.open('knitting-editor-v2');
    const db = await new Promise<IDBDatabase>((resolve) => { request.onsuccess = () => resolve(request.result); });
    const get = db.transaction('documents').objectStore('documents').getAll();
    const docs = await new Promise<Array<{ name: string; cells: ArrayBuffer }>>((resolve) => { get.onsuccess = () => resolve(get.result); });
    db.close();
    return Array.from(new Uint8Array(docs.find((item) => item.name.endsWith('（復元）'))!.cells));
  });
  expect(cells).toEqual(Array.from(bytes));
});

test('keeps the exported generation unrecorded when undo runs during file handoff', async ({ page }) => {
  // ファイル受け渡しの完了を遅らせ、Chromium/WebKit両方で共有待ちを再現する。
  await page.evaluate(() => {
    const original = URL.createObjectURL;
    URL.createObjectURL = (blob) => {
      const url = original(blob);
      if (blob instanceof Blob && blob.type === 'application/gzip') {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      }
      return url;
    };
  });
  const box = (await page.getByLabel('編み図編集盤面').boundingBox())!;
  await page.mouse.click(box.x + 75, box.y + 75);
  await expect(page.getByRole('button', { name: '元に戻す', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '出力', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'この編み図を書き出す', exact: true }).click();
  await download;
  await expect(page.locator('#app-drawer')).toContainText('この編み図はまだバックアップしていません。');
});

test('updates the busy indicator and handles events during a twenty-chart backup', async ({ page }) => {
  test.setTimeout(90_000);
  await page.evaluate(async () => {
    const request = indexedDB.open('knitting-editor-v2');
    const db = await new Promise<IDBDatabase>((resolve) => { request.onsuccess = () => resolve(request.result); });
    const transaction = db.transaction('documents', 'readwrite');
    const cells = new Uint32Array(1_000_000);
    cells.fill(1); // 旧形式の表目。既存バックアップとの互換も検証する。
    for (let i = 0; i < 20; i++) transaction.objectStore('documents').put({
      id: `large-${i}`, name: `大きな編み図${i}`, rows: 1000, cols: 1000,
      cells: cells.buffer, createdAt: Date.now(), updatedAt: Date.now(),
    });
    await new Promise<void>((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onabort = () => reject(transaction.error); });
    db.close();
  });
  await page.evaluate(() => {
    const state = { ticks: 0, busyTicks: 0, maxGap: 0, last: performance.now() };
    Object.assign(window, { backupTicks: state });
    setInterval(() => {
      const now = performance.now();
      if (document.querySelector('.busy')) {
        state.busyTicks++;
        state.maxGap = Math.max(state.maxGap, now - state.last);
      }
      state.last = now;
      state.ticks++;
    }, 10);
  });
  await page.getByRole('button', { name: '出力', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '全データを書き出す', exact: true }).click();
  await expect(page.locator('.busy')).toHaveText('バックアップを処理中');
  const file = await download;
  const ticks = await page.evaluate(() => (window as unknown as { backupTicks: { busyTicks: number; maxGap: number } }).backupTicks);
  expect(ticks.busyTicks).toBeGreaterThan(5);
  // 変更前は圧縮の間ずっと止まり、最大間隔が2秒を超えていた。
  expect(ticks.maxGap).toBeLessThan(1_000);
  await page.locator('input[type=file]').setInputFiles((await file.path())!);
  await expect(page.locator('.busy')).toHaveText('バックアップを処理中');
  await expect(page.getByText('21件の編み図を復元しました', { exact: true })).toBeVisible({ timeout: 60_000 });
});

test('keeps the board unchanged while the iPhone share dialog is open, then records the shared backup', async ({ page }, testInfo) => {
  const shareSheet = await stubShareSheet(page, testInfo);
  await page.reload();
  const canvas = page.getByLabel('編み図編集盤面');
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + 75, box.y + 75);
  await expect(canvas).toHaveAttribute('aria-label', /記号1個/);
  await page.getByRole('button', { name: '出力', exact: true }).click();
  await page.locator('#app-drawer').getByRole('button', { name: 'この編み図を書き出す' }).click();
  const dialog = page.getByRole('dialog', { name: '「新しい編み図.knit」の準備ができました' });
  await expect(dialog).toBeVisible();
  // モーダルを開いている間は、入力欄ではない「共有・保存」にフォーカスがあるので、Ctrl/Cmd+Zは盤面を戻さない（#405）。
  await expect(dialog.getByRole('button', { name: '共有・保存' })).toBeFocused();
  await page.keyboard.press('Meta+z');
  await expect(canvas).toHaveAttribute('aria-label', /記号1個/);
  // 盤面が変わっていないので、共有したファイルは今の編み図のバックアップとして記録する。
  await dialog.getByRole('button', { name: '共有・保存' }).click();
  await expect(dialog).toBeHidden();
  expect(await shareSheet.sharedNames()).toEqual(['新しい編み図.knit']);
  await expect(page.locator('#app-drawer')).toContainText(/この編み図の最後のバックアップ：\d{4}年\d{1,2}月\d{1,2}日/);
});

const DAY = 24 * 60 * 60 * 1000;

interface StoredChart { id: string; name: string; updatedAt: number }

/**
 * 端末内の編み図と設定を消して読み込み直す。`charts`を渡すとその編み図だけを入れ、`activeId`を開く。
 * 渡さなければ、何も保存していない別の端末と同じ状態から始まる。
 */
async function replaceStorage(page: Page, charts: StoredChart[] = [], activeId?: string) {
  await page.evaluate(async ([items, active]) => {
    const request = indexedDB.open('knitting-editor-v2');
    const db = await new Promise<IDBDatabase>((resolve) => { request.onsuccess = () => resolve(request.result); });
    const transaction = db.transaction(['documents', 'settings'], 'readwrite');
    transaction.objectStore('documents').clear();
    transaction.objectStore('settings').clear();
    for (const item of items) transaction.objectStore('documents').put({
      ...item, rows: 20, cols: 20, cells: new Uint32Array(400).buffer, createdAt: item.updatedAt,
    });
    if (active) transaction.objectStore('settings').put({ key: 'activeDocumentId', value: active });
    await new Promise<void>((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onabort = () => reject(transaction.error); });
    db.close();
  }, [charts, activeId] as const);
  await page.reload();
  await expect(page.getByLabel('編み図編集盤面')).toBeVisible();
}

async function storedCharts(page: Page) {
  return page.evaluate(async () => {
    const request = indexedDB.open('knitting-editor-v2');
    const db = await new Promise<IDBDatabase>((resolve) => { request.onsuccess = () => resolve(request.result); });
    const get = db.transaction('documents').objectStore('documents').getAll();
    const documents = await new Promise<StoredChart[]>((resolve) => { get.onsuccess = () => resolve(get.result); });
    db.close();
    return documents.map(({ name, updatedAt }) => ({ name, updatedAt }));
  });
}

/** 10日前に更新した「前の編み図」と9日前に更新した「後の編み図」だけを入れ、古い「前の編み図」を開く。 */
async function openOlderOfTwoCharts(page: Page) {
  const now = Date.now();
  const older = { id: 'older-chart', name: '前の編み図', updatedAt: now - 10 * DAY };
  const newer = { id: 'newer-chart', name: '後の編み図', updatedAt: now - 9 * DAY };
  await replaceStorage(page, [older, newer], older.id);
  await expect(page.locator('.app-document-name')).toContainText(older.name);
  return { older, newer };
}

async function exportAllData(page: Page) {
  await page.getByRole('button', { name: '出力', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.locator('#app-drawer').getByRole('button', { name: '全データを書き出す', exact: true }).click();
  const path = (await (await download).path())!;
  const payload = JSON.parse(gunzipSync(await readFile(path)).toString()) as { documents: Array<StoredChart & { cells: string }> };
  return { path, documents: new Map(payload.documents.map((item) => [item.name, item])) };
}

/** 別の端末で全データを復元し、一覧の順序と端末内の更新日時を返す。 */
async function restoreOnAnotherDevice(page: Page, path: string) {
  await replaceStorage(page);
  await page.locator('input[type=file]').setInputFiles(path);
  await expect(page.getByText('2件の編み図を復元しました', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '編み図', exact: true }).click();
  return { names: page.locator('.document-name'), stored: await storedCharts(page) };
}

async function expectBackedUpToday(page: Page) {
  const today = await page.evaluate(() => { const date = new Date(); return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`; });
  await page.getByRole('button', { name: '出力', exact: true }).click();
  await expect(page.locator('#app-drawer')).toContainText(`この編み図の最後のバックアップ：${today}`);
  await page.locator('#app-drawer').getByRole('button', { name: '閉じる' }).click();
  await expect(page.getByRole('region', { name: 'バックアップのおすすめ' })).toHaveCount(0);
}

test('keeps the update date and order of the unedited open chart from an all-data export to a restore', async ({ page }) => {
  const { older, newer } = await openOlderOfTwoCharts(page);
  const { path, documents } = await exportAllData(page);
  // 開いているだけの編み図は、書き出しでも保存済みの更新日時のまま。
  expect(documents.get(older.name)?.updatedAt).toBe(older.updatedAt);
  expect(documents.get(newer.name)?.updatedAt).toBe(newer.updatedAt);
  // 書き出しの記録は今日の日時。古い更新日時で記録すると、新しい方の編み図に勧めが出直す。
  await page.locator('#app-drawer').getByRole('button', { name: '閉じる' }).click();
  await expectBackedUpToday(page);
  await page.getByRole('button', { name: '編み図', exact: true }).click();
  await page.locator('.document').filter({ hasText: newer.name }).locator('.document-open').click();
  await expect(page.locator('.app-document-name')).toContainText(newer.name);
  await expectBackedUpToday(page);

  const restored = await restoreOnAnotherDevice(page, path);
  await expect(restored.names).toHaveText(['新しい編み図', `${newer.name}（復元）`, `${older.name}（復元）`]);
  expect(restored.stored).toEqual(expect.arrayContaining([
    { name: `${older.name}（復元）`, updatedAt: older.updatedAt },
    { name: `${newer.name}（復元）`, updatedAt: newer.updatedAt },
  ]));
});

test('exports unsaved edits of the open chart as its newest update and restores them first', async ({ page }) => {
  const { older, newer } = await openOlderOfTwoCharts(page);
  await delayAutosave(page);
  const box = (await page.getByLabel('編み図編集盤面').boundingBox())!;
  await page.mouse.click(box.x + 75, box.y + 75);
  await expect(page.getByLabel('編み図編集盤面')).toHaveAttribute('aria-label', /記号1個/);
  const exportedAt = Date.now();
  const { path, documents } = await exportAllData(page);
  await expectAutosaveDelayed(page);
  // 未保存の編集は書き出した時点の更新として退避する。
  const edited = documents.get(older.name)!;
  expect(edited.updatedAt).toBeGreaterThanOrEqual(exportedAt);
  expect(Buffer.from(edited.cells, 'base64').some((value) => value !== 0)).toBe(true);
  expect(documents.get(newer.name)?.updatedAt).toBe(newer.updatedAt);
  await releaseAutosave(page);
  await expectAutosaved(page);

  const restored = await restoreOnAnotherDevice(page, path);
  await expect(restored.names).toHaveText(['新しい編み図', `${older.name}（復元）`, `${newer.name}（復元）`]);
  expect(restored.stored).toEqual(expect.arrayContaining([
    { name: `${older.name}（復元）`, updatedAt: edited.updatedAt },
    { name: `${newer.name}（復元）`, updatedAt: newer.updatedAt },
  ]));
});
