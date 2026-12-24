import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as storage from '@knitting-editor/editor-core/storage/database';
import App from './App';
import { PRO_CONFIRMED_KEY } from './proStore';

declare global { var IS_REACT_ACT_ENVIRONMENT: boolean | undefined; }
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/** テスト用の表示価格。実際の価格は書かない。 */
const PRICE = 'テスト価格';

let container: HTMLDivElement;
let root: Root | undefined;
let posted: unknown[];
let documentId: string;

async function waitUntil(condition: () => boolean) {
  for (let attempt = 0; attempt < 150 && !condition(); attempt++) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  }
  expect(condition()).toBe(true);
}

beforeEach(async () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  window.localStorage.clear();
  window.knittingEditorDebugConfiguration = { autosaveDelayMs: 3_600_000 };
  await storage.initializeStorage();
  for (const document of await storage.listDocuments()) await storage.deleteDocument(document.id);
  for (const block of await storage.listBlocks()) await storage.deleteBlock(block.id);
  const first = await storage.createDocument('編み図A', 20, 4);
  await storage.createDocument('編み図B', 20, 4);
  await storage.setSetting('activeDocumentId', first.id);
  documentId = first.id;
  posted = [];
  window.webkit = { messageHandlers: { knittingEditor: { postMessage: (message) => { posted.push(message); } } } };
  container = document.createElement('div');
  document.body.append(container);
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  container.remove();
  delete window.webkit;
  delete window.knittingEditorDebugConfiguration;
  delete window.knittingEditorFlushPendingSave;
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function renderApp() {
  root = createRoot(container);
  await act(async () => { root!.render(<App />); });
  await waitUntil(() => container.querySelector('.app-shell') !== null && container.querySelector('.action-bar') !== null);
}

const sendStore = async (overrides: Record<string, unknown> = {}) => {
  const detail = { pro: false, displayPrice: PRICE, state: 'ready', ...overrides };
  await act(async () => { window.dispatchEvent(new CustomEvent('knittingEditorNativeStoreChanged', { detail })); });
};

const postedTypes = () => posted.map((message) => (message as { type?: string }).type);
const storePosts = () => postedTypes().filter((type) => type?.startsWith('store'));
const click = async (element: Element) => { await act(async () => { (element as HTMLElement).click(); }); };
const entry = () => container.querySelector<HTMLButtonElement>('button.knit-entry')!;
const dialog = () => container.querySelector<HTMLElement>('[role="dialog"]');
const dialogButton = (label: string) => {
  const found = [...(dialog()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((button) => button.textContent === label);
  if (!found) throw new Error(`dialog button not found: ${label}`);
  return found;
};
const dialogTitle = () => dialog()?.querySelector('h2')?.textContent;
const rowControls = () => container.querySelector('.knit-row-controls');
const currentRow = () => container.querySelector<HTMLButtonElement>('.knit-row-current')!;
const nextStep = () => container.querySelector<HTMLButtonElement>('.knit-row-controls button[aria-label="次の段へ"]')!;
const announced = () => container.querySelector('.knit-row-controls [role="status"]')?.textContent;
const toast = () => container.querySelector('.toast')?.textContent;
const storedRows = () => storage.getKnitRows(documentId);

async function enterTrial() {
  await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
  await click(entry());
  await click(dialogButton('無料で試す'));
  await waitUntil(() => rowControls() !== null);
}

async function moveToTrialLimit() {
  for (let press = 0; press < 9; press++) await click(nextStep());
  expect(announced()).toBe('10段目');
  expect(currentRow().textContent).toBe('10段 / 20段');
}

describe('App Pro trial flow', () => {
  it('subscribes before webReady and allows the trial while the state is still loading', async () => {
    // 次の描画（2回のrequestAnimationFrame）までwebReadyを送らないので、その間に状態の購読が済んでいることを見る。
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.push(callback); return frames.length; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    await renderApp();
    expect(postedTypes()).not.toContain('webReady');
    expect(entry().textContent).toBe('編む');
    expect(entry().querySelector('.knit-entry-note')).toBeNull();
    await sendStore({ pro: false, displayPrice: null, state: 'ready' });
    expect(entry().textContent).toBe('編む10段まで無料');
    for (let round = 0; round < 5 && frames.length > 0; round++) {
      const pending = frames.splice(0);
      await act(async () => { for (const frame of pending) frame(0); });
    }
    await waitUntil(() => postedTypes().includes('webReady'));
    expect(entry().getAttribute('aria-label')).toBe('編む、10段まで無料');
    await sendStore({ pro: null, displayPrice: null, state: 'loading' });

    posted.length = 0;
    await click(entry());
    expect(dialog()?.querySelector('h2')?.textContent).toBe('編み進めモード');
    expect(dialog()?.textContent).toContain('1〜10段まで無料で試せます。全段を使うにはProの買い切りが必要です。追加の定期料金はありません。現在の価格はオンラインで確認できます。');
    expect(dialog()?.textContent).toContain('購入の状態を確認しています。');
    expect(storePosts()).toEqual(['storeStatus']);
    await click(dialogButton('無料で試す'));
    await waitUntil(() => rowControls() !== null);
    expect(container.querySelector('.knit-trial-note')?.textContent).toBe('無料体験：10段まで');
    await moveToTrialLimit();
    await click(nextStep());
    await waitUntil(() => dialog() !== null);
    expect(announced()).toBe('10段目');
  });

  it('shows the entry note only for a known trial and always offers Pro purchase in the chart panel', async () => {
    await renderApp();
    await sendStore({ pro: false, displayPrice: null, state: 'ready' });
    expect(entry().textContent).toBe('編む10段まで無料');
    expect(entry().querySelector('.knit-entry-note')?.textContent).toBe('10段まで無料');
    expect(entry().getAttribute('aria-label')).toBe('編む、10段まで無料');

    await click(container.querySelector('.header-document')!);
    await waitUntil(() => container.querySelector('.documents-note button') !== null);
    const note = container.querySelector<HTMLButtonElement>('.documents-note button')!;
    expect(note.textContent).toBe('Pro（購入・復元）');
    posted.length = 0;
    await click(note);
    await waitUntil(() => dialog() !== null);
    expect(dialog()?.querySelector('h2')?.textContent).toBe('棒針編み図エディタ Pro');
    expect(storePosts()).toEqual(['storeStatus']);
    await click(dialogButton('閉じる'));
    expect(dialog()).toBeNull();

    await sendStore({ pro: true, displayPrice: null, state: 'ready' });
    expect(entry().textContent).toBe('編む');
    await click(container.querySelector<HTMLButtonElement>('.documents-note button')!);
    await waitUntil(() => dialog() !== null);
    expect(dialog()?.querySelector('#pro-dialog-description')?.textContent).toBe('Proを使えます。');
    expect([...dialog()!.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['閉じる']);
  });

  it('returns to nothing when the purchase dialog reached from the start dialog is closed', async () => {
    await renderApp();
    await sendStore({ pro: false, displayPrice: null, state: 'failed', failure: 'productUnavailable' });
    await click(entry());
    expect(dialog()?.querySelector('#pro-dialog-description')?.textContent).toContain('現在の価格はオンラインで確認できます。');
    await click(dialogButton('閉じる'));
    expect(dialog()).toBeNull();
    expect(rowControls()).toBeNull();

    await click(entry());
    posted.length = 0;
    await click(dialogButton('Proの購入・復元'));
    await waitUntil(() => dialog()?.querySelector('h2')?.textContent === '棒針編み図エディタ Pro');
    expect(storePosts()).toEqual(['storeStatus']);
    expect(dialog()?.querySelector('.pro-dialog-status')?.textContent).toBe('価格を取得できませんでした。');
    expect(dialogButton('購入').getAttribute('aria-disabled')).toBe('true');
    posted.length = 0;
    await click(dialogButton('再試行'));
    expect(storePosts()).toEqual(['storeStatus']);
    expect(storePosts()).not.toContain('storePurchasePro');
    expect(storePosts()).not.toContain('storeRestore');
    await click(dialogButton('閉じる'));
    expect(dialog()).toBeNull();
    expect(rowControls()).toBeNull();

    await click(entry());
    posted.length = 0;
    await click(dialogButton('無料で試す'));
    await waitUntil(() => rowControls() !== null);
    expect(storePosts().filter((type) => type === 'storePurchasePro' || type === 'storeRestore')).toEqual([]);
  });

  it('moves the focus into the purchase dialog when it replaces the start dialog', async () => {
    await renderApp();
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    await click(entry());
    await click(dialogButton('Proの購入・復元'));
    await waitUntil(() => document.activeElement?.closest('[role="dialog"] .app-dialog-actions') !== null);
    expect(document.activeElement?.closest('[role="dialog"]')?.textContent).toContain('棒針編み図エディタ Pro');
  });

  it('blocks native menu commands while a Pro dialog is open', async () => {
    await renderApp();
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    await click(entry());
    expect(dialog()).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(new CustomEvent('knittingEditorNativeCommand', { detail: 'newDocument' }));
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(await storage.listDocuments()).toHaveLength(2);
  });

  it('opens the purchase dialog at the trial boundary, sends buy/restore only when pressed and leaves the row on close, failure and pending', async () => {
    await renderApp();
    await enterTrial();
    await moveToTrialLimit();
    posted.length = 0;
    await click(nextStep());
    await waitUntil(() => dialog() !== null);
    expect(announced()).toBe('10段目');
    expect(currentRow().textContent).toBe('10段 / 20段');
    expect(dialog()?.querySelector('h2')?.textContent).toBe('棒針編み図エディタ Pro');
    expect(dialog()?.textContent).toContain(`価格：${PRICE}`);
    expect(storePosts()).toEqual(['storeStatus']);

    await click(dialogButton('購入'));
    expect(storePosts()).toContain('storePurchasePro');
    expect(storePosts()).not.toContain('storeRestore');
    await sendStore({ pro: false, displayPrice: PRICE, state: 'purchasing' });
    expect(dialog()?.querySelector('.pro-dialog-status')?.textContent).toBe('購入の手続き中です。');
    expect(dialogButton('購入').getAttribute('aria-disabled')).toBe('true');
    expect(dialogButton('購入を復元').getAttribute('aria-disabled')).toBe('true');
    expect(announced()).toBe('10段目');
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    expect(dialog()?.querySelector('.pro-dialog-status')?.textContent).toBe('');
    expect(announced()).toBe('10段目');
    await sendStore({ pro: false, displayPrice: PRICE, state: 'pending' });
    expect(dialog()?.querySelector('.pro-dialog-status')?.textContent).toBe('購入手続きの完了待ちです。');
    expect(announced()).toBe('10段目');
    await sendStore({ pro: false, displayPrice: PRICE, state: 'failed', failure: 'purchaseFailed' });
    expect(dialog()?.querySelector('.pro-dialog-status')?.textContent).toBe('購入できませんでした。もう一度お試しください。');
    expect(announced()).toBe('10段目');
    expect(currentRow().textContent).toBe('10段 / 20段');

    // 閉じると要求した段を忘れ、購入もされず段も動かない。
    await click(dialogButton('閉じる'));
    expect(dialog()).toBeNull();
    expect(announced()).toBe('10段目');
    posted.length = 0;
    await click(nextStep());
    await waitUntil(() => dialog() !== null);
    expect(storePosts()).toEqual(['storeStatus']);
    await click(dialogButton('購入を復元'));
    expect(storePosts()).toContain('storeRestore');
    expect(storePosts()).not.toContain('storePurchasePro');
  });

  it('moves to the requested row when Pro is confirmed without a Pro record and announces it after a purchase', async () => {
    await renderApp();
    await enterTrial();
    await moveToTrialLimit();
    await click(nextStep());
    await waitUntil(() => dialog() !== null);
    posted.length = 0;
    await click(dialogButton('購入'));
    expect(storePosts()).toEqual(['storePurchasePro']);
    await sendStore({ pro: false, displayPrice: PRICE, state: 'purchasing' });
    await sendStore({ pro: true, displayPrice: PRICE, state: 'ready' });
    await waitUntil(() => dialog() === null);
    expect(announced()).toBe('11段目');
    expect(currentRow().textContent).toBe('11段 / 20段');
    expect(toast()).toBe('Proを使えるようになりました');
    await vi.waitFor(async () => { expect(await storedRows()).toEqual({ pro: 11, trial: 10 }); });
  });

  it('does not move on a grant after the guidance was closed', async () => {
    await renderApp();
    await enterTrial();
    await moveToTrialLimit();
    await click(nextStep());
    await waitUntil(() => dialog() !== null);
    await click(dialogButton('閉じる'));
    await sendStore({ pro: true, displayPrice: PRICE, state: 'ready' });
    await waitUntil(() => announced() === '10段目');
    expect(dialog()).toBeNull();
    expect(container.querySelector('.knit-trial-note')).toBeNull();
    expect(toast()).toBe('Proを使えるようになりました');
    await vi.waitFor(async () => { expect(await storedRows()).toEqual({ pro: 10, trial: 10 }); });
  });

  it('resumes an existing Pro record instead of moving to the requested row', async () => {
    await storage.saveKnitRows(documentId, { pro: 15 });
    await renderApp();
    await enterTrial();
    await moveToTrialLimit();
    await click(nextStep());
    await waitUntil(() => dialog() !== null);
    await click(dialogButton('購入'));
    await sendStore({ pro: true, displayPrice: PRICE, state: 'ready' });
    await waitUntil(() => dialog() === null);
    expect(announced()).toBe('15段目');
    expect(currentRow().textContent).toBe('15段 / 20段');
    await vi.waitFor(async () => { expect(await storedRows()).toEqual({ pro: 15, trial: 10 }); });
  });

  it('does not announce a toast for the normal null to true launch and enters directly when Pro', async () => {
    await renderApp();
    await sendStore({ pro: true, displayPrice: null, state: 'ready' });
    expect(container.querySelector('.toast')).toBeNull();
    expect(entry().textContent).toBe('編む');
    posted.length = 0;
    await click(entry());
    await waitUntil(() => rowControls() !== null);
    expect(dialog()).toBeNull();
    expect(container.querySelector('.knit-trial-note')).toBeNull();
    for (let press = 0; press < 10; press++) await click(nextStep());
    expect(announced()).toBe('11段目');
    expect(dialog()).toBeNull();
  });

  it('returns to the trial range and locks row 11 after Pro is revoked mid-mode', async () => {
    await renderApp();
    await sendStore({ pro: true, displayPrice: null, state: 'ready' });
    await click(entry());
    await waitUntil(() => rowControls() !== null);
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    expect(announced()).toBe('1段目');
    expect(container.querySelector('.knit-trial-note')?.textContent).toBe('無料体験：10段まで');
    await moveToTrialLimit();
    await click(nextStep());
    await waitUntil(() => dialog() !== null);
    expect(announced()).toBe('10段目');
    expect(storePosts()).toEqual(['storeStatus']);
  });

  it('continues into knit mode when Pro is confirmed while the purchase dialog from the entry is open', async () => {
    await renderApp();
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    await click(entry());
    await click(dialogButton('Proの購入・復元'));
    expect(dialog()?.querySelector('h2')?.textContent).toBe('棒針編み図エディタ Pro');
    await sendStore({ pro: true, displayPrice: PRICE, state: 'ready' });
    await waitUntil(() => rowControls() !== null);
    expect(dialog()).toBeNull();
    expect(toast()).toBe('Proを使えるようになりました');
  });

  it('continues into knit mode when Pro is confirmed while the start dialog from 編む is open', async () => {
    await renderApp();
    await sendStore({ pro: false, displayPrice: null, state: 'ready' });
    await click(entry());
    expect(dialog()?.querySelector('h2')?.textContent).toBe('編み進めモード');
    await sendStore({ pro: true, displayPrice: null, state: 'ready' });
    await waitUntil(() => rowControls() !== null);
    expect(dialog()).toBeNull();
    expect(toast()).toBe('Proを使えるようになりました');
  });

  it('announces Pro when a purchase pressed while the state was still unknown completes', async () => {
    await renderApp();
    await sendStore({ pro: null, displayPrice: PRICE, state: 'ready' });
    await click(entry());
    await click(dialogButton('Proの購入・復元'));
    await click(dialogButton('購入'));
    expect(container.querySelector('.toast')).toBeNull();
    await sendStore({ pro: true, displayPrice: PRICE, state: 'ready' });
    await waitUntil(() => rowControls() !== null);
    expect(dialog()).toBeNull();
    expect(toast()).toBe('Proを使えるようになりました');
  });

  it('uses the device-local confirmed mark only to guide the restore after a refund', async () => {
    window.localStorage.setItem(PRO_CONFIRMED_KEY, '1');
    await renderApp();
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    await click(entry());
    expect(dialog()?.querySelector('#pro-dialog-description')?.textContent)
      .toContain('Proの購入が見つかりません。「Proの購入・復元」から復元できます。');
    expect([...dialog()!.querySelectorAll('.app-dialog-actions button')].map((button) => button.textContent))
      .toEqual(['無料で試す', 'Proの購入・復元', '閉じる']);
    expect(dialogButton('Proの購入・復元').className).toBe('primary');
    await click(dialogButton('Proの購入・復元'));
    expect(dialog()?.querySelector('#pro-dialog-description')?.firstElementChild?.textContent)
      .toBe('以前、この端末でProを確認しています。「購入を復元」をお試しください。');
    expect([...dialog()!.querySelectorAll('.app-dialog-actions button')].map((button) => button.textContent))
      .toEqual(['購入を復元', '閉じる']);
    expect(dialogButton('購入を復元').className).toBe('primary');

    // 復元しても見つからなければ、結果だけを示す。購入に進んで初めてProの説明と価格を出す。
    await click(dialogButton('購入を復元'));
    await sendStore({ state: 'restoring' });
    await sendStore({ state: 'ready' });
    expect(dialogTitle()).toBe('購入が見つかりませんでした');
    expect(dialog()?.textContent).not.toContain(PRICE);
    posted.length = 0;
    await click(dialogButton('購入に進む'));
    expect(dialogTitle()).toBe('棒針編み図エディタ Pro');
    expect(dialog()?.textContent).toContain('編み進めモードで、すべての段を使えます。');
    expect(dialog()?.textContent).toContain(`価格：${PRICE}`);
    expect(storePosts()).toEqual(['storeStatus']);
    await click(dialogButton('購入'));
    await sendStore({ state: 'purchasing' });
    expect(dialogTitle()).toBe('棒針編み図エディタ Pro');
    await sendStore({ pro: true, state: 'ready' });
    await waitUntil(() => rowControls() !== null);
    expect(dialog()).toBeNull();
    expect(toast()).toBe('Proを使えるようになりました');
  });

  it('shows a successful restore before continuing into knit mode', async () => {
    await renderApp();
    await sendStore();
    await click(entry());
    await click(dialogButton('Proの購入・復元'));
    await click(dialogButton('購入を復元'));
    await sendStore({ state: 'restoring' });
    await sendStore({ pro: true, state: 'restoring' });
    await sendStore({ pro: true, state: 'ready' });
    expect(dialogTitle()).toBe('購入を復元しました');
    expect(rowControls()).toBeNull();
    expect(container.querySelector('.toast')).toBeNull();
    await click(dialogButton('続ける'));
    await waitUntil(() => rowControls() !== null);
    expect(dialog()).toBeNull();
  });

  it('shows the restore result over the locked row and moves there only when Pro was restored', async () => {
    await renderApp();
    await enterTrial();
    await moveToTrialLimit();
    await click(nextStep());
    await waitUntil(() => dialog() !== null);
    await click(dialogButton('購入を復元'));
    await sendStore({ state: 'restoring' });
    await sendStore({ state: 'failed', failure: 'restoreFailed' });
    expect(dialogTitle()).toBe('購入を復元できませんでした');
    await click(dialogButton('閉じる'));
    expect(dialog()).toBeNull();
    expect(announced()).toBe('10段目');

    await click(nextStep());
    await waitUntil(() => dialog() !== null);
    // 前の失敗は、開き直した案内に残さない。
    expect(dialog()?.querySelector('.pro-dialog-status')?.textContent).toBe('');
    await click(dialogButton('購入を復元'));
    await sendStore({ state: 'restoring' });
    await sendStore({ pro: true, state: 'ready' });
    expect(dialogTitle()).toBe('購入を復元しました');
    await click(dialogButton('続ける'));
    expect(dialog()).toBeNull();
    expect(announced()).toBe('11段目');
  });

  it('does not open a result when the guidance was closed before the restore finished', async () => {
    await renderApp();
    await sendStore();
    await click(entry());
    await click(dialogButton('Proの購入・復元'));
    await click(dialogButton('購入を復元'));
    await sendStore({ state: 'restoring' });
    await click(dialogButton('閉じる'));
    await sendStore({ pro: true, state: 'ready' });
    expect(dialog()).toBeNull();
    expect(rowControls()).toBeNull();
    expect(toast()).toBe('Proを使えるようになりました');
  });

  it('does not continue into knit mode when the chart changed while the entry dialog was open', async () => {
    await renderApp();
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    await click(entry());
    await click(container.querySelector('.header-document')!);
    await waitUntil(() => container.querySelectorAll('.document-open').length === 2);
    const other = [...container.querySelectorAll<HTMLButtonElement>('.document-open')]
      .find((button) => button.querySelector('.document-name')?.textContent === '編み図B')!;
    await click(other);
    await waitUntil(() => container.querySelector('.app-document-name-text')?.textContent === '編み図B');
    await click(dialogButton('Proの購入・復元'));
    await sendStore({ pro: true, displayPrice: PRICE, state: 'ready' });
    await waitUntil(() => dialog() === null);
    expect(rowControls()).toBeNull();
    expect(toast()).toBe('Proを使えるようになりました');
  });

  it('offers only restoring on a device that has confirmed Pro before, also while the entitlement is unknown', async () => {
    window.localStorage.setItem(PRO_CONFIRMED_KEY, '1');
    await renderApp();
    await sendStore({ pro: null, displayPrice: PRICE, state: 'loading' });
    await click(entry());
    await click(dialogButton('Proの購入・復元'));
    for (const pro of [null, false] as const) {
      await sendStore({ pro, displayPrice: PRICE, state: pro === null ? 'loading' : 'ready' });
      expect(dialog()?.querySelector('#pro-dialog-description')?.textContent)
        .toContain('以前、この端末でProを確認しています。「購入を復元」をお試しください。');
      expect([...dialog()!.querySelectorAll('.app-dialog-actions button')].map((button) => button.textContent))
        .toEqual(['購入を復元', '閉じる']);
      expect(dialog()?.textContent).not.toContain(PRICE);
    }
  });

  it('switches the documents purchase dialog to restore-only when Pro is lost while it is open', async () => {
    await renderApp();
    await sendStore({ pro: true, displayPrice: PRICE, state: 'ready' });
    await click(container.querySelector('.header-document')!);
    await waitUntil(() => container.querySelector('.documents-note button') !== null);
    await click(container.querySelector<HTMLButtonElement>('.documents-note button')!);
    expect(dialog()?.querySelector('#pro-dialog-description')?.textContent).toBe('Proを使えます。');
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    expect(dialog()?.querySelector('#pro-dialog-description')?.textContent)
      .toContain('以前、この端末でProを確認しています。「購入を復元」をお試しください。');
    expect([...dialog()!.querySelectorAll('.app-dialog-actions button')].map((button) => button.textContent))
      .toEqual(['購入を復元', '閉じる']);
    expect(dialog()?.textContent).not.toContain(PRICE);
  });

  it('keeps a new dialog and its requested row when a restore result arrives from a closed dialog', async () => {
    await renderApp();
    await enterTrial();
    await moveToTrialLimit();
    await click(nextStep());
    await waitUntil(() => dialog() !== null);
    await click(dialogButton('購入を復元'));
    await sendStore({ state: 'restoring' });
    await click(dialogButton('閉じる'));
    expect(dialog()).toBeNull();
    await click(nextStep());
    await waitUntil(() => dialog() !== null);
    expect(dialogTitle()).toBe('棒針編み図エディタ Pro');
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    expect(dialogTitle()).toBe('棒針編み図エディタ Pro');
    expect(dialog()?.querySelector('.pro-dialog-status')?.textContent).toBe('');
    await click(dialogButton('購入'));
    await sendStore({ pro: true, displayPrice: PRICE, state: 'ready' });
    await waitUntil(() => dialog() === null);
    expect(announced()).toBe('11段目');
  });

  it('does not show a restore result for a restore that was running when the page loaded', async () => {
    await renderApp();
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    await click(entry());
    await click(dialogButton('Proの購入・復元'));
    expect(dialogTitle()).toBe('棒針編み図エディタ Pro');
    await sendStore({ state: 'restoring' });
    await sendStore({ state: 'ready' });
    expect(dialogTitle()).toBe('棒針編み図エディタ Pro');
    expect(dialog()?.querySelector('.pro-dialog-status')?.textContent).toBe('');
  });

  it('closes a restored result without entering the mode when Pro is lost', async () => {
    await renderApp();
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    await click(entry());
    await click(dialogButton('Proの購入・復元'));
    await click(dialogButton('購入を復元'));
    await sendStore({ state: 'restoring' });
    await sendStore({ pro: true, state: 'restoring' });
    await sendStore({ pro: true, state: 'ready' });
    expect(dialogTitle()).toBe('購入を復元しました');
    expect(rowControls()).toBeNull();
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    expect(dialog()).toBeNull();
    expect(rowControls()).toBeNull();
  });

  it('enters the stored row directly without the trial note when Pro is allowed but the price failed', async () => {
    await storage.saveKnitRows(documentId, { pro: 12 });
    await renderApp();
    await sendStore({ pro: true, displayPrice: null, state: 'failed', failure: 'productUnavailable' });
    await click(entry());
    await waitUntil(() => rowControls() !== null);
    expect(dialog()).toBeNull();
    expect(container.querySelector('.knit-trial-note')).toBeNull();
    expect(announced()).toBe('12段目');
    expect(currentRow().textContent).toBe('12段 / 20段');
  });

  it('shows only Proを使えます in the documents dialog when Pro is allowed but the price failed', async () => {
    await renderApp();
    await sendStore({ pro: true, displayPrice: null, state: 'failed', failure: 'productUnavailable' });
    await click(container.querySelector('.header-document')!);
    await waitUntil(() => container.querySelector('.documents-note button') !== null);
    await click(container.querySelector<HTMLButtonElement>('.documents-note button')!);
    await waitUntil(() => dialog() !== null);
    expect(dialog()?.querySelector('#pro-dialog-description')?.textContent).toBe('Proを使えます。');
    expect([...dialog()!.querySelectorAll('.app-dialog-actions button')].map((button) => button.textContent))
      .toEqual(['閉じる']);
    expect(dialog()?.querySelector('.pro-dialog-status')).toBeNull();
    expect(dialog()?.textContent).not.toContain('価格');
    expect(dialog()?.textContent).not.toContain('サポート');
  });

  it.each([
    ['notFound', '購入が見つかりませんでした'],
    ['failed', '購入を復元できませんでした'],
  ] as const)('does not enter the mode when closing a %s restore result opened from 編む', async (result, title) => {
    await renderApp();
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    await click(entry());
    await click(dialogButton('Proの購入・復元'));
    await click(dialogButton('購入を復元'));
    await sendStore({ state: 'restoring' });
    if (result === 'failed') await sendStore({ state: 'failed', failure: 'restoreFailed' });
    else await sendStore({ state: 'ready' });
    expect(dialogTitle()).toBe(title);
    await click(dialogButton('閉じる'));
    expect(dialog()).toBeNull();
    expect(rowControls()).toBeNull();
  });

  it('returns focus to the entry button after closing the start dialog', async () => {
    await renderApp();
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    await click(entry());
    await click(dialogButton('閉じる'));
    expect(document.activeElement).toBe(entry());
  });

  it.each([['購入の案内', ['Proの購入・復元']], ['復元の結果', ['Proの購入・復元', '購入を復元']]] as const)(
    'returns focus to the entry button after moving on to %s and closing it', async (_name, path) => {
      await renderApp();
      await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
      await click(entry());
      // 案内の中へフォーカスが移るのは、次の画面の更新のとき。
      const frame = async () => {
        await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)); });
        expect(dialog()!.contains(document.activeElement)).toBe(true);
      };
      await frame();
      for (const label of path) { await click(dialogButton(label)); await frame(); }
      if (path.length === 2) {
        await sendStore({ state: 'restoring' });
        await sendStore({ state: 'ready' });
        expect(dialogTitle()).toBe('購入が見つかりませんでした');
        await frame();
      }
      await click(dialogButton('閉じる'));
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(entry());
    },
  );

  it('returns focus to the documents button after closing the Pro dialog', async () => {
    await renderApp();
    await sendStore({ pro: false, displayPrice: PRICE, state: 'ready' });
    await click(container.querySelector('.header-document')!);
    await waitUntil(() => container.querySelector('.documents-note button') !== null);
    const note = container.querySelector<HTMLButtonElement>('.documents-note button')!;
    await click(note);
    expect(dialog()).not.toBeNull();
    await click(dialogButton('閉じる'));
    expect(document.activeElement).toBe(note);
  });

  it('returns focus to the row control after closing the guide dialog', async () => {
    await renderApp();
    await enterTrial();
    await moveToTrialLimit();
    const step = nextStep();
    await click(step);
    await waitUntil(() => dialog() !== null);
    await click(dialogButton('閉じる'));
    expect(document.activeElement).toBe(step);
  });

  it('returns focus to the row number after closing its input dialog', async () => {
    await renderApp();
    await enterTrial();
    const current = currentRow();
    await click(current);
    await waitUntil(() => container.querySelector('.app-dialog input') !== null);
    await click(dialogButton('キャンセル'));
    expect(document.activeElement).toBe(current);
  });

  it('returns focus to the row number after the purchase dialog opened from it closes', async () => {
    await renderApp();
    await enterTrial();
    await moveToTrialLimit();
    const current = currentRow();
    await click(current);
    await waitUntil(() => container.querySelector('.app-dialog input') !== null);
    const input = container.querySelector<HTMLInputElement>('.app-dialog input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '11');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(dialogButton('決定'));
    await waitUntil(() => dialogTitle() === '棒針編み図エディタ Pro');
    await click(dialogButton('閉じる'));
    expect(document.activeElement).toBe(current);
  });

  it('returns focus to the button that opened the new-chart prompt', async () => {
    await renderApp();
    await click(container.querySelector('.header-document')!);
    await waitUntil(() => container.querySelector('.panel-actions button') !== null);
    const create = container.querySelector<HTMLButtonElement>('.panel-actions button')!;
    expect(create.textContent).toBe('新しい編み図');
    await click(create);
    await waitUntil(() => container.querySelector('.app-dialog input') !== null);
    await click(dialogButton('キャンセル'));
    expect(document.activeElement).toBe(create);
  });
});
