import { afterEach, describe, expect, it, vi } from 'vitest';
import { Board } from '@knitting-editor/editor-core/model/Board';
import { defaultPngCellSize } from '@knitting-editor/editor-core/export/pngLayout';
import { isNativeCommand, listenNativeCommand, NATIVE_COMMANDS, notifyNativeCommandState, notifyNativeKnitMode } from './nativeBridge';
import {
  KNIT_MODE_LOCKED_COMMANDS, MENU_PDF_OPTIONS, nativeCommandHandlers, nativeEraseSelectionState,
  nativeHistoryState, runNativeCommand, watchTextEditing, type NativeCommandHandlers,
} from './nativeCommands';

/**
 * `window.setTimeout`で予約され、まだ実行も取り消しもされていないタイマーのID。
 * jsdomはフォーカスの処理で内部のタイマーも使うため、`vi.getTimerCount()`ではなくこれで数える。
 */
function trackWindowTimers(): Set<number> {
  const pending = new Set<number>();
  const setTimeout = window.setTimeout.bind(window);
  const clearTimeout = window.clearTimeout.bind(window);
  vi.spyOn(window, 'setTimeout').mockImplementation(((callback: () => void, delay?: number) => {
    const id = setTimeout(() => {
      pending.delete(id);
      callback();
    }, delay);
    pending.add(id);
    return id;
  }) as typeof window.setTimeout);
  vi.spyOn(window, 'clearTimeout').mockImplementation((id?: number) => {
    if (id !== undefined) pending.delete(id);
    clearTimeout(id);
  });
  return pending;
}

function fakeHandlers(): NativeCommandHandlers {
  return Object.fromEntries(NATIVE_COMMANDS.map((command) => [command, vi.fn()])) as unknown as NativeCommandHandlers;
}

afterEach(() => {
  document.body.innerHTML = '';
  delete window.webkit;
});

describe('native menu commands', () => {
  it('accepts only the commands the app menu sends', () => {
    expect(isNativeCommand('undo')).toBe(true);
    expect(isNativeCommand('exportPdf')).toBe(true);
    expect(isNativeCommand('deleteEverything')).toBe(false);
    expect(isNativeCommand({ command: 'undo' })).toBe(false);

    const listener = vi.fn();
    const remove = listenNativeCommand(listener);
    window.dispatchEvent(new CustomEvent('knittingEditorNativeCommand', { detail: 'redo' }));
    window.dispatchEvent(new CustomEvent('knittingEditorNativeCommand', { detail: 'unknown' }));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith('redo');
    remove();
    window.dispatchEvent(new CustomEvent('knittingEditorNativeCommand', { detail: 'undo' }));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('tells the app whether undo, redo and erasing the selection are available', () => {
    const postMessage = vi.fn();
    window.webkit = { messageHandlers: { knittingEditor: { postMessage } } };
    expect(notifyNativeCommandState({ canUndo: true, canRedo: false, canEraseSelection: true })).toBe(true);
    expect(postMessage).toHaveBeenCalledWith({
      version: 1, type: 'commandState', canUndo: true, canRedo: false, canEraseSelection: true,
    });
  });

  it('runs the matching editor action', () => {
    const handlers = fakeHandlers();
    for (const command of NATIVE_COMMANDS) {
      expect(runNativeCommand(command, handlers, { busy: false })).toBe('performed');
      expect(handlers[command]).toHaveBeenCalledTimes(1);
    }
  });

  it('does not start another action while exporting or restoring, but undo, redo and erasing the selection pass as with the on-screen button', () => {
    const handlers = fakeHandlers();
    for (const command of NATIVE_COMMANDS) {
      const allowedWhileBusy = command === 'undo' || command === 'redo' || command === 'eraseSelection';
      expect(runNativeCommand(command, handlers, { busy: true })).toBe(allowedWhileBusy ? 'performed' : 'blocked');
      expect(handlers[command]).toHaveBeenCalledTimes(allowedWhileBusy ? 1 : 0);
    }
  });

  it('tells the app when knit mode starts and ends', () => {
    const postMessage = vi.fn();
    window.webkit = { messageHandlers: { knittingEditor: { postMessage } } };
    expect(notifyNativeKnitMode(true)).toBe(true);
    expect(notifyNativeKnitMode(false)).toBe(true);
    expect(postMessage.mock.calls).toEqual([
      [{ version: 1, type: 'knitMode', active: true }],
      [{ version: 1, type: 'knitMode', active: false }],
    ]);
  });

  it('keeps the board and chart list unchanged in knit mode but still exports, zooms and opens the guide', () => {
    const handlers = fakeHandlers();
    for (const command of NATIVE_COMMANDS) {
      const locked = KNIT_MODE_LOCKED_COMMANDS.has(command);
      expect(runNativeCommand(command, handlers, { busy: false, knitting: true })).toBe(locked ? 'knitting' : 'performed');
      expect(handlers[command]).toHaveBeenCalledTimes(locked ? 0 : 1);
    }
    expect([...KNIT_MODE_LOCKED_COMMANDS].sort()).toEqual(['eraseSelection', 'newDocument', 'redo', 'restoreBackup', 'toggleEraser', 'undo']);
  });

  it('steps rows and leaves full screen with the keyboard commands only while knitting', () => {
    const knitting = { active: true, nextRow: vi.fn(), previousRow: vi.fn(), fullScreen: { exit: vi.fn() } };
    const editor = { edits: {}, range: {}, knitting } as unknown as Parameters<typeof nativeCommandHandlers>[0];
    const handlers = nativeCommandHandlers(editor, { requestRestore: vi.fn(), openGuide: vi.fn() });
    const run = () => (['knitNextRow', 'knitPreviousRow', 'exitKnitFullScreen'] as const)
      .map((command) => runNativeCommand(command, handlers, { busy: false, knitting: true }));
    // 段番号の入力や購入の案内を開いている間は、後ろの盤面の段を動かさない。
    document.body.innerHTML = '<section role="dialog" aria-modal="true"><input></section>';
    expect(run()).toEqual(['blocked', 'blocked', 'blocked']);
    expect(knitting.nextRow).not.toHaveBeenCalled();
    document.body.innerHTML = '';
    run();
    knitting.active = false;
    run();
    expect(knitting.nextRow).toHaveBeenCalledOnce();
    expect(knitting.previousRow).toHaveBeenCalledOnce();
    expect(knitting.fullScreen.exit).toHaveBeenCalled();
  });

  it('still undoes typing in a focused text field in knit mode', () => {
    document.body.innerHTML = '<input value="abc">';
    document.querySelector('input')!.focus();
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    const handlers = fakeHandlers();
    expect(runNativeCommand('undo', handlers, { busy: false, knitting: true })).toBe('textEditing');
    expect(execCommand).toHaveBeenCalledWith('undo');
    expect(handlers.undo).not.toHaveBeenCalled();
  });

  it('keeps a dialog in front: no command reaches the board while a button in it has focus', () => {
    document.body.innerHTML = '<section role="dialog" aria-modal="true"><button>決定</button></section>';
    document.querySelector('button')!.focus();
    const handlers = fakeHandlers();
    for (const command of NATIVE_COMMANDS) {
      expect(runNativeCommand(command, handlers, { busy: false })).toBe('blocked');
      expect(handlers[command]).not.toHaveBeenCalled();
    }
  });

  it('undoes typing instead of the board while a text field has focus', () => {
    document.body.innerHTML = '<input aria-label="入力" value="新しい編み図">';
    document.querySelector('input')!.focus();
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    const handlers = fakeHandlers();
    expect(runNativeCommand('undo', handlers, { busy: false })).toBe('textEditing');
    expect(runNativeCommand('redo', handlers, { busy: false })).toBe('textEditing');
    expect(execCommand).toHaveBeenNthCalledWith(1, 'undo');
    expect(execCommand).toHaveBeenNthCalledWith(2, 'redo');
    expect(handlers.undo).not.toHaveBeenCalled();
    expect(handlers.redo).not.toHaveBeenCalled();
  });

  it('deletes one character in a focused text field instead of erasing the board', () => {
    document.body.innerHTML = '<input aria-label="入力" value="新しい編み図">';
    document.querySelector('input')!.focus();
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    const handlers = fakeHandlers();
    expect(runNativeCommand('eraseSelection', handlers, { busy: false })).toBe('textEditing');
    expect(execCommand).toHaveBeenCalledWith('delete');
    expect(handlers.eraseSelection).not.toHaveBeenCalled();
  });

  it('uses the text field instead of the board history behind a dialog too', () => {
    document.body.innerHTML = '<section role="dialog" aria-modal="true"><button>閉じる</button><input aria-label="入力"></section>';
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    const handlers = fakeHandlers();

    document.querySelector('button')!.focus();
    expect(runNativeCommand('undo', handlers, { busy: false })).toBe('blocked');
    expect(runNativeCommand('redo', handlers, { busy: false })).toBe('blocked');
    expect(execCommand).not.toHaveBeenCalled();
    expect(handlers.undo).not.toHaveBeenCalled();
    expect(handlers.redo).not.toHaveBeenCalled();

    // モーダルが開いていても、入力欄にフォーカスがあれば文字の取り消しを優先する。
    document.querySelector('input')!.focus();
    expect(runNativeCommand('undo', handlers, { busy: false })).toBe('textEditing');
    expect(runNativeCommand('redo', handlers, { busy: false })).toBe('textEditing');
    expect(execCommand.mock.calls).toEqual([['undo'], ['redo']]);
    expect(handlers.undo).not.toHaveBeenCalled();
    expect(handlers.redo).not.toHaveBeenCalled();
  });

  it('uses the same editable-field rule as the web shortcuts', () => {
    // Web版の`useHistoryShortcuts`は、入力欄（種類を問わない）・選択欄・編集可能な要素では盤面を戻さない。
    document.body.innerHTML = '<input type="range"><select><option>1</option></select><div contenteditable="true"></div><button>決定</button>';
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    const handlers = fakeHandlers();
    for (const selector of ['input', 'select']) {
      document.querySelector<HTMLElement>(selector)!.focus();
      expect(runNativeCommand('undo', handlers, { busy: false })).toBe('textEditing');
    }
    document.querySelector('button')!.focus();
    expect(runNativeCommand('undo', handlers, { busy: true })).toBe('performed');
    expect(handlers.undo).toHaveBeenCalledTimes(1);
    expect(execCommand).toHaveBeenCalledTimes(2);
  });

  it('enables erasing the selection only while a range is selected and no field or modal takes the key', () => {
    document.body.innerHTML = '<button>決定</button><input aria-label="入力"><section role="dialog" aria-modal="true"></section>';
    const button = document.querySelector('button')!;
    const input = document.querySelector('input')!;
    const modal = document.querySelector('section')!;
    button.focus();
    expect(nativeEraseSelectionState(false)).toBe(false);
    expect(nativeEraseSelectionState(true)).toBe(false);
    modal.remove();
    expect(nativeEraseSelectionState(true)).toBe(true);
    input.focus();
    expect(nativeEraseSelectionState(true)).toBe(false);
    input.blur();
    expect(nativeEraseSelectionState(true)).toBe(true);
    // 範囲が無ければ、入力欄やモーダルの状態にかかわらず無効。
    expect(nativeEraseSelectionState(false)).toBe(false);
  });

  it('keeps undo and redo selectable in the menu while a text field has focus', async () => {
    expect(nativeHistoryState({ canUndo: false, canRedo: false }, false)).toEqual({ canUndo: false, canRedo: false });
    expect(nativeHistoryState({ canUndo: true, canRedo: false }, false)).toEqual({ canUndo: true, canRedo: false });
    expect(nativeHistoryState({ canUndo: false, canRedo: false }, true)).toEqual({ canUndo: true, canRedo: true });

    document.body.innerHTML = '<input aria-label="入力"><button>決定</button>';
    const listener = vi.fn();
    const stop = watchTextEditing(listener);
    expect(listener).toHaveBeenLastCalledWith(false);

    document.querySelector('input')!.focus();
    expect(listener).toHaveBeenLastCalledWith(true);

    // フォーカスが外れたことは、移動先が決まる次のタスクで知らせる。
    document.querySelector('button')!.focus();
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    expect(listener).toHaveBeenLastCalledWith(false);
    expect(listener).toHaveBeenCalledTimes(3);

    stop();
    document.querySelector('input')!.focus();
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('cancels the pending focus check when watching stops', () => {
    vi.useFakeTimers();
    try {
      const pending = trackWindowTimers();
      document.body.innerHTML = '<input aria-label="入力"><button>決定</button>';
      const listener = vi.fn();
      const stop = watchTextEditing(listener);
      document.querySelector('input')!.focus();
      // `focusout`で読み直しを予約した直後に`focusin`が届き、予約はまだ実行されていない。
      document.querySelector('button')!.focus();
      expect(listener.mock.calls).toEqual([[false], [true], [false]]);
      expect(pending.size).toBe(1);

      stop();
      expect(pending.size).toBe(0);
      document.querySelector('input')!.focus();
      vi.runAllTimers();
      expect(listener.mock.calls).toEqual([[false], [true], [false]]);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it('still reports focus leaving to the page after a pending check from an earlier move', () => {
    vi.useFakeTimers();
    try {
      const pending = trackWindowTimers();
      document.body.innerHTML = '<input aria-label="入力"><button>決定</button>';
      const listener = vi.fn();
      const stop = watchTextEditing(listener);
      const input = document.querySelector('input')!;
      input.focus();
      document.querySelector('button')!.focus();
      input.focus();
      expect(listener.mock.calls).toEqual([[false], [true], [false], [true]]);

      // 入力欄からページへフォーカスが外れると、移動先が決まる次のタスクで知らせる。
      input.blur();
      expect(listener).toHaveBeenCalledTimes(4);
      vi.runAllTimers();
      expect(listener).toHaveBeenLastCalledWith(false);
      expect(listener).toHaveBeenCalledTimes(5);
      expect(pending.size).toBe(0);
      stop();
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it('exports with the same defaults the save panel opens with', () => {
    const board = new Board(20, 20);
    const editor = {
      session: { board },
      charts: { createNewDocument: vi.fn(async () => {}) },
      backups: { backup: vi.fn(async () => {}) },
      exports: { runPngExport: vi.fn(async () => {}), runPdfExport: vi.fn(async () => {}) },
      edits: { undo: vi.fn(), redo: vi.fn() },
      range: { eraseSelection: vi.fn() },
      canvas: { zoomBoard: vi.fn() },
    };
    const requestRestore = vi.fn();
    const openGuide = vi.fn();
    const handlers = nativeCommandHandlers(editor as unknown as Parameters<typeof nativeCommandHandlers>[0], { requestRestore, openGuide });

    handlers.zoomIn();
    handlers.zoomOut();
    expect(editor.canvas.zoomBoard.mock.calls).toEqual([[1.25], [0.8]]);
    handlers.exportPng();
    expect(editor.exports.runPngExport).toHaveBeenCalledWith(defaultPngCellSize(board));
    handlers.exportPdf();
    expect(editor.exports.runPdfExport).toHaveBeenCalledWith(MENU_PDF_OPTIONS);
    expect(MENU_PDF_OPTIONS).toEqual({ layout: 'single', orientation: 'portrait', cellMillimeters: 5 });
    handlers.exportBackup();
    handlers.exportAllBackup();
    expect(editor.backups.backup.mock.calls).toEqual([[false], [true]]);
    handlers.newDocument();
    expect(editor.charts.createNewDocument).toHaveBeenCalledTimes(1);
    handlers.undo();
    handlers.redo();
    expect(editor.edits.undo).toHaveBeenCalledTimes(1);
    expect(editor.edits.redo).toHaveBeenCalledTimes(1);
    handlers.eraseSelection();
    expect(editor.range.eraseSelection).toHaveBeenCalledTimes(1);
    handlers.restoreBackup();
    handlers.openGuide();
    expect(requestRestore).toHaveBeenCalledTimes(1);
    expect(openGuide).toHaveBeenCalledTimes(1);
  });

  it('switches between drawing and erasing on an Apple Pencil double tap', () => {
    const editor = {
      session: { board: new Board(20, 20) },
      tools: { mode: 'draw', chooseMode: vi.fn() },
      charts: { createNewDocument: vi.fn() },
      backups: { backup: vi.fn() },
      exports: { runPngExport: vi.fn(), runPdfExport: vi.fn() },
      edits: { undo: vi.fn(), redo: vi.fn() },
      range: { eraseSelection: vi.fn() },
      canvas: { zoomBoard: vi.fn() },
    };
    const handlers = () => nativeCommandHandlers(editor as unknown as Parameters<typeof nativeCommandHandlers>[0], { requestRestore: vi.fn(), openGuide: vi.fn() });
    expect(isNativeCommand('toggleEraser')).toBe(true);
    // 描く・範囲・貼付からは消すへ、消すからは描くへ。
    for (const [mode, next] of [['draw', 'erase'], ['erase', 'draw'], ['select', 'erase'], ['paste', 'erase']] as const) {
      editor.tools.mode = mode;
      editor.tools.chooseMode.mockClear();
      handlers().toggleEraser();
      expect(editor.tools.chooseMode).toHaveBeenCalledWith(next);
    }
    // ダイアログや処理中は、ほかの操作と同じく切り替えない。
    const fake = fakeHandlers();
    expect(runNativeCommand('toggleEraser', fake, { busy: true })).toBe('blocked');
    expect(fake.toggleEraser).not.toHaveBeenCalled();
  });
});
