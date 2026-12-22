import { useCallback, useEffect, useState } from 'react';
import { hasOpenModal } from './hooks';

/** 全画面での画面の向き。iPhoneだけが固定し、ほかの端末は端末の向きに従う（`undefined`）。 */
export type KnitFullScreenOrientation = 'portrait' | 'landscape';

export interface KnitFullScreen {
  active: boolean;
  /** 固定する向き。固定しない端末と、全画面でない間は`undefined`。 */
  orientation: KnitFullScreenOrientation | undefined;
  enter: (orientation?: KnitFullScreenOrientation) => void;
  exit: () => void;
}

/**
 * 編み進めモードの全画面表示。編み図だけを画面いっぱいに見せる。
 *
 * 編み進めモードを抜けたら（別の編み図へ替わったときを含む）全画面も終える。
 * ハードウェアキーボードではEscapeでも抜ける。
 */
export function useKnitFullScreen(knitting: boolean): KnitFullScreen {
  const [state, setState] = useState<{ orientation: KnitFullScreenOrientation | undefined }>();
  // 編み進めモードに入り直しても、前の全画面を復活させない。
  if (state && !knitting) setState(undefined);
  const active = knitting && state !== undefined;

  const enter = useCallback((orientation?: KnitFullScreenOrientation) => setState({ orientation }), []);
  const exit = useCallback(() => setState(undefined), []);

  useEffect(() => {
    if (!active) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || hasOpenModal()) return;
      event.preventDefault();
      exit();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [active, exit]);

  return { active, orientation: active ? state.orientation : undefined, enter, exit };
}
