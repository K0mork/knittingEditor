import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAVE_RESULT_UNKNOWN } from '../platform';
import { createDocument, exportBackup, initializeStorage, listBlocks, listDocuments, setSetting, type ChartDocument } from '../storage/database';
import { EditorView } from './EditorView';
import { useEditorController, type EditorController } from './useEditorController';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const DELAYED = '端末内データの準備に時間がかかっています。';

beforeAll(() => {
  // jsdomにはResizeObserverとCanvas描画が無い。盤面の描画はこのテストの対象外。
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

describe('initialization that finishes after the delay notice', () => {
  let container: HTMLDivElement;
  let root: Root;
  let editor: EditorController;
  let existing: ChartDocument;
  let notifyDelayed: (message: string) => void;
  let finish: () => void;
  let failure: Error | undefined;

  beforeEach(async () => {
    existing = await createDocument(`開いていた編み図-${crypto.randomUUID()}`, 4, 4);
    await setSetting('activeDocumentId', existing.id);
    failure = undefined;
    const gate = new Promise<void>((resolve) => { finish = resolve; });
    function Host() {
      editor = useEditorController({
        initialize: async (onDelayed) => {
          notifyDelayed = onDelayed;
          const initialized = { ...await initializeStorage(), blocks: await listBlocks() };
          await gate;
          if (failure) throw failure;
          return initialized;
        },
        platform: { saveFile: async () => SAVE_RESULT_UNKNOWN },
        askText: async () => null,
        askConfirm: async () => false,
      });
      return <EditorView editor={editor} renderTitle={(status) => <p>{status}</p>} backupNote="案内" />;
    }
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => { root.render(<Host />); });
    expect(container.textContent).toBe('編み図を読み込んでいます…');
    await act(async () => { notifyDelayed(DELAYED); });
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(`編み図を読み込めませんでした：${DELAYED}再読み込み`);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function waitUntil(condition: () => boolean) {
    await vi.waitFor(async () => {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(condition()).toBe(true);
    });
  }

  it('opens the chart without a reload', async () => {
    finish();
    await waitUntil(() => container.querySelector('.app-shell') !== null);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(editor.session.activeDocument?.id).toBe(existing.id);
  });

  it('shows the actual reason when the preparation fails later', async () => {
    failure = new Error('保存領域を開けません');
    finish();
    await waitUntil(() => container.textContent!.includes('保存領域を開けません'));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('編み図を読み込めませんでした：保存領域を開けません再読み込み');
    expect(container.querySelector('.app-shell')).toBeNull();
  });

  it('keeps the chart restored while waiting, and lists every chart', async () => {
    const file = new File([await exportBackup([existing.id])], 'backup.knit', { type: 'application/gzip' });
    await act(async () => { await editor.backups.restore(file); });
    const restored = editor.session.activeDocument!;
    expect(restored.name).toBe(`${existing.name}（復元）`);

    finish();
    await waitUntil(() => container.querySelector('.app-shell') !== null);
    expect(editor.session.activeDocument?.id).toBe(restored.id);
    expect(editor.session.documents.map((item) => item.id).sort()).toEqual((await listDocuments()).map((item) => item.id).sort());
    expect(editor.session.documents.some((item) => item.id === restored.id)).toBe(true);
  });
});
