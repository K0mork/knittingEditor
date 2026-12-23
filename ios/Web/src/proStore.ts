import { useCallback, useEffect, useRef, useState } from 'react';
import type { KnitAccess } from '@knitting-editor/editor-core/model/knitProgress';
import {
  listenNativeStore, requestNativeProPurchase, requestNativeProRestore, requestNativeStoreStatus,
  type NativeStoreStatus,
} from './nativeBridge';

/** この端末でProを確認したことがあるかの目印。失効しても消さず、案内の出し分けだけに使う。 */
export const PRO_CONFIRMED_KEY = 'knitting-editor:pro-confirmed';

/** 起動直後の、まだネイティブから状態を受け取っていないときの値。 */
const INITIAL_STATUS: NativeStoreStatus = { pro: null, displayPrice: null, state: 'loading' };

function wasConfirmedBefore(): boolean {
  try {
    return window.localStorage.getItem(PRO_CONFIRMED_KEY) === '1';
  } catch {
    // 端末内の記録を読めない環境では、確認済みの案内を出さない。
    return false;
  }
}

function rememberConfirmed(): void {
  try {
    window.localStorage.setItem(PRO_CONFIRMED_KEY, '1');
  } catch {
    // 記録を残せなくても、利用権限の判定には使わないので害はない。
  }
}

export interface ProStoreState {
  status: NativeStoreStatus;
  /** `pro === true`のときだけ`pro`。null・false・未受信は`trial`の扱い。 */
  access: KnitAccess;
  /** この端末でProを確認したことがあるか。失効後も案内を変えるだけで、解放はしない。 */
  seenBefore: boolean;
  /** この画面で最後に押した復元が、購入を確認できずに終わったか。サインインを取りやめたときも含む。 */
  restoreFoundNothing: boolean;
  requestStatus: () => void;
  requestPurchase: () => void;
  requestRestore: () => void;
}

/**
 * Proの購入状態をネイティブから受け取る。購読は画面の準備ができる前に始め、最新の状態だけを使う。
 *
 * 状態の`state`や`failure`から利用権限を推測しない。`pro === true`のときだけ全段を使える。
 * 購入の要求は利用者がボタンを押したときだけ送る。
 */
export function useProStore(): ProStoreState {
  const [status, setStatus] = useState<NativeStoreStatus>(INITIAL_STATUS);
  const [seenBefore, setSeenBefore] = useState(wasConfirmedBefore);
  const [restoreFoundNothing, setRestoreFoundNothing] = useState(false);
  // 復元が`restoring`を見せてから、購入なしで`ready`へ戻ったときだけ「見つからない」と扱う。
  const restoringRef = useRef(false);

  useEffect(() => listenNativeStore((next) => {
    if (next.pro === true) {
      restoringRef.current = false;
      setRestoreFoundNothing(false);
      // 状態が立て続けに届いても、失効へ変わる前に確認済みの印を残す。
      setSeenBefore(true);
      rememberConfirmed();
    } else if (next.state === 'restoring') {
      restoringRef.current = true;
    } else if (restoringRef.current) {
      restoringRef.current = false;
      // ここは`pro === true`ではないと分かっている。復元が購入を見つけずに終わった。
      if (next.state === 'ready') setRestoreFoundNothing(true);
    }
    setStatus(next);
  }), []);

  const requestStatus = useCallback(() => {
    setRestoreFoundNothing(false);
    requestNativeStoreStatus();
  }, []);
  const requestPurchase = useCallback(() => {
    setRestoreFoundNothing(false);
    requestNativeProPurchase();
  }, []);
  const requestRestore = useCallback(() => {
    setRestoreFoundNothing(false);
    requestNativeProRestore();
  }, []);

  return {
    status,
    access: status.pro === true ? 'pro' : 'trial',
    seenBefore,
    restoreFoundNothing,
    requestStatus,
    requestPurchase,
    requestRestore,
  };
}
