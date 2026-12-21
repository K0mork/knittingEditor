import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EditorViewProps } from '@knitting-editor/editor-core/ui/EditorView';
import type { NativeCommand } from './nativeBridge';
import { KNIT_MODE_LOCKED_MESSAGE } from './nativeCommands';
import App from './App';

const state = vi.hoisted(() => ({
  knitting: true,
  notify: vi.fn(),
  notifyState: vi.fn(),
  notifyKnitMode: vi.fn(() => true),
  createNewDocument: vi.fn(),
  runPdfExport: vi.fn(),
  chooseMode: vi.fn(),
  view: undefined as EditorViewProps | undefined,
}));

vi.mock('@knitting-editor/editor-core/ui/useEditorController', () => ({
  useEditorController: () => ({
    session: { saveNow: vi.fn(async () => 'idle'), canUndo: true, canRedo: true },
    range: { selection: undefined, eraseSelection: vi.fn() },
    notices: { notify: state.notify, busy: undefined },
    backups: { restore: vi.fn(), backup: vi.fn() },
    canvas: { zoomBoard: vi.fn() },
    charts: { createNewDocument: state.createNewDocument },
    exports: { runPngExport: vi.fn(), runPdfExport: state.runPdfExport },
    edits: { undo: vi.fn(), redo: vi.fn() },
    tools: { mode: 'draw', chooseMode: state.chooseMode },
    knitting: { active: state.knitting, enter: vi.fn(), exit: vi.fn() },
  }),
}));
vi.mock('@knitting-editor/editor-core/ui/EditorView', () => ({
  EditorView: (props: EditorViewProps) => { state.view = props; return null; },
}));
vi.mock('./nativeBridge', () => ({
  listenNativeBackupSelected: () => () => {},
  listenNativeCommand: (listener: (command: NativeCommand) => void) => {
    const handler = (event: Event) => listener((event as CustomEvent<NativeCommand>).detail);
    window.addEventListener('knittingEditorNativeCommand', handler);
    return () => window.removeEventListener('knittingEditorNativeCommand', handler);
  },
  listenNativeError: () => () => {},
  listenNativeZoom: () => () => {},
  notifyNativeCommandState: state.notifyState,
  notifyNativeKnitMode: state.notifyKnitMode,
  notifyNativeReady: () => {},
  requestNativeBackupOpen: () => false,
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
const send = (command: NativeCommand) => act(() => {
  window.dispatchEvent(new CustomEvent('knittingEditorNativeCommand', { detail: command }));
});

beforeEach(async () => {
  for (const mock of [state.notify, state.notifyState, state.createNewDocument, state.runPdfExport, state.chooseMode]) mock.mockReset();
  container = document.createElement('div');
  document.body.append(container);
  await act(async () => { root = createRoot(container); root.render(<App />); });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it('offers knit mode and reports its changes to the app', () => {
  expect(state.view?.knitting?.onActiveChange).toBe(state.notifyKnitMode);
});

it('disables undo and redo in the menu while knitting', () => {
  expect(state.notifyState).toHaveBeenLastCalledWith({ canUndo: false, canRedo: false, canEraseSelection: false });
});

it('explains why a locked menu command did nothing, but ignores a Pencil double tap', () => {
  send('newDocument');
  expect(state.createNewDocument).not.toHaveBeenCalled();
  expect(state.notify).toHaveBeenCalledWith(KNIT_MODE_LOCKED_MESSAGE);
  state.notify.mockReset();
  send('toggleEraser');
  expect(state.chooseMode).not.toHaveBeenCalled();
  expect(state.notify).not.toHaveBeenCalled();
  send('exportPdf');
  expect(state.runPdfExport).toHaveBeenCalledOnce();
});
