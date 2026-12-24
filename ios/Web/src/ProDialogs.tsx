import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useModalFocus } from '@knitting-editor/editor-core/ui/hooks';
import type { NativeStoreStatus } from './nativeBridge';
import type { ProRestoreResult } from './proStore';

/** `restore`は復元だけの案内、`restoreResult`は復元の結果だけを示す画面。 */
export type ProDialogKind = 'start' | 'restore' | 'restoreResult' | 'purchase';

export interface ProDialogsProps {
  kind: ProDialogKind;
  status: NativeStoreStatus;
  seenBefore: boolean;
  /** 復元の結果から「購入に進む」を選び、Proを失っていても購入の案内を出す。 */
  purchaseChosen?: boolean;
  restoreResult: ProRestoreResult | undefined;
  onClose: () => void;
  onStartTrial: () => void;
  onOpenPurchase: () => void;
  onRequestStatus: () => void;
  onPurchase: () => void;
  onRestore: () => void;
}

const PURCHASE_FEATURES = '編み進めモードで、すべての段を使えます。買い切りで、追加の定期料金はありません。';
const RESTORE_ONLY_TEXT = '以前、この端末でProを確認しています。「購入を復元」をお試しください。';
const SUPPORT_URL = 'https://knittingeditor.com/support/';
const RESTORE_MISSING_TEXT = 'Proの購入が見つかりません。「Proの購入・復元」から復元できます。';

function startBody(status: NativeStoreStatus): string {
  return status.displayPrice !== null
    ? `1〜10段まで無料で試せます。全段を使うにはProの買い切り（${status.displayPrice}）が必要です。追加の定期料金はありません。`
    : '1〜10段まで無料で試せます。全段を使うにはProの買い切りが必要です。追加の定期料金はありません。現在の価格はオンラインで確認できます。';
}

/** 復元だけを案内している間の文。価格は出していないので、価格の取得状況には触れない。 */
function restoreStatusText(status: NativeStoreStatus): string {
  if (status.state === 'loading') return '';
  if (status.state === 'failed' && (status.failure === 'productUnavailable' || status.failure === 'purchaseFailed')) return '';
  return purchaseStatusText(status);
}

/** 開始前の案内に出す、購入の状態の文。はじめての人には、完了待ちだけを伝える。 */
function startStateText(status: NativeStoreStatus, seenBefore: boolean): string {
  if (status.pro === null) return '購入の状態を確認しています。';
  if (status.state === 'pending') return purchaseStatusText(status);
  if (status.pro || !seenBefore) return '';
  if (status.state === 'ready' || (status.state === 'failed' && status.failure === 'restoreFailed')) return RESTORE_MISSING_TEXT;
  return purchaseStatusText(status);
}

/**
 * 開いたときに説明として読まれる文と重ならないよう、変化したときだけ読み上げる文を返す。
 * 最初の描画では空にしておき、値が変わったときだけ更新する。
 */
function useChangedAnnouncement(priceText: string, statusText: string): string {
  const previousRef = useRef({ priceText, statusText });
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    const previous = previousRef.current;
    const changed: string[] = [];
    if (previous.priceText !== priceText && priceText !== '') changed.push(priceText);
    if (previous.statusText !== statusText && statusText !== '') changed.push(statusText);
    const anyChanged = previous.priceText !== priceText || previous.statusText !== statusText;
    previousRef.current = { priceText, statusText };
    if (changed.length > 0) setAnnouncement(changed.join(' '));
    else if (anyChanged) setAnnouncement('');
  }, [priceText, statusText]);
  return announcement;
}

const RESTORE_RESULTS: Record<ProRestoreResult, { title: string; body: string }> = {
  restored: { title: '購入を復元しました', body: 'Proを使えます。' },
  notFound: { title: '購入が見つかりませんでした', body: '購入したときのApple Accountでサインインしているか確かめてください。' },
  failed: { title: '購入を復元できませんでした', body: '通信の状態を確かめて、もう一度お試しください。' },
};

function purchaseStatusText(status: NativeStoreStatus): string {
  if (status.state === 'failed') {
    switch (status.failure) {
      case 'productUnavailable': return '価格を取得できませんでした。';
      case 'purchaseFailed': return '購入できませんでした。もう一度お試しください。';
      // 復元の結果は、結果の画面で示し終えている。
      case 'restoreFailed': return '';
      case 'unverified': return '購入を確認できませんでした。もう一度購入せずに、「購入を復元」を押すか、アプリを開き直してください。';
    }
  }
  if (status.state === 'purchasing') return '購入の手続き中です。';
  if (status.state === 'restoring') return '購入を復元しています。';
  if (status.state === 'pending') return '購入手続きの完了待ちです。';
  if (status.pro === null) return '購入の状態を確認しています。';
  if (status.state === 'loading') return '価格を確認しています。';
  return '';
}

/**
 * 編み進めモードの開始前の案内と、Proの購入・復元のダイアログ。
 *
 * 開いたときだけ購入状態を確かめ、ボタンを押すまで購入や復元は始めない。
 * どちらの案内も閉じる操作だけは常に使えるようにし、Escapeと背景のタップでも閉じる。
 */
export function ProDialogs({
  kind, status, seenBefore, purchaseChosen = false, restoreResult,
  onClose, onStartTrial, onOpenPurchase, onRequestStatus, onPurchase, onRestore,
}: ProDialogsProps) {
  const restoreFirst = seenBefore && status.pro === false;
  // 確認が終わるまでの間も、以前Proを確認した端末では、価格と「購入」を一度も見せない。
  const restoreOnly = kind === 'restore' || (kind === 'purchase' && !purchaseChosen && seenBefore && status.pro !== true);
  const startPriceText = status.displayPrice !== null ? `価格：${status.displayPrice}` : '';
  const startStatusText = kind === 'start' ? startStateText(status, seenBefore) : '';
  const purchasePriceText = kind !== 'start' && kind !== 'restoreResult' && status.pro !== true && !restoreOnly && status.displayPrice !== null
    ? `価格：${status.displayPrice}` : '';
  const announcement = useChangedAnnouncement(
    kind === 'start' ? startPriceText : purchasePriceText,
    // 開いている間にProを失うと、案内が復元だけに替わる。
    kind === 'purchase' && restoreOnly ? RESTORE_ONLY_TEXT : startStatusText,
  );
  // 開いたときの主なボタンは、開いたときの状態で決める。状態が変わってもフォーカスを動かし直さない。
  const initialSelectorRef = useRef(kind === 'start' && restoreFirst
    ? '.app-dialog-actions button.primary:not([disabled]):not([aria-disabled="true"])'
    : '.app-dialog-actions a.primary, .app-dialog-actions button.primary:not([disabled]):not([aria-disabled="true"]), .app-dialog-actions button:not([disabled]):not([aria-disabled="true"])');
  const dialogRef = useModalFocus<HTMLElement>(
    onClose,
    initialSelectorRef.current,
  );
  const requestStatusRef = useRef(onRequestStatus);
  requestStatusRef.current = onRequestStatus;
  // 開くたび、および購入案内などへ進んだときに、最新の状態と価格を求める。結果を示すだけの画面では求めない。
  useEffect(() => { if (kind !== 'restoreResult') requestStatusRef.current(); }, [kind]);

  const closeOnBackdrop = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  let title: string;
  let description;
  let actions;
  if (kind === 'start') {
    title = '編み進めモード';
    description = <>
      <p>{startBody(status)}</p>
      {startStatusText !== '' && <p>{startStatusText}</p>}
    </>;
    actions = <>
      <button type="button" className={restoreFirst ? undefined : 'primary'} onClick={onStartTrial}>無料で試す</button>
      <button type="button" className={restoreFirst ? 'primary' : undefined} onClick={onOpenPurchase}>Proの購入・復元</button>
      <button type="button" onClick={onClose}>閉じる</button>
    </>;
  } else if (kind === 'restoreResult' && restoreResult !== undefined) {
    title = RESTORE_RESULTS[restoreResult].title;
    description = <p>{RESTORE_RESULTS[restoreResult].body}</p>;
    actions = restoreResult === 'restored'
      ? <button type="button" className="primary" onClick={onClose}>続ける</button>
      : <>
        <a className="primary" href={SUPPORT_URL} rel="noreferrer">問い合わせる</a>
        <button type="button" onClick={onOpenPurchase}>購入に進む</button>
        <button type="button" onClick={onClose}>閉じる</button>
      </>;
  } else {
    title = '棒針編み図エディタ Pro';
    // 開いている間にProを失っても「閉じる」のフォーカスを保つため、どちらの並びでも同じ`key`にする。
    const close = <button key="close" type="button" className={status.pro === true ? 'primary' : undefined} onClick={onClose}>閉じる</button>;
    if (status.pro === true) {
      description = <p>Proを使えます。</p>;
      actions = [close];
    } else {
      const purchaseDisabled = status.displayPrice === null
        || status.state === 'purchasing' || status.state === 'restoring'
        || (status.state === 'failed' && (status.failure === 'productUnavailable' || status.failure === 'unverified'));
      const restoreDisabled = status.state === 'purchasing' || status.state === 'restoring';
      const productUnavailable = !restoreOnly && status.state === 'failed' && status.failure === 'productUnavailable';
      const statusText = restoreOnly ? restoreStatusText(status) : purchaseStatusText(status);
      description = <>
        <p>{restoreOnly ? RESTORE_ONLY_TEXT : PURCHASE_FEATURES}</p>
        {!restoreOnly && status.displayPrice !== null && <p className="pro-dialog-price">価格：{status.displayPrice}</p>}
        <div className="pro-dialog-status-row">
          <p className="pro-dialog-status" role="status" aria-live="polite" aria-atomic="true">{statusText}</p>
          {productUnavailable && <button type="button" onClick={onRequestStatus}>再試行</button>}
        </div>
        {!restoreOnly && <p className="pro-dialog-note"><a href={SUPPORT_URL} rel="noreferrer">サポート</a></p>}
      </>;
      actions = [
        !restoreOnly && <button key="purchase" type="button" className="primary" aria-disabled={purchaseDisabled || undefined} onClick={() => { if (!purchaseDisabled) onPurchase(); }}>購入</button>,
        <button key="restore" type="button" className={restoreOnly ? 'primary' : undefined} aria-disabled={restoreDisabled || undefined} onClick={() => { if (!restoreDisabled) onRestore(); }}>購入を復元</button>,
        close,
      ];
    }
  }

  return <div className="app-dialog-backdrop" role="presentation" onMouseDown={closeOnBackdrop}>
    <section ref={dialogRef} className="app-dialog pro-dialog" role="dialog" aria-modal="true"
      aria-labelledby="pro-dialog-title" aria-describedby="pro-dialog-description">
      <h2 id="pro-dialog-title">{title}</h2>
      <div id="pro-dialog-description" className="pro-dialog-body">{description}</div>
      <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
      <div className="app-dialog-actions">{actions}</div>
    </section>
  </div>;
}
