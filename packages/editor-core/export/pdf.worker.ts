/// <reference lib="webworker" />
import { buildPdf, type PdfRequest } from './pdfDocument';
import { errorMessage } from '../util/errors';
import type { WorkerReadyMessage } from '../util/workerStarter';

/** PDF Workerの応答。成功時だけ`pdf`を持つ。 */
export type PdfResponse = { ok: true; pdf: ArrayBuffer } | { ok: false; error: string };

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.postMessage({ ready: true } satisfies WorkerReadyMessage);
  self.onmessage = (event: MessageEvent<PdfRequest>) => {
    try {
      const pdf = buildPdf(event.data);
      self.postMessage({ ok: true, pdf: pdf.buffer } satisfies PdfResponse, { transfer: [pdf.buffer] });
    } catch (error) {
      self.postMessage({ ok: false, error: errorMessage(error) } satisfies PdfResponse);
    }
  };
}
