# 2026-12-24 — 編み進めモードの段番号保存と入り方を直す

- 影響: 盤面の保存で段番号の読み込みを待たず、同じIndexedDBトランザクションで保存済みの段番号を読んで追従させるようにした。段番号を読めなくても編み図は保存し、保存の直後に読み直して追従させる。変更の無い段番号は書き込まない。編み図の切り替え前に未保存の段番号を書き切り、失敗したら一度だけ書き直す。保存済みの試用段は無料範囲へ丸める。モードへ入る間に別のダイアログを開いていたら入らない。編み進めモードの開始時に保存が成功していれば、保存失敗の帯を待たずに消す。
- 主なファイル: `packages/editor-core/state/useEditorSession.ts`、`packages/editor-core/state/knitProgressStore.ts`、`packages/editor-core/storage/database.ts`、`packages/editor-core/model/knitProgress.ts`、`packages/editor-core/ui/useKnitMode.ts`、`packages/editor-core/ui/useEditorController.ts`、`packages/editor-core/state/useBackupReminder.ts`
- テスト: `model/knitProgress.test.ts`、`state/knitProgressStore.test.ts`、`state/useEditorSession.test.tsx`、`ui/knitProgress.test.tsx`、`ui/useKnitMode.test.tsx`、`ui/useSelectionCommands.test.tsx`、`ui/EditorView.test.tsx`、`ui/BackupReminderBar.test.tsx`
- 検証: `npm run typecheck`・`npm run lint`・`npm test`（1422件）・`npm run build`・`npm run check:dist`・`npm run test:e2e`（548件成功、8件スキップ）、iOS Webの`tsc`と`vitest`（238件）が成功。
- デプロイ影響: なし（iOS版Pro機能の修正。Web版の挙動は変えない）
