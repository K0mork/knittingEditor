import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, vi } from 'vitest';
import { Board } from '../model/Board';
import * as database from '../storage/database';
import { useEditorController, type EditorController } from './useEditorController';

declare global { var IS_REACT_ACT_ENVIRONMENT: boolean | undefined; }
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

export let root: Root;
export let container: HTMLDivElement;
export let editor: EditorController;
export let source: database.ChartDocument;
export let confirmResult = true;
export const track = vi.fn();
export const saveFile = vi.fn(async () => ({ saved: Promise.resolve(undefined) }));
export const askConfirm = vi.fn(async () => confirmResult);
export let savedBlock: ReturnType<Board['createBlock']>;
export const quota = new DOMException('test quota', 'QuotaExceededError');

export function setConfirmResult(value: boolean): void {
  confirmResult = value;
}

export function setEditor(value: EditorController): void {
  editor = value;
}

/** 編集画面のフックを同じ初期データとモックで動かすための準備を登録する。 */
export function setUpEditorControllerTest(): void {
  beforeEach(async () => {
    track.mockClear();
    saveFile.mockReset();
    saveFile.mockResolvedValue({ saved: Promise.resolve(undefined) });
    confirmResult = true;
    askConfirm.mockClear();
    for (const document of await database.listDocuments()) await database.deleteDocument(document.id);
    for (const block of await database.listBlocks()) await database.deleteBlock(block.id);
    source = await database.createDocument('元の編み図', 4, 4);
    const other = await database.createDocument('別の編み図', 4, 4);
    await database.setSetting('activeDocumentId', source.id);
    savedBlock = database.boardFromDocument(source).createBlock({ top: 0, left: 0, bottom: 0, right: 0 }, '保存したブロック');
    await database.saveBlock(savedBlock);
    container = document.createElement('div');
    document.body.append(container);
    function Probe() {
      editor = useEditorController({
        autosaveDelayMs: 60_000,
        initialize: async () => ({ documents: [source, other], activeId: source.id, blocks: [savedBlock] }),
        platform: { saveFile },
        askText: async () => '変更した名前',
        askConfirm,
        analytics: { track, trackFirstEdit: vi.fn() },
      });
      return null;
    }
    await act(async () => { root = createRoot(container); root.render(<Probe />); });
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.restoreAllMocks();
  });
}

export async function edit() {
  await act(async () => {
    editor.session.board!.resize(5, 6);
    editor.session.board!.place(0, 0, 'knit', '#123456');
    editor.edits.changed();
    editor.session.setBackgroundColor('#808080');
  });
}
