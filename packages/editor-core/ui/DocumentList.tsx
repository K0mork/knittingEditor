import { useEffect, useRef, useState } from 'react';
import { ThumbnailCache, thumbnailSize } from '../model/thumbnail';
import type { ChartDocument } from '../storage/database';
import {
  DOCUMENT_ACTION_LABELS, deleteSelectedLabel, documentAccessibleName, documentActionName, documentSelectName, formatUpdatedAt, msUntilNextDay,
  updatedAtDateTime,
} from './documentListText';

/** 一覧を閉じて開き直しても作り直さないよう、縮小画像はモジュールで1つの置き場に覚える。 */
const thumbnailCache = new ThumbnailCache();

/**
 * 縮小画像の枠の内側の大きさ（CSS px）。`base.css`の`.document-thumbnail-frame`の64pxから枠線を
 * 除いた値。これより大きい縮小画像は縮めて表示するので、`pixelated`のままだと段や目が抜けて
 * 見える。そのときは滑らかに縮める。
 */
const THUMBNAIL_FRAME_INNER_SIZE = 62;

/**
 * 日付が変わったら描き直す。一覧を開いたまま0時を過ぎても「今日」が残らないようにする。
 * 端末のスリープやアプリの中断中はタイマーが遅れることがあるので、画面に戻ったときにも描き直す。
 */
function useDayChange(): void {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const redraw = () => setTick((value) => value + 1);
    // 0時ちょうどより少し後に起こし、タイマーの誤差で前日のまま描かないようにする。
    const timer = setTimeout(redraw, msUntilNextDay() + 1000);
    const onVisibilityChange = () => { if (document.visibilityState === 'visible') redraw(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [tick]);
}

/**
 * 編み図の縮小画像。画面に入ってから作って描く。編み図が多く盤面が大きくても、一覧を開いた
 * 時点では見えている数件分しか計算しない。読み上げは項目のボタンの名前に任せ、画像は読ませない。
 */
function DocumentThumbnail({ document }: { document: ChartDocument }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { width, height } = thumbnailSize(document.rows, document.cols);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => {
      const context = canvas.getContext('2d');
      if (!context) return;
      const thumbnail = thumbnailCache.get(document);
      context.putImageData(new ImageData(thumbnail.pixels, thumbnail.width, thumbnail.height), 0, 0);
    };
    if (typeof IntersectionObserver === 'undefined') { draw(); return; }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      draw();
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [document]);
  const className = Math.max(width, height) > THUMBNAIL_FRAME_INNER_SIZE ? 'document-thumbnail downscaled' : 'document-thumbnail';
  return <canvas ref={canvasRef} className={className} width={width} height={height} aria-hidden="true" />;
}

export interface DocumentListProps {
  documents: ChartDocument[];
  activeId: string;
  onOpen: (document: ChartDocument) => void;
  onRename: (document: ChartDocument) => void;
  onDuplicate: (document: ChartDocument) => void;
  onDelete: (document: ChartDocument) => void;
  /** チェック欄で選んだ編み図をまとめて削除する。確認と、最低1件を残す判断は呼び出し側で行う。 */
  onDeleteMany: (documents: ChartDocument[]) => void;
}

/**
 * 編み図パネルの一覧。チェック欄・縮小画像・名前・寸法・更新日時と、名前変更・複製・削除のボタンを並べる。
 * チェック欄で1件以上選ぶと、まとめて削除するバーを一覧の下に出す（#268）。
 */
export function DocumentList({ documents, activeId, onOpen, onRename, onDuplicate, onDelete, onDeleteMany }: DocumentListProps) {
  useEffect(() => { thumbnailCache.retain(documents.map((document) => document.id)); }, [documents]);
  useDayChange();
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  // 削除や復元で無くなった編み図は、選択から外れたものとして扱う。
  const selected = documents.filter((document) => selectedIds.has(document.id));
  const allSelected = selected.length === documents.length;
  const toggle = (id: string) => setSelectedIds((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const now = Date.now();
  return <>
    <ul className="document-list">{documents.map((document) => {
      const active = document.id === activeId;
      // 端末に保存済みの値が日時として表せなくても、描画を止めずに属性だけを省く。
      const dateTime = updatedAtDateTime(document.updatedAt);
      return <li className={active ? 'document active' : 'document'} key={document.id}>
        <label className="document-select">
          <input type="checkbox" aria-label={documentSelectName(document.name)} checked={selectedIds.has(document.id)} onChange={() => toggle(document.id)} />
        </label>
        <button className="document-open" aria-label={documentAccessibleName(document, now)} aria-current={active || undefined} onClick={() => onOpen(document)}>
          <span className="document-thumbnail-frame"><DocumentThumbnail document={document} /></span>
          <span className="document-text">
            <span className="document-name">{document.name}</span>
            <small>{document.rows}段×{document.cols}目</small>
            <small><time dateTime={dateTime}>更新 {formatUpdatedAt(document.updatedAt, now)}</time></small>
          </span>
        </button>
        <div className="document-actions">
          <button aria-label={documentActionName('rename', document.name)} onClick={() => onRename(document)}>{DOCUMENT_ACTION_LABELS.rename}</button>
          <button aria-label={documentActionName('duplicate', document.name)} onClick={() => onDuplicate(document)}>{DOCUMENT_ACTION_LABELS.duplicate}</button>
          <button aria-label={documentActionName('delete', document.name)} disabled={documents.length === 1} onClick={() => onDelete(document)}>{DOCUMENT_ACTION_LABELS.delete}</button>
        </div>
      </li>;
    })}</ul>
    {selected.length > 0 && <div className="document-selection" role="group" aria-label="選んだ編み図">
      <p>{selected.length}件を選択中{allSelected && '。1件は残してください'}</p>
      <button onClick={() => setSelectedIds(new Set())}>選択を解除</button>
      <button className="danger" disabled={allSelected} onClick={() => onDeleteMany(selected)}>{deleteSelectedLabel(selected.length)}</button>
    </div>}
  </>;
}
