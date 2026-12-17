import type { RefObject } from 'react';
import type { EditorAnalytics } from '../analytics';
import { failureReason } from '../analyticsFailure';
import { errorMessage } from '../util/errors';
import { WorkerVersionError } from '../util/workerStarter';
import type { NotificationAction } from './hooks';

export interface ReportFailureDependencies {
  analytics: EditorAnalytics;
  notify: (text: string, action?: NotificationAction) => void;
  saveFailedRef: RefObject<boolean>;
}

/** 失敗を記録して利用者へ伝える。出力やバックアップの`catch`で使う。 */
export function createReportFailure({ analytics, notify, saveFailedRef }: ReportFailureDependencies): (operation: string, error: unknown) => void {
  return (operation, error) => {
    analytics.track('operation_failed', { operation_name: operation, failure_reason: failureReason(error) });
    if (error instanceof WorkerVersionError) {
      if (saveFailedRef.current) {
        notify('サイトが更新されました。端末内への保存に失敗しているため、再読み込みすると未保存の編集が失われます。先にPNGを保存してください。');
      } else {
        notify('サイトが更新されました。ページを再読み込みすると、もう一度お使いいただけます。', {
          label: '再読み込み', run: () => window.location.reload(),
        });
      }
    } else notify(errorMessage(error));
  };
}
