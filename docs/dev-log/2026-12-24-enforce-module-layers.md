# 2026-12-24 — モジュールの依存の向きを一方向に固定する

- 影響: `packages/editor-core/drawing/`を新設し、盤面・PNG・PDFで共有する描画（`guideLines.ts`・`strokeGrid.ts`・`labels.ts`・`drawCell.ts`・`drawGlyph.ts`）を集約した。`stitches/glyphs.ts`は記号データ・`glyphSvg`・`glyphPdfCommands`だけを持つ。`ChartDocument`と`ImportBackupResult`を`storage/chartDocument.ts`へ移し、`storage/database.ts`は型をimportして再エクスポートする。`createWorkerTask`は`keepError`述語を受け取り、`storage/backupTask.ts`が`backupErrorCode`に基づく述語を渡す。`util`→`stitches`→`model`→`drawing`→`{ export, canvas, storage }`→`state`→ルートファイル→`ui`の向きを`.oxlintrc.json`の`overrides`と`tsconfig.model.json`で検査する。挙動・保存形式（`knitting-editor-v2`・`.knit`）・記号ID・PNG/PDFの出力結果は変えない。
- 主なファイル: `packages/editor-core/drawing/guideLines.ts`、`packages/editor-core/drawing/strokeGrid.ts`、`packages/editor-core/drawing/labels.ts`、`packages/editor-core/drawing/drawCell.ts`、`packages/editor-core/drawing/drawGlyph.ts`、`packages/editor-core/stitches/glyphs.ts`、`packages/editor-core/canvas/boardDrawing.ts`、`packages/editor-core/export/exporters.ts`、`packages/editor-core/export/pdf.worker.ts`、`packages/editor-core/util/workerStarter.ts`、`packages/editor-core/storage/backupTask.ts`、`packages/editor-core/storage/chartDocument.ts`、`packages/editor-core/storage/database.ts`、`.oxlintrc.json`、`tsconfig.model.json`、`tsconfig.json`、`packages/editor-core/README.md`、`docs/ARCHITECTURE.md`、`AGENTS.md`
- テスト: `canvas/strokeGrid.test.ts`・`export/labels.test.ts`を`drawing/`へ移動し、`stitches/glyphs.test.ts`のCanvas描画テストを`drawing/drawGlyph.test.ts`へ名前と検証内容を保って分割した。`util/workerStarter.test.ts`に`keepError`が受け取ったエラーをそのまま拒否し、それ以外を`WorkerProcessingError`で包むテストを1件追加した。`storage/`内のテストの型importは、`backupLimits.test.ts`を除いて`./chartDocument`へ変えた。
- 検証:
  - 一時ファイルで違反を入れて確認し、削除して戻した。`react` in model、`../canvas/...` in export、`../export/...` in canvas、`../storage/...` in util、`../model/...` in stitches、`../ui/...` in state、`*.test-helper`の本番import、`import type`の誤方向importはいずれも`npm run lint`が終了コード1で失敗し、`document`/`HTMLElement` in modelは`npm run typecheck`が終了コード1で失敗した（TS2304・TS2584）。追加で`@knitting-editor/editor-core`の自己import、storage→drawing、`src`本番→`*.test-helper`も`npm run lint`の失敗を確認した。
  - `npm run typecheck`: 成功。
  - `npm run lint`: 成功。
  - `npm test`: 108ファイル・1296テスト成功（変更前107ファイル・1295テスト）。
  - `npm run build`: 成功。
  - `npm run check:dist`: 成功（`dist verified: 3354.4 KiB`）。
  - `(cd ios/Web && ../../node_modules/.bin/tsc -p tsconfig.app.json --noEmit)`: 成功。
  - `(cd ios/Web && ../../node_modules/.bin/vitest run --config vite.config.ts)`: 22ファイル・166テスト成功。
  - `git diff --check`: 成功。
  - `npm run test:e2e`: 3プロジェクトで544件成功・8件スキップ。
  - 同じ盤面（明るい地と暗い地、全31記号とガイド線）のPNG・PDFと画面の描画が、変更前のビルドと一致した。
  - `feat/pro`と手元で合わせ、衝突が無く、lint・型検査が成功することを確かめた。
  - Simulatorでのテストは手元で実行していない。共通コードだけの変更なので、マージ後のFull iOS validationで確かめる。
- デプロイ影響: Pagesへ再配信されるが、挙動は変わらない。配信後に、盤面の描画とPNG・PDFの保存が従来どおりできることを確かめる。
