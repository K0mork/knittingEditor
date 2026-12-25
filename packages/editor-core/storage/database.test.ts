import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import { Board, packCell } from '../model/Board';
import { STITCH_BY_KEY, STITCH_CATALOG_VERSION } from '../stitches/catalog';
import {
  BACKUP_LIMITS, boardFromDocument, createDocument, createDocumentOnce, exportBackup, importBackup, initializeStorage,
  listBlocks, saveBlock, listDocuments, saveDocument, getSetting, setSetting, deleteDocument, recordBackup, lastBackupKey, getLastBackupAt,
  UNREADABLE_BACKUP_MESSAGE,
} from './database';
import { clearStorage } from './database.test-helper';

function backupBlob(payload: unknown): Blob {
  return new Blob([gzipSync(strToU8(JSON.stringify(payload)))], { type: 'application/gzip' });
}

function packedCells(values: number[]): string {
  const cells = Uint32Array.from(values);
  return btoa(String.fromCharCode(...new Uint8Array(cells.buffer)));
}

const knitId = STITCH_BY_KEY.get('knit')!.id;
const twoWideId = STITCH_BY_KEY.get('right_up_two_one')!.id;

function documentPayload(name: string) {
  return { name, rows: 1, cols: 1, cells: packedCells([packCell(knitId, 0x12_3456)]) };
}

/**
 * 復元は壊れたデータを黙って取り込まない。Web版は以前、壊れたブロックだけを捨てて
 * 復元を続けていたため、ここでは中止される側の挙動を固定する。
 */
describe('backup validation', () => {
  it('aborts the whole restore when one block is malformed', async () => {
    const before = (await listDocuments()).length;
    const packedKnit = packCell(knitId, 0x12_3456);

    await expect(importBackup(backupBlob({
      format: 'knitting-editor', version: 2, stitchCatalogVersion: 3,
      documents: [documentPayload('巻き添えになる編み図')],
      blocks: [{ name: '範囲外ブロック', rows: 1, cols: 1, anchors: [{ row: 5, col: 0, value: packedKnit }] }],
    }))).rejects.toThrow('ブロックデータが破損しています');

    expect((await listDocuments()).length).toBe(before);
  });

  it('rejects a board whose multi-cell stitch runs past the edge', async () => {
    await expect(importBackup(backupBlob({
      format: 'knitting-editor', version: 2, stitchCatalogVersion: 3,
      documents: [{ name: 'はみ出す記号', rows: 1, cols: 1, cells: packedCells([packCell(twoWideId, 0)]) }],
      blocks: [],
    }))).rejects.toThrow('盤面データが破損しています');
  });

  it('rejects a backup that exceeds the document count limit', async () => {
    await expect(importBackup(backupBlob({
      format: 'knitting-editor', version: 2, stitchCatalogVersion: 3,
      documents: Array.from({ length: BACKUP_LIMITS.maxDocuments + 1 }, (_, index) => documentPayload(`編み図${index}`)),
      blocks: [],
    }))).rejects.toThrow('上限を超えています');
  });

  it('rejects a backup that exceeds the block count limit', async () => {
    const packedKnit = packCell(knitId, 0);
    await expect(importBackup(backupBlob({
      format: 'knitting-editor', version: 2, stitchCatalogVersion: 3,
      documents: [],
      blocks: Array.from({ length: BACKUP_LIMITS.maxBlocks + 1 }, (_, index) => ({
        name: `ブロック${index}`, rows: 1, cols: 1, anchors: [{ row: 0, col: 0, value: packedKnit }],
      })),
    }))).rejects.toThrow('上限を超えています');
  });

  it('rejects a compressed file larger than the safe limit before decompressing', async () => {
    const oversized = new Uint8Array(BACKUP_LIMITS.maxCompressedBytes + 1);
    await expect(importBackup(new Blob([oversized.buffer as ArrayBuffer]))).rejects.toThrow('大きすぎます');
  });
});

describe('backup restore', () => {
  it('round-trips the board and returns the restored document', async () => {
    const source = await createDocument('復元テスト', 3, 4);
    const board = new Board(3, 4);
    board.place(1, 2, 'knit', '#123456', false);
    await saveDocument(source, board);

    const backup = await exportBackup([source.id]);
    const payload = JSON.parse(strFromU8(gunzipSync(new Uint8Array(await backup.arrayBuffer())))) as { stitchCatalogVersion?: number };
    expect(payload.stitchCatalogVersion).toBe(5);
    const result = await importBackup(backup);

    expect(result.count).toBe(1);
    expect(result.documents[0].id).not.toBe(source.id);
    expect(result.documents[0].name).toBe('復元テスト（復元）');
    const restored = boardFromDocument(result.documents[0]);
    expect(restored.valueAt(1, 2)).toBe(board.valueAt(1, 2));
  });

  it('round-trips normal blocks only in full backups without overwriting originals', async () => {
    const source = await createDocument('記号入り全体バックアップ', 2, 4);
    const board = new Board(2, 4);
    board.place(0, 0, 'knit', '#c83264', false);
    board.place(1, 1, 'right_up_two_one', '#2468ac', false);
    await saveDocument(source, board);
    const block = board.createBlock({ top: 0, left: 0, bottom: 1, right: 3 }, '色付きブロック');
    await saveBlock(block);
    const before = await listBlocks();
    const individual = await exportBackup([source.id]);
    const payload = JSON.parse(strFromU8(gunzipSync(new Uint8Array(await individual.arrayBuffer()))));
    expect(payload.blocks).toEqual([]);
    const singleResult = await importBackup(individual);
    expect(boardFromDocument(singleResult.documents[0]).cells).toEqual(board.cells);
    expect(await listBlocks()).toEqual(before);

    const full = await exportBackup();
    const fullPayload = JSON.parse(strFromU8(gunzipSync(new Uint8Array(await full.arrayBuffer()))));
    expect(fullPayload.blocks).toContainEqual(block);
    const result = await importBackup(full);
    const restoredDocument = result.documents.find((item) => item.name === `${source.name}（復元）`)!;
    expect(restoredDocument.id).not.toBe(source.id);
    expect(boardFromDocument(restoredDocument).cells).toEqual(board.cells);
    const after = await listBlocks();
    expect(after).toHaveLength(before.length * 2);
    for (const original of before) expect(after).toContainEqual(original);
    const restored = after.find((item) => item.name === `${block.name}（復元）`)!;
    expect(restored.id).not.toBe(block.id);
    expect([restored.rows, restored.cols, restored.anchors]).toEqual([block.rows, block.cols, block.anchors]);
    const pasted = new Board(2, 4);
    expect(pasted.pasteBlock(restored, 0, 0)).toBe(true);
    expect(pasted.cells).toEqual(board.cells);
    expect(pasted.anchorAt(1, 2)).toEqual({ row: 1, col: 1 });
  });

  it('rejects malformed gzip data before touching IndexedDB', async () => {
    await expect(importBackup(new Blob([new Uint8Array([1, 2, 3])]))).rejects.toThrow();
  });

  it('rejects a backup from a newer stitch catalog', async () => {
    await expect(importBackup(backupBlob({
      format: 'knitting-editor', version: 2, stitchCatalogVersion: STITCH_CATALOG_VERSION + 1, documents: [], blocks: [],
    }))).rejects.toThrow('新しい版で作られたバックアップ');
  });

  it('rejects unknown stitch IDs instead of silently clearing them', async () => {
    await expect(importBackup(backupBlob({
      format: 'knitting-editor', version: 2, stitchCatalogVersion: 3,
      documents: [{ name: '不正', rows: 1, cols: 1, cells: packedCells([0xff00_0001]) }],
      blocks: [],
    }))).rejects.toThrow('未対応の記号');
  });

  it('restores every chart of a backup that holds a chart with overlapping symbols', async () => {
    // #157の修正前に保存され得た、起点が重なった編み図。先に走査した起点を残して復元する。
    const cross = packCell(STITCH_BY_KEY.get('right_cross')!.id, 0x33_6699);
    const knit = packCell(knitId, 0xd3_3c32);
    const result = await importBackup(backupBlob({
      format: 'knitting-editor', version: 2, stitchCatalogVersion: 3,
      documents: [
        { name: '重なった編み図', rows: 1, cols: 3, cells: packedCells([cross, knit, knit]) },
        { name: '正常な編み図', rows: 1, cols: 3, cells: packedCells([knit, cross, 0]) },
      ],
      blocks: [],
    }));
    expect(result.count).toBe(2);
    const stored = await listDocuments();
    const cellsOf = (name: string) => Array.from(new Uint32Array(stored.find((item) => item.name === name)!.cells));
    expect(cellsOf('重なった編み図（復元）')).toEqual([cross, 0, knit]);
    expect(cellsOf('正常な編み図（復元）')).toEqual([knit, cross, 0]);
  });

  it('restores a block with overlapping anchors by keeping the earlier one, together with every chart', async () => {
    // #157の修正前の盤面から作られ得たブロック。拒否して全体の復元を止めず、先の記号を残す。
    const cross = packCell(STITCH_BY_KEY.get('right_cross')!.id, 0x33_6699);
    const packedKnit = packCell(knitId, 0x12_3456);
    const result = await importBackup(backupBlob({
      format: 'knitting-editor', version: 2, stitchCatalogVersion: 3,
      documents: [{ name: 'ブロックと一緒の編み図', rows: 1, cols: 1, cells: packedCells([packedKnit]) }],
      blocks: [{
        name: '重なったブロック', rows: 1, cols: 2,
        anchors: [{ row: 0, col: 0, value: cross }, { row: 0, col: 1, value: packedKnit }, { row: 0, col: 0, value: packedKnit }],
      }],
    }));
    expect(result.count).toBe(1);
    const restored = (await listBlocks()).find((block) => block.name === '重なったブロック（復元）')!;
    expect(restored.anchors).toEqual([{ row: 0, col: 0, value: cross }]);
  });

  it('still rejects block anchors that run past the edge of the block', async () => {
    await expect(importBackup(backupBlob({
      format: 'knitting-editor', version: 2, stitchCatalogVersion: 3,
      documents: [],
      blocks: [{ name: '不正ブロック', rows: 1, cols: 1, anchors: [{ row: 0, col: 0, value: packCell(twoWideId, 0) }] }],
    }))).rejects.toThrow('ブロックに未対応または不正な記号が含まれています');
  });
});

describe('document persistence', () => {
  it('keeps the selected document across storage initialization', async () => {
    const first = await createDocument('先に作った編み図');
    await createDocument('後に作った編み図');
    await setSetting('activeDocumentId', first.id);

    const initialized = await initializeStorage();

    expect(initialized.activeId).toBe(first.id);
    expect(initialized.documents.map((document) => document.id)).toContain(first.id);
  });

  it.each([
    ['the remembered chart', true],
    ['the latest chart when the remembered one is gone', false],
  ])('opens %s even when settings cannot be written', async (_label, remembered) => {
    await clearStorage();
    const first = await createDocument('先に作った編み図');
    const second = await createDocument('後に作った編み図');
    await setSetting('activeDocumentId', remembered ? first.id : 'deleted');
    const before = await listDocuments();
    const original = IDBObjectStore.prototype.put;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (this.name === 'settings') throw new DOMException('injected', 'QuotaExceededError');
      return original.call(this, value, key);
    });
    try {
      const initialized = await initializeStorage();
      expect(initialized.activeId).toBe(remembered ? first.id : before[0].id);
      expect(initialized.documents.map((item) => item.id).sort()).toEqual([first.id, second.id].sort());
    } finally { spy.mockRestore(); }
    expect(await listDocuments()).toEqual(before);
    expect(await getSetting('activeDocumentId')).toBe(remembered ? first.id : 'deleted');
  });

  it('creates new charts at 150 rows by 60 columns without resizing existing charts', async () => {
    // バックアップしていない、ブラウザのストレージにだけある以前の既定の大きさの編み図。
    const existing = await createDocument('以前の既定の大きさ', 20, 20);
    const drawn = new Board(20, 20);
    drawn.place(19, 19, 'knit', '#123456', false);
    await saveDocument(existing, drawn);
    const created = await createDocument();
    expect([created.rows, created.cols]).toEqual([150, 60]);
    expect(created.id).not.toBe(existing.id);
    expect(boardFromDocument(created).cells).toHaveLength(150 * 60);

    const initialized = await initializeStorage();
    const kept = initialized.documents.find((document) => document.id === existing.id);
    expect([kept?.rows, kept?.cols]).toEqual([20, 20]);
    expect(boardFromDocument(kept!).valueAt(19, 19)).toBe(drawn.valueAt(19, 19));

    // 初回起動で編み図が一つも無いときに作る最初の編み図も、新しい大きさにする。
    await clearStorage();
    const firstLaunch = await initializeStorage();
    expect(firstLaunch.documents.map((document) => [document.rows, document.cols])).toEqual([[150, 60]]);
  });

  it('persists a 1000x1000 board and restores its packed cells', async () => {
    const document = await createDocument('最大盤面', 1, 1);
    const board = new Board(1000, 1000);
    board.place(0, 0, 'knit', '#123456', false);
    board.place(999, 999, 'purl', '#abcdef', false);

    await saveDocument(document, board);
    const stored = (await listDocuments()).find((item) => item.id === document.id);

    expect(stored).toBeDefined();
    expect(stored!.cells.byteLength).toBe(1000 * 1000 * Uint32Array.BYTES_PER_ELEMENT);
    const restored = boardFromDocument(stored!);
    expect(restored.valueAt(0, 0)).toBe(board.valueAt(0, 0));
    expect(restored.valueAt(999, 999)).toBe(board.valueAt(999, 999));
  });
});

describe('background color', () => {
  it('saves the chosen ground with the chart and leaves new charts without one', async () => {
    const created = await createDocument('地の色', 1, 1);
    expect(created).not.toHaveProperty('backgroundColor');
    await saveDocument({ ...created, backgroundColor: '#1e1e1e' }, new Board(1, 1));
    const saved = (await listDocuments()).find((item) => item.id === created.id);
    expect(saved?.backgroundColor).toBe('#1e1e1e');
  });

  it('round-trips the ground through a .knit backup', async () => {
    const created = await createDocument('地の色の書き出し', 1, 1);
    await saveDocument({ ...created, backgroundColor: '#808080' }, new Board(1, 1));
    const backup = await exportBackup([created.id]);
    const payload = JSON.parse(strFromU8(gunzipSync(new Uint8Array(await backup.arrayBuffer())))) as { documents: Array<{ backgroundColor?: string }> };
    expect(payload.documents[0].backgroundColor).toBe('#808080');
    const restored = await importBackup(backup);
    expect(restored.documents[0].backgroundColor).toBe('#808080');
  });

  it('restores a chart with a broken ground as a white-ground chart', async () => {
    const restored = await importBackup(backupBlob({
      format: 'knitting-editor', version: 2, stitchCatalogVersion: STITCH_CATALOG_VERSION,
      documents: [
        { ...documentPayload('壊れた地の色'), backgroundColor: 'url(javascript:alert(1))' },
        { ...documentPayload('大文字の地の色'), backgroundColor: '#1E1E1E' },
        documentPayload('地の色なし'),
      ],
      blocks: [],
    }));
    expect(restored.documents[0]).not.toHaveProperty('backgroundColor');
    expect(restored.documents[1].backgroundColor).toBe('#1e1e1e');
    expect(restored.documents[2]).not.toHaveProperty('backgroundColor');
  });
});

/** 壊れたファイルや`.knit`以外のファイルでは、ライブラリやブラウザの英語のエラーをそのまま見せない。 */
describe('unreadable backups', () => {
  const japanese = /^[^A-Za-z]*(\.knit[^A-Za-z]*)?$/;

  it('explains in Japanese that a file which is not gzip cannot be read', async () => {
    const random = new Uint8Array(4096).map((_, index) => (index * 97 + 13) & 0xff);
    await expect(importBackup(new Blob([random]))).rejects.toThrow(UNREADABLE_BACKUP_MESSAGE);
    await expect(importBackup(new Blob(['{"format":"knitting-editor"}']))).rejects.toThrow(UNREADABLE_BACKUP_MESSAGE);
    expect(UNREADABLE_BACKUP_MESSAGE).toMatch(japanese);
  });

  it('explains in Japanese that a gzip file without valid JSON cannot be read', async () => {
    await expect(importBackup(new Blob([gzipSync(strToU8('{"format": '))]))).rejects.toThrow(UNREADABLE_BACKUP_MESSAGE);
  });

  it('rejects JSON that is not an object without a browser error', async () => {
    for (const value of ['null', '42', '"text"', '[]']) {
      await expect(importBackup(new Blob([gzipSync(strToU8(value))]))).rejects.toThrow('対応していないバックアップ形式です');
    }
  });

  it('reports broken cell data in Japanese when the base64 cannot be decoded', async () => {
    await expect(importBackup(backupBlob({
      format: 'knitting-editor', version: 2, stitchCatalogVersion: STITCH_CATALOG_VERSION,
      documents: [{ name: '壊れたbase64', rows: 1, cols: 1, cells: '***' }], blocks: [],
    }))).rejects.toThrow('盤面データが破損しています');
  });

  it('keeps the reason when the decompressed data exceeds the limit', async () => {
    // 1MiBのゼロを圧縮したgzipを、上限を超える数だけつなげる（gzipは複数をつなげて1つにできる）。
    // 256MiBを一度に圧縮するより速い。
    const member = gzipSync(new Uint8Array(1024 * 1024), { level: 1 });
    const count = BACKUP_LIMITS.maxDecompressedBytes / (1024 * 1024) + 1;
    const huge = new Uint8Array(member.byteLength * count);
    for (let index = 0; index < count; index++) huge.set(member, index * member.byteLength);
    await expect(importBackup(new Blob([huge]))).rejects.toThrow('解凍後のバックアップが大きすぎます');
  }, 20_000);
});


describe('backup pipeline', () => {
  it('reads only the requested document and keeps all-document export complete', async () => {
    const first = await createDocument('個別対象', 2, 2);
    await createDocument('対象外', 2, 2);
    const getAll = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    const get = vi.spyOn(IDBObjectStore.prototype, 'get');
    try {
      const blob = await exportBackup([first.id]);
      expect(getAll).not.toHaveBeenCalled();
      expect(get.mock.calls.map(([key]) => key)).toEqual([first.id]);
      const result = await importBackup(blob);
      expect(result.documents.map((item) => item.name)).toEqual(['個別対象（復元）']);
      const all = JSON.parse(strFromU8(gunzipSync(new Uint8Array(await (await exportBackup()).arrayBuffer()))));
      expect(all.documents.length).toBe((await listDocuments()).length);
    } finally { getAll.mockRestore(); get.mockRestore(); }
  });

  it('rolls back asynchronous write failures without an unhandled transaction rejection', async () => {
    const existing = await createDocument('既存を保護', 1, 1);
    const before = await listDocuments();
    const original = IDBObjectStore.prototype.put;
    let writes = 0;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (this.name === 'documents' && ++writes === 2) return this.add({ ...value, id: existing.id });
      return original.call(this, value, key);
    });
    try {
      await expect(importBackup(backupBlob({ format: 'knitting-editor', version: 2,
        documents: [documentPayload('追加1'), documentPayload('追加2')], blocks: [] })))
        .rejects.toMatchObject({ name: 'ConstraintError' });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(await listDocuments()).toEqual(before);
      // Vitest自身も未処理の拒否を検出して失敗する。
    } finally { spy.mockRestore(); }
  });
});


/** 指定した設定キーへの書き込みを、既存キーへのaddにして非同期に失敗させる。 */
function failSettingWrite(key: string) {
  const original = IDBObjectStore.prototype.put;
  return vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, storeKey) {
    if (this.name === 'settings' && (value as { key?: string }).key === key) return this.add({ key: 'activeDocumentId', value: 'x' });
    return original.call(this, value, storeKey);
  });
}

describe('document creation transactions', () => {
  it('rolls back a new chart when making it the open chart fails', async () => {
    const existing = await createDocument('作成前から開いている編み図', 1, 1);
    const before = await listDocuments();
    const spy = failSettingWrite('activeDocumentId');
    try {
      await expect(createDocument('作られない編み図', 1, 1)).rejects.toMatchObject({ name: 'ConstraintError' });
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally { spy.mockRestore(); }
    expect(await listDocuments()).toEqual(before);
    expect(await getSetting('activeDocumentId')).toBe(existing.id);
  });

  it('adds a chart only while its marker is unset, opening it and setting the marker together', async () => {
    const board = new Board(1, 2);
    board.place(0, 1, 'knit', '#123456', false);
    const before = (await listDocuments()).length;

    const created = await createDocumentOnce('testMarker:once', '一度だけの編み図', board);
    expect(created).toMatchObject({ name: '一度だけの編み図', rows: 1, cols: 2 });
    expect(boardFromDocument(created!).cells).toEqual(board.cells);
    expect(await getSetting('activeDocumentId')).toBe(created!.id);
    expect(await getSetting('testMarker:once')).toBe(true);

    expect(await createDocumentOnce('testMarker:once', '一度だけの編み図', board)).toBeUndefined();
    expect((await listDocuments()).length).toBe(before + 1);
  });

  it('adds one chart when two callers race for the same marker', async () => {
    const before = (await listDocuments()).length;
    const results = await Promise.all([
      createDocumentOnce('testMarker:race', '同時の編み図', new Board(1, 1)),
      createDocumentOnce('testMarker:race', '同時の編み図', new Board(1, 1)),
    ]);
    expect(results.filter((item) => item !== undefined)).toHaveLength(1);
    expect((await listDocuments()).length).toBe(before + 1);
  });

  it('leaves nothing behind when setting the marker fails, so a retry adds exactly one chart', async () => {
    const existing = await createDocument('失敗前から開いている編み図', 1, 1);
    const before = await listDocuments();
    const spy = failSettingWrite('testMarker:failure');
    try {
      await expect(createDocumentOnce('testMarker:failure', '失敗する編み図', new Board(1, 1)))
        .rejects.toMatchObject({ name: 'ConstraintError' });
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally { spy.mockRestore(); }
    expect(await listDocuments()).toEqual(before);
    expect(await getSetting('activeDocumentId')).toBe(existing.id);
    expect(await getSetting('testMarker:failure')).toBeUndefined();

    expect(await createDocumentOnce('testMarker:failure', '失敗する編み図', new Board(1, 1))).toBeDefined();
    expect((await listDocuments()).length).toBe(before.length + 1);
  });
});

it.each(['delete', 'record'] as const)('handles an asynchronous settings failure during %s', async (operation) => {
  const existing = await createDocument('失敗時に保持', 1, 1);
  await recordBackup([existing.id], 123);
  const originalPut = IDBObjectStore.prototype.put;
  const originalDelete = IDBObjectStore.prototype.delete;
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    if (operation === 'record' && this.name === 'settings') return this.add(value);
    return originalPut.call(this, value, key);
  });
  const remove = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (this: IDBObjectStore, key) {
    if (operation === 'delete' && this.name === 'settings') return this.add({ key: lastBackupKey(existing.id), value: 456 }) as unknown as IDBRequest<undefined>;
    return originalDelete.call(this, key);
  });
  try {
    await expect(operation === 'delete' ? deleteDocument(existing.id) : recordBackup([existing.id], 456))
      .rejects.toMatchObject({ name: 'ConstraintError' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await listDocuments()).some((item) => item.id === existing.id)).toBe(true);
    expect(await getLastBackupAt(existing.id)).toBe(123);
  } finally { put.mockRestore(); remove.mockRestore(); }
});

it('線を保存・複製・バックアップ復元し、空のときは項目を省く', async () => {
  const source = await createDocument('線', 8, 4);
  const board = boardFromDocument(source);
  board.addLine(1, 0, 4);
  const saved = await saveDocument(source, board);
  expect(saved.guideLines).toEqual(board.lines);
  expect(boardFromDocument(saved).lines).toEqual(board.lines);
  const { duplicateDocument } = await import('./database');
  const copy = await duplicateDocument(saved.id);
  expect(copy.guideLines).toEqual(board.lines);
  const block = board.createBlock({ top: 0, left: 0, bottom: 7, right: 3 }, '線のブロック');
  await saveBlock(block);
  const restored = await importBackup(await exportBackup());
  expect(restored.documents.find((doc) => doc.name === '線（復元）')?.guideLines).toEqual(board.lines);
  expect((await listBlocks()).find((item) => item.name === '線のブロック（復元）')?.lines).toEqual(board.lines);
  board.eraseLinesAt(2, 1);
  const empty = await saveDocument(saved, board);
  expect(empty).not.toHaveProperty('guideLines');
});

it('文書とブロックの不正な線は読み込みを失敗させず捨てる', async () => {
  const valid = { col: 1, top: 0, bottom: 4 };
  const lines = [valid, { ...valid, top: 2 }, { ...valid, bottom: 1 }, { ...valid, top: 4 }, { ...valid, bottom: 9 }, { ...valid, col: '1' }];
  const result = await importBackup(backupBlob({
    format: 'knitting-editor', version: 2, stitchCatalogVersion: 4,
    documents: [{ name: '不正な線', rows: 8, cols: 4, cells: packedCells(Array.from({ length: 32 }, () => 0)), guideLines: lines }],
    blocks: [{ name: '不正な線', rows: 8, cols: 4, anchors: [], lines }],
  }));
  expect(result.documents[0].guideLines).toEqual([valid]);
  expect(boardFromDocument({ ...result.documents[0], guideLines: lines as never }).lines).toEqual([valid]);
  expect((await listBlocks()).find((block) => block.name === '不正な線（復元）')?.lines).toEqual([valid]);
});

it('IndexedDBからブロックの線を読むときも正規化する', async () => {
  const line = { col: 0, top: 0, bottom: 3 };
  const block = { id: crypto.randomUUID(), name: '線の正規化', rows: 5, cols: 2, anchors: [], createdAt: Date.now(), lines: [line, { ...line, bottom: 1 }, { ...line, top: 1 }] };
  await saveBlock(block);
  expect((await listBlocks()).find((item) => item.id === block.id)?.lines).toEqual([line]);
});
