import type { GuideLine } from '../model/guideLines';

export interface ChartDocument {
  id: string;
  name: string;
  rows: number;
  cols: number;
  cells: ArrayBuffer;
  /**
   * 盤面の地の色（`#rrggbb`）。選んでいない編み図には無く、白として描く（`backgroundColorOf`）。
   * `.knit`にもそのまま入る。この項目を知らない古い版で読み込んでも、白い地で表示されるだけになる。
   */
  backgroundColor?: string;
  guideLines?: GuideLine[];
  createdAt: number;
  updatedAt: number;
}

export interface ImportBackupResult {
  count: number;
  documents: ChartDocument[];
}
