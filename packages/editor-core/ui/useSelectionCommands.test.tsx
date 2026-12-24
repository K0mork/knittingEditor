import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EditorAnalytics } from '../analytics';
import { Board, type PatternBlock } from '../model/Board';
import { useSelectionCommands, type SelectionCommands } from './useSelectionCommands';

declare global { var IS_REACT_ACT_ENVIRONMENT: boolean | undefined; }
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function renderSelection(locked: boolean) {
  const board = new Board(2, 2);
  board.place(0, 0, 'knit', '#123456');
  const selection = { top: 0, left: 0, bottom: 0, right: 0 };
  const copiedBlock: PatternBlock = board.createBlock(selection, 'コピー');
  const options = {
    analytics: { track: vi.fn(), trackFirstEdit: vi.fn() } as unknown as EditorAnalytics,
    board,
    selection,
    copiedBlock,
    changed: vi.fn(),
    notify: vi.fn(),
    announce: vi.fn(),
    startPaste: vi.fn(),
    setSelection: vi.fn(),
    setMode: vi.fn(),
    setPanel: vi.fn(),
    locked,
  };
  let commands!: SelectionCommands;
  function Probe() {
    commands = useSelectionCommands(options);
    return null;
  }
  root = createRoot(document.createElement('div'));
  act(() => root!.render(<Probe />));
  return { board, options, commands: () => commands };
}

describe('useSelectionCommands', () => {
  it('ignores erase and paste while locked even with a selection and a copied block', async () => {
    const ui = renderSelection(true);
    const before = ui.board.valueAt(0, 0);
    act(() => ui.commands().eraseSelection());
    expect(ui.board.valueAt(0, 0)).toBe(before);
    expect(ui.options.changed).not.toHaveBeenCalled();
    expect(ui.options.setSelection).not.toHaveBeenCalled();
    expect(ui.options.notify).not.toHaveBeenCalled();

    for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ...modifier })); });
    }
    expect(ui.options.startPaste).not.toHaveBeenCalled();
    expect(ui.options.setMode).not.toHaveBeenCalled();
  });

  it('erases and starts paste when unlocked', async () => {
    const ui = renderSelection(false);
    act(() => ui.commands().eraseSelection());
    expect(ui.board.valueAt(0, 0)).toBe(0);
    expect(ui.options.changed).toHaveBeenCalledOnce();
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true })); });
    expect(ui.options.startPaste).toHaveBeenCalledOnce();
  });
});
