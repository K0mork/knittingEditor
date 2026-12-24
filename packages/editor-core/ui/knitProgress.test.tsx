import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KnitAccess } from '../model/knitProgress';
import * as database from '../storage/database';
import { useEditorController, type EditorController } from './useEditorController';
import { KNIT_ROW_SAVE_ERROR_MESSAGE } from './useKnitRow';

declare global { var IS_REACT_ACT_ENVIRONMENT: boolean | undefined; }
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let editor: EditorController;
let access: KnitAccess | undefined;
let first: database.ChartDocument;
let second: database.ChartDocument;
let show: () => void;

/** アプリの起動。端末内のデータはそのまま、画面の状態だけを新しくする。 */
async function launch() {
  function Probe() {
    editor = useEditorController({
      autosaveDelayMs: 60_000,
      initialize: async () => ({ ...await database.initializeStorage(), blocks: [] }),
      platform: { saveFile: async () => ({ saved: Promise.resolve(undefined) }) },
      askText: async () => null, askConfirm: async () => true,
      knitAccess: access,
    });
    return null;
  }
  root = createRoot(document.createElement('div'));
  show = () => root!.render(<Probe />);
  await act(async () => show());
  await vi.waitFor(async () => {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(editor.session.board).toBeDefined();
  });
}
async function quit() {
  await act(async () => root?.unmount());
  root = undefined;
}
const knit = () => act(async () => { expect(await editor.knitting.enter()).toBe(true); });
const stopKnitting = () => act(async () => { editor.knitting.exit(); });
const step = (action: () => void) => act(async () => { action(); expect(await editor.knitting.saveRow()).toBe(true); });
const open = async (id: string) => {
  const chart = editor.session.documents.find((item) => item.id === id)!;
  await act(async () => { expect(await editor.charts.switchDocument(chart)).toBe('switched'); });
};
const edit = (change: () => void) => act(async () => { change(); editor.edits.changed(); });
const next = (times: number) => step(() => { for (let press = 0; press < times; press++) editor.knitting.nextRow(); });
/** 段番号（下から）の段を消す・その段の上に足す。盤面設定の「指定位置」と同じ。 */
const removeRow = (row: number) => edit(() => { const board = editor.session.board!; board.removeRow(board.rows - row); });
const insertRow = (row: number) => edit(() => { const board = editor.session.board!; board.insertRow(board.rows - row); });
const save = () => act(async () => { expect(await editor.session.saveNow()).toBe('saved'); });

beforeEach(async () => {
  access = 'pro';
  first = await database.createDocument('編み図A', 20, 4);
  second = await database.createDocument('編み図B', 30, 4);
  await database.setSetting('activeDocumentId', first.id);
  await launch();
});
afterEach(async () => {
  await quit();
  vi.restoreAllMocks();
  for (const document of await database.listDocuments()) await database.deleteDocument(document.id);
});

describe('resuming the last knitted row', () => {
  it('resumes each chart from its own row after switching charts and restarting the app', async () => {
    await knit();
    expect(editor.knitting.row).toBe(1);
    await next(11);
    expect(editor.knitting.row).toBe(12);
    await stopKnitting();
    await open(second.id);
    await knit();
    expect(editor.knitting.row).toBe(1);
    await next(4);
    await stopKnitting();
    await open(first.id);
    await knit();
    expect(editor.knitting.row).toBe(12);
    await quit();
    await launch();
    await knit();
    expect(editor.knitting.row).toBe(12);
    await stopKnitting();
    await open(second.id);
    await knit();
    expect(editor.knitting.row).toBe(5);
  });

  it('follows rows added and removed in the editor, with undo and redo, and after a restart', async () => {
    await knit();
    await next(11);
    await stopKnitting();
    await insertRow(11);
    await knit();
    expect(editor.knitting.row).toBe(13);
    await stopKnitting();
    await act(async () => editor.edits.undo());
    await removeRow(12);
    await knit();
    expect(editor.knitting.row).toBe(11);
    await stopKnitting();
    await act(async () => editor.edits.undo());
    expect(editor.knitting.row).toBe(12);
    await act(async () => editor.edits.redo());
    expect(editor.knitting.row).toBe(11);
    await save();
    await quit();
    await launch();
    await knit();
    expect(editor.knitting.row).toBe(11);
    expect(editor.knitting.totalRows).toBe(19);
  });

  it('saves the moved row in the same write as the board', async () => {
    await database.saveKnitRows(first.id, { pro: 12, trial: 4 });
    await quit();
    await launch();
    await insertRow(1);
    expect(await database.getKnitRows(first.id)).toEqual({ pro: 12, trial: 4 });
    await save();
    expect((await database.listDocuments()).find((item) => item.id === first.id)!.rows).toBe(21);
    expect(await database.getKnitRows(first.id)).toEqual({ pro: 13, trial: 5 });
  });

  it('saves the board with the followed row without waiting for a separate load', async () => {
    await database.saveKnitRows(first.id, { pro: 12 });
    await quit();
    const read = database.getKnitRows;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(database, 'getKnitRows').mockImplementationOnce(async (id) => {
      const rows = await read(id);
      await gate;
      return rows;
    });
    await launch();
    await insertRow(1);
    let saving!: Promise<unknown>;
    await act(async () => { saving = editor.session.saveNow(); });
    let outcome: unknown;
    try {
      await act(async () => {
        outcome = await Promise.race([saving, new Promise((resolve) => setTimeout(() => resolve('waiting'), 50))]);
      });
      expect(outcome).toBe('saved');
      expect((await database.listDocuments()).find((item) => item.id === first.id)!.rows).toBe(21);
      expect(await database.getKnitRows(first.id)).toEqual({ pro: 13 });
    } finally {
      await act(async () => { release(); await saving; });
    }
    // 遅れて終わった読み込みが、保存で読み込んだ段番号を上書きしない。
    expect(editor.session.knitProgress?.progress.rows()).toEqual({ pro: 13 });
    expect(editor.knitting.row).toBe(13);
  });

  it('saves the followed rows of a conflict copy under the new chart id', async () => {
    await database.saveKnitRows(first.id, { pro: 12, trial: 4 });
    await quit();
    await launch();
    await edit(() => editor.session.board!.place(0, 0, 'knit', '#123456'));
    await database.renameDocument(first.id, '別のタブの名前');
    await act(async () => {
      expect(await editor.session.saveNow()).toBe('saved');
    });
    const savedId = editor.session.activeDocument?.id;
    expect(savedId).toBeDefined();
    expect(savedId).not.toBe(first.id);
    expect(await database.getKnitRows(savedId!)).toEqual({ pro: 12, trial: 4 });
    expect(await database.getKnitRows(first.id)).toEqual({ pro: 12, trial: 4 });
  });

  it('writes followed rows to a conflict copy when the separate load failed', async () => {
    await database.saveKnitRows(first.id, { pro: 12 });
    await quit();
    const read = vi.spyOn(database, 'getKnitRows').mockRejectedValue(new Error('unreadable'));
    let savedId: string | undefined;
    try {
      await launch();
      await edit(() => editor.session.board!.place(0, 0, 'knit', '#123456'));
      await database.renameDocument(first.id, '別のタブの名前');
      await act(async () => {
        expect(await editor.session.saveNow()).toBe('saved');
      });
      savedId = editor.session.activeDocument?.id;
      expect(savedId).toBeDefined();
      expect(savedId).not.toBe(first.id);
    } finally { read.mockRestore(); }
    expect(await database.getKnitRows(savedId!)).toEqual({ pro: 12 });
    expect(await database.getKnitRows(first.id)).toEqual({ pro: 12 });
  });

  it('does not write row numbers that did not change with the board', async () => {
    await database.saveKnitRows(first.id, { pro: 12, trial: 4 });
    await quit();
    await launch();
    await act(async () => { expect(await editor.session.knitProgress!.load()).toBe(true); });
    await edit(() => editor.session.board!.place(0, 0, 'knit', '#123456'));
    const originalPut = IDBObjectStore.prototype.put;
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      return originalPut.call(this, value, key);
    });
    try {
      await save();
      const rowWrites = put.mock.calls.filter(([value]) => {
        const rowKey = (value as { key?: string }).key;
        return rowKey === `knitProgress:${first.id}` || rowKey === `knitTrialProgress:${first.id}`;
      });
      expect(rowWrites).toEqual([]);
    } finally { put.mockRestore(); }
    expect(await database.getKnitRows(first.id)).toEqual({ pro: 12, trial: 4 });
  });

  it('keeps the purchased row while the purchase is not confirmed', async () => {
    await database.saveKnitRows(first.id, { pro: 18 });
    await quit();
    access = 'trial';
    await launch();
    await knit();
    expect(editor.knitting.row).toBe(1);
    await next(4);
    expect(await database.getKnitRows(first.id)).toEqual({ pro: 18, trial: 5 });
    access = 'pro';
    await act(async () => show());
    expect(editor.knitting.row).toBe(18);
    await quit();
    access = 'trial';
    await launch();
    await knit();
    expect(editor.knitting.row).toBe(5);
    expect(await database.getKnitRows(first.id)).toEqual({ pro: 18, trial: 5 });
  });

  it('leaves no record behind when the chart is deleted or copied', async () => {
    await knit();
    await next(3);
    await stopKnitting();
    await act(async () => { await editor.charts.duplicateChart(editor.session.activeDocument!); });
    const copy = editor.session.documents.find((item) => item.name === '編み図Aのコピー')!;
    expect(await database.getKnitRows(copy.id)).toEqual({});
    await act(async () => { await editor.charts.deleteChart(editor.session.activeDocument!); });
    expect(editor.session.documents.some((item) => item.id === first.id)).toBe(false);
    expect(await database.getKnitRows(first.id)).toEqual({});
  });

  it('keeps knitting and explains once when the row cannot be saved', async () => {
    await knit();
    await act(async () => { await editor.knitting.saveRow(); });
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    await act(async () => { editor.knitting.nextRow(); expect(await editor.knitting.saveRow()).toBe(false); });
    expect(editor.knitting.row).toBe(2);
    expect(editor.notices.message).toBe(KNIT_ROW_SAVE_ERROR_MESSAGE);
    put.mockRestore();
    await act(async () => { expect(await editor.knitting.saveRow()).toBe(true); });
    expect(await database.getKnitRows(first.id)).toEqual({ pro: 2 });
  });

  it('stores the followed row right after a save that could not read it', async () => {
    await database.saveKnitRows(first.id, { pro: 12 });
    await quit();
    const load = vi.spyOn(database, 'getKnitRows').mockRejectedValueOnce(new Error('unreadable'));
    const originalGet = IDBObjectStore.prototype.get;
    let failures = 0;
    const read = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, key) {
      if (this.name !== 'settings' || key !== `knitProgress:${first.id}` || failures > 0) return originalGet.call(this, key);
      failures += 1;
      const request = { onerror: undefined as ((event: Event) => void) | undefined };
      void Promise.resolve().then(() => request.onerror?.(new Event('error', { cancelable: true })));
      return request as unknown as IDBRequest;
    });
    try {
      await launch();
      await insertRow(1);
      await save();
      expect(failures).toBe(1);
      await vi.waitFor(async () => { expect(await database.getKnitRows(first.id)).toEqual({ pro: 13 }); });
    } finally { read.mockRestore(); load.mockRestore(); }
    // 開き直しても、段を足した後の同じ段から始まる。
    await quit();
    await launch();
    await act(async () => { expect(await editor.session.knitProgress!.load()).toBe(true); });
    expect(editor.session.knitProgress!.progress.rows()).toEqual({ pro: 13 });
  });

  it('saves the chart even when the stored row cannot be read, and follows the row once it can', async () => {
    await database.saveKnitRows(first.id, { pro: 12 });
    await quit();
    const load = vi.spyOn(database, 'getKnitRows').mockRejectedValue(new Error('unreadable'));
    const originalGet = IDBObjectStore.prototype.get;
    const read = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, key) {
      if (this.name !== 'settings' || key !== `knitProgress:${first.id}`) return originalGet.call(this, key);
      const request = { onerror: undefined as ((event: Event) => void) | undefined };
      void Promise.resolve().then(() => request.onerror?.(new Event('error', { cancelable: true })));
      return request as unknown as IDBRequest;
    });
    try {
      await launch();
      await insertRow(1);
      await save();
      expect((await database.listDocuments()).find((item) => item.id === first.id)!.rows).toBe(21);
    } finally { read.mockRestore(); load.mockRestore(); }
    // 読めなかった記録は、消しも書き換えもしない。
    expect(await database.getKnitRows(first.id)).toEqual({ pro: 12 });
    await edit(() => editor.session.board!.place(0, 0, 'knit', '#123456'));
    await save();
    expect(await database.getKnitRows(first.id)).toEqual({ pro: 13 });
    await knit();
    expect(editor.knitting.row).toBe(13);
  });

  it('stores nothing in the Web version', async () => {
    await quit();
    access = undefined;
    await launch();
    await insertRow(1);
    await save();
    expect(await database.getKnitRows(first.id)).toEqual({});
  });

  it('uses the trial range when the host does not pass knitAccess', async () => {
    await quit();
    access = undefined;
    await launch();
    await knit();
    await next(11);
    expect(editor.knitting.row).toBe(10);
    expect(editor.knitting.lockedRow).toBe(11);
    expect(editor.knitting.active).toBe(true);
    await stopKnitting();
    expect(editor.knitting.lockedRow).toBeUndefined();
  });
});
