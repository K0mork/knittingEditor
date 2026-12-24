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

/** 復元の結果。`notFound`にはサインインを取りやめたときも含む。 */
export type ProRestoreResult = 'restored' | 'notFound' | 'failed';

export interface ProStoreState {
  status: NativeStoreStatus;
  /** `pro === true`のときだけ`pro`。null・false・未受信は`trial`の扱い。 */
  access: KnitAccess;
  /** この端末でProを確認したことがあるか。失効後も案内を変えるだけで、解放はしない。 */
  seenBefore: boolean;
  /** 最後に押した復元の結果。次に状態・購入・復元を求めるまで残る。 */
  restoreResult: ProRestoreResult | undefined;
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
  const [restoreResult, setRestoreResult] = useState<ProRestoreResult>();
  // この画面で「購入を復元」を押した後、`restoring`を受け取ったときの状態だけを結果として扱う。
  // 読み直し前に始まっていた復元や、購入・状態確認の途中で届いた`restoring`は結果にしない。
  const restoreRequestedRef = useRef(false);
  const restoringRef = useRef(false);

  useEffect(() => listenNativeStore((next) => {
    if (next.pro === true) {
      // 復元の途中で購入が見つかると、`restoring`のまま`pro`が真になって届く。
      if (restoreRequestedRef.current && (restoringRef.current || next.state === 'restoring')) setRestoreResult('restored');
      restoringRef.current = false;
      restoreRequestedRef.current = false;
      // 状態が立て続けに届いても、失効へ変わる前に確認済みの印を残す。
      setSeenBefore(true);
      rememberConfirmed();
    } else if (next.state === 'restoring') {
      if (restoreRequestedRef.current) restoringRef.current = true;
    } else if (restoringRef.current) {
      restoringRef.current = false;
      restoreRequestedRef.current = false;
      // ここは`pro === true`ではないと分かっている。承認待ちへ戻ったときは、結果として扱わない。
      if (next.state === 'failed' && next.failure === 'restoreFailed') setRestoreResult('failed');
      // 復元の後も価格を取得していれば`loading`、取得に失敗していれば`failed`で届く。
      else if (next.state !== 'pending') setRestoreResult('notFound');
    }
    setStatus(next);
  }), []);

  const requestStatus = useCallback(() => {
    setRestoreResult(undefined);
    restoreRequestedRef.current = false;
    restoringRef.current = false;
    requestNativeStoreStatus();
  }, []);
  const requestPurchase = useCallback(() => {
    setRestoreResult(undefined);
    restoreRequestedRef.current = false;
    restoringRef.current = false;
    requestNativeProPurchase();
  }, []);
  const requestRestore = useCallback(() => {
    setRestoreResult(undefined);
    restoreRequestedRef.current = true;
    restoringRef.current = false;
    requestNativeProRestore();
  }, []);

  return {
    status,
    access: status.pro === true ? 'pro' : 'trial',
    seenBefore,
    restoreResult,
    requestStatus,
    requestPurchase,
    requestRestore,
  };
}
