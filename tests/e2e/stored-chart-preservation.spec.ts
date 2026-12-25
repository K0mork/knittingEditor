import { expect, test, type Page } from './fixtures';
import { seedStoredCharts } from './storage-helpers';

/**
 * 既定サイズ変更前のv2/version 1の保存形式を固定する。アプリの生成・保存・packCellは使わない。
 * cellsは行優先のUint32ArrayをArrayBufferにしたもの。上位8bitが記号ID、下位24bitがRGB。
 * 複数マスの記号も起点だけに値を置き、残りは0。fill/assignは固定値の空白を展開するだけ。
 * Playwrightへ渡すときだけ通常配列にし、ブラウザ内で保存時と同じArrayBufferへ戻す。
 */
const storedDocuments = [
  {
    id: 'stored-chart-tall', name: '保存済みの縦長模様', rows: 37, cols: 23,
    cells: Object.assign(Array<number>(851).fill(0), {
      0: 0x01d33c32, // (0,0): ID 1 表目、赤 #d33c32。
      26: 0x02000000, // (1,3): ID 2 裏目、黒。
      245: 0x07336699, // (10,15): ID 7 右上交差、横2マス、青 #336699。
      805: 0x16008000, // (35,0): ID 22 すべり目、縦2マス、緑 #008000。
      850: 0x03000000, // (36,22): ID 3 かけ目、黒。最終段・最終列にも記号を残す。
    }),
    backgroundColor: '#fff4df',
    guideLines: [{ col: 6, top: 2, bottom: 35 }, { col: 22, top: 0, bottom: 36 }],
    // 未指定時に選ばれる更新順の先頭と、記憶した2件目を別にしてactiveDocumentId無視も検出する。
    createdAt: 1_760_000_000_000, updatedAt: 1_760_000_050_000,
  },
  {
    id: 'stored-chart-wide', name: '保存済みの横長模様', rows: 8, cols: 120,
    cells: Object.assign(Array<number>(960).fill(0), {
      0: 0x02000000, // (0,0): ID 2 裏目、黒。
      179: 0x08336699, // (1,59): ID 8 左上交差、横2マス。60目への縮小も検出する。
      838: 0x16d33c32, // (6,118): ID 22 すべり目、縦2マス、赤。
      959: 0x01008000, // (7,119): ID 1 表目、緑。最終段・最終列。
    }),
    backgroundColor: '#e8f4ff',
    guideLines: [{ col: 119, top: 0, bottom: 7 }],
    createdAt: 1_760_000_020_000, updatedAt: 1_760_000_030_000,
  },
];

const storedBlocks = [{
  id: 'stored-block', name: '保存済みの交差ブロック', rows: 3, cols: 4,
  anchors: [
    { row: 0, col: 0, value: 0x07336699 }, // ID 7 右上交差、横2マス、青。
    { row: 1, col: 3, value: 0x16d33c32 }, // ID 22 すべり目、縦2マス、赤。
    { row: 2, col: 0, value: 0x02000000 }, // ID 2 裏目、黒。
  ],
  lines: [{ col: 2, top: 0, bottom: 2 }],
  createdAt: 1_760_000_040_000,
}];

type StoredDocument = Omit<typeof storedDocuments[number], 'cells'> & { cells: ArrayBuffer };
type StoredBlock = typeof storedBlocks[number];

/** アプリの読み出し処理も通さず、documents/blocks全件と選択中IDを読み取る。 */
async function readStoredCharts(page: Page) {
  return page.evaluate(async () => {
    const request = indexedDB.open('knitting-editor-v2');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const transaction = db.transaction(['documents', 'blocks', 'settings']);
      const read = <T,>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const [documents, blocks, active] = await Promise.all([
        read<StoredDocument[]>(transaction.objectStore('documents').getAll()),
        read<StoredBlock[]>(transaction.objectStore('blocks').getAll()),
        read<{ key: string; value: string } | undefined>(transaction.objectStore('settings').get('activeDocumentId')),
      ]);
      return {
        documents: documents.map((document) => {
          // TypedArray等への保存形式変更を、バイト列だけ同じとして見逃さない。
          if (!(document.cells instanceof ArrayBuffer)) throw new Error('cellsがArrayBufferではありません');
          return { ...document, cells: Array.from(new Uint8Array(document.cells)) };
        }).sort((a, b) => a.id.localeCompare(b.id)),
        blocks: blocks.sort((a, b) => a.id.localeCompare(b.id)),
        activeDocumentId: active?.value,
      };
    } finally { db.close(); }
  });
}

const expectedRecords = {
  documents: storedDocuments.map((document) => ({
    ...document, cells: Array.from(new Uint8Array(new Uint32Array(document.cells).buffer)),
  })).sort((a, b) => a.id.localeCompare(b.id)),
  blocks: storedBlocks,
};

async function expectPreserved(page: Page, activeDocumentId: string) {
  // activeDocumentIdだけは一覧で選ぶたびに正当に変わるので、原本とは分けて切り替え先を検証する。
  // 未編集ならsaveNowはidleで、updatedAtも変わらない。documents/blocksは項目を除外せず比較する。
  await expect.poll(() => readStoredCharts(page)).toStrictEqual({ ...expectedRecords, activeDocumentId });
  // 自動保存の遅延（現在400ms）を越えて観測し、遅れて原本を上書きする退行も検出する。
  // リロード直前だけの一致や、expect.pollの最初の一致で終わらせない。
  await page.waitForTimeout(1000);
  expect(await readStoredCharts(page)).toStrictEqual({ ...expectedRecords, activeDocumentId });
}

async function expectDocumentList(page: Page, activeName: string) {
  await page.getByRole('button', { name: '編み図', exact: true }).click();
  await expect(page.locator('.document-list')).toBeVisible();
  await expect(page.locator('.document-list .document')).toHaveCount(2);
  // 更新日時による並び順には依存せず、全件の名前と寸法を組で確かめる。
  expect(await page.locator('.document-name').allTextContents()).toEqual(expect.arrayContaining([
    '保存済みの縦長模様', '保存済みの横長模様',
  ]));
  for (const [name, size] of [
    ['保存済みの縦長模様', '37段×23目'], ['保存済みの横長模様', '8段×120目'],
  ]) {
    const open = page.getByRole('button', { name: new RegExp(`^${name}、${size}、更新 `) });
    await expect(open).toBeVisible();
    await expect(open.locator('small').first()).toHaveText(size);
    if (name === activeName) await expect(open).toHaveAttribute('aria-current', 'true');
  }
}

test('ストレージにだけある編み図とブロックを起動・切り替え・2回の再読み込みで変えない', async ({ page }) => {
  // fixtures.tsはCSP監視のみ。初回の「/」へ移る前に、同じoriginで固定レコードを書き切る。
  await seedStoredCharts(page, { documents: storedDocuments, blocks: storedBlocks, activeDocumentId: 'stored-chart-wide' });
  expect(await readStoredCharts(page)).toStrictEqual({ ...expectedRecords, activeDocumentId: 'stored-chart-wide' });
  await page.goto('/');
  const board = page.getByLabel('編み図編集盤面');
  await expect(board).toHaveAttribute('aria-label', /^編み図編集盤面。8段、120目。記号4個。/);
  await expect(page.locator('.app-document-name')).toContainText('保存済みの横長模様');
  await expectPreserved(page, 'stored-chart-wide');
  await expectDocumentList(page, '保存済みの横長模様');

  await page.getByRole('button', { name: /^保存済みの縦長模様、37段×23目、更新 / }).click();
  await expect(board).toHaveAttribute('aria-label', /^編み図編集盤面。37段、23目。記号5個。/);
  await expect(page.locator('.app-document-name')).toContainText('保存済みの縦長模様');
  await expectPreserved(page, 'stored-chart-tall');

  // 編集も再投入もせず、同じDBを2回続けて読み直す。各回で全レコードと一覧を検証する。
  for (let reload = 0; reload < 2; reload++) {
    await page.reload();
    await expect(board).toHaveAttribute('aria-label', /^編み図編集盤面。37段、23目。記号5個。/);
    await expect(page.locator('.app-document-name')).toContainText('保存済みの縦長模様');
    await expectDocumentList(page, '保存済みの縦長模様');
    await page.getByRole('button', { name: '閉じる', exact: true }).click();
    await expectPreserved(page, 'stored-chart-tall');
  }
});

for (const [label, remembered, name] of [
  ['最後に開いた編み図を', 'stored-chart-wide', '保存済みの横長模様'],
  ['最後に開いた編み図の記録が古くても、残っている編み図を', 'deleted-chart', '保存済みの'],
]) {
  test(`端末に書き込めないときも${label}開き、保存済みの編み図とブロックを変えない`, async ({ page }) => {
    await seedStoredCharts(page, { documents: storedDocuments, blocks: storedBlocks, activeDocumentId: remembered });
    // 空き容量不足と同じく、読み取りはでき、書き込みだけがすべて失敗する状態にする。
    await page.addInitScript(() => {
      IDBObjectStore.prototype.put = () => { throw new DOMException('injected', 'QuotaExceededError'); };
    });
    await page.goto('/');
    await expect(page.locator('.app-document-name')).toContainText(name);
    // 開けないと書き出せなかったバックアップへ進める。
    await page.getByRole('button', { name: '出力', exact: true }).click();
    await expect(page.getByRole('button', { name: /バックアップ/ }).first()).toBeEnabled();
    await expectPreserved(page, remembered);
  });
}

test('範囲の消去は開いている編み図だけを変え、ストレージにだけあるほかの編み図とブロックを変えない', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await seedStoredCharts(page, { documents: storedDocuments, blocks: storedBlocks, activeDocumentId: 'stored-chart-wide' });
  await page.goto('/');
  const board = page.getByLabel('編み図編集盤面');
  await expect(board).toHaveAttribute('aria-label', /^編み図編集盤面。8段、120目。記号4個。/);

  // 横長の盤面は右端の目から表示され、8段が縦の中央に収まる。盤面の中央から右下の角まで囲み、
  // 右端の表目・すべり目と右端の列の線を消す。左端の裏目と中央の交差は範囲の外に残る。
  const box = (await board.boundingBox())!;
  await page.getByRole('button', { name: '範囲', exact: true }).click();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 12, box.y + box.height * 0.5 + 40, { steps: 4 });
  await page.mouse.up();
  await page.getByRole('button', { name: '選択範囲を消去', exact: true }).click();
  await expect(board).toHaveAttribute('aria-label', /記号2個。/);

  const [tall, wide] = expectedRecords.documents;
  expect(wide.id).toBe('stored-chart-wide');
  await expect.poll(async () => (await readStoredCharts(page)).documents[1].updatedAt).not.toBe(wide.updatedAt);
  await page.waitForTimeout(1000);
  const stored = await readStoredCharts(page);
  // ほかの編み図とブロックはバイト列まで元のまま。
  expect(stored.documents[0]).toStrictEqual(tall);
  expect(stored.blocks).toStrictEqual(expectedRecords.blocks);
  // 消した編み図も、寸法・名前・背景と範囲外の記号は元のまま。
  const { cells: erasedCells, updatedAt: _erasedAt, guideLines: erasedLines, ...erasedMeta } = stored.documents[1];
  const { cells: originalCells, updatedAt: _originalAt, guideLines: originalLines, ...originalMeta } = wide;
  expect(erasedMeta).toStrictEqual(originalMeta);
  expect(originalLines).toHaveLength(1);
  // 線が無い編み図は`guideLines`を書かずに保存する。
  expect(erasedLines ?? []).toEqual([]);
  const before = new Uint32Array(new Uint8Array(originalCells).buffer);
  const after = new Uint32Array(new Uint8Array(erasedCells).buffer);
  expect(Array.from(after.keys()).filter((index) => after[index] !== before[index])).toEqual([838, 959]);
  expect(after[838]).toBe(0);
  expect(after[959]).toBe(0);
});
