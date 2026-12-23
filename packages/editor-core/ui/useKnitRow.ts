import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { knitRowLimit, type KnitAccess } from '../model/knitProgress';
import type { KnitProgressStore } from '../state/knitProgressStore';
import { hasOpenModal, isEditableTarget } from './hooks';

/** 段番号の入力を読んだ結果。 */
export type KnitRowInput = { ok: true; row: number } | { ok: false; message: string };

/** 段番号を、1段目から盤面の最終段までに収める。 */
export function clampKnitRow(row: number, total: number): number {
  return Math.min(Math.max(1, row), Math.max(1, total));
}

/**
 * 段番号の入力を読む。全角数字と末尾の「段」「段目」は受け付ける。
 * 整数でないもの、空、盤面の段数を超えるものは、理由を添えて断る。
 */
export function parseKnitRowInput(text: string, total: number): KnitRowInput {
  const message = `段番号は1〜${total}の整数で入力してください。`;
  const match = /^(\d+)(?:段目?)?$/.exec(text.normalize('NFKC').trim());
  if (!match) return { ok: false, message };
  const row = Number(match[1]);
  return row >= 1 && row <= total ? { ok: true, row } : { ok: false, message };
}

export const KNIT_ROW_SAVE_ERROR_MESSAGE = '編んでいる段を保存できませんでした。';

export interface KnitRowOptions {
  /** 開いている編み図の進み具合。 */
  store: KnitProgressStore | undefined;
  /** 盤面の段数。 */
  total: number;
  /** 購入済みか試用か。変わったら、それぞれの記録に切り替える。 */
  access: KnitAccess;
  /** 編み進めモードに入っているか。入ったときに、まだ無い記録を作る。 */
  active: boolean;
  notify: (text: string) => void;
}

export interface KnitRow {
  /** 今編んでいる段。盤面の表示と同じく下から数える。 */
  row: number;
  total: number;
  /** 無料範囲を超える段への移動要求。購入の案内を閉じるまで、要求した段を覚えておく。 */
  lockedRow: number | undefined;
  /** 次の段（上）へ。最終段では何もせず`false`を返す。 */
  next: () => boolean;
  /** 前の段（下）へ。1段目では何もせず`false`を返す。 */
  previous: () => boolean;
  /** 指定の段へ。無料範囲の外なら移らず`lockedRow`を立て、`false`を返す。 */
  goTo: (row: number) => boolean;
  /** 段への移動要求を忘れる。購入の案内を閉じたときに呼ぶ。 */
  dismissLockedRow: () => void;
  /** 段番号の保存を終えるまで待つ。盤面を保存した後、画面を離れる前に呼ぶ。 */
  save: () => Promise<boolean>;
}

/** 無料範囲の外で要求された段。編み図が替わるか、モードを抜けたら忘れる。 */
interface LockedRowRequest {
  store: KnitProgressStore;
  row: number;
}

/**
 * 編み進めモードで今編んでいる段。段は編み図ごとに覚え、送るたびにすぐ保存する。
 * まだ編んでいない編み図は1段目から始める。
 */
export function useKnitRow({ store, total, access, active, notify }: KnitRowOptions): KnitRow {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const [lockedRequest, setLockedRequest] = useState<LockedRowRequest>();
  // 編み進めモードを抜けたときや、別の編み図へ替わったときは、要求を二度と復活させない。
  const matchedRequest = lockedRequest && active && store === lockedRequest.store ? lockedRequest : undefined;
  if (lockedRequest && !matchedRequest) setLockedRequest(undefined);
  const latestRef = useRef({ store, total, access, notify, lockedRequest: matchedRequest });
  latestRef.current = { store, total, access, notify, lockedRequest: matchedRequest };
  // 同じ失敗を段を送るたびに知らせない。保存できたら、次の失敗はまた知らせる。
  const failedRef = useRef(false);

  const save = useCallback(async () => {
    const { store: target } = latestRef.current;
    if (!target) return true;
    const saved = await target.flush();
    if (!saved && !failedRef.current) latestRef.current.notify(KNIT_ROW_SAVE_ERROR_MESSAGE);
    failedRef.current = !saved;
    return saved;
  }, []);

  // 描画の前に段を決める。購入直後に前の段が一瞬見えたり、間違った段を保存したりしない。
  useLayoutEffect(() => {
    if (!active || !store) return;
    const request = latestRef.current.lockedRequest;
    if (access === 'pro' && request) {
      // 購入済みの記録が既にあれば、その段から再開する。要求先では上書きしない。
      if (store.progress.rows().pro === undefined) {
        store.progress.moveTo('pro', clampKnitRow(request.row, latestRef.current.total));
      }
      setLockedRequest(undefined);
    }
    store.progress.begin(access);
    refresh();
    void save();
  }, [active, store, access, save]);

  const currentRow = () => {
    const { store: target, total: rows, access: current, lockedRequest: request } = latestRef.current;
    if (!target) return 1;
    // 購入が確定した直後、記録を書き換える前の描画でも要求先を見せる。前の段を一瞬見せない。
    if (current === 'pro' && request && target.progress.rows().pro === undefined) {
      return clampKnitRow(request.row, rows);
    }
    return clampKnitRow(target.progress.row(current), knitRowLimit(rows, current));
  };
  const currentRowRef = useRef(currentRow);
  currentRowRef.current = currentRow;

  const goTo = useCallback((target: number) => {
    const { store: progressStore, total: rows, access: current } = latestRef.current;
    if (!progressStore || !Number.isInteger(target) || target < 1 || target > rows) return false;
    if (target > knitRowLimit(rows, current)) {
      setLockedRequest({ store: progressStore, row: target });
      return false;
    }
    setLockedRequest(undefined);
    if (target === currentRowRef.current()) return true;
    progressStore.progress.moveTo(current, target);
    refresh();
    void save();
    return true;
  }, [save]);
  // 描画を待たずに続けて押されても、押した回数だけ進むよう、そのつど今の段を読む。
  const next = useCallback(() => goTo(currentRowRef.current() + 1), [goTo]);
  const previous = useCallback(() => goTo(currentRowRef.current() - 1), [goTo]);
  const dismissLockedRow = useCallback(() => setLockedRequest(undefined), []);

  return {
    row: currentRow(), total,
    lockedRow: matchedRequest && access !== 'pro' ? matchedRequest.row : undefined,
    next, previous, goTo, dismissLockedRow, save,
  };
}

/**
 * 編み進めモードの間だけ、↑で次の段、↓で前の段へ送る（iPadのハードウェアキーボード）。
 * 入力欄・ダイアログ・修飾キー付きの操作は対象にしない。押し続けたときの連続送りは行わない。
 */
export function useKnitRowShortcuts({ active, next, previous }: { active: boolean; next: () => void; previous: () => void }) {
  useEffect(() => {
    if (!active) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      if (isEditableTarget(event.target) || hasOpenModal()) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      // 押し続けても送らないが、ページのスクロールには使わせない。
      event.preventDefault();
      if (event.repeat) return;
      if (event.key === 'ArrowUp') next(); else previous();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [active, next, previous]);
}
