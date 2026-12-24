import { normalizeGuideLines } from '../model/guideLines';
import { BackupLimitError, InvalidBackupError } from './backupErrors';
import { Gunzip, gzipSync, strFromU8, strToU8 } from 'fflate';
import { Board, cellStitchId, MAX_BOARD_SIZE, packCell, type BlockAnchor, type PatternBlock } from '../model/Board';
import { normalizeBackgroundColor } from '../model/boardColors';
import { STITCH_BY_ID, STITCH_CATALOG_VERSION, type StitchDefinition } from '../stitches/catalog';
import { base64ToBytes, bytesToBase64 } from '../util/base64';
import { isRepresentableDateTime } from '../util/dateTime';
import type { ChartDocument, ImportBackupResult } from './chartDocument';

interface BackupDocument extends Omit<ChartDocument, 'cells'> { cells: string }
interface BackupPayload {
  format: 'knitting-editor';
  version: 2;
  stitchCatalogVersion?: number;
  exportedAt: string;
  documents: BackupDocument[];
  blocks: PatternBlock[];
}

export const BACKUP_LIMITS = {
  maxCompressedBytes: 32 * 1024 * 1024,
  maxDecompressedBytes: 256 * 1024 * 1024,
  maxDocuments: 500,
  maxBlocks: 5_000,
  maxBlockAnchors: MAX_BOARD_SIZE * MAX_BOARD_SIZE,
} as const;
function footprintOverlaps(occupied: Set<number>, cols: number, row: number, col: number, definition: StitchDefinition): boolean {
  for (let y = 0; y < definition.height; y++) {
    for (let x = 0; x < definition.width; x++) {
      if (occupied.has((row + y) * cols + col + x)) return true;
    }
  }
  return false;
}

function addFootprint(occupied: Set<number>, cols: number, row: number, col: number, definition: StitchDefinition): void {
  for (let y = 0; y < definition.height; y++) {
    for (let x = 0; x < definition.width; x++) occupied.add((row + y) * cols + col + x);
  }
}

/**
 * 盤面のセル配列を検査し、先に受け入れた記号と重なる記号を`bytes`から消す。
 * 重なりは#157の修正前の段・列の削除で保存され得た（その盤面から作ったブロックにも入り得た）ため、
 * 編み図ごと拒否せず`Board`の読み込みと同じく行優先で先に走査した起点を残す。
 * 未知の記号とはみ出す記号は破損として拒否する。
 */
function normalizePackedCells(rows: number, cols: number, bytes: Uint8Array): void {
  if (bytes.byteLength % Uint32Array.BYTES_PER_ELEMENT !== 0) throw new InvalidBackupError('盤面データが破損しています');
  const cells = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / Uint32Array.BYTES_PER_ELEMENT);
  const legacyEncoding = cells.every((value) => value === 0 || (cellStitchId(value) === 0 && STITCH_BY_ID.has(value)));
  if (legacyEncoding) return;
  const occupied = new Set<number>();
  for (let index = 0; index < cells.length; index++) {
    const value = cells[index];
    if (!value) continue;
    const definition = cellDefinition(value);
    if (!definition) throw new InvalidBackupError('未対応の記号が盤面に含まれています');
    const row = Math.floor(index / cols);
    const col = index % cols;
    if (row + definition.height > rows || col + definition.width > cols) {
      throw new InvalidBackupError('盤面データが破損しています');
    }
    if (footprintOverlaps(occupied, cols, row, col, definition)) { cells[index] = 0; continue; }
    addFootprint(occupied, cols, row, col, definition);
  }
}

function cellDefinition(value: number): StitchDefinition | undefined {
  return STITCH_BY_ID.get(cellStitchId(value)) ?? (cellStitchId(value) === 0 ? STITCH_BY_ID.get(value) : undefined);
}

function restoreBlock(value: unknown, now: number): PatternBlock {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InvalidBackupError('ブロックデータが破損しています');
  const block = value as Partial<PatternBlock>;
  if (typeof block.name !== 'string' || !block.name.trim()
      || typeof block.rows !== 'number' || typeof block.cols !== 'number'
      || !Number.isInteger(block.rows) || !Number.isInteger(block.cols)
      || block.rows < 1 || block.cols < 1 || block.rows > MAX_BOARD_SIZE || block.cols > MAX_BOARD_SIZE
      || !Array.isArray(block.anchors)) {
    throw new InvalidBackupError('ブロックデータが破損しています');
  }
  const rows = block.rows;
  const cols = block.cols;
  const occupied = new Set<number>();
  const anchors: BlockAnchor[] = [];
  for (const value of block.anchors) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InvalidBackupError('ブロックデータが破損しています');
    const anchor = value as Partial<BlockAnchor>;
    if (typeof anchor.row !== 'number' || typeof anchor.col !== 'number'
        || typeof anchor.value !== 'number'
        || !Number.isInteger(anchor.row) || !Number.isInteger(anchor.col)
        || anchor.row < 0 || anchor.col < 0
        || anchor.row >= rows || anchor.col >= cols
        || !Number.isSafeInteger(anchor.value) || anchor.value! < 1 || anchor.value! > 0xffff_ffff) {
      throw new InvalidBackupError('ブロックデータが破損しています');
    }
    const row = anchor.row;
    const col = anchor.col;
    const packedValue = anchor.value;
    const definition = cellDefinition(packedValue);
    if (!definition || row + definition.height > rows || col + definition.width > cols) {
      throw new InvalidBackupError('ブロックに未対応または不正な記号が含まれています');
    }
    // 盤面と同じく、先に受け入れた記号と重なる記号は除く。
    if (footprintOverlaps(occupied, cols, row, col, definition)) continue;
    addFootprint(occupied, cols, row, col, definition);
    anchors.push({ row, col, value: cellStitchId(packedValue) === 0 ? packCell(packedValue, 0) : packedValue });
  }
  const lines = normalizeGuideLines(block.lines, rows, cols);
  return {
    id: crypto.randomUUID(),
    name: `${block.name.trim()}（復元）`,
    rows,
    cols,
    anchors,
    ...(lines.length ? { lines } : {}),
    createdAt: now,
  };
}

/**
 * 壊れたファイルや`.knit`以外のファイルを復元しようとしたときの理由。解凍やJSONの読み取りで出る
 * ライブラリ・ブラウザのエラーは英語なので、利用者にはこちらを見せる。
 */
export const UNREADABLE_BACKUP_MESSAGE = 'バックアップを読み込めませんでした。ファイルが壊れているか、.knitのバックアップではありません';

export function gunzipWithLimit(data: Uint8Array, limit = BACKUP_LIMITS.maxDecompressedBytes as number): Uint8Array {
  if (data.byteLength > BACKUP_LIMITS.maxCompressedBytes) throw new BackupLimitError('バックアップファイルが大きすぎます');
  const chunks: Uint8Array[] = [];
  let total = 0;
  const gunzip = new Gunzip((chunk) => {
    total += chunk.byteLength;
    if (total > limit) throw new BackupLimitError('解凍後のバックアップが大きすぎます');
    chunks.push(chunk.slice());
  });
  // 小さな圧縮入力でも大きく展開されるため、入力を細かく分けて上限を確認する。
  for (let offset = 0; offset < data.length; offset += 256) {
    gunzip.push(data.subarray(offset, offset + 256), offset + 256 >= data.length);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

/** `.knit`を解凍してJSONとして読む。上限を超えたとき以外の失敗は、`UNREADABLE_BACKUP_MESSAGE`にする。 */
function readBackupPayload(data: Uint8Array): unknown {
  let text: string;
  try {
    text = strFromU8(gunzipWithLimit(data));
  } catch (error) {
    if (error instanceof BackupLimitError) throw error;
    throw new InvalidBackupError(UNREADABLE_BACKUP_MESSAGE);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new InvalidBackupError(UNREADABLE_BACKUP_MESSAGE);
  }
}

export const BACKUP_EXPORT_LIMIT_MESSAGE = 'バックアップの上限を超えています。編み図を個別に書き出すか、不要な編み図を削除してください。';

export function encodeBackup(documents: ChartDocument[], blocks: PatternBlock[]): Uint8Array<ArrayBuffer> {
  if (documents.length > BACKUP_LIMITS.maxDocuments || blocks.length > BACKUP_LIMITS.maxBlocks
      || blocks.reduce((total, block) => total + block.anchors.length, 0) > BACKUP_LIMITS.maxBlockAnchors) {
    throw new BackupLimitError(BACKUP_EXPORT_LIMIT_MESSAGE);
  }
  // セルのbase64だけで上限を超える場合は、巨大なJSONを作る前に止める。
  const cellBytes = documents.reduce((total, item) => total + 4 * Math.ceil(item.cells.byteLength / 3), 0);
  if (cellBytes > BACKUP_LIMITS.maxDecompressedBytes) throw new BackupLimitError(BACKUP_EXPORT_LIMIT_MESSAGE);
  const payload: BackupPayload = {
    format: 'knitting-editor', version: 2, stitchCatalogVersion: STITCH_CATALOG_VERSION, exportedAt: new Date().toISOString(),
    documents: documents.map((item) => ({ ...item, cells: bytesToBase64(new Uint8Array(item.cells)) })), blocks,
  };
  const bytes = strToU8(JSON.stringify(payload));
  if (bytes.byteLength > BACKUP_LIMITS.maxDecompressedBytes) throw new BackupLimitError(BACKUP_EXPORT_LIMIT_MESSAGE);
  const compressed = gzipSync(bytes);
  if (compressed.byteLength > BACKUP_LIMITS.maxCompressedBytes) throw new BackupLimitError(BACKUP_EXPORT_LIMIT_MESSAGE);
  return compressed;
}

export function decodeBackup(data: Uint8Array): ImportBackupResult & { blocks: PatternBlock[] } {
  const parsed = readBackupPayload(data);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new InvalidBackupError('対応していないバックアップ形式です');
  const payload = parsed as BackupPayload;
  if (payload.format !== 'knitting-editor' || payload.version !== 2 || !Array.isArray(payload.documents)) {
    throw new InvalidBackupError('対応していないバックアップ形式です');
  }
  if (payload.blocks !== undefined && !Array.isArray(payload.blocks)) {
    throw new InvalidBackupError('バックアップ形式が不正です');
  }
  const blocks = payload.blocks ?? [];
  if (payload.documents.length > BACKUP_LIMITS.maxDocuments || blocks.length > BACKUP_LIMITS.maxBlocks) {
    throw new BackupLimitError('バックアップ内の件数が上限を超えています');
  }
  if ((payload.stitchCatalogVersion ?? 1) > STITCH_CATALOG_VERSION) {
    throw new InvalidBackupError('新しい版で作られたバックアップです。最新の版に更新してから読み込んでください');
  }
  const now = Date.now();
  const restoredDocuments = payload.documents.map((item): ChartDocument => {
    if (!item || typeof item.name !== 'string' || !Number.isInteger(item.rows) || !Number.isInteger(item.cols)) {
      throw new InvalidBackupError('編み図データが破損しています');
    }
    try { Board.validateSize(item.rows, item.cols); }
    catch (error) { throw new InvalidBackupError(error instanceof Error ? error.message : '編み図データが破損しています'); }
    if (typeof item.cells !== 'string') throw new InvalidBackupError('盤面データが破損しています');
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = base64ToBytes(item.cells);
    } catch {
      throw new InvalidBackupError('盤面データが破損しています');
    }
    if (bytes.byteLength !== item.rows * item.cols * Uint32Array.BYTES_PER_ELEMENT) throw new InvalidBackupError('盤面データが破損しています');
    normalizePackedCells(item.rows, item.cols, bytes);
    // 地の色が壊れていても編み図は捨てず、白い地として復元する。
    const { backgroundColor: rawBackground, guideLines: rawLines, ...rest } = item;
    const backgroundColor = normalizeBackgroundColor(rawBackground);
    const lines = normalizeGuideLines(rawLines, item.rows, item.cols);
    // `base64ToBytes`は編み図ごとにちょうどの長さの新しいバッファを作るので、正規化で書き換えても、
    // コピーせずにそのまま渡しても、他の編み図とバッファを共有しない。
    return {
      ...rest, ...(lines.length ? { guideLines: lines } : {}), ...(backgroundColor ? { backgroundColor } : {}),
      id: crypto.randomUUID(), name: `${item.name}（復元）`, cells: bytes.buffer,
      // 一覧の順序のため更新日時だけ元の値を保つ。作成日時は復元時刻にし、
      // 復元した直後に「まだバックアップしていません」の勧めが出ないようにする。
      // 日時として表せない更新日時は、そのまま保存すると一覧の描画で例外になるので復元時刻にする。
      createdAt: now,
      updatedAt: isRepresentableDateTime(item.updatedAt) ? item.updatedAt : now,
    };
  });
  const restoredBlocks = blocks.map((block) => restoreBlock(block, now));
  const anchorCount = restoredBlocks.reduce((total, block) => total + block.anchors.length, 0);
  if (anchorCount > BACKUP_LIMITS.maxBlockAnchors) throw new BackupLimitError('バックアップ内の記号数が上限を超えています');
  return { count: restoredDocuments.length, documents: restoredDocuments, blocks: restoredBlocks };
}
