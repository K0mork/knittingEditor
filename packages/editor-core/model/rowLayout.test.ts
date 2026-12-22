import { describe, expect, it } from 'vitest';
import { Board, sameRowLayout } from './Board';
import { BoardHistory } from './BoardHistory';

describe('Board.rowLayout', () => {
  it('keeps the identity of the rows that remain when rows are added or removed at the edges', () => {
    const board = new Board(4, 3);
    const [a, b, c, d] = board.rowLayout;
    board.resize(5, 3);
    expect(board.rowLayout.slice(0, 4)).toEqual([a, b, c, d]);
    board.resize(6, 3, 1, 0);
    expect(board.rowLayout.slice(1, 5)).toEqual([a, b, c, d]);
    expect(new Set(board.rowLayout).size).toBe(6);
    board.resize(4, 3, -2, 0);
    expect(board.rowLayout.slice(0, 3)).toEqual([b, c, d]);
  });

  it('gives an inserted row a number that was never used, even after a removal', () => {
    const board = new Board(3, 3);
    const [a, b, c] = board.rowLayout;
    board.removeRow(1);
    expect(board.rowLayout).toEqual([a, c]);
    board.insertRow(1);
    expect(board.rowLayout[0]).toBe(a);
    expect(board.rowLayout[2]).toBe(c);
    expect([a, b, c]).not.toContain(board.rowLayout[1]);
  });

  it('does not change for column edits, drawing, clearing or a refused size', () => {
    const board = new Board(3, 3);
    const layout = board.rowLayout;
    board.insertColumn(1);
    board.removeColumn(0);
    board.resize(3, 6);
    board.place(0, 0, 'knit', '#000000');
    board.clear();
    expect(() => board.resize(0, 3)).toThrow();
    expect(() => new Board(1, 3).removeRow(0)).toThrow();
    expect(board.rowLayout).toBe(layout);
  });

  it('returns to the same rows with undo and redo', () => {
    const board = new Board(3, 3);
    const history = new BoardHistory(board);
    const before = board.rowLayout;
    board.removeRow(1);
    history.record(board);
    const after = board.rowLayout;
    board.place(0, 0, 'knit', '#000000');
    history.record(board);
    history.undo(board);
    expect(sameRowLayout(board.rowLayout, after)).toBe(true);
    history.undo(board);
    expect(board.rowLayout).toEqual(before);
    history.redo(board);
    expect(board.rowLayout).toEqual(after);
  });

  it('records a change of rows even when the size stays the same', () => {
    const board = new Board(3, 3);
    const history = new BoardHistory(board);
    const before = board.rowLayout;
    board.removeRow(2);
    board.insertRow(0);
    expect(history.record(board)).toBe(true);
    history.undo(board);
    expect(board.rowLayout).toEqual(before);
  });
});
