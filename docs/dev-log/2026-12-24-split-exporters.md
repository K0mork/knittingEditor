# 2026-12-24 — PNG/PDFの出力処理を役割ごとのモジュールに分ける

- 影響: `packages/editor-core/export/exporters.ts`を、PNGの寸法と検証（`pngLayout.ts`）、PNGの描画（`pngRenderer.ts`）、PDF Workerへの依頼（`pdfRenderer.ts`）、ダウンロード（`downloadBlob.ts`）に分けて削除した。PDFの組み立ては`pdf.worker.ts`から`pdfDocument.ts`へ出し、`pdf.worker.ts`は受け答えだけを持つ。計算式・定数・描画順・エラー文言・出力結果は変えない。
- 主なファイル: 上の`packages/editor-core/export/`の各ファイルと、呼び出し元の`packages/editor-core/ui/ExportControls.tsx`・`useExportCommands.ts`、`src/main.tsx`・`platform.ts`・`ShareFileDialog.tsx`、`ios/Web/src/platform.ts`・`nativeCommands.ts`、`packages/editor-core/README.md`、`ios/docs/REAL_DEVICE_RELEASE_CHECKLIST.md`。
- テスト: `exporters.test.ts`・`exporters.credit.test.ts`・`pdf.worker.test.ts`を、対象のファイルに合わせて分けた。テストの名前・検証内容・件数は変えていない。
- 検証:
  - `npm run typecheck`: 成功。
  - `npm run lint`: 成功。
  - `npm test`: 110ファイル・1296テスト成功（変更前は108ファイル・1296テスト）。
  - `npm run build`: 成功。`dist/assets/index-*.js`は378,867 bytesから378,875 bytes（+8 bytes）、`dist/assets/pdf.worker-*.js`は42,464 bytesから42,468 bytes（+4 bytes）。`HeiseiKakuGo`がPDF Workerのバンドルにだけ含まれ、メインのバンドルには含まれないことを`grep`で確認した。
  - `npm run check:dist`: 成功（`dist verified: 3355.2 KiB`）。
  - `(cd ios/Web && ../../node_modules/.bin/tsc -p tsconfig.app.json --noEmit)`: 成功。
  - `(cd ios/Web && ../../node_modules/.bin/vitest run --config vite.config.ts)`: 22ファイル・166テスト成功。
  - `git diff --check`: 成功。
  - `npm run test:e2e`: 3プロジェクトで544件成功・8件スキップ。
  - 同じ盤面（明るい地と暗い地、全31記号とガイド線）のPNG・PDFと画面の描画が、変更前のビルドと一致した。
  - `feat/pro`と手元で合わせ、`ios/Web/src/nativeCommands.test.ts`のimport 1か所だけが衝突し、解いた状態でlint・型検査・iOS Webの単体テストが成功することを確かめた。
  - Simulatorでのテストは手元で実行していない。PRのCIとマージ後のFull iOS validationで確かめる。
- デプロイ影響: Pagesへ再配信されるが、挙動は変わらない。配信後にPNG・PDFの保存を確かめる。
