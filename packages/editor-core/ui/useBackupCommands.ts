import type { Dispatch, SetStateAction } from 'react';
import { countBucket, type EditorAnalytics } from '../analytics';
import { backgroundColorOf } from '../model/boardColors';
import type { EditorPlatform } from '../platform';
import type { BackupReminder } from '../state/useBackupReminder';
import type { SaveOutcome, SwitchOutcome } from '../state/useEditorSession';
import { boardFromDocument, exportBackup, importBackup, type ChartDocument } from '../storage/database';
import type { NotificationAction } from './hooks';
import type { BusyTask } from './useEditorController';
import type { Metric } from './useEditorAnalytics';

// 保存の書き込み中に次の編集が入ると、直前の変更が盤面にしか無い状態になる。
// 盤面を差し替える操作はそこで止めるので、止めた理由を利用者へ伝える。
const PENDING_RESTORE_MESSAGE = '編集中のため復元できませんでした。もう一度お試しください。';

export interface BackupCommandsOptions {
  activeDocument: ChartDocument | undefined;
  platform: EditorPlatform;
  analytics: EditorAnalytics;
  metric: Metric;
  notify: (text: string, action?: NotificationAction) => void;
  setBusy: Dispatch<SetStateAction<BusyTask | undefined>>;
  backupReminder: BackupReminder;
  backupSnapshot: () => ChartDocument | undefined;
  backupGeneration: () => string;
  markBackupExported: (generation: string) => number | undefined;
  saveNow: () => Promise<SaveOutcome>;
  refreshDocuments: () => Promise<void>;
  refreshBlocks: () => Promise<void>;
  switchDocument: (document: ChartDocument, saveCurrent?: boolean, remember?: boolean, keepPanel?: boolean) => Promise<SwitchOutcome | undefined>;
  reportFailure: (operation: string, error: unknown) => void;
}

export interface BackupCommands {
  backup: (all: boolean) => Promise<void>;
  restore: (file?: File) => Promise<void>;
}

/** 端末内データの`.knit`書き出しと、`.knit`からの復元を扱う。 */
export function useBackupCommands(options: BackupCommandsOptions): BackupCommands {
  const {
    activeDocument, platform, analytics, metric, notify, setBusy, backupReminder, backupSnapshot,
    backupGeneration, markBackupExported, saveNow, refreshDocuments, refreshBlocks, switchDocument, reportFailure,
  } = options;

  const backup = async (all: boolean) => {
    if (!activeDocument) return;
    setBusy('バックアップを処理中');
    try {
      // 保存先の障害や保存中の編集に左右されず、この時点の盤面を退避する。
      const snapshot = backupSnapshot();
      if (!snapshot) return;
      const generation = backupGeneration();
      // 書き出しの記録は今の時刻にする。編み図の更新日時は、未編集なら保存済みの古い値のままなので使わない。
      const at = Date.now();
      let exportedIds: string[] = [];
      const blob = await exportBackup(all ? undefined : [snapshot.id], snapshot, (ids) => { exportedIds = ids; });
      const { saved } = await platform.saveFile(blob, all ? 'knitting-editor-backup.knit' : `${activeDocument.name}.knit`);
      analytics.track('backup_exported', { backup_scope: all ? 'all' : 'current' });
      // 確認ダイアログや共有シートを閉じるまで待つので、その間は処理中の表示を出さない。
      setBusy(undefined);
      // 取りやめたら記録しない。結果が分からないhost（ダウンロード）では、渡した時点を書き出した日時とする。
      if (await saved === false) return;
      // 共有中に盤面が変わっていれば、渡したファイルは今の盤面のバックアップではない。
      const savedAt = markBackupExported(generation);
      if (savedAt === undefined) return;
      await backupReminder.recordExport(exportedIds, Math.max(at, savedAt),
        () => backupGeneration() === generation);
    } catch (error) { reportFailure('backup_export', error); }
    finally { setBusy(undefined); }
  };

  const restore = async (file?: File) => {
    if (!file) return;
    setBusy('バックアップを処理中');
    try {
      const outcome = await saveNow();
      if (outcome === 'pending') { notify(PENDING_RESTORE_MESSAGE); return; }
      if (outcome === 'failed') return;
      const result = await importBackup(file);
      metric((tracker) => tracker.registerOrigins(result.documents.map((restored) => ({
        documentId: restored.id, board: boardFromDocument(restored), backgroundColor: backgroundColorOf(restored),
      })), 'restored'));
      await refreshDocuments();
      await refreshBlocks();
      const switched = result.documents[0] ? await switchDocument(result.documents[0]) : 'switched';
      analytics.track('backup_restored', { document_count_bucket: countBucket(result.count) });
      const restored = `${result.count}件の編み図を復元しました`;
      // 保存失敗は上部の帯がバックアップを勧めるので、ここでは切り替えなかったことだけを伝える。
      if (switched === 'failed' || switched === 'pending') notify(`${result.count}件を復元しました。編集中の編み図が未保存のため、切り替えていません。`);
      // 「もう一度」と書くと復元をやり直して同じ編み図を増やしかねないので、一覧から開くよう案内する。
      else if (switched !== 'switched') notify(`${result.count}件を復元しました。復元した編み図は「編み図」の一覧から開いてください。`);
      else notify(restored);
    } catch (error) { reportFailure('backup_restore', error); }
    finally { setBusy(undefined); }
  };

  return { backup, restore };
}
