import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useModalFocus } from '@knitting-editor/editor-core/ui/hooks';
import type { NativeStoreStatus } from './nativeBridge';

export type ProDialogKind = 'start' | 'purchase';

export interface ProDialogsProps {
  kind: ProDialogKind;
  status: NativeStoreStatus;
  seenBefore: boolean;
  restoreFoundNothing: boolean;
  onClose: () => void;
  onStartTrial: () => void;
  onOpenPurchase: () => void;
  onRequestStatus: () => void;
  onPurchase: () => void;
  onRestore: () => void;
}

const PURCHASE_FEATURES = '編み進めモードで、すべての段を使えます。一度の購入で使え、追加の定期料金はありません。';
const PURCHASE_NOTE = '将来の機能追加や提供期間は約束していません。';
const SUPPORT_URL = 'https://knittingeditor.com/support/';

function startBody(status: NativeStoreStatus): string {
  return status.displayPrice !== null
    ? `1〜10段まで無料で試せます。全段を使うにはProの買い切り（${status.displayPrice}）が必要です。追加の定期料金はありません。`
    : '1〜10段まで無料で試せます。全段を使うにはProの買い切りが必要です。追加の定期料金はありません。現在の価格はオンラインで確認できます。';
}

/** 復元だけを案内している間の文。価格は出していないので、価格の取得状況には触れない。 */
function restoreStatusText(status: NativeStoreStatus): string {
  if (status.state === 'loading' || (status.state === 'failed' && status.failure === 'productUnavailable')) return '';
  return purchaseStatusText(status, false);
}

function purchaseStatusText(status: NativeStoreStatus, restoreFoundNothing: boolean): string {
  if (status.state === 'failed') {
    switch (status.failure) {
      case 'productUnavailable': return '価格を取得できませんでした。';
      case 'purchaseFailed': return '購入できませんでした。もう一度お試しください。';
      case 'restoreFailed': return '復元できませんでした。もう一度お試しください。';
      case 'unverified': return '購入を確認できませんでした。もう一度購入せずに、「購入を復元」を押すか、アプリを開き直してください。';
    }
  }
  if (status.state === 'purchasing') return '購入の手続き中です。';
  if (status.state === 'restoring') return '購入を復元しています。';
  if (status.state === 'pending') return '購入手続きの完了待ちです。';
  if (restoreFoundNothing) return '購入を確認できませんでした。購入したときのApple Accountでサインインしているか確かめてください。';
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
  kind, status, seenBefore, restoreFoundNothing,
  onClose, onStartTrial, onOpenPurchase, onRequestStatus, onPurchase, onRestore,
}: ProDialogsProps) {
  const dialogRef = useModalFocus<HTMLElement>(
    onClose,
    '.app-dialog-actions button.primary:not([disabled]):not([aria-disabled="true"]), .app-dialog-actions button:not([disabled]):not([aria-disabled="true"])',
  );
  const requestStatusRef = useRef(onRequestStatus);
  requestStatusRef.current = onRequestStatus;
  // 開くたび、および開始前の案内から購入案内へ進んだときに、最新の状態と価格を求める。
  useEffect(() => { requestStatusRef.current(); }, [kind]);

  // 復元で購入が見つからなかったら、案内を閉じるまで購入の案内を出す。購入を押すと`restoreFoundNothing`は消えるため覚えておく。
  const [purchaseOffered, setPurchaseOffered] = useState(restoreFoundNothing);
  if (restoreFoundNothing && !purchaseOffered) setPurchaseOffered(true);

  const closeOnBackdrop = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  let title: string;
  let description;
  let actions;
  if (kind === 'start') {
    title = '編み進めモード';
    const restoreFirst = seenBefore && status.pro === false;
    description = <>
      <p>{startBody(status)}</p>
      {status.pro === null && <p>購入の状態を確認しています。</p>}
      {restoreFirst && <p>Proの購入が見つかりません。「Proの購入・復元」から復元できます。</p>}
    </>;
    actions = <>
      <button type="button" className={restoreFirst ? undefined : 'primary'} onClick={onStartTrial}>無料で試す</button>
      <button type="button" className={restoreFirst ? 'primary' : undefined} onClick={onOpenPurchase}>Proの購入・復元</button>
      <button type="button" onClick={onClose}>閉じる</button>
    </>;
  } else {
    title = '棒針編み図エディタ Pro';
    if (status.pro === true) {
      description = <p>Proを使えます。</p>;
      actions = <button type="button" className="primary" onClick={onClose}>閉じる</button>;
    } else {
      // 以前Proを確認した端末では、まず復元だけを案内する。
      const restoreOnly = seenBefore && status.pro === false && !purchaseOffered && !restoreFoundNothing;
      const purchaseDisabled = status.displayPrice === null
        || status.state === 'purchasing' || status.state === 'restoring'
        || (status.state === 'failed' && (status.failure === 'productUnavailable' || status.failure === 'unverified'));
      const restoreDisabled = status.state === 'purchasing' || status.state === 'restoring';
      const productUnavailable = !restoreOnly && status.state === 'failed' && status.failure === 'productUnavailable';
      const statusText = restoreOnly ? restoreStatusText(status) : purchaseStatusText(status, restoreFoundNothing);
      description = <>
        {restoreOnly
          ? <p>以前、この端末でProを確認しています。「購入を復元」をお試しください。復元できないときはサポートへご連絡ください。</p>
          : <p>{PURCHASE_FEATURES}</p>}
        {!restoreOnly && status.displayPrice !== null && <p className="pro-dialog-price">価格：{status.displayPrice}</p>}
        <div className="pro-dialog-status-row">
          <p className="pro-dialog-status" role="status" aria-live="polite" aria-atomic="true">{statusText}</p>
          {productUnavailable && <button type="button" onClick={onRequestStatus}>再試行</button>}
        </div>
        <p className="pro-dialog-note">
          {!restoreOnly && <span>{PURCHASE_NOTE}</span>}
          <a href={SUPPORT_URL} rel="noreferrer">サポート</a>
        </p>
      </>;
      const purchaseButton = <button key="purchase" type="button" className="primary" aria-disabled={purchaseDisabled || undefined} onClick={() => { if (!purchaseDisabled) onPurchase(); }}>購入</button>;
      const restoreButton = <button key="restore" type="button" className={restoreOnly ? 'primary' : undefined} aria-disabled={restoreDisabled || undefined} onClick={() => { if (!restoreDisabled) onRestore(); }}>購入を復元</button>;
      actions = <>
        {restoreOnly ? [restoreButton] : [purchaseButton, restoreButton]}
        <button type="button" onClick={onClose}>閉じる</button>
      </>;
    }
  }

  return <div className="app-dialog-backdrop" role="presentation" onMouseDown={closeOnBackdrop}>
    <section ref={dialogRef} className="app-dialog pro-dialog" role="dialog" aria-modal="true"
      aria-labelledby="pro-dialog-title" aria-describedby="pro-dialog-description">
      <h2 id="pro-dialog-title">{title}</h2>
      <div id="pro-dialog-description" className="pro-dialog-body">{description}</div>
      <div className="app-dialog-actions">{actions}</div>
    </section>
  </div>;
}
