import { canvasLabelMetrics, measureCanvasLabels } from '../canvas/boardDrawing';

export type KnitRowControlsSide = 'left' | 'right';

/** 段送りの位置の保存キー。左のときだけ`left`を入れ、右（既定）では消す。`.knit`には含めない。 */
export const KNIT_CONTROLS_SIDE_KEY = 'knitting-editor:knit-controls-side';

/** 保存された段送りの位置を読む。読めない環境では既定の右にする。 */
export function readKnitControlsSide(): KnitRowControlsSide {
  try {
    return window.localStorage.getItem(KNIT_CONTROLS_SIDE_KEY) === 'left' ? 'left' : 'right';
  } catch {
    // 端末内の記録を読めなくても、編み進めモードの操作は続けられる。
    return 'right';
  }
}

/** 段送りの位置を覚える。右へ戻したときと書けない環境では何もしない。 */
export function saveKnitControlsSide(side: KnitRowControlsSide): void {
  try {
    if (side === 'left') window.localStorage.setItem(KNIT_CONTROLS_SIDE_KEY, 'left');
    else window.localStorage.removeItem(KNIT_CONTROLS_SIDE_KEY);
  } catch {
    // 覚えられなくても、この画面の切り替えは続ける。
  }
}

/** 段番号の帯の幅（px）。左に置いた段送りを、帯に重ねず、その右に並べるために使う。Canvasで測れなければ文字の大きさから求める。 */
export function knitRowBandWidth(rows: number, rootFontSize: number): number {
  const context = document.createElement('canvas').getContext('2d');
  return (context ? measureCanvasLabels(context, rows) : canvasLabelMetrics(rootFontSize)).band;
}
