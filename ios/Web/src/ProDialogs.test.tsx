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
    restoreFoundNothing: false,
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
  it('shows the Pro features, price, small note and support link with purchase, restore and close', async () => {
    const view = await renderProDialogs({ kind: 'purchase', status: statusOf({ displayPrice: PRICE }) });
    expect(view.container.querySelector('#pro-dialog-title')?.textContent).toBe('棒針編み図エディタ Pro');
    const description = view.container.querySelector('#pro-dialog-description')!;
    expect(description.textContent).toContain('編み進めモードで、すべての段を使えます。一度の購入で使え、追加の定期料金はありません。');
    expect(description.textContent).toContain(`価格：${PRICE}`);
    expect(description.textContent).toContain('将来の機能追加や提供期間は約束していません。');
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
    [statusOf({ displayPrice: PRICE, state: 'failed', failure: 'restoreFailed' }), '復元できませんでした。もう一度お試しください。', false, false],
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

  it('shows the restore result when nothing was found and resets through the next status request', async () => {
    const view = await renderProDialogs({ kind: 'purchase', status: statusOf({ pro: false }), restoreFoundNothing: true });
    expect(view.container.querySelector('.pro-dialog-status')?.textContent)
      .toBe('購入を確認できませんでした。購入したときのApple Accountでサインインしているか確かめてください。');
    await view.update({ restoreFoundNothing: false });
    expect(view.container.querySelector('.pro-dialog-status')?.textContent).toBe('');
  });

  it('guides only the restore when Pro was confirmed here before, without the purchase guidance', async () => {
    const view = await renderProDialogs({ kind: 'purchase', status: statusOf({ displayPrice: PRICE }), seenBefore: true });
    const description = view.container.querySelector('#pro-dialog-description')!;
    expect(description.textContent)
      .toBe('以前、この端末でProを確認しています。「購入を復元」をお試しください。復元できないときはサポートへご連絡ください。サポート');
    expect(description.querySelector('a')?.getAttribute('href')).toBe('https://knittingeditor.com/support/');
    expect(view.labels()).toEqual(['購入を復元', '閉じる']);
    expect(view.button('購入を復元').className).toBe('primary');
    // 価格を出していないので、価格の取得状況も出さない。
    for (const status of [statusOf({ state: 'loading' }), statusOf({ state: 'failed', failure: 'productUnavailable' })]) {
      await view.update({ status });
      expect(view.container.querySelector('.pro-dialog-status')?.textContent).toBe('');
      expect(view.labels()).toEqual(['購入を復元', '閉じる']);
      expect(description.querySelector('button')).toBeNull();
    }
    await view.update({ status: statusOf({ state: 'failed', failure: 'restoreFailed' }) });
    expect(view.container.querySelector('.pro-dialog-status')?.textContent).toBe('復元できませんでした。もう一度お試しください。');
    expect(view.labels()).toEqual(['購入を復元', '閉じる']);
  });

  it('offers the purchase after the restore found nothing, and keeps offering it while purchasing', async () => {
    const view = await renderProDialogs({ kind: 'purchase', status: statusOf({ displayPrice: PRICE }), seenBefore: true });
    view.focusFrame();
    const restore = view.button('購入を復元');
    expect(document.activeElement).toBe(restore);
    await view.update({ status: statusOf({ displayPrice: PRICE, state: 'restoring' }) });
    expect(view.labels()).toEqual(['購入を復元', '閉じる']);
    await view.update({ status: statusOf({ displayPrice: PRICE }), restoreFoundNothing: true });
    const description = view.container.querySelector('#pro-dialog-description')!;
    expect(description.textContent).not.toContain('以前、この端末でProを確認しています。');
    expect(description.textContent).toContain(`価格：${PRICE}`);
    expect(view.container.querySelector('.pro-dialog-status')?.textContent).toContain('購入を確認できませんでした。');
    expect(view.labels()).toEqual(['購入', '購入を復元', '閉じる']);
    expect(document.activeElement).toBe(restore);
    await act(async () => { view.button('購入').click(); });
    expect(view.props.onPurchase).toHaveBeenCalledOnce();
    // 購入を押すと復元の結果は消えるが、復元だけの案内には戻さない。
    await view.update({ status: statusOf({ displayPrice: PRICE, state: 'purchasing' }), restoreFoundNothing: false });
    expect(view.labels()).toEqual(['購入', '購入を復元', '閉じる']);
    expect(view.container.querySelector('.pro-dialog-status')?.textContent).toBe('購入の手続き中です。');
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
