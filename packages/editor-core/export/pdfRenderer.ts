import pdfWorkerUrl from './pdf.worker.ts?worker&url';
import { createWorkerTask } from '../util/workerStarter';
import type { Board } from '../model/Board';
import { DEFAULT_BACKGROUND_COLOR } from '../model/boardColors';
import type { PdfLayoutOptions } from './pdfLayout';
import type { PdfRequest } from './pdfDocument';
import type { PdfResponse } from './pdf.worker';

const PDF_WORKER_ERROR = 'PDFを生成できませんでした。もう一度お試しください。';
const pdfTask = createWorkerTask(pdfWorkerUrl);
export const prefetchPdfWorker = pdfTask.preload;

/**
 * 盤面をPDFにする。盤面は呼び出した時点で写し取り、Workerの起動を待つ間に
 * 元に戻す・描くなどで盤面が変わっても、保存を始めた時点の内容を出力する。
 */
export async function renderPdf(board: Board, options: PdfLayoutOptions, background: string = DEFAULT_BACKGROUND_COLOR): Promise<Blob> {
  // セルは写しを取る。線の配列は変更のたびに作り直されて凍結されているので、参照を持てば足りる。
  const cells = board.cells.slice().buffer;
  const request: PdfRequest = { rows: board.rows, cols: board.cols, cells, lines: board.lines, background, ...options };
  return pdfTask.run<PdfResponse, Blob>((worker) => {
    // 写しは起動確認後に1回だけ転送する。
    worker.postMessage(request, [cells]);
  }, (data) => {
    if (!data.ok || !data.pdf) throw new Error((!data.ok && data.error?.trim()) || PDF_WORKER_ERROR);
    return new Blob([data.pdf], { type: 'application/pdf' });
  }, PDF_WORKER_ERROR);
}
