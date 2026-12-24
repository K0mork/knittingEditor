import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  listenNativeStore, requestNativeProPurchase, requestNativeProRestore, requestNativeStoreStatus, listenNativeZoom, NATIVE_EXPORT_FINISHED_EVENT, listenNativeError, listenNativeBackupSelected, notifyNativeReady, notifyNativeKnitFullScreen, notifyNativeKnitOrientation, requestNativeBackupOpen, saveBlobWithNativeBridge,
} from './nativeBridge';

function finishNativeExport(detail: unknown) {
  window.dispatchEvent(new CustomEvent(NATIVE_EXPORT_FINISHED_EVENT, { detail }));
}

/** 書き出しを送り、送ったメッセージの要求IDと結果を返す。 */
async function startNativeExport(postMessage = vi.fn()) {
  window.webkit = { messageHandlers: { knittingEditor: { postMessage } } };
  const outcome = await saveBlobWithNativeBridge(new Blob(['abc'], { type: 'application/gzip' }), 'chart.knit');
  const id = (postMessage.mock.calls.at(-1)?.[0] as { id?: string } | undefined)?.id ?? '';
  return { outcome, id };
}

/** 未解決なら`'pending'`になる。 */
async function settled<T>(promise: Promise<T>): Promise<T | 'pending'> {
  return Promise.race([promise, new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 0))]);
}

afterEach(() => {
  delete window.webkit;
});

describe('native bridge', () => {
  it('falls back when the app message handler is absent', async () => {
    await expect(saveBlobWithNativeBridge(new Blob(['test'], { type: 'text/plain' }), 'test.txt')).resolves.toBeUndefined();
    expect(requestNativeBackupOpen()).toBe(false);
  });

  it('posts a typed binary export message', async () => {
    const postMessage = vi.fn();
    window.webkit = { messageHandlers: { knittingEditor: { postMessage } } };
    await expect(saveBlobWithNativeBridge(new Blob(['abc'], { type: 'application/pdf' }), 'chart.pdf')).resolves.toBeDefined();
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      version: 1, type: 'exportFile', filename: 'chart.pdf', mimeType: 'application/pdf', dataBase64: 'YWJj',
    }));
    // Swift側の`NativeBridgeMessage.exportRequestID`が受け付ける形。
    expect(postMessage.mock.calls[0][0].id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });

  describe.each([
    ['png', 'image/png'], ['pdf', 'application/pdf'], ['knit', 'application/gzip'],
  ])('safe %s export filenames', (extension, mimeType) => {
    it.each([
      ['春/秋', '春_秋'],
      ['試作..完成', '試作_完成'],
      ['試作\\修正版', '試作_修正版'],
      ['試作...完成', '試作_完成'],
      ['試作\u0000\n\u007f\u0085\u200b完成', '試作_____完成'],
      ['春の編み図', '春の編み図'],
      ['試作.', '試作_'],
      ['.', '_'],
      ['試作..', '試作_'],
      ['春'.repeat(178 - extension.length) + '.', '春'.repeat(178 - extension.length) + '_'],
      ['春'.repeat(178 - extension.length) + '.秋', '春'.repeat(178 - extension.length) + '_'],
      ['春'.repeat(177), '春'.repeat(180 - extension.length - 1)],
      ['🧶'.repeat(177), '🧶'.repeat(180 - extension.length - 1)],
      ['か\u3099'.repeat(177), 'か\u3099'.repeat(180 - extension.length - 1)],
      ['春'.repeat(180 - extension.length - 1), '春'.repeat(180 - extension.length - 1)],
    ])('converts %s only in the native envelope', async (name, expectedStem) => {
      const postMessage = vi.fn();
      window.webkit = { messageHandlers: { knittingEditor: { postMessage } } };
      const blob = new Blob(['unchanged document data'], { type: mimeType });
      const outcome = await saveBlobWithNativeBridge(blob, `${name}.${extension}`);
      const message = postMessage.mock.calls[0][0];
      expect(message.filename).toBe(`${expectedStem}.${extension}`);
      expect(message.mimeType).toBe(mimeType);
      expect(atob(message.dataBase64)).toBe('unchanged document data');
      finishNativeExport({ id: message.id, saved: true });
      await expect(outcome!.saved).resolves.toBe(true);
    });
  });

  it('resolves the export outcome when native code reports that the file was saved or shared', async () => {
    const { outcome, id } = await startNativeExport();
    expect(await settled(outcome!.saved)).toBe('pending');

    finishNativeExport({ id, saved: true });
    await expect(outcome!.saved).resolves.toBe(true);
  });

  it('resolves false when the save screen, share sheet or confirmation alert is cancelled', async () => {
    const { outcome, id } = await startNativeExport();
    finishNativeExport({ id, saved: false });
    await expect(outcome!.saved).resolves.toBe(false);
  });

  it('reports a share error once and never treats it as saved', async () => {
    const notice = vi.fn();
    const remove = listenNativeError(notice);
    try {
      const { outcome, id } = await startNativeExport();
      finishNativeExport({ id, saved: true, status: 'error' });
      finishNativeExport({ id, saved: true, status: 'error' });
      finishNativeExport({ id: 'unknown', saved: false, status: 'error' });
      await expect(outcome!.saved).resolves.toBe(false);
      expect(notice).toHaveBeenCalledExactlyOnceWith('共有に失敗しました。もう一度共有を試してください。');
    } finally {
      remove();
    }
  });

  it('shows the message that native code attaches to a share error', async () => {
    const notice = vi.fn();
    const remove = listenNativeError(notice);
    const photos = '写真に保存できませんでした。設定アプリの「棒針編み図」→「写真」で追加を許可してから、もう一度お試しください。';
    try {
      const denied = await startNativeExport();
      finishNativeExport({ id: denied.id, saved: false, status: 'error', message: photos });
      await expect(denied.outcome!.saved).resolves.toBe(false);
      const malformed = await startNativeExport();
      finishNativeExport({ id: malformed.id, saved: false, status: 'error', message: 1 });
      await expect(malformed.outcome!.saved).resolves.toBe(false);
      expect(notice.mock.calls).toEqual([[photos], ['共有に失敗しました。もう一度共有を試してください。']]);
    } finally {
      remove();
    }
  });

  it('passes on the guide section that native code attaches to a share error', async () => {
    const notice = vi.fn();
    const remove = listenNativeError(notice);
    const photos = '写真に保存できませんでした。設定アプリの「棒針編み図」→「写真」で追加を許可してから、もう一度お試しください。';
    try {
      const denied = await startNativeExport();
      finishNativeExport({ id: denied.id, saved: false, status: 'error', message: photos, guideSection: 'allow-photos' });
      await expect(denied.outcome!.saved).resolves.toBe(false);
      // ページ内の節の形でないものは、案内だけを出す。
      for (const guideSection of ['', '#allow-photos', '../index.html', 'Allow', 1, 'a'.repeat(65)]) {
        const malformed = await startNativeExport();
        finishNativeExport({ id: malformed.id, saved: false, status: 'error', message: photos, guideSection });
        await expect(malformed.outcome!.saved).resolves.toBe(false);
      }
      // 取りやめや成功には添えない。
      const cancelled = await startNativeExport();
      finishNativeExport({ id: cancelled.id, saved: false, status: 'cancelled', guideSection: 'allow-photos' });
      await expect(cancelled.outcome!.saved).resolves.toBe(false);
      expect(notice.mock.calls).toEqual([[photos, 'allow-photos'], ...Array.from({ length: 6 }, () => [photos])]);
    } finally {
      remove();
    }
  });

  it('accepts a native error as text or as a message with a guide section', () => {
    const notice = vi.fn();
    const remove = listenNativeError(notice);
    const dispatch = (detail: unknown) => window.dispatchEvent(new CustomEvent('knittingEditorNativeError', { detail }));
    try {
      dispatch('保存画面を表示できませんでした');
      dispatch({ message: '案内', guideSection: 'allow-photos' });
      dispatch({ message: '案内だけ', guideSection: 'javascript:alert(1)' });
      dispatch({ message: '', guideSection: 'allow-photos' });
      dispatch({ guideSection: 'allow-photos' });
      dispatch('');
      dispatch(null);
      expect(notice.mock.calls).toEqual([['保存画面を表示できませんでした'], ['案内', 'allow-photos'], ['案内だけ']]);
    } finally {
      remove();
    }
  });

  it('matches each result to its own request and ignores unknown or malformed results', async () => {
    const postMessage = vi.fn();
    const first = await startNativeExport(postMessage);
    const second = await startNativeExport(postMessage);
    expect(first.id).not.toBe(second.id);

    finishNativeExport({ id: 'export-from-a-reloaded-page', saved: true });
    finishNativeExport({ id: first.id });
    finishNativeExport('not an object');
    finishNativeExport({ id: 1, saved: true });
    finishNativeExport({ id: second.id, saved: false });

    await expect(first.outcome!.saved).resolves.toBeUndefined();
    await expect(second.outcome!.saved).resolves.toBe(false);
    // 同じIDの結果が重ねて届いても、最初の結果を変えない。
    finishNativeExport({ id: second.id, saved: true });
    await expect(second.outcome!.saved).resolves.toBe(false);
  });

  it('falls back when posting the export fails', async () => {
    const { outcome } = await startNativeExport(vi.fn(() => { throw new Error('closed'); }));
    expect(outcome).toBeUndefined();
  });

  it('notifies native code after the WebView bridge is ready', () => {
    const postMessage = vi.fn();
    window.webkit = { messageHandlers: { knittingEditor: { postMessage } } };
    expect(notifyNativeReady()).toBe(true);
    expect(postMessage).toHaveBeenCalledWith({ version: 1, type: 'webReady' });
  });

  it('receives an app-selected backup through a validated custom event', () => {
    const listener = vi.fn();
    const remove = listenNativeBackupSelected(listener);
    window.dispatchEvent(new CustomEvent('knittingEditorNativeBackupSelected', {
      detail: { filename: 'chart.knit', dataBase64: 'H4sI' },
    }));
    expect(listener).toHaveBeenCalledWith({ filename: 'chart.knit', dataBase64: 'H4sI' });
    remove();
  });
});

it('sends full screen and knitting orientation as separate messages', () => {
  const postMessage = vi.fn();
  window.webkit = { messageHandlers: { knittingEditor: { postMessage } } };
  expect(notifyNativeKnitFullScreen(true)).toBe(true);
  expect(notifyNativeKnitFullScreen(false)).toBe(true);
  expect(notifyNativeKnitOrientation('landscape')).toBe(true);
  expect(notifyNativeKnitOrientation()).toBe(true);
  expect(postMessage.mock.calls).toEqual([
    [{ version: 1, type: 'knitFullScreen', active: true }],
    [{ version: 1, type: 'knitFullScreen', active: false }],
    [{ version: 1, type: 'knitOrientation', orientation: 'landscape' }],
    [{ version: 1, type: 'knitOrientation' }],
  ]);
});

it('validates native zoom numbers and removes the listener', () => {
  const listener = vi.fn();
  const remove = listenNativeZoom(listener);
  const send = (detail: unknown) => window.dispatchEvent(new CustomEvent('knittingEditorNativeZoom', { detail }));
  send({ factor: 1.0312, x: 412.5, y: 300 });
  for (const detail of [null, 'zoom', {}, { factor: '1', x: 1, y: 2 },
    ...[0, -1, NaN, Infinity].map(factor => ({ factor, x: 1, y: 2 })),
    { factor: 1, x: NaN, y: 2 }, { factor: 1, x: 1, y: Infinity }]) send(detail);
  expect(listener).toHaveBeenCalledExactlyOnceWith({ factor: 1.0312, x: 412.5, y: 300 });
  remove();
  send({ factor: 1, x: 1, y: 2 });
  expect(listener).toHaveBeenCalledTimes(1);
});

describe('Pro store', () => {
  const EVENT = 'knittingEditorNativeStoreChanged';
  const send = (detail: unknown) => window.dispatchEvent(new CustomEvent(EVENT, { detail }));

  it('asks native code for the status, the purchase and the restore', () => {
    expect(requestNativeProPurchase()).toBe(false);
    const postMessage = vi.fn();
    window.webkit = { messageHandlers: { knittingEditor: { postMessage } } };
    expect([requestNativeStoreStatus(), requestNativeProPurchase(), requestNativeProRestore()]).toEqual([true, true, true]);
    expect(postMessage.mock.calls).toEqual([
      [{ version: 1, type: 'storeStatus' }],
      [{ version: 1, type: 'storePurchasePro' }],
      [{ version: 1, type: 'storeRestore' }],
    ]);
  });

  it('receives the status and keeps Pro through a failure', () => {
    const listener = vi.fn();
    const stop = listenNativeStore(listener);
    const statuses = [
      { pro: null, displayPrice: null, state: 'loading' },
      { pro: false, displayPrice: '¥1', state: 'ready' },
      { pro: true, displayPrice: null, state: 'failed', failure: 'productUnavailable' },
    ];
    statuses.forEach(send);
    expect(listener.mock.calls).toEqual(statuses.map((status) => [status]));
    stop();
    send(statuses[1]);
    expect(listener).toHaveBeenCalledTimes(statuses.length);
  });

  it.each([
    ['no detail', null],
    ['a missing entitlement', { displayPrice: null, state: 'ready' }],
    ['a truthy entitlement', { pro: 1, displayPrice: null, state: 'ready' }],
    ['a numeric price', { pro: false, displayPrice: 1, state: 'ready' }],
    ['an empty price', { pro: false, displayPrice: '', state: 'ready' }],
    ['an unknown state', { pro: true, displayPrice: null, state: 'unlocked' }],
    ['a failure without a reason', { pro: false, displayPrice: null, state: 'failed' }],
    ['a failure with an unknown reason', { pro: false, displayPrice: null, state: 'failed', failure: 'other' }],
    ['a reason without a failure', { pro: false, displayPrice: null, state: 'ready', failure: 'unverified' }],
  ])('ignores %s', (_, detail) => {
    const listener = vi.fn();
    const stop = listenNativeStore(listener);
    send(detail);
    stop();
    expect(listener).not.toHaveBeenCalled();
  });
});
