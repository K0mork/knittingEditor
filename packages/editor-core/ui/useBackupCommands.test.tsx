import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Board } from '../model/Board';
import { encodeBackup } from '../storage/backupCodec';
import * as database from '../storage/database';
import {
  editor, quota, setUpEditorControllerTest, source, track,
} from './editorControllerTestHarness';

setUpEditorControllerTest();

describe('restore with edits during import', () => {
  async function startRestore() {
    const file = new File([encodeBackup([source], [])], 'restore.knit');
    const original = database.importBackup;
    let release!: () => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(database, 'importBackup').mockImplementationOnce(async (file) => {
      entered();
      await gate;
      return original(file);
    });
    let restoring!: Promise<void>;
    await act(async () => {
      editor.panels.togglePanel('export');
      restoring = editor.backups.restore(file);
      await started;
    });
    expect(editor.notices.busy).toBe('バックアップを処理中');
    return { release, restoring };
  }

  async function draw(row: number) {
    await act(async () => {
      editor.session.board!.place(row, 0, 'knit', '#123456');
      editor.edits.changed();
    });
  }

  it.each(['draw', 'undo', 'unchanged'] as const)('saves %s before switching to the restored chart', async (action) => {
    await draw(0);
    const { release, restoring } = await startRestore();
    if (action === 'draw') await draw(1);
    if (action === 'undo') await act(async () => { editor.edits.undo(); });
    const expected = editor.session.activeSnapshot()!;
    await act(async () => { release(); await restoring; });
    const documents = await database.listDocuments();
    const stored = documents.find((document) => document.id === source.id)!;
    expect(new Uint32Array(stored.cells)).toEqual(new Uint32Array(expected.cells));
    expect(new Uint32Array(stored.cells).filter(Boolean)).toHaveLength(action === 'draw' ? 2 : action === 'undo' ? 0 : 1);
    const restored = documents.find((document) => document.name === `${source.name}（復元）`)!;
    expect(restored.id).not.toBe(source.id);
    expect(new Uint32Array(restored.cells).every((cell) => cell === 0)).toBe(true);
    expect(editor.session.activeDocument?.id).toBe(restored.id);
    expect(editor.panels.panel).toBeUndefined();
    expect(editor.notices.message).toBe('1件の編み図を復元しました');
    expect(track).toHaveBeenCalledWith('backup_restored', { document_count_bucket: '1' });
  });

  it.each(['failed', 'pending'] as const)('keeps the current board and reports restore success when switching is %s', async (outcome) => {
    const { release, restoring } = await startRestore();
    await draw(0);
    const board = editor.session.board;
    if (outcome === 'failed') vi.spyOn(database, 'saveDocument').mockRejectedValueOnce(quota);
    else {
      const original = database.saveDocument;
      vi.spyOn(database, 'saveDocument').mockImplementationOnce(async (document, target) => {
        const snapshot = new Board(target.rows, target.cols, target.cells);
        target.place(1, 0, 'purl', '#654321');
        editor.edits.changed();
        return original(document, snapshot);
      });
    }
    await act(async () => { release(); await restoring; });
    expect(editor.session.activeDocument?.id).toBe(source.id);
    expect(editor.session.board).toBe(board);
    expect(editor.session.board!.valueAt(0, 0)).not.toBe(0);
    expect(editor.session.dirty).toBe(true);
    expect(editor.session.canUndo).toBe(true);
    expect(editor.panels.panel).toBe('export');
    expect(editor.notices.message).toBe('1件を復元しました。編集中の編み図が未保存のため、切り替えていません。');
    expect(editor.session.documents.find((document) => document.name === `${source.name}（復元）`)).toBeDefined();
    expect((await database.listDocuments()).find((document) => document.name === `${source.name}（復元）`)).toBeDefined();
    expect(track).toHaveBeenCalledWith('backup_restored', { document_count_bucket: '1' });
    expect(editor.notices.busy).toBeUndefined();
  });

  it('points to the chart list when the restored chart cannot be opened', async () => {
    const { release, restoring } = await startRestore();
    vi.spyOn(database, 'setSetting').mockRejectedValueOnce(new Error('settings unavailable'));
    await act(async () => { release(); await restoring; });
    expect(editor.session.activeDocument?.id).toBe(source.id);
    expect(editor.notices.message).toBe('1件を復元しました。復元した編み図は「編み図」の一覧から開いてください。');
    expect(editor.session.documents.find((document) => document.name === `${source.name}（復元）`)).toBeDefined();
    expect(track).toHaveBeenCalledWith('backup_restored', { document_count_bucket: '1' });
    expect(editor.notices.busy).toBeUndefined();
  });
});
