import { useCallback, useState, useSyncExternalStore } from 'react';

/** 編み進めモードで固定する画面の向き。固定できる画面だけが使い、ほかの端末は端末の向きに従う（`undefined`）。 */
export type KnitFullScreenOrientation = 'portrait' | 'landscape';

export interface KnitFullScreen {
  active: boolean;
  /** 固定する向き。画面を回していればその向き、いなければ全画面の間だけ入ったときの向き。固定しない間は`undefined`。 */
  orientation: KnitFullScreenOrientation | undefined;
  /** 今の画面の向き。画面を回すボタンの案内に使う。 */
  displayedOrientation: KnitFullScreenOrientation;
  enter: () => void;
  exit: () => void;
  /** 縦と横を入れ替えて固定する。 */
  turn: () => void;
  /** 固定をやめて端末の向きに従う（画面の向きを固定できなくなったとき）。 */
  releaseOrientation: () => void;
}

interface ScreenState {
  fullScreen: boolean;
  /** 全画面に入ったときの向き。全画面の間だけ固定する。 */
  entered?: KnitFullScreenOrientation;
  /** ボタンで回した向き。編み進めモードを抜けるまで固定する。 */
  turned?: KnitFullScreenOrientation;
}

const INITIAL_STATE: ScreenState = { fullScreen: false };

function readOrientation(): KnitFullScreenOrientation {
  return window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
}

function subscribeResize(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

const fixedOrientation = (state: ScreenState) => state.turned ?? state.entered;

/**
 * 編み進めモードの全画面表示と、画面の向き。全画面では編み図だけを画面いっぱいに見せる。
 *
 * 編み進めモードを抜けたら（別の編み図へ替わったときを含む）全画面も、回した向きも終える。
 */
export function useKnitFullScreen(knitting: boolean): KnitFullScreen {
  const [state, setState] = useState(INITIAL_STATE);
  const screenOrientation = useSyncExternalStore(subscribeResize, readOrientation);
  // 編み進めモードに入り直しても、前の全画面と回した向きを復活させない。
  if (!knitting && state !== INITIAL_STATE) setState(INITIAL_STATE);
  const { fullScreen } = state;
  const orientation = knitting ? fixedOrientation(state) : undefined;

  const enter = useCallback(() => setState((current) => ({ ...current, fullScreen: true, entered: readOrientation() })), []);
  const exit = useCallback(() => setState(({ turned }) => ({ fullScreen: false, turned })), []);
  const turn = useCallback(() => setState((current) => ({
    ...current, turned: (fixedOrientation(current) ?? readOrientation()) === 'portrait' ? 'landscape' : 'portrait',
  })), []);
  const releaseOrientation = useCallback(() => setState((current) => (
    fixedOrientation(current) ? { fullScreen: current.fullScreen } : current)), []);

  return { active: knitting && fullScreen, orientation, displayedOrientation: orientation ?? screenOrientation, enter, exit, turn, releaseOrientation };
}
