import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import * as pdfRenderer from '../export/pdfRenderer';
import * as pngRenderer from '../export/pngRenderer';
import { PngCanvasError } from '../export/pngErrors';
import { WorkerVersionError } from '../util/workerStarter';
import * as database from '../storage/database';
import {
  edit, editor, quota, saveFile, setUpEditorControllerTest, source, track,
} from './editorControllerTestHarness';

setUpEditorControllerTest();

describe('worker version notification', () => {
  it.each([false, true])('offers reload only when local saving is healthy: saveFailed=%s', async (failed) => {
    if (failed) {
      vi.spyOn(database, 'saveDocument').mockRejectedValue(quota);
      await edit();
      await act(async () => { await editor.session.saveNow(); });
      expect(editor.session.saveFailed).toBe(true);
    }
    vi.spyOn(pdfRenderer, 'renderPdf').mockRejectedValue(new WorkerVersionError());
    await act(async () => { await editor.exports.runPdfExport({ layout: 'single', orientation: 'portrait', cellMillimeters: 5 }); });
    expect(editor.notices.message).toContain('サイトが更新されました');
    if (failed) {
      expect(editor.notices.message).toContain('PNG');
      expect(editor.notices.message).toContain('未保存の編集が失われます');
      expect(editor.notices.notificationAction).toBeUndefined();
      expect(editor.notices.message).not.toContain('再読み込みすると、もう一度');
    } else expect(editor.notices.notificationAction?.label).toBe('再読み込み');
  });
});

it('reports the category for export failures', async () => {
  vi.spyOn(pngRenderer, 'renderPng').mockRejectedValue(new WorkerVersionError());
  await act(async () => { await editor.exports.runPngExport(24); });
  expect(track).toHaveBeenCalledWith('operation_failed', {
    operation_name: 'png_export', failure_reason: 'site_updated',
  });
});

it('does not hand a PNG to the save screen when the canvas could not be allocated', async () => {
  vi.spyOn(pngRenderer, 'renderPng').mockRejectedValue(new PngCanvasError());
  await act(async () => { await editor.exports.runPngExport(7); });
  expect(saveFile).not.toHaveBeenCalled();
  expect(editor.notices.busy).toBeUndefined();
  expect(editor.notices.message).toBe('端末のメモリが足りず、PNGを作れませんでした。1マスの画素数を下げるか、PDFで保存してください。');
  expect(track).toHaveBeenCalledWith('operation_failed', {
    operation_name: 'png_export', failure_reason: 'png_canvas',
  });
});

it.each(['png', 'pdf'] as const)('clears busy and reports a %s file handoff failure without recording success', async (format) => {
  vi.spyOn(pngRenderer, 'renderPng').mockResolvedValue(new Blob(['png']));
  vi.spyOn(pdfRenderer, 'renderPdf').mockResolvedValue(new Blob(['pdf']));
  let rejectSave!: (error: Error) => void;
  saveFile.mockReturnValueOnce(new Promise((_, reject) => { rejectSave = reject; }));
  let exporting!: Promise<void>;
  await act(async () => {
    exporting = format === 'png' ? editor.exports.runPngExport(24)
      : editor.exports.runPdfExport({ layout: 'single', orientation: 'portrait', cellMillimeters: 5 });
  });
  expect(editor.notices.busy).toBe(format === 'png' ? 'PNGを生成中' : 'PDFを生成中');
  expect(saveFile).toHaveBeenCalledWith(expect.any(Blob), `${source.name}.${format}`);
  await act(async () => { rejectSave(new WorkerVersionError()); await exporting; });
  expect(editor.notices.busy).toBeUndefined();
  expect(editor.notices.message).toContain('サイトが更新されました');
  expect(editor.notices.notificationAction?.label).toBe('再読み込み');
  expect(track).toHaveBeenCalledWith('operation_failed', {
    operation_name: `${format}_export`, failure_reason: 'site_updated',
  });
  expect(track.mock.calls.some(([event]) => event === 'chart_exported')).toBe(false);
});

it.each(['png', 'pdf'] as const)('records the %s board size from the start of the export even if the board is resized meanwhile', async (format) => {
  let finishRender!: (blob: Blob) => void;
  const rendering = new Promise<Blob>((resolve) => { finishRender = resolve; });
  vi.spyOn(pngRenderer, 'renderPng').mockReturnValue(rendering);
  vi.spyOn(pdfRenderer, 'renderPdf').mockReturnValue(rendering);
  let exporting!: Promise<void>;
  await act(async () => {
    exporting = format === 'png' ? editor.exports.runPngExport(24)
      : editor.exports.runPdfExport({ layout: 'tiled', orientation: 'portrait', cellMillimeters: 5 });
  });
  expect(editor.notices.busy).toBe(format === 'png' ? 'PNGを生成中' : 'PDFを生成中');
  // 出力の処理中表示は盤面を覆わないので、その間に盤面パネルからサイズを変えられる。
  await act(async () => { editor.session.board!.resize(120, 120); editor.edits.changed(); });
  await act(async () => { finishRender(new Blob([format])); await exporting; });
  expect(saveFile).toHaveBeenCalledWith(expect.any(Blob), `${source.name}.${format}`);
  const exported = track.mock.calls.filter(([event]) => event === 'chart_exported');
  expect(exported).toHaveLength(1);
  expect(exported[0][1]).toMatchObject({
    export_format: format,
    board_size_bucket: 'small',
    ...(format === 'pdf' ? { pdf_layout: 'tiled' } : {}),
  });
});
