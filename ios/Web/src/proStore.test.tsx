import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRO_CONFIRMED_KEY, useProStore, type ProStoreState } from './proStore';

declare global { var IS_REACT_ACT_ENVIRONMENT: boolean | undefined; }
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const EVENT = 'knittingEditorNativeStoreChanged';
const send = (detail: unknown) => window.dispatchEvent(new CustomEvent(EVENT, { detail }));

let root: Root | undefined;
let latest: ProStoreState;

function Probe() {
  latest = useProStore();
  return null;
}

function renderProStore() {
  root = createRoot(document.createElement('div'));
  act(() => root!.render(<Probe />));
  return { current: () => latest };
}

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  delete window.webkit;
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('useProStore', () => {
  it('starts loading as trial and treats only pro === true as pro', async () => {
    const ui = renderProStore();
    expect(ui.current().status).toEqual({ pro: null, displayPrice: null, state: 'loading' });
    expect(ui.current().access).toBe('trial');
    expect(ui.current().seenBefore).toBe(false);
    expect(ui.current().restoreResult).toBeUndefined();

    const cases: Array<[unknown, 'pro' | 'trial']> = [
      [{ pro: null, displayPrice: null, state: 'loading' }, 'trial'],
      [{ pro: false, displayPrice: '¥1', state: 'ready' }, 'trial'],
      [{ pro: null, displayPrice: null, state: 'failed', failure: 'purchaseFailed' }, 'trial'],
      [{ pro: true, displayPrice: null, state: 'failed', failure: 'productUnavailable' }, 'pro'],
      [{ pro: true, displayPrice: null, state: 'ready' }, 'pro'],
      [{ pro: false, displayPrice: '¥1', state: 'ready' }, 'trial'],
    ];
    for (const [status, access] of cases) {
      await act(async () => { send(status); });
      expect(ui.current().access, JSON.stringify(status)).toBe(access);
      expect(ui.current().status).toEqual(status);
    }
  });

  it('subscribes once when mounted and stops listening on unmount', () => {
    window.localStorage.clear();
    const originalAdd = window.addEventListener;
    const originalRemove = window.removeEventListener;
    const added: Array<[string, EventListenerOrEventListenerObject]> = [];
    const removed: Array<[string, EventListenerOrEventListenerObject]> = [];
    window.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject) => {
      added.push([type, listener]);
    }) as typeof window.addEventListener;
    window.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject) => {
      removed.push([type, listener]);
    }) as typeof window.removeEventListener;
    try {
      const ui = renderProStore();
      const storeListeners = () => added.filter(([type]) => type === EVENT);
      expect(storeListeners()).toHaveLength(1);
      act(() => root!.render(<Probe />));
      expect(storeListeners()).toHaveLength(1);
      const listener = storeListeners()[0][1];
      act(() => root?.unmount());
      root = undefined;
      expect(removed).toContainEqual([EVENT, listener]);
      expect(ui.current().access).toBe('trial');
    } finally {
      window.addEventListener = originalAdd;
      window.removeEventListener = originalRemove;
    }
  });

  it('remembers the confirmed mark from earlier launches and never clears it on a refund', async () => {
    window.localStorage.setItem(PRO_CONFIRMED_KEY, '1');
    const ui = renderProStore();
    expect(ui.current().seenBefore).toBe(true);
    await act(async () => { send({ pro: false, displayPrice: null, state: 'ready' }); });
    expect(ui.current().access).toBe('trial');
    expect(ui.current().seenBefore).toBe(true);
  });

  it('stores the confirmed mark on pro === true before a following unconfirmed status', async () => {
    const ui = renderProStore();
    expect(ui.current().seenBefore).toBe(false);
    await act(async () => {
      send({ pro: true, displayPrice: null, state: 'ready' });
      send({ pro: false, displayPrice: null, state: 'ready' });
    });
    expect(ui.current().access).toBe('trial');
    expect(ui.current().seenBefore).toBe(true);
    expect(window.localStorage.getItem(PRO_CONFIRMED_KEY)).toBe('1');
    await act(async () => { send({ pro: true, displayPrice: null, state: 'ready' }); });
    await act(async () => { send({ pro: false, displayPrice: null, state: 'ready' }); });
    expect(ui.current().seenBefore).toBe(true);
    expect(window.localStorage.getItem(PRO_CONFIRMED_KEY)).toBe('1');
  });

  it('keeps working when localStorage cannot be read or written', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const ui = renderProStore();
    expect(ui.current().seenBefore).toBe(false);
    await act(async () => { send({ pro: true, displayPrice: null, state: 'ready' }); });
    expect(ui.current().seenBefore).toBe(true);
    expect(ui.current().access).toBe('pro');
  });

  it('sends status, purchase and restore requests only when the matching action is called', () => {
    const postMessage = vi.fn();
    window.webkit = { messageHandlers: { knittingEditor: { postMessage } } };
    const ui = renderProStore();
    expect(postMessage).not.toHaveBeenCalled();
    act(() => ui.current().requestStatus());
    expect(postMessage.mock.calls.at(-1)?.[0]).toEqual({ version: 1, type: 'storeStatus' });
    act(() => ui.current().requestPurchase());
    expect(postMessage.mock.calls.at(-1)?.[0]).toEqual({ version: 1, type: 'storePurchasePro' });
    act(() => ui.current().requestRestore());
    expect(postMessage.mock.calls.at(-1)?.[0]).toEqual({ version: 1, type: 'storeRestore' });
    expect(postMessage).toHaveBeenCalledTimes(3);
  });

  it('reports a restore that came back ready without a purchase, and resets it on the next action', async () => {
    const ui = renderProStore();
    await act(async () => { send({ pro: false, displayPrice: null, state: 'ready' }); });
    act(() => ui.current().requestRestore());
    await act(async () => { send({ pro: false, displayPrice: null, state: 'restoring' }); });
    expect(ui.current().restoreResult).toBeUndefined();
    await act(async () => { send({ pro: false, displayPrice: null, state: 'ready' }); });
    expect(ui.current().restoreResult).toBe('notFound');

    act(() => ui.current().requestPurchase());
    expect(ui.current().restoreResult).toBeUndefined();
    act(() => ui.current().requestRestore());
    await act(async () => { send({ pro: false, displayPrice: null, state: 'restoring' }); });
    await act(async () => { send({ pro: false, displayPrice: null, state: 'ready' }); });
    expect(ui.current().restoreResult).toBe('notFound');
    act(() => ui.current().requestRestore());
    expect(ui.current().restoreResult).toBeUndefined();
    await act(async () => { send({ pro: false, displayPrice: null, state: 'restoring' }); });
    await act(async () => { send({ pro: false, displayPrice: null, state: 'ready' }); });
    expect(ui.current().restoreResult).toBe('notFound');
    act(() => ui.current().requestStatus());
    expect(ui.current().restoreResult).toBeUndefined();
  });

  it.each([{ state: 'loading' }, { state: 'failed', failure: 'productUnavailable' }] as const)(
    'reports a restore without a purchase while the price is $state', async (price) => {
      const ui = renderProStore();
      act(() => ui.current().requestRestore());
      await act(async () => { send({ pro: false, displayPrice: null, state: 'restoring' }); });
      await act(async () => { send({ pro: false, displayPrice: null, ...price }); });
      expect(ui.current().restoreResult).toBe('notFound');
    },
  );

  it('reports a failed and a successful restore, but not pending, a grant from a purchase, or a status without restoring', async () => {
    const ui = renderProStore();
    act(() => ui.current().requestRestore());
    await act(async () => { send({ pro: false, displayPrice: null, state: 'ready' }); });
    expect(ui.current().restoreResult).toBeUndefined();

    act(() => ui.current().requestRestore());
    await act(async () => { send({ pro: false, displayPrice: null, state: 'restoring' }); });
    await act(async () => { send({ pro: false, displayPrice: null, state: 'failed', failure: 'restoreFailed' }); });
    expect(ui.current().restoreResult).toBe('failed');
    await act(async () => { send({ pro: false, displayPrice: null, state: 'ready' }); });
    expect(ui.current().restoreResult).toBe('failed');

    act(() => ui.current().requestRestore());
    await act(async () => { send({ pro: false, displayPrice: null, state: 'restoring' }); });
    await act(async () => { send({ pro: false, displayPrice: null, state: 'pending' }); });
    expect(ui.current().restoreResult).toBeUndefined();

    act(() => ui.current().requestPurchase());
    await act(async () => { send({ pro: false, displayPrice: null, state: 'purchasing' }); });
    await act(async () => { send({ pro: true, displayPrice: null, state: 'purchasing' }); });
    expect(ui.current().restoreResult).toBeUndefined();
    await act(async () => { send({ pro: false, displayPrice: null, state: 'ready' }); });

    act(() => ui.current().requestRestore());
    await act(async () => { send({ pro: false, displayPrice: null, state: 'restoring' }); });
    await act(async () => { send({ pro: true, displayPrice: null, state: 'restoring' }); });
    expect(ui.current().restoreResult).toBe('restored');
    await act(async () => { send({ pro: true, displayPrice: null, state: 'ready' }); });
    expect(ui.current().restoreResult).toBe('restored');
  });

  it('does not report a restore that was already running when the page loaded', async () => {
    const ui = renderProStore();
    await act(async () => { send({ pro: false, displayPrice: null, state: 'restoring' }); });
    await act(async () => { send({ pro: false, displayPrice: null, state: 'ready' }); });
    expect(ui.current().restoreResult).toBeUndefined();
  });
});
