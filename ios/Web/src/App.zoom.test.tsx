import { afterEach, expect, it, vi } from 'vitest';
import { createTestRoot } from '@knitting-editor/editor-core/util/reactRoot.test-helper';
import App from './App';

const state = vi.hoisted(() => ({ zoomBoard: vi.fn(), busy: undefined as string | undefined }));
vi.mock('@knitting-editor/editor-core/ui/useEditorController', () => ({
  useEditorController: () => ({
    canvas: { zoomBoard: state.zoomBoard }, notices: { busy: state.busy },
    backups: { restore: vi.fn() }, edits: { undo: vi.fn(), redo: vi.fn() },
    range: { selection: undefined, eraseSelection: vi.fn() },
    session: { saveNow: vi.fn(), canUndo: false, canRedo: false },
    knitting: { active: false, enter: vi.fn(), exit: vi.fn(), saveRow: vi.fn(async () => true) },
  }),
}));
vi.mock('@knitting-editor/editor-core/ui/EditorView', () => ({ EditorView: () => null }));
afterEach(() => { state.zoomBoard.mockClear(); state.busy = undefined; });

it('applies native pinch and menu zoom and blocks them while busy or a modal is open', async () => {
  const { render, unmount } = createTestRoot();
  const pinch = () => window.dispatchEvent(new CustomEvent('knittingEditorNativeZoom', { detail: { factor: 1.1, x: 412.5, y: 300 } }));
  const menu = () => window.dispatchEvent(new CustomEvent('knittingEditorNativeCommand', { detail: 'zoomIn' }));
  const modal = document.createElement('section');
  modal.setAttribute('aria-modal', 'true');
  try {
    await render(<App />);
    pinch(); menu();
    expect(state.zoomBoard.mock.calls).toEqual([[1.1, { x: 412.5, y: 300 }], [1.25]]);
    document.body.append(modal);
    pinch(); menu();
    modal.remove();
    state.busy = 'バックアップを処理中';
    await render(<App />);
    pinch(); menu();
    expect(state.zoomBoard).toHaveBeenCalledTimes(2);
    state.busy = undefined;
    await render(<App />);
    pinch();
    expect(state.zoomBoard).toHaveBeenCalledTimes(3);
  } finally {
    modal.remove();
    await unmount();
  }
  pinch(); menu();
  expect(state.zoomBoard).toHaveBeenCalledTimes(3);
});
