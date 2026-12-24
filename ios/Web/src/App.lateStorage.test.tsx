import 'fake-indexeddb/auto';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as storage from '@knitting-editor/editor-core/storage/database';
import { disableCanvas } from '@knitting-editor/editor-core/util/canvas.test-helper';
import { createTestRoot, type TestRoot } from '@knitting-editor/editor-core/util/reactRoot.test-helper';
import App, { STORAGE_INITIALIZATION_TIMEOUT_MS } from './App';

const realSetTimeout = globalThis.setTimeout;
let view: TestRoot;
let container: HTMLDivElement;

beforeEach(() => {
  disableCanvas();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  view = createTestRoot();
  container = view.container;
});

afterEach(async () => {
  await view.unmount();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('opens the editor when the local data becomes ready after the time limit', async () => {
  const chart = await storage.createDocument('遅れて開く編み図', 4, 4);
  const initializeStorage = storage.initializeStorage;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  vi.spyOn(storage, 'initializeStorage').mockImplementation(async () => { await gate; return initializeStorage(); });

  await view.render(<App />);
  await act(async () => { await vi.advanceTimersByTimeAsync(STORAGE_INITIALIZATION_TIMEOUT_MS - 1); });
  expect(container.textContent).toBe('編み図を読み込んでいます…');
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(container.querySelector('[role="alert"]')?.textContent)
    .toBe('編み図を読み込めませんでした：準備に時間がかかっています。再読み込みを試してください。再読み込み');

  release();
  for (let attempt = 0; attempt < 100 && !container.querySelector('.app-shell'); attempt++) {
    await act(async () => { await new Promise((resolve) => realSetTimeout(resolve, 10)); });
  }
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.querySelector('.app-document-name')?.textContent).toContain(chart.name);
});
