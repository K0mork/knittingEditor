import 'fake-indexeddb/auto';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createDocument, getLastBackupAt } from '@knitting-editor/editor-core/storage/database';
import { disableCanvas } from '@knitting-editor/editor-core/util/canvas.test-helper';
import { createTestRoot, waitUntil } from '@knitting-editor/editor-core/util/reactRoot.test-helper';
import App from './App';
import { NATIVE_EXPORT_FINISHED_EVENT } from './nativeBridge';

describe('native share result in the editor', () => {
  it.each(['completed', 'cancelled', 'error'] as const)('%s controls the notice and backup date', async (status) => {
    const canvas = disableCanvas();
    const chart = await createDocument(`share-${status}`);
    const postMessage = vi.fn();
    window.webkit = { messageHandlers: { knittingEditor: { postMessage } } };
    const { container, render, unmount } = createTestRoot();
    const click = async (label: string) => {
      const button = Array.from(container.querySelectorAll('button')).find((item) => item.textContent === label);
      expect(button).toBeDefined();
      await act(async () => { button!.click(); });
    };
    try {
      await render(<App />);
      await waitUntil(() => container.querySelector('.app-shell') !== null);
      await click('出力');
      await click('この編み図を書き出す');
      await waitUntil(() => postMessage.mock.calls.some(([message]) => message.type === 'exportFile'));
      const { id } = postMessage.mock.calls.find(([message]) => message.type === 'exportFile')![0];
      const finish = () => window.dispatchEvent(new CustomEvent(NATIVE_EXPORT_FINISHED_EVENT, {
        detail: { id, saved: status === 'completed', status },
      }));
      await act(async () => { finish(); finish(); });
      if (status === 'completed') {
        let recorded: number | undefined;
        await waitUntil(() => { void getLastBackupAt(chart.id).then((value) => { recorded = value; }); return recorded !== undefined; });
        expect(recorded).toBeGreaterThan(0);
      } else {
        expect(await getLastBackupAt(chart.id)).toBeUndefined();
      }
      expect(container.textContent?.includes('共有に失敗しました。もう一度共有を試してください。')).toBe(status === 'error');
    } finally {
      await unmount();
      canvas.mockRestore();
      delete window.webkit;
    }
  });
});
