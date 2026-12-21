import { useCallback, useRef, useState } from 'react';
import type { SaveOutcome } from '../state/useEditorSession';

/** 書き込み中の保存の後に次の編集が残り、編み進めモードへ切り替えられなかったときの案内。 */
export const KNIT_PENDING_MESSAGE = '編集中のため編み進めモードに切り替えられませんでした。もう一度お試しください。';

export interface KnitModeOptions {
  activeDocumentId: string | undefined;
  saveNow: () => Promise<SaveOutcome>;
  notify: (text: string) => void;
}

export interface KnitMode {
  /** 開いている編み図を編み進めモードで表示しているか。 */
  active: boolean;
  /**
   * 盤面の保存を終えてから編み進めモードに入る。保存が保留・失敗したときは入らない。
   * `prepare`は入る直前に呼ぶ。開いているパネルや選択範囲を解除する。
   */
  enter: (prepare: () => void) => Promise<boolean>;
  exit: () => void;
}

/**
 * 編み進めモード（Pro）に入っているかを、開いている編み図ごとに持つ。
 *
 * 盤面を書き換える経路を止めるのは、この状態を受け取る盤面・ショートカット・画面の側。
 * バックアップの復元などで別の編み図に替わったら、編集の状態へ戻す。
 */
export function useKnitMode({ activeDocumentId, saveNow, notify }: KnitModeOptions): KnitMode {
  const [knitDocumentId, setKnitDocumentId] = useState<string>();
  // 別の編み図へ替わったら、描画中に状態を戻す。元の編み図へ戻っても編み進めモードを復活させない。
  if (knitDocumentId !== undefined && knitDocumentId !== activeDocumentId) setKnitDocumentId(undefined);
  const active = knitDocumentId !== undefined && knitDocumentId === activeDocumentId;
  const activeDocumentIdRef = useRef(activeDocumentId);
  activeDocumentIdRef.current = activeDocumentId;
  const enteringRef = useRef(false);

  const enter = useCallback(async (prepare: () => void) => {
    const documentId = activeDocumentIdRef.current;
    if (documentId === undefined || enteringRef.current) return false;
    enteringRef.current = true;
    try {
      const outcome = await saveNow();
      // 失敗は保存の失敗の通知（`onSaveError`）に任せる。保留は黙らず理由を伝える。
      if (outcome === 'pending') notify(KNIT_PENDING_MESSAGE);
      if (outcome === 'pending' || outcome === 'failed') return false;
      // 保存を待つ間に別の編み図へ替わったら入らない。
      if (activeDocumentIdRef.current !== documentId) return false;
      prepare();
      setKnitDocumentId(documentId);
      return true;
    } finally {
      enteringRef.current = false;
    }
  }, [saveNow, notify]);

  const exit = useCallback(() => setKnitDocumentId(undefined), []);

  return { active, enter, exit };
}
