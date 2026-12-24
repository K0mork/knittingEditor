import { describe, expect, it } from 'vitest';
import { Board } from './Board';
import { BoardHistory } from './BoardHistory';
import { KnitProgress, knitRowLimit, type KnitRows } from './knitProgress';

/** 段番号（下から）で段を足す・消す盤面。画面の「指定位置」と同じ数え方。 */
function knit(rows: number, stored: KnitRows) {
  const board = new Board(rows, 2);
  const history = new BoardHistory(board);
  const progress = new KnitProgress(board.rowLayout);
  progress.load(stored);
  const edit = (change: () => void) => { change(); history.record(board); progress.follow(board.rowLayout); };
  return {
    board, progress,
    row: () => progress.row('pro'),
    addBelow: (row: number) => edit(() => board.insertRow(board.rows - row + 1)),
    remove: (...targets: number[]) => { for (const row of targets) edit(() => board.removeRow(board.rows - row)); },
    resize: (nextRows: number, offset = 0) => edit(() => board.resize(nextRows, 2, offset, 0)),
    undo: () => { history.undo(board); progress.follow(board.rowLayout); },
    redo: () => { history.redo(board); progress.follow(board.rowLayout); },
  };
}

describe('KnitProgress', () => {
  it('follows the row when a row is added below it and ignores rows added above', () => {
    const chart = knit(20, { pro: 12 });
    chart.addBelow(12);
    expect(chart.row()).toBe(13);
    chart.addBelow(20);
    expect(chart.row()).toBe(13);
    chart.resize(chart.board.rows + 1);
    expect(chart.row()).toBe(14);
    chart.resize(chart.board.rows + 1, 1);
    expect(chart.row()).toBe(14);
  });

  it('steps back to the previous row when the row is removed and returns with undo and redo', () => {
    const chart = knit(20, { pro: 12 });
    chart.remove(12);
    expect(chart.row()).toBe(11);
    chart.undo();
    expect(chart.row()).toBe(12);
    chart.redo();
    expect(chart.row()).toBe(11);
  });

  it('keeps stepping back while consecutive rows are removed and undoes them one by one', () => {
    const chart = knit(20, { pro: 12 });
    chart.remove(12, 11, 10);
    expect(chart.row()).toBe(9);
    chart.undo();
    expect(chart.row()).toBe(10);
    chart.undo();
    expect(chart.row()).toBe(11);
    chart.undo();
    expect(chart.row()).toBe(12);
  });

  it('uses the nearest remaining row below when several rows disappear at once', () => {
    const chart = knit(20, { pro: 12 });
    chart.resize(8, -12);
    expect(chart.row()).toBe(8);
    chart.undo();
    expect(chart.row()).toBe(12);
  });

  it('moves to the first row when no row remains below', () => {
    const chart = knit(5, { pro: 1 });
    chart.remove(1);
    expect(chart.row()).toBe(1);
    chart.addBelow(1);
    expect(chart.row()).toBe(2);
    chart.undo();
    chart.undo();
    expect(chart.row()).toBe(1);
    const bottom = knit(5, { pro: 2 });
    bottom.resize(3);
    expect(bottom.row()).toBe(1);
  });

  it('uses a row inserted between the removed row and the one before it', () => {
    const chart = knit(20, { pro: 12 });
    chart.remove(12);
    chart.undo();
    chart.addBelow(12);
    expect(chart.row()).toBe(13);
    chart.remove(13);
    expect(chart.row()).toBe(12);
  });

  it('follows the row chosen after a removal instead of the removed row', () => {
    const chart = knit(20, { pro: 12 });
    chart.remove(12);
    chart.progress.moveTo('pro', 15);
    chart.undo();
    expect(chart.row()).toBe(16);
  });

  it('follows both records whatever the access is', () => {
    const chart = knit(20, { pro: 12, trial: 5 });
    chart.addBelow(3);
    expect(chart.progress.rows()).toEqual({ pro: 13, trial: 6 });
    chart.remove(6);
    expect(chart.progress.rows()).toEqual({ pro: 12, trial: 5 });
  });

  it('keeps the trial record inside the free rows and brings it back with undo', () => {
    const chart = knit(20, { trial: 10 });
    chart.addBelow(1);
    expect(chart.progress.rows()).toEqual({ trial: 10 });
    chart.undo();
    expect(chart.progress.rows()).toEqual({ trial: 10 });
    chart.resize(4, -16);
    expect(chart.progress.rows()).toEqual({ trial: 4 });
  });

  it('starts from the first row, and from the tried row once after a purchase', () => {
    const chart = knit(20, {});
    expect(chart.progress.row('pro')).toBe(1);
    expect(chart.progress.rows()).toEqual({});
    chart.progress.begin('trial');
    chart.progress.moveTo('trial', 7);
    expect(chart.progress.row('pro')).toBe(7);
    chart.progress.begin('pro');
    chart.progress.moveTo('pro', 9);
    expect(chart.progress.rows()).toEqual({ pro: 9, trial: 7 });
    // 既にある購入済みの記録は、試用の段で上書きしない。
    chart.progress.moveTo('trial', 3);
    chart.progress.begin('pro');
    expect(chart.progress.rows()).toEqual({ pro: 9, trial: 3 });
    expect(chart.progress.row('trial')).toBe(3);
  });

  it('applies edits made before the stored rows are read', () => {
    const board = new Board(20, 2);
    const progress = new KnitProgress(board.rowLayout);
    const edit = (change: () => void) => { change(); progress.follow(board.rowLayout); };
    edit(() => board.insertRow(20));
    edit(() => board.removeRow(board.rows - 13));
    expect(progress.loaded).toBe(false);
    expect(progress.load({ pro: 12 })).toEqual({ pro: 12 });
    // 1段目の下に足して13段目になり、その段を消したので12段目へ戻る。
    expect(progress.row('pro')).toBe(12);
  });

  it('shows the last row for a stored row beyond the board and ignores broken records', () => {
    expect(knit(8, { pro: 30 }).row()).toBe(8);
    expect(knit(8, { pro: 0 }).row()).toBe(1);
    const broken = knit(8, { pro: Number.NaN, trial: 2.5 });
    expect(broken.progress.rows()).toEqual({});
  });

  it('clamps a stored trial row to the free rows before following row changes', () => {
    const chart = knit(20, { trial: 15 });
    expect(chart.progress.rows()).toEqual({ trial: 10 });
    expect(chart.progress.row('trial')).toBe(10);
    chart.remove(10);
    // 保存された15段目をそのまま追うと、表示は10段目でも追従先がずれる。
    expect(chart.progress.rows()).toEqual({ trial: 9 });
    expect(chart.progress.row('trial')).toBe(9);
  });
});

describe('knitRowLimit', () => {
  it('opens every row after a purchase and up to ten rows before it', () => {
    expect(knitRowLimit(80, 'pro')).toBe(80);
    expect(knitRowLimit(80, 'trial')).toBe(10);
    expect(knitRowLimit(6, 'trial')).toBe(6);
  });
});
