import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NativeStoreStatus } from './nativeBridge';
import { ProDialogs, type ProDialogsProps } from './ProDialogs';

declare global { var IS_REACT_ACT_ENVIRONMENT: boolean | undefined; }
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/** テスト用の表示価格。実際の価格は書かない。 */
const PRICE = 'テスト価格';

const statusOf = (overrides: Partial<NativeStoreStatus> = {}): NativeStoreStatus => ({
  pro: false, displayPrice: null, state: 'ready', ...overrides,
});

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.unstubAllGlobals();
});

async function renderProDialogs(overrides: Partial<ProDialogsProps> = {}) {
  let frame: FrameRequestCallback | undefined;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frame = callback; return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const props: ProDialogsProps = {
    kind: 'start',
    status: statusOf(),
    seenBefore: false,
    restoreResult: undefined,
    onClose: vi.fn(),
    onStartTrial: vi.fn(),
    onOpenPurchase: vi.fn(),
    onRequestStatus: vi.fn(),
    onPurchase: vi.fn(),
    onRestore: vi.fn(),
    ...overrides,
  };
  const container = document.createElement('div');
  document.body.append(container);
  const root: Root = createRoot(container);
  await act(async () => { root.render(<ProDialogs {...props} />); });
  const update = async (next: Partial<ProDialogsProps>) => {
    Object.assign(props, next);
    await act(async () => { root.render(<ProDialogs {...props} />); });
  };
  cleanup = async () => { await act(async () => root.unmount()); container.remove(); };
  const button = (label: string) => {
    const found = [...container.querySelectorAll<HTMLButtonElement>('button')].find((item) => item.textContent === label);
    if (!found) throw new Error(`button not found: ${label}`);
    return found;
  };
  const actions = () => [...container.querySelectorAll<HTMLButtonElement>('.app-dialog-actions button')];
  const labels = () => actions().map((item) => item.textContent);
  return { container, props, update, button, actions, labels, focusFrame: () => frame?.(0) };
}

describe('ProDialogs start dialog', () => {
  it('explains the free range, the one-time purchase and the known price, and requests the status on open', async () => {
    const view = await renderProDialogs({ status: statusOf({ displayPrice: PRICE }) });
    const dialog = view.container.querySelector('[role="dialog"]')!;
    // 既存のアプリ内ダイアログの見た目とz-index（盤面の上）を使う。
    expect(view.container.querySelector('.app-dialog-backdrop .app-dialog.pro-dialog')).toBe(dialog);
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe('pro-dialog-title');
    expect(dialog.getAttribute('aria-describedby')).toBe('pro-dialog-description');
    expect(view.container.querySelector('#pro-dialog-title')?.textContent).toBe('編み進めモード');
    expect(view.container.querySelector('#pro-dialog-description')?.textContent)
      .toContain(`1〜10段まで無料で試せます。全段を使うにはProの買い切り（${PRICE}）が必要です。追加の定期料金はありません。`);
    expect(view.labels()).toEqual(['無料で試す', 'Proの購入・復元', '閉じる']);
    expect(view.button('無料で試す').className).toBe('primary');
    expect(view.props.onRequestStatus).toHaveBeenCalledOnce();
    expect(view.props.onPurchase).not.toHaveBeenCalled();
    expect(view.props.onRestore).not.toHaveBeenCalled();
    await act(async () => { view.button('無料で試す').click(); });
    expect(view.props.onStartTrial).toHaveBeenCalledOnce();
    await act(async () => { view.button('Proの購入・復元').click(); });
    expect(view.props.onOpenPurchase).toHaveBeenCalledOnce();
    await act(async () => { view.button('閉じる').click(); });
    expect(view.props.onClose).toHaveBeenCalledOnce();
  });

  it('explains when the price is unknown or still loading, and still allows the trial', async () => {
    for (const status of [
      statusOf({ pro: null, state: 'loading' }),
      statusOf({ displayPrice: null, state: 'loading' }),
      statusOf({ pro: null, state: 'failed', failure: 'productUnavailable' }),
    ]) {
      const view = await renderProDialogs({ status });
      const description = view.container.querySelector('#pro-dialog-description')!;
      expect(description.textContent).toContain('1〜10段まで無料で試せます。全段を使うにはProの買い切りが必要です。追加の定期料金はありません。現在の価格はオンラインで確認できます。');
      expect(description.textContent).not.toContain('追加の定期料金はありません。'.repeat(2));
      if (status.pro === null) expect(description.textContent).toContain('購入の状態を確認しています。');
      else expect(description.textContent).not.toContain('購入の状態を確認しています。');
      expect(view.button('無料で試す').className).toBe('primary');
      expect(view.button('無料で試す').getAttribute('aria-disabled')).toBeNull();
      await act(async () => { view.button('無料で試す').click(); });
      expect(view.props.onStartTrial).toHaveBeenCalledOnce();
      await cleanup?.();
      cleanup = undefined;
    }
  });

  it('puts restore first when Pro was confirmed here before and Pro is not active now', async () => {
    const view = await renderProDialogs({ status: statusOf({ pro: false }), seenBefore: true });
    const description = view.container.querySelector('#pro-dialog-description')!;
    expect(description.textContent).toContain('Proの購入が見つかりません。「Proの購入・復元」から復元できます。');
    expect(view.labels()).toEqual(['無料で試す', 'Proの購入・復元', '閉じる']);
    expect(view.button('Proの購入・復元').className).toBe('primary');
    expect(view.button('無料で試す').className).toBe('');
    expect(view.container.textContent).not.toContain('未購入');
  });

  it('shows the actual state on a previously confirmed device instead of saying Pro was not found', async () => {
    const cases = [
      [statusOf({ pro: false, state: 'pending' }), '購入手続きの完了待ちです。'],
      [statusOf({ pro: false, state: 'purchasing' }), '購入の手続き中です。'],
      [statusOf({ pro: false, state: 'restoring' }), '購入を復元しています。'],
      [statusOf({ pro: false, state: 'failed', failure: 'purchaseFailed' }), '購入できませんでした。もう一度お試しください。'],
      [statusOf({ pro: false, state: 'failed', failure: 'productUnavailable' }), '価格を取得できませんでした。'],
    ] as const;
    for (const [status, expected] of cases) {
      const view = await renderProDialogs({ status, seenBefore: true });
      const text = view.container.querySelector('#pro-dialog-description')!.textContent!;
      expect(text).toContain(expected);
      expect(text).not.toContain('Proの購入が見つかりません');
      await cleanup?.();
      cleanup = undefined;
    }
    for (const status of [
      statusOf({ pro: false, state: 'ready' }),
      statusOf({ pro: false, state: 'failed', failure: 'restoreFailed' }),
    ]) {
      const view = await renderProDialogs({ status, seenBefore: true });
      expect(view.container.querySelector('#pro-dialog-description')!.textContent)
        .toContain('Proの購入が見つかりません。「Proの購入・復元」から復元できます。');
      await cleanup?.();
      cleanup = undefined;
    }
  });

  it('tells a first-time buyer that the purchase is still waiting, and nothing else about the state', async () => {
    const dialog = await renderProDialogs({ status: statusOf({ displayPrice: PRICE, state: 'pending' }) });
    expect(dialog.container.textContent).toContain('購入手続きの完了待ちです。');
    await dialog.update({ status: statusOf({ displayPrice: PRICE, state: 'failed', failure: 'purchaseFailed' }) });
    expect(dialog.container.querySelectorAll('.pro-dialog-body p')).toHaveLength(1);
  });

  it('focuses Pro（購入・復元） first when it is the primary button of the start dialog', async () => {
    const view = await renderProDialogs({ status: statusOf({ pro: false }), seenBefore: true });
    view.focusFrame();
    expect(document.activeElement).toBe(view.button('Proの購入・復元'));
  });

  it('announces price and status changes in the start dialog without reading the opening text twice', async () => {
    const view = await renderProDialogs({ status: statusOf({ pro: null, state: 'loading' }), seenBefore: true });
    const liveText = () => [...view.container.querySelectorAll('[role="status"], [aria-live]')]
      .map((element) => element.textContent).join('');
    expect(liveText()).toBe('');
    await view.update({ status: statusOf({ pro: null, displayPrice: PRICE, state: 'loading' }) });
    expect(liveText()).toContain(PRICE);
    await view.update({ status: statusOf({ pro: false, displayPrice: PRICE, state: 'pending' }) });
    expect(liveText()).toContain('購入手続きの完了待ちです。');
  });

  it('requests the status again when moving from the start dialog to the purchase dialog', async () => {
    const view = await renderProDialogs();
    expect(view.props.onRequestStatus).toHaveBeenCalledTimes(1);
    await view.update({ kind: 'purchase' });
    expect(view.props.onRequestStatus).toHaveBeenCalledTimes(2);
    expect(view.container.querySelector('#pro-dialog-title')?.textContent).toBe('棒針編み図エディタ Pro');
  });

  it('closes with Escape and a backdrop press, but not with a press inside the dialog', async () => {
    const view = await renderProDialogs();
    const dialog = view.container.querySelector('[role="dialog"]')!;
    await act(async () => { dialog.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(view.props.onClose).not.toHaveBeenCalled();
    await act(async () => { view.container.querySelector('.app-dialog-backdrop')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(view.props.onClose).toHaveBeenCalledOnce();
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(view.props.onClose).toHaveBeenCalledTimes(2);
  });
});

describe('ProDialogs purchase dialog', () => {
  it('shows the Pro features, price and support link with purchase, restore and close', async () => {
    const view = await renderProDialogs({ kind: 'purchase', status: statusOf({ displayPrice: PRICE }) });
    expect(view.container.querySelector('#pro-dialog-title')?.textContent).toBe('棒針編み図エディタ Pro');
    const description = view.container.querySelector('#pro-dialog-description')!;
    expect(description.textContent).toContain('編み進めモードで、すべての段を使えます。買い切りで、追加の定期料金はありません。');
    expect(description.textContent).toContain(`価格：${PRICE}`);
    expect(description.textContent).not.toContain('約束');
    const link = description.querySelector('a')!;
    expect(link.textContent).toBe('サポート');
    expect(link.getAttribute('href')).toBe('https://knittingeditor.com/support/');
    expect(view.labels()).toEqual(['購入', '購入を復元', '閉じる']);
    expect(view.button('購入').className).toBe('primary');
    expect(view.button('購入').getAttribute('aria-disabled')).toBeNull();
    expect(view.props.onRequestStatus).toHaveBeenCalledOnce();
    await act(async () => { view.button('購入').click(); });
    expect(view.props.onPurchase).toHaveBeenCalledOnce();
    await act(async () => { view.button('購入を復元').click(); });
    expect(view.props.onRestore).toHaveBeenCalledOnce();
    await act(async () => { view.button('閉じる').click(); });
    expect(view.props.onClose).toHaveBeenCalledOnce();
  });

  it.each([
    [statusOf({ pro: null, state: 'loading' }), '購入の状態を確認しています。', true, false],
    [statusOf({ pro: false, state: 'loading' }), '価格を確認しています。', true, false],
    [statusOf({ displayPrice: PRICE, state: 'purchasing' }), '購入の手続き中です。', true, true],
    [statusOf({ displayPrice: PRICE, state: 'restoring' }), '購入を復元しています。', true, true],
    [statusOf({ displayPrice: PRICE, state: 'pending' }), '購入手続きの完了待ちです。', false, false],
    [statusOf({ displayPrice: PRICE, state: 'failed', failure: 'purchaseFailed' }), '購入できませんでした。もう一度お試しください。', false, false],
    [statusOf({ displayPrice: PRICE, state: 'failed', failure: 'restoreFailed' }), '', false, false],
    [statusOf({ displayPrice: PRICE, state: 'failed', failure: 'unverified' }), '購入を確認できませんでした。もう一度購入せずに、「購入を復元」を押すか、アプリを開き直してください。', true, false],
  ] as const)('shows status %#: %s', async (status, text, purchaseDisabled, restoreDisabled) => {
    const view = await renderProDialogs({ kind: 'purchase', status });
    expect(view.container.querySelector('.pro-dialog-status')?.textContent).toBe(text);
    expect(view.container.querySelector('.pro-dialog-status')?.getAttribute('aria-live')).toBe('polite');
    expect(view.button('購入').getAttribute('aria-disabled')).toBe(purchaseDisabled ? 'true' : null);
    expect(view.button('購入を復元').getAttribute('aria-disabled')).toBe(restoreDisabled ? 'true' : null);
    expect(view.button('閉じる').getAttribute('aria-disabled')).toBeNull();
    if (purchaseDisabled) await act(async () => { view.button('購入').click(); });
    expect(view.props.onPurchase).not.toHaveBeenCalled();
    if (restoreDisabled) await act(async () => { view.button('購入を復元').click(); });
    expect(view.props.onRestore).not.toHaveBeenCalled();
    await act(async () => { view.button('閉じる').click(); });
    expect(view.props.onClose).toHaveBeenCalledOnce();
    expect(view.container.textContent).not.toContain('未購入');
  });

  it('shows the price failure with a retry and disables the purchase', async () => {
    const view = await renderProDialogs({ kind: 'purchase', status: statusOf({ state: 'failed', failure: 'productUnavailable' }) });
    expect(view.container.querySelector('.pro-dialog-status')?.textContent).toBe('価格を取得できませんでした。');
    expect(view.button('購入').getAttribute('aria-disabled')).toBe('true');
    expect(view.button('再試行')).toBeTruthy();
    expect(view.container.querySelector('.pro-dialog-price')).toBeNull();
    await act(async () => { view.button('再試行').click(); });
    expect(view.props.onRequestStatus).toHaveBeenCalledTimes(2);
    await act(async () => { view.button('購入').click(); });
    expect(view.props.onPurchase).not.toHaveBeenCalled();
  });

  it('guides only the restore, without the purchase guidance', async () => {
    const view = await renderProDialogs({ kind: 'restore', status: statusOf({ displayPrice: PRICE }), seenBefore: true });
    const description = view.container.querySelector('#pro-dialog-description')!;
    expect(description.textContent).toBe('以前、この端末でProを確認しています。「購入を復元」をお試しください。');
    expect(view.labels()).toEqual(['購入を復元', '閉じる']);
    expect(view.button('購入を復元').className).toBe('primary');
    // 価格を出していないので、価格の取得状況も出さない。
    for (const status of [
      statusOf({ state: 'loading' }),
      statusOf({ state: 'failed', failure: 'productUnavailable' }),
      statusOf({ state: 'failed', failure: 'purchaseFailed' }),
    ]) {
      await view.update({ status });
      expect(view.container.querySelector('.pro-dialog-status')?.textContent).toBe('');
      expect(view.labels()).toEqual(['購入を復元', '閉じる']);
      expect(description.querySelector('button')).toBeNull();
    }
    await view.update({ status: statusOf({ state: 'restoring' }) });
    expect(view.container.querySelector('.pro-dialog-status')?.textContent).toBe('購入を復元しています。');
    expect(view.button('購入を復元').getAttribute('aria-disabled')).toBe('true');
  });

  it.each([
    ['notFound', '購入が見つかりませんでした', '購入したときのApple Accountでサインインしているか確かめてください。'],
    ['failed', '購入を復元できませんでした', '通信の状態を確かめて、もう一度お試しください。'],
  ] as const)('shows only the result of a restore that was %s, with support, purchase and close', async (restoreResult, title, body) => {
    const view = await renderProDialogs({ kind: 'restoreResult', restoreResult, status: statusOf({ displayPrice: PRICE }) });
    expect(view.container.querySelector('#pro-dialog-title')?.textContent).toBe(title);
    // Proの説明と価格は、購入に進むまで出さない。
    expect(view.container.querySelector('#pro-dialog-description')?.textContent).toBe(body);
    const support = view.container.querySelector<HTMLAnchorElement>('.app-dialog-actions a')!;
    expect(support.textContent).toBe('問い合わせる');
    expect(support.getAttribute('href')).toBe('https://knittingeditor.com/support/');
    expect(view.labels()).toEqual(['購入に進む', '閉じる']);
    view.focusFrame();
    expect(document.activeElement).toBe(support);
    // 状態を求め直すと結果が消えるので、この画面では求めない。
    expect(view.props.onRequestStatus).not.toHaveBeenCalled();
    await act(async () => { view.button('購入に進む').click(); });
    expect(view.props.onOpenPurchase).toHaveBeenCalledOnce();
    expect(view.props.onPurchase).not.toHaveBeenCalled();
    await act(async () => { view.button('閉じる').click(); });
    expect(view.props.onClose).toHaveBeenCalledOnce();
  });

  it('shows a successful restore with only a button to continue', async () => {
    const view = await renderProDialogs({ kind: 'restoreResult', restoreResult: 'restored', status: statusOf({ pro: true }) });
    expect(view.container.querySelector('#pro-dialog-title')?.textContent).toBe('購入を復元しました');
    expect(view.container.querySelector('#pro-dialog-description')?.textContent).toBe('Proを使えます。');
    expect(view.container.querySelector('a')).toBeNull();
    expect(view.labels()).toEqual(['続ける']);
    await act(async () => { view.button('続ける').click(); });
    expect(view.props.onClose).toHaveBeenCalledOnce();
  });

  it('shows only the ready message and close when Pro is active', async () => {
    const view = await renderProDialogs({ kind: 'purchase', status: statusOf({ pro: true, displayPrice: PRICE }), seenBefore: true });
    expect(view.container.querySelector('#pro-dialog-title')?.textContent).toBe('棒針編み図エディタ Pro');
    expect(view.container.querySelector('#pro-dialog-description')?.textContent).toBe('Proを使えます。');
    expect(view.labels()).toEqual(['閉じる']);
    expect(view.container.querySelector('.pro-dialog-status')).toBeNull();
    expect(view.container.querySelector('a')).toBeNull();
    expect(view.props.onRequestStatus).toHaveBeenCalledOnce();
  });

  it('keeps the focus and reads the new guidance when Pro is lost while the dialog is open', async () => {
    const dialog = await renderProDialogs({ kind: 'purchase', status: statusOf({ pro: true }), seenBefore: true });
    const live = () => dialog.container.querySelector('.visually-hidden[role="status"]')?.textContent;
    const close = dialog.button('閉じる');
    close.focus();
    expect(live()).toBe('');
    await dialog.update({ status: statusOf({ pro: false }) });
    expect(dialog.labels()).toEqual(['購入を復元', '閉じる']);
    expect(document.activeElement).toBe(close);
    expect(live()).toBe('以前、この端末でProを確認しています。「購入を復元」をお試しください。');
  });

  it('announces a price change in the purchase dialog without reading the opening price twice', async () => {
    const view = await renderProDialogs({ kind: 'purchase', status: statusOf({ displayPrice: null, state: 'ready' }) });
    const liveText = () => [...view.container.querySelectorAll('[role="status"], [aria-live]')]
      .map((element) => element.textContent).join('');
    expect(liveText()).toBe('');
    await view.update({ status: statusOf({ displayPrice: PRICE, state: 'ready' }) });
    expect(liveText()).toContain(PRICE);
    expect(view.container.querySelector('#pro-dialog-description')!.textContent).toContain(`価格：${PRICE}`);
  });

  it('keeps focus inside the dialog when buttons become aria-disabled', async () => {
    const view = await renderProDialogs({ kind: 'purchase', status: statusOf({ displayPrice: PRICE }) });
    view.focusFrame();
    const purchase = view.button('購入');
    expect(document.activeElement).toBe(purchase);
    await view.update({ status: statusOf({ displayPrice: PRICE, state: 'purchasing' }) });
    expect(document.activeElement).toBe(purchase);
    expect(purchase.getAttribute('aria-disabled')).toBe('true');
    // 無効な購入・復元を飛ばして、フォーカスはダイアログの中の押せるボタンへ移る。
    await act(async () => { purchase.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })); });
    expect(view.container.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true);
  });
});
