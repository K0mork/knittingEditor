import { describe, expect, it, vi } from 'vitest';
import { Board } from '../model/Board';
import type { KnitRows } from '../model/knitProgress';
import { KnitProgressStore } from './knitProgressStore';

function setUp(stored: KnitRows = {}) {
  const storage = {
    read: vi.fn(async (_id: string): Promise<KnitRows> => stored),
    write: vi.fn(async (_id: string, _rows: KnitRows): Promise<void> => undefined),
  };
  const board = new Board(20, 2);
  return { storage, board, store: new KnitProgressStore(board, 'a', storage) };
}

describe('KnitProgressStore', () => {
  it('reads once for simultaneous requests and writes nothing that did not change', async () => {
    const { storage, store } = setUp({ pro: 12, trial: 4 });
    await Promise.all([store.load(), store.load()]);
    await store.load();
    expect(storage.read).toHaveBeenCalledOnce();
    expect(await store.flush()).toBe(true);
    expect(storage.write).not.toHaveBeenCalled();
  });

  it('writes only the record that moved', async () => {
    const { storage, store } = setUp({ pro: 80, trial: 4 });
    await store.load();
    store.progress.moveTo('trial', 5);
    expect(await store.flush()).toBe(true);
    expect(storage.write.mock.calls).toEqual([['a', { trial: 5 }]]);
  });

  it('offers only the row numbers that differ from what is stored', async () => {
    const { store } = setUp({ pro: 12, trial: 4 });
    await store.load();
    expect(store.rowsToSave()).toBeUndefined();
    store.progress.moveTo('trial', 5);
    expect(store.rowsToSave()).toEqual({ trial: 5 });
  });

  it('keeps the rows loaded by a save when a separate load finishes later', async () => {
    const { storage, board, store } = setUp({ pro: 12 });
    let release!: (rows: KnitRows) => void;
    storage.read.mockImplementationOnce(() => new Promise<KnitRows>((resolve) => { release = resolve; }));
    const loading = store.load();
    board.resize(21, 2);
    store.progress.follow(board.rowLayout);
    store.applyStoredRows({ pro: 12 });
    release({ pro: 12 });
    expect(await loading).toBe(true);
    expect(store.progress.rows()).toEqual({ pro: 13 });
    // 読み込みが済んだ後は、保存側が古い値で上書きしない。
    store.applyStoredRows({ pro: 4 });
    expect(store.progress.rows()).toEqual({ pro: 13 });
  });

  it('does not write back a stored row beyond the board until the row moves', async () => {
    const { storage, store } = setUp({ pro: 80 });
    await store.load();
    expect(store.progress.row('pro')).toBe(20);
    await store.flush();
    expect(storage.write).not.toHaveBeenCalled();
  });

  it('writes the latest row once after rows sent while writing', async () => {
    const { storage, store } = setUp();
    await store.load();
    let release!: () => void;
    storage.write.mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }));
    store.progress.moveTo('pro', 2);
    const first = store.flush();
    store.progress.moveTo('pro', 3);
    store.progress.moveTo('pro', 4);
    const last = store.flush();
    release();
    expect(await first).toBe(true);
    expect(await last).toBe(true);
    expect(storage.write.mock.calls.map(([, rows]) => rows)).toEqual([{ pro: 2 }, { pro: 4 }]);
    store.progress.moveTo('pro', 5);
    await store.flush();
    expect(storage.write).toHaveBeenLastCalledWith('a', { pro: 5 });
  });

  it('keeps an unsaved row after a failed write and writes it next time', async () => {
    const { storage, store } = setUp();
    await store.load();
    storage.write.mockRejectedValueOnce(new Error('quota'));
    store.progress.moveTo('pro', 6);
    expect(await store.flush()).toBe(false);
    expect(store.progress.row('pro')).toBe(6);
    expect(await store.flush()).toBe(true);
    expect(storage.write).toHaveBeenLastCalledWith('a', { pro: 6 });
  });

  it('offers no rows to save until they are read, and reads again after a failure', async () => {
    const { storage, board, store } = setUp({ pro: 12 });
    storage.read.mockRejectedValueOnce(new Error('unreadable'));
    expect(await store.load()).toBe(false);
    expect(store.rowsToSave()).toBeUndefined();
    expect(await store.flush()).toBe(true);
    expect(storage.write).not.toHaveBeenCalled();
    board.resize(21, 2);
    store.progress.follow(board.rowLayout);
    expect(await store.load()).toBe(true);
    expect(store.rowsToSave()).toEqual({ pro: 13 });
  });

  it('keeps rows only in memory without a storage', async () => {
    const store = new KnitProgressStore(new Board(20, 2), 'a');
    expect(await store.load()).toBe(true);
    store.progress.moveTo('pro', 3);
    expect(await store.flush()).toBe(true);
    expect(store.rowsToSave()).toBeUndefined();
    expect(store.progress.row('pro')).toBe(3);
  });
});
