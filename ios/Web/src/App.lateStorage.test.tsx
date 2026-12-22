import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as storage from '@knitting-editor/editor-core/storage/database';
import App, { STORAGE_INITIALIZATION_TIMEOUT_MS } from './App';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const realSetTimeout = globalThis.setTimeout;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('opens the editor when the local data becomes ready after the time limit', async () => {
  const chart = await storage.createDocument('遅れて開く編み図', 4, 4);
  const initializeStorage = storage.initializeStorage;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  vi.spyOn(storage, 'initializeStorage').mockImplementation(async () => { await gate; return initializeStorage(); });

  await act(async () => { root.render(<App />); });
  await act(async () => { await vi.advanceTimersByTimeAsync(STORAGE_INITIALIZATION_TIMEOUT_MS - 1); });
  expect(container.textContent).toBe('編み図を読み込んでいます…');
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(container.querySelector('[role="alert"]')?.textContent)
    .toBe('編み図を読み込めませんでした：端末内データの準備が10秒以内に完了しませんでした。再読み込みを試してください。再読み込み');

  release();
  for (let attempt = 0; attempt < 100 && !container.querySelector('.app-shell'); attempt++) {
    await act(async () => { await new Promise((resolve) => realSetTimeout(resolve, 10)); });
  }
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.querySelector('.app-document-name')?.textContent).toContain(chart.name);
});
