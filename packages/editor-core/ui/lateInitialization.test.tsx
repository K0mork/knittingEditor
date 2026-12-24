import 'fake-indexeddb/auto';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SAVE_RESULT_UNKNOWN } from '../platform';
import { createDocument, exportBackup, initializeStorage, listBlocks, listDocuments, setSetting, type ChartDocument } from '../storage/database';
import { disableCanvas } from '../util/canvas.test-helper';
import { createTestRoot, waitUntil, type TestRoot } from '../util/reactRoot.test-helper';
import { EditorView } from './EditorView';
import { useEditorController, type EditorController } from './useEditorController';

const DELAYED = '端末内データの準備に時間がかかっています。';

beforeAll(() => {
  disableCanvas();
});

describe('initialization that finishes after the delay notice', () => {
  let container: HTMLDivElement;
  let view: TestRoot;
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
    view = createTestRoot();
    container = view.container;
    await view.render(<Host />);
    expect(container.textContent).toBe('編み図を読み込んでいます…');
    await act(async () => { notifyDelayed(DELAYED); });
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(`編み図を読み込めませんでした：${DELAYED}再読み込み`);
  });

  afterEach(async () => {
    await view.unmount();
  });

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
