import { useSyncExternalStore } from 'react';

/** 開いたiPhone Duoの内側の画面。ほかのiPhoneは、縦・横のどちらでも短い辺が600pxに届かない。 */
const UNFOLDED_SCREEN = '(min-width: 600px) and (min-height: 600px)';

/**
 * アプリが画面の向きを固定できる画面か。iPadと、開いたiPhone Duoの内側の画面では、
 * OSがアプリの指定を受け付けないので、端末の向きに従う。Duoは開閉で変わる。
 */
export function canFixOrientation(): boolean {
  return /iPhone/.test(navigator.userAgent) && window.matchMedia?.(UNFOLDED_SCREEN).matches !== true;
}

function subscribe(onChange: () => void): () => void {
  const unfolded = window.matchMedia?.(UNFOLDED_SCREEN);
  unfolded?.addEventListener('change', onChange);
  return () => unfolded?.removeEventListener('change', onChange);
}

export function useCanFixOrientation(): boolean {
  return useSyncExternalStore(subscribe, canFixOrientation);
}
