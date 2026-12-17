import { useCallback, useEffect, useEffectEvent, useMemo, useRef, type RefObject } from 'react';
import { NO_ANALYTICS, type EditorAnalytics } from '../analytics';
import { ChartProgressTracker } from '../chartProgress';
import type { Board } from '../model/Board';

/** 編み図の進捗計測を呼ぶ関数。計測領域が無いときは何も返さない。 */
export type Metric = <T>(action: (tracker: ChartProgressTracker) => T) => T | undefined;

export interface EditorAnalyticsOptions {
  /** ホストが渡す計測先。省略すると何も送らない。 */
  sender?: EditorAnalytics;
}

export interface EditorAnalyticsHandle {
  analytics: EditorAnalytics;
  metric: Metric;
  trackerRef: RefObject<ChartProgressTracker | null | undefined>;
}

/** 編集画面から使う分析の送り先と、編み図の進捗計測の呼び出し口を用意する。 */
export function useEditorAnalytics({ sender }: EditorAnalyticsOptions): EditorAnalyticsHandle {
  const source = sender ?? NO_ANALYTICS;
  // 計測先の障害を編集・保存・出力へ伝播させない。
  const analytics = useMemo<EditorAnalytics>(() => ({
    ...source,
    track: (...args) => { try { source.track(...args); } catch { /* 編集を継続する。 */ } },
    trackFirstEdit: () => { try { source.trackFirstEdit(); } catch { /* 編集を継続する。 */ } },
  }), [source]);
  const trackerRef = useRef<ChartProgressTracker | null | undefined>(undefined);
  if (trackerRef.current === undefined) {
    trackerRef.current = null;
    try {
      const storage = source.chartProgressStorage?.();
      if (storage) trackerRef.current = new ChartProgressTracker({ storage, send: analytics.track });
    } catch { /* 無効な保存領域では計測しない。 */ }
  }
  const metric = useCallback(<T,>(action: (tracker: ChartProgressTracker) => T): T | undefined => {
    try { if (trackerRef.current) return action(trackerRef.current); } catch { /* 編集を継続する。 */ }
  }, []);
  return { analytics, metric, trackerRef };
}

export interface ChartProgressEffectsOptions {
  board: Board | undefined;
  backgroundColor: string;
  activeDocumentId: string | undefined;
  metric: Metric;
  trackerRef: RefObject<ChartProgressTracker | null | undefined>;
}

/** 盤面を開いたときの進捗の基準と、画面を離れる・戻るときの計測を扱う。 */
export function useChartProgressEffects({ board, backgroundColor, activeDocumentId, metric, trackerRef }: ChartProgressEffectsOptions): void {
  const openProgressBaseline = useEffectEvent((documentId: string, openedBoard: Board) => {
    metric((tracker) => tracker.open(documentId, openedBoard, backgroundColor));
  });
  // 同じ盤面の編集や背景色変更では基準を開き直さない。
  useEffect(() => {
    if (board && activeDocumentId !== undefined) openProgressBaseline(activeDocumentId, board);
  }, [board, activeDocumentId]);
  useEffect(() => {
    if (!trackerRef.current) return;
    const pause = () => metric((tracker) => tracker.pause());
    const visibility = () => { if (document.visibilityState === 'hidden') pause(); };
    const timer = setInterval(() => metric((tracker) => tracker.flushIfDue()), 5_000);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visibility);
    if (typeof window !== 'undefined') window.addEventListener('pagehide', pause);
    return () => {
      clearInterval(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visibility);
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', pause);
      pause();
    };
  }, [metric, trackerRef]);
}
