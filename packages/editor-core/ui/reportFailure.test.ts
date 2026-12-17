import { describe, expect, it, vi } from 'vitest';
import { WorkerVersionError } from '../util/workerStarter';
import { createReportFailure } from './reportFailure';

describe('createReportFailure', () => {
  it('records the failure category and shows the error message', () => {
    const track = vi.fn();
    const notify = vi.fn();
    const report = createReportFailure({ analytics: { track, trackFirstEdit: vi.fn() }, notify, saveFailedRef: { current: false } });
    report('png_export', new Error('disk full'));
    expect(track).toHaveBeenCalledWith('operation_failed', { operation_name: 'png_export', failure_reason: 'unknown' });
    expect(notify).toHaveBeenCalledWith('disk full');
  });

  it('offers reload when the site updated and saving is healthy', () => {
    const track = vi.fn();
    const notify = vi.fn();
    const report = createReportFailure({ analytics: { track, trackFirstEdit: vi.fn() }, notify, saveFailedRef: { current: false } });
    report('pdf_export', new WorkerVersionError());
    expect(track).toHaveBeenCalledWith('operation_failed', { operation_name: 'pdf_export', failure_reason: 'site_updated' });
    expect(notify).toHaveBeenCalledWith('サイトが更新されました。ページを再読み込みすると、もう一度お使いいただけます。', {
      label: '再読み込み', run: expect.any(Function),
    });
  });

  it('warns before reload when saving has failed', () => {
    const notify = vi.fn();
    const report = createReportFailure({ analytics: { track: vi.fn(), trackFirstEdit: vi.fn() }, notify, saveFailedRef: { current: true } });
    report('backup_export', new WorkerVersionError());
    expect(notify).toHaveBeenCalledWith('サイトが更新されました。端末内への保存に失敗しているため、再読み込みすると未保存の編集が失われます。先にPNGを保存してください。');
  });
});
