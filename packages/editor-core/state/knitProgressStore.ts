import type { Board } from '../model/Board';
import { KnitProgress, type KnitAccess, type KnitRows } from '../model/knitProgress';

/** 段番号の保存先。 */
export interface KnitProgressStorage {
  read: (documentId: string) => Promise<KnitRows>;
  /** 渡した記録だけを書き込む。編み図が既に削除されていれば、何も書かずに成功とする。 */
  write: (documentId: string, rows: KnitRows) => Promise<void>;
}

const ACCESSES: readonly KnitAccess[] = ['pro', 'trial'];

/**
 * 開いている編み図の進み具合と、その保存を受け持つ。編み図を開くたびに1つ作る。
 *
 * 段の追加・削除に追従した段番号は、盤面と同じトランザクションで保存する（`useEditorSession`）。
 * 段送りは盤面を変えないので、`flush`で段番号だけをすぐ保存する。
 */
export class KnitProgressStore {
  readonly progress: KnitProgress;
  private saved: KnitRows = {};
  private loading: Promise<boolean> | undefined;
  private writing: Promise<boolean> | undefined;

  /** `storage`を省くとメモリ上だけで持つ（編み進めモードの無いWeb版）。 */
  constructor(readonly board: Board, public documentId: string, private readonly storage?: KnitProgressStorage) {
    this.progress = new KnitProgress(board.rowLayout);
    if (!storage) this.progress.load({});
  }

  /** 保存済みの段番号を読む。読めなければ`false`を返し、次に呼ばれたときに読み直す。 */
  load(): Promise<boolean> {
    if (this.progress.loaded || !this.storage) return Promise.resolve(true);
    this.loading ??= this.storage.read(this.documentId).then((rows) => {
      // 保存のトランザクションで先に読み込んでいれば、後から届いた値で上書きしない。
      if (!this.progress.loaded) this.applyStoredRows(rows);
      return true;
    }, () => this.progress.loaded).finally(() => { this.loading = undefined; });
    return this.loading;
  }

  /**
   * 盤面の保存と同じトランザクションで読んだ保存済みの段番号を反映する。
   * すでに別の読み込みが済んでいれば上書きしない。
   */
  applyStoredRows(rows: KnitRows): void {
    if (this.progress.loaded) return;
    this.saved = this.progress.load(rows);
  }

  /** 盤面と一緒に保存する段番号。保存済みの値と違うものだけを返し、読めていない間は`undefined`。 */
  rowsToSave(): KnitRows | undefined {
    return this.storage ? this.unsaved() : undefined;
  }

  /** 今の段番号をすべて返す。競合で新しい編み図として保存するときに引き継ぐ。 */
  allRows(): KnitRows | undefined {
    return this.storage && this.progress.loaded ? this.progress.rows() : undefined;
  }

  markSaved(rows: KnitRows): void {
    this.saved = { ...this.saved, ...rows };
  }

  /**
   * 保存していない段番号を書き込み、終わるまで待つ。書き込み中に段を送ったら、続けて最新の段を書き込む。
   * 盤面に未保存の変更があるときは呼ばない（盤面と一緒に保存する）。
   */
  flush(): Promise<boolean> {
    if (this.writing) return this.writing;
    if (!this.storage || !this.unsaved()) return Promise.resolve(true);
    this.writing = this.writeUnsaved(this.storage);
    return this.writing;
  }

  private async writeUnsaved(storage: KnitProgressStorage): Promise<boolean> {
    try {
      for (let unsaved = this.unsaved(); unsaved; unsaved = this.unsaved()) {
        await storage.write(this.documentId, unsaved);
        this.markSaved(unsaved);
      }
      return true;
    } catch { return false; }
    // 最後の確認と同時に外す。間に送られた段を、終わった書き込みに任せて取りこぼさないため。
    finally { this.writing = undefined; }
  }

  private unsaved(): KnitRows | undefined {
    if (!this.progress.loaded) return undefined;
    const rows = this.progress.rows();
    const changed = ACCESSES.filter((access) => rows[access] !== undefined && rows[access] !== this.saved[access]);
    return changed.length ? Object.fromEntries(changed.map((access) => [access, rows[access]])) : undefined;
  }
}
