import { useCallback, useEffect, useRef, useState } from 'react';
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

export interface KnitRowOptions {
  /** 開いている編み図。替わったら1段目に戻す（進み具合の保存は#548）。 */
  documentId: string | undefined;
  /** 盤面の段数。 */
  total: number;
  /** その段へ進めてよいか。無料で試せる範囲（#543）を差し込む。省くと常に進める。 */
  canReachRow?: (row: number) => boolean;
}

export interface KnitRow {
  /** 今編んでいる段。盤面の表示と同じく下から数える。 */
  row: number;
  total: number;
  /** 次の段（上）へ。最終段では何もせず`false`を返す。 */
  next: () => boolean;
  /** 前の段（下）へ。1段目では何もせず`false`を返す。 */
  previous: () => boolean;
  /** 指定の段へ。整数で1〜段数のときだけ移り、`true`を返す。 */
  goTo: (row: number) => boolean;
}

/**
 * 編み進めモードで今編んでいる段を、開いている編み図ごとにメモリ上で持つ。
 * 最初は1段目。段数が減ったら最終段に丸めて見せる。
 */
export function useKnitRow({ documentId, total, canReachRow }: KnitRowOptions): KnitRow {
  const [stored, setStored] = useState<{ documentId: string | undefined; row: number }>({ documentId, row: 1 });
  const row = stored.documentId === documentId ? clampKnitRow(stored.row, total) : 1;
  // 描画を待たずに続けて押されても、押した回数だけ進むよう、最新の値を参照で持つ。
  const latestRef = useRef({ documentId, total, row, canReachRow });
  latestRef.current = { documentId, total, row, canReachRow };

  const goTo = useCallback((target: number) => {
    const latest = latestRef.current;
    if (!Number.isInteger(target) || target < 1 || target > latest.total) return false;
    if (target === latest.row) return true;
    if (latest.canReachRow && !latest.canReachRow(target)) return false;
    latest.row = target;
    setStored({ documentId: latest.documentId, row: target });
    return true;
  }, []);
  const next = useCallback(() => goTo(latestRef.current.row + 1), [goTo]);
  const previous = useCallback(() => goTo(latestRef.current.row - 1), [goTo]);

  return { row, total, next, previous, goTo };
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
