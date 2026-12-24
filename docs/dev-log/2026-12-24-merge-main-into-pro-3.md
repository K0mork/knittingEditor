# 2026-12-24 — mainの変更をfeat/proに取り込む

- 影響: `main`の次の変更を`feat/pro`に入れた。編み進めモード・購入と復元の動きは変えていない。
  - 不具合の修正: 保存に失敗して編み図を切り替えられないときに理由を知らせる（#598）、画面を回して戻しても盤面の位置が変わらない（#599）。
  - CI: 必要なテストを必ず走らせる判定（#600）、iOS全テストの失敗の報告（#601）、配信物・画像・シェルスクリプトの検査（#602）。
  - 構成とテストの準備の整理（#591〜#594）、文書（#584・#589）。
- 競合の解消:
  - `useBoardViewport.ts`: 編んでいる段を見失わない処理（`feat/pro`）と、ページの幅の変化に合わせて位置を保つ処理（`main`）を両方残した。
  - `nativeCommands.test.ts`・`EditorView.test.tsx`: `main`で移したモジュールとテストの補助関数を使い、`feat/pro`のテストは残した。
  - `BackupReminderBar.test.tsx`: 競合としては出なかったが、両方が`view`という名前の変数を足していたので、片方を`mounted`に変えた。
- 主なファイル: 上の4つ
- テスト: 追加なし。両方のブランチのテストをそのまま使う。
- 検証: 手元で`npm run typecheck`、`npm run lint`、`npm test`（122ファイル・1515件）、`npm run build`、`npm run check:dist`、`npm run test:e2e`（3プロジェクトで553件成功・8件スキップ）、iOS版Webの`tsc -p tsconfig.app.json --noEmit`と`vitest run --config vite.config.ts`（27ファイル・268件）、`ios/scripts/check-app-store-docs.sh`、`node scripts/check-pr-smoke-ui-tests.mjs`が成功した。XcodeGenで作り直したXcodeプロジェクトは、コミットしたものと一致した。Simulatorのテストは手元では流さず、PRのCIと、PRのブランチで流すFull iOS validationに任せる。
- デプロイ影響: なし。`feat/pro`はPagesにもアプリにも配信されない。
