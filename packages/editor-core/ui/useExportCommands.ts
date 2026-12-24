import type { Dispatch, SetStateAction } from 'react';
import { boardSizeBucket, type AnalyticsParameters, type EditorAnalytics } from '../analytics';
import type { ExportAnnotations } from '../export/annotations';
import { renderPdf } from '../export/pdfRenderer';
import type { PdfLayoutOptions } from '../export/pdfLayout';
import { validatePngSize } from '../export/pngLayout';
import { renderPng } from '../export/pngRenderer';
import type { Board } from '../model/Board';
import type { EditorPlatform } from '../platform';
import type { ChartDocument } from '../storage/database';
import type { NotificationAction } from './hooks';
import type { BusyTask } from './useEditorController';
import type { Metric } from './useEditorAnalytics';

export interface ExportCommandsOptions {
  board: Board | undefined;
  activeDocument: ChartDocument | undefined;
  backgroundColor: string;
  metric: Metric;
  analytics: EditorAnalytics;
  platform: EditorPlatform;
  notify: (text: string, action?: NotificationAction) => void;
  setBusy: Dispatch<SetStateAction<BusyTask | undefined>>;
  reportFailure: (operation: string, error: unknown) => void;
}

export interface ExportCommands {
  runPngExport: (cellSize: number, options?: ExportAnnotations) => Promise<void>;
  runPdfExport: (pdfOptions: PdfLayoutOptions) => Promise<void>;
}

/** 開いている編み図をPNG・PDFとして書き出す。 */
export function useExportCommands(options: ExportCommandsOptions): ExportCommands {
  const {
    board, activeDocument, backgroundColor, metric, analytics, platform, notify, setBusy, reportFailure,
  } = options;

  const runChartExport = async (
    format: 'png' | 'pdf',
    busyLabel: BusyTask,
    render: () => Promise<Blob>,
    extraParams: AnalyticsParameters = {},
  ) => {
    if (!board || !activeDocument) return;
    setBusy(busyLabel);
    try {
      // 盤面は出力の待機中もサイズ変更で書き換わるので、出力した盤面の寸法を開始時に固定する。
      const boardSize = boardSizeBucket(board.rows, board.cols);
      const progress = metric((tracker) => tracker.exportParams(board, backgroundColor));
      const blob = await render();
      const outcome = await platform.saveFile(blob, `${activeDocument.name}.${format}`);
      const extra: AnalyticsParameters = progress ? { export_state: progress.export_state, progress_bucket: progress.progress_bucket, chart_origin: progress.chart_origin } : {};
      analytics.track('chart_exported', { export_format: format, ...extraParams, board_size_bucket: boardSize, ...extra });
      // 共有シートの完了待ちは処理中表示を延長しない。
      void outcome.saved.then((saved) => {
        if (saved !== false && progress) metric((tracker) => tracker.commitExport(progress.token, format));
      }).catch(() => undefined);
    } catch (error) { reportFailure(`${format}_export`, error); }
    finally { setBusy(undefined); }
  };

  const runPngExport = async (cellSize: number, options: ExportAnnotations = {}) => {
    if (!board || !activeDocument) return;
    const validation = validatePngSize(board, cellSize, options);
    if (!validation.valid) { notify(validation.reason ?? ''); return; }
    return runChartExport('png', 'PNGを生成中', () =>
      renderPng(board, cellSize, backgroundColor, { ...options, title: activeDocument.name }));
  };

  const runPdfExport = async (pdfOptions: PdfLayoutOptions) => {
    if (!board || !activeDocument) return;
    notify('');
    return runChartExport('pdf', 'PDFを生成中', () =>
      renderPdf(board, { ...pdfOptions, title: activeDocument.name }, backgroundColor),
    { pdf_layout: pdfOptions.layout });
  };

  return { runPngExport, runPdfExport };
}
