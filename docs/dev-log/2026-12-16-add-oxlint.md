# 2026-12-16 — oxlintでReact Hooksの2ルールを導入

- 影響: lintが無かったため、React Hooksの呼び出し規則と依存配列の違反を検出できるようにした。`typescript-eslint`がこのリポジトリのTypeScript 7.0.2に対応しないため、ESLintではなくoxlintを使う（#413）。ルールは`react/rules-of-hooks`と`react/exhaustive-deps`の2つだけを`error`にし、correctnessなど既定のカテゴリとreact以外のプラグインは無効にした。`npm run lint`は警告と未使用のdisableコメントも失敗にする。実行時の挙動は変えない。
- 主なファイル: `package.json`、`package-lock.json`、`.oxlintrc.json`、`.github/workflows/ci.yml`、`docs/ARCHITECTURE.md`、`AGENTS.md`、`README.md`、既存の違反を修正した`src/App.tsx`・`packages/editor-core/ui/useEditorController.ts`、抑制した`packages/editor-core/ui/ColorPicker.tsx`・`packages/editor-core/ui/ExportControls.tsx`・`packages/editor-core/ui/useEditorController.ts`、不要になった`eslint-disable-next-line no-var`を削除したテスト9ファイル。
- テスト: テストは追加・変更していない（テストファイルは`eslint-disable-next-line no-var`の削除のみ）。
- 検証:
  - `npm ci`: 成功。
  - `npm run lint`: 成功。既存の`react/exhaustive-deps`違反5件のうち2件（`src/App.tsx`の`saveNow`の取り出し、`packages/editor-core/ui/useEditorController.ts`の`session.undo`・`session.redo`の取り出し）を挙動を変えずに修正し、3件（`ColorPicker.tsx`・`ExportControls.tsx`の`useMemo`、`useEditorController.ts`の`useEffect`）を理由付きで抑制した。未使用の`eslint-disable`コメント9件を削除した。一時的な依存配列の違反と未使用の`oxlint-disable-next-line`は、どちらも`npm run lint`が終了コード1で失敗することを確かめてから削除した。
  - `npm run typecheck`: 成功。
  - `npm test`: 97ファイル・1256テスト成功。
  - `(cd ios/Web && ../../node_modules/.bin/tsc -p tsconfig.app.json --noEmit)`: 成功。
  - `(cd ios/Web && ../../node_modules/.bin/vitest run --config vite.config.ts)`: 21ファイル・165テスト成功。
  - `npm run build`: 成功。
  - `npm run check:dist`: 成功（`dist verified: 3285.4 KiB`）。
  - `git diff --check`: 成功。
  - `npm run test:e2e`: 3プロジェクトで526件成功・8件スキップ。
  - 上の`npm run typecheck`・`npm run lint`・`npm test`・`npm run build`・`npm run check:dist`・`npm run test:e2e`は、最終の変更で続けて実行し、すべて成功した。
- デプロイ影響: Pagesへ再配信されるが、実行時の挙動は変わらない。`web`と`ios_web`ジョブで`npm run lint`が動くようになり、違反があればCIが失敗する。既存の抑制は#411で見直す。
