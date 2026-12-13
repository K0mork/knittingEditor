# 2026-12-13 — Web版のバックアップ復元でファイル形式の選択制限を解除

- 影響: Web版の復元用ファイル入力から `accept=".knit,application/gzip"` を外す。SafariがOSに登録されていない独自拡張子を選択対象から除外する問題を回避するため。ファイル名やMIMEタイプではなく、既存の復元処理がgzip・JSON・バックアップ構造・容量を検証する。iOSアプリのUTType、ファイル関連付け、ネイティブDocument Pickerは変更しない。関連: #531。
- 主なファイル: `packages/editor-core/ui/EditorView.tsx`、`tests/e2e/templates.spec.ts`。
- テスト: 復元ボタンからファイル選択を開き、accept属性がないこと、汎用MIMEタイプの正常なテンプレートを復元できること、不正な内容が拒否されることをPlaywrightで検証するテストを追加・更新した。PlaywrightはOSの実際のファイル選択画面を検証しない。
- 検証: GitHub APIで既存コードと差分を確認した。ローカル環境では `git ls-remote https://github.com/K0mork/knittingEditor.git HEAD` がDNS解決エラーとなり、指定のNode.js 26も利用できないため、`npm run typecheck`、`npm test`、`npm run build`、`npm run check:dist`、`npm run test:e2e`、iOS Webの型検査・テストは未実行。PRのCIで確認する。旧iPadOS実機の復元は未確認。
- デプロイ影響: マージ後にPagesへ配信される。旧iPadOSのSafariで、アプリ未インストールの状態から `.knit` を選択・復元できることを確認する。iOSアプリのリリースは行わない。
