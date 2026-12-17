import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import * as storage from '../storage/database';
import { SAVE_RESULT_UNKNOWN } from '../platform';
import { useEditorController, type EditorController } from './useEditorController';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.restoreAllMocks());

const DAY = 24 * 60 * 60 * 1000;

/**
 * 10日前に更新した古い編み図と9日前に更新した新しい編み図を用意し、古い方を開く。
 * どちらも書き出したことはなく、勧めが出る古さにしてある。
 */
async function editor() {
  const tag = crypto.randomUUID();
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(now - 10 * DAY);
  const older = await storage.createDocument(`古い${tag}`, 2, 2);
  clock.mockReturnValue(now - 9 * DAY);
  const newer = await storage.createDocument(`新しい${tag}`, 2, 2);
  clock.mockRestore();
  const saveFile = vi.fn(async (_blob: Blob, _name: string) => SAVE_RESULT_UNKNOWN);
  const container = document.createElement('div');
  const root = createRoot(container);
  let current!: EditorController;
  function Probe() {
    current = useEditorController({
      initialize: async () => ({ documents: [newer, older], activeId: older.id, blocks: [] }),
      // 未保存のケースで、書き出すまでに自動保存が走らないようにする。
      autosaveDelayMs: 60_000,
      platform: { saveFile }, askText: async () => null, askConfirm: async () => false,
    });
    return null;
  }
  await act(async () => { root.render(<Probe />); });
  return { get current() { return current; }, tag, older, newer, saveFile,
    async close() { await act(async () => root.unmount()); } };
}

type View = Awaited<ReturnType<typeof editor>>;

async function exportAll(view: View) {
  await act(async () => { await view.current.backups.backup(true); });
  return view.saveFile.mock.calls[0][0];
}

async function restore(view: View, blob: Blob) {
  await act(async () => { await view.current.backups.restore(new File([blob], 'knitting-editor-backup.knit', { type: 'application/gzip' })); });
  return view.current.session.documents
    .filter((item) => item.name.includes(view.tag) && item.name.endsWith('（復元）'))
    .map((item) => ({ name: item.name, updatedAt: item.updatedAt, item }));
}

/** 開いている編み図の記録を読み終えたうえで、最後の書き出し日時と勧めの有無を返す。 */
async function reminderOf(view: View) {
  await vi.waitFor(() => expect(view.current.backups.backupReminder.loaded).toBe(true));
  return { lastBackupAt: view.current.backups.backupReminder.lastBackupAt, kind: view.current.backups.backupReminder.kind };
}

it('keeps the stored date and order of the unedited open chart from an all-data export to a restore', async () => {
  const view = await editor();
  try {
    const exportedAt = Date.now();
    const blob = await exportAll(view);

    // 書き出しの記録は今の時刻。開いている編み図の古い更新日時で記録すると、新しい方に勧めが出直す。
    for (const id of [view.older.id, view.newer.id]) {
      expect(await storage.getLastBackupAt(id)).toBeGreaterThanOrEqual(exportedAt);
    }
    expect(await reminderOf(view)).toEqual({ lastBackupAt: expect.any(Number), kind: undefined });
    expect(view.current.backups.backupReminder.lastBackupAt).toBeGreaterThanOrEqual(exportedAt);
    await act(async () => { await view.current.charts.switchDocument(view.newer); });
    expect(view.current.session.activeDocument?.id).toBe(view.newer.id);
    const newerReminder = await reminderOf(view);
    expect(newerReminder.kind).toBeUndefined();
    expect(newerReminder.lastBackupAt).toBeGreaterThanOrEqual(exportedAt);

    // 復元しても元の更新日時と順序のまま。開いていた古い編み図は先頭へ移らない。
    expect(await restore(view, blob)).toEqual([
      { name: `${view.newer.name}（復元）`, updatedAt: view.newer.updatedAt, item: expect.anything() },
      { name: `${view.older.name}（復元）`, updatedAt: view.older.updatedAt, item: expect.anything() },
    ]);
    expect(view.current.notices.message).toContain('件の編み図を復元しました');
  } finally { await view.close(); }
});

it('exports unsaved edits of the open chart as its newest update and restores them first', async () => {
  const view = await editor();
  try {
    await act(async () => {
      view.current.session.board!.place(0, 1, 'knit', '#123456', false);
      view.current.edits.changed();
    });
    expect(view.current.session.dirty).toBe(true);
    const exportedAt = Date.now();
    const blob = await exportAll(view);
    const finishedAt = Date.now();
    // 書き出しは保存を待たない。未保存の編集は書き出した時点の更新として退避する。
    expect(view.current.session.dirty).toBe(true);
    for (const id of [view.older.id, view.newer.id]) {
      expect(await storage.getLastBackupAt(id)).toBeGreaterThanOrEqual(exportedAt);
    }
    expect((await reminderOf(view)).kind).toBeUndefined();

    // 復元は先に編集を保存する。復元した編み図では、編集した古い編み図が先頭になる。
    const restored = await restore(view, blob);
    expect(view.current.session.dirty).toBe(false);
    expect(restored.map((item) => item.name)).toEqual([`${view.older.name}（復元）`, `${view.newer.name}（復元）`]);
    expect(restored[0].updatedAt).toBeGreaterThanOrEqual(exportedAt);
    expect(restored[0].updatedAt).toBeLessThanOrEqual(finishedAt);
    expect(restored[1].updatedAt).toBe(view.newer.updatedAt);
    expect(storage.boardFromDocument(restored[0].item).valueAt(0, 1)).not.toBe(0);
    // 書き出した盤面を後から保存しても、記録はその保存の日時まで進み、勧めは出直さない。
    await vi.waitFor(async () => {
      const stored = (await storage.listDocuments()).find((item) => item.id === view.older.id)!;
      expect(await storage.getLastBackupAt(view.older.id)).toBeGreaterThanOrEqual(stored.updatedAt);
    });
  } finally { await view.close(); }
});
