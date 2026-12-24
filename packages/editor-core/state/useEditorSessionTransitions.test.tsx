import 'fake-indexeddb/auto';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import * as database from '../storage/database';
import { useEditorController, type EditorController } from '../ui/useEditorController';
import { createTestRoot } from '../util/reactRoot.test-helper';

async function renderEditor() {
  const source = await database.createDocument('元の編み図', 4, 4);
  const other = await database.createDocument('別の編み図', 4, 4);
  const { render, unmount: removeRoot } = createTestRoot();
  let editor!: EditorController;
  function Probe() {
    editor = useEditorController({
      initialize: async () => ({ documents: [source, other], activeId: source.id, blocks: [] }),
      autosaveDelayMs: 60_000,
      platform: { saveFile: async () => ({ saved: Promise.resolve(undefined) }) },
      askText: async () => '新しい名前',
      askConfirm: async () => true,
    });
    return null;
  }
  await render(<Probe />);
  return { source, other, get editor() { return editor; },
    async unmount() { await removeRoot(); vi.restoreAllMocks(); } };
}

it.each(['session', 'controller'] as const)('keeps edits and history during the active setting write through %s', async (entry) => {
  const view = await renderEditor();
  const board = view.editor.session.board!;
  const original = database.setSetting;
  let release!: () => void;
  vi.spyOn(database, 'setSetting').mockImplementationOnce(async (...args) => {
    await new Promise<void>((resolve) => { release = resolve; });
    return original(...args);
  });
  try {
    let switching!: Promise<unknown>;
    await act(async () => { switching = entry === 'session'
      ? view.editor.session.switchDocument(view.other) : view.editor.charts.switchDocument(view.other); });
    await act(async () => {
      board.place(0, 0, 'knit', '#123456');
      view.editor.session.changed();
      view.editor.session.commitEdit();
    });
    await act(async () => { release(); expect(await switching).toBe('pending'); });
    expect(view.editor.session.activeDocument?.id).toBe(view.source.id);
    expect(view.editor.session.board).toBe(board);
    expect(view.editor.session.canUndo).toBe(true);
    expect(view.editor.session.dirty).toBe(true);
    await act(async () => { expect(await view.editor.session.saveNow()).toBe('saved'); });
    const saved = (await database.listDocuments()).find((item) => item.id === view.source.id)!;
    expect(new Uint32Array(saved.cells)[0]).toBe(board.valueAt(0, 0));
    await act(async () => {
      await view.editor.session.switchDocument(view.other);
      await view.editor.session.switchDocument(saved);
    });
    expect(view.editor.session.board!.valueAt(0, 0)).toBe(board.valueAt(0, 0));
  } finally { await view.unmount(); }
});

it.each(['autosave', 'background'] as const)('explains why a switch stops when the %s it waited for fails', async (trigger) => {
  const view = await renderEditor();
  const board = view.editor.session.board!;
  let fail!: () => void;
  vi.spyOn(database, 'saveDocument').mockImplementationOnce(() => new Promise((_resolve, reject) => {
    fail = () => reject(new DOMException('test quota', 'QuotaExceededError'));
  }));
  try {
    await act(async () => {
      board.place(0, 0, 'knit', '#123456');
      view.editor.session.changed();
      view.editor.session.commitEdit();
    });
    let saving!: Promise<unknown>;
    let switching!: Promise<unknown>;
    await act(async () => { saving = view.editor.session.saveNow(trigger); });
    await act(async () => { switching = view.editor.charts.switchDocument(view.other); });
    expect(view.editor.notices.message).toBe('');
    await act(async () => {
      fail();
      expect(await saving).toBe('failed');
      expect(await switching).toBe('failed');
    });
    expect(view.editor.notices.message).toBe('変更を保存できませんでした。バックアップを書き出してください。');
    // 止めた切り替えは、未保存の盤面と履歴を残す。
    expect(view.editor.session.activeDocument?.id).toBe(view.source.id);
    expect(view.editor.session.board).toBe(board);
    expect(board.valueAt(0, 0)).not.toBe(0);
    expect(view.editor.session.canUndo).toBe(true);
    expect(view.editor.session.dirty).toBe(true);
    expect(view.editor.session.saveFailed).toBe(true);
    // 保存できるようになれば、その編集を保存してから切り替える。
    await act(async () => { expect(await view.editor.charts.switchDocument(view.other)).toBe('switched'); });
    const saved = (await database.listDocuments()).find((item) => item.id === view.source.id)!;
    expect(new Uint32Array(saved.cells)[0]).toBe(board.valueAt(0, 0));
  } finally { await view.unmount(); }
});

it.each(['draw', 'undo'] as const)('saves %s arriving while a new document is created', async (edit) => {
  const view = await renderEditor();
  const board = view.editor.session.board!;
  const original = database.createDocument;
  let started!: () => void;
  const creatingStarted = new Promise<void>((resolve) => { started = resolve; });
  let release!: () => void;
  vi.spyOn(database, 'createDocument').mockImplementationOnce(async (...args) => {
    started();
    await new Promise<void>((resolve) => { release = resolve; });
    return original(...args);
  });
  try {
    await act(async () => {
      board.place(0, 0, 'knit', '#123456');
      view.editor.session.changed();
      view.editor.session.commitEdit();
    });
    let creating!: Promise<void>;
    await act(async () => { creating = view.editor.charts.createNewDocument(); await creatingStarted; });
    await act(async () => {
      if (edit === 'undo') view.editor.session.undo();
      else {
        board.place(0, 1, 'purl', '#123456');
        view.editor.session.changed();
        view.editor.session.commitEdit();
      }
    });
    await act(async () => { release(); await creating; });
    expect(view.editor.session.activeDocument?.id).not.toBe(view.source.id);
    const saved = (await database.listDocuments()).find((item) => item.id === view.source.id)!;
    expect([...new Uint32Array(saved.cells)]).toEqual([...board.cells]);
    await act(async () => { await view.editor.charts.switchDocument(saved); });
    expect([...view.editor.session.board!.cells]).toEqual([...board.cells]);
  } finally { await view.unmount(); }
});

it('checks the current ID when applying a delayed rename without copying cells', async () => {
  const view = await renderEditor();
  try {
    await act(async () => { await view.editor.session.switchDocument(view.other); });
    const copy = vi.spyOn(view.editor.session.board!.cells, 'slice');
    await act(async () => {
      view.editor.session.applyActiveDocumentName(view.source.id, '古い編み図の名前', 100);
    });
    expect(view.editor.session.activeDocument?.name).toBe(view.other.name);
    await act(async () => {
      view.editor.session.applyActiveDocumentName(view.other.id, '現在の名前', 200);
    });
    expect(view.editor.session.activeDocument?.name).toBe('現在の名前');
    expect(copy).not.toHaveBeenCalled();
  } finally { await view.unmount(); }
});

it('builds independent active and backup snapshots with the same live content', async () => {
  const view = await renderEditor();
  try {
    await act(async () => {
      view.editor.session.board!.place(0, 0, 'knit', '#123456');
      view.editor.session.board!.addLine(1, 0, 2);
      view.editor.session.setBackgroundColor('#808080');
    });
    const active = view.editor.session.activeSnapshot()!;
    const backup = view.editor.session.backupSnapshot()!;
    expect(backup).toEqual({ ...active, updatedAt: backup.updatedAt });
    expect(active.updatedAt).toBe(view.source.updatedAt);
    expect(backup.updatedAt).toBeGreaterThanOrEqual(active.updatedAt);
    new Uint32Array(active.cells)[0] = 0;
    expect(active.guideLines![0]).not.toBe(backup.guideLines![0]);
    expect(active.guideLines![0]).not.toBe(view.editor.session.board!.lines[0]);
    expect(new Uint32Array(backup.cells)[0]).not.toBe(0);
    expect(backup.guideLines![0].col).toBe(1);
    expect(view.editor.session.board!.lines[0].col).toBe(1);
    expect(view.editor.session.board!.valueAt(0, 0)).not.toBe(0);
  } finally { await view.unmount(); }
});

it('keeps the stored update date in the backup snapshot unless the chart has unsaved edits', async () => {
  const view = await renderEditor();
  try {
    const clock = vi.spyOn(Date, 'now');
    const later = view.source.updatedAt + 60_000;
    clock.mockReturnValue(later);
    // 開いただけの編み図は保存済みの更新日時のまま書き出す。今の時刻にすると復元先の一覧で先頭へ移る（#537）。
    expect(view.editor.session.backupSnapshot()!.updatedAt).toBe(view.source.updatedAt);
    await act(async () => {
      view.editor.session.board!.place(0, 0, 'knit', '#123456');
      view.editor.session.changed();
    });
    expect(view.editor.session.backupSnapshot()!.updatedAt).toBe(later);
    await act(async () => { expect(await view.editor.session.saveNow()).toBe('saved'); });
    const saved = view.editor.session.activeDocument!;
    clock.mockReturnValue(later + 60_000);
    expect(view.editor.session.backupSnapshot()!.updatedAt).toBe(saved.updatedAt);
  } finally { await view.unmount(); }
});
