# 2026-12-20 — 右上2×1交差・左上2×1交差の追加

- 影響: 裏目でない右上2×1交差・左上2×1交差を共通カタログに追加。永続IDは30・31、カタログはv5。既存IDとメタデータは維持する。どちらも1段×3目、消費3・生成3、交差カテゴリ、`extension`（JIS交差記号の拡張）。形は既存の裏目右上2×1交差・裏目左上2×1交差から、下側の目の裏目の横線を除いたもの。記号一覧では1目交差のあと、裏目版の2×1交差の前に並ぶ。
- 主なファイル: `packages/editor-core/stitches/catalog.ts`、`glyphs.ts`、`scripts/generate-stitch-page.mjs`と再生成した`public/stitches/index.html`、件数を31種類にした`index.html`・`README.md`・`public/llms.txt`・Web/iOSのガイド・`ios/SPECIFICATION.md`・`ios/DEVELOPMENT.md`、`packages/editor-core/README.md`の永続IDスナップショット。App Store向けの文書とスクリーンショットの「29種類」は、配信済みのアプリと画像に合わせて変えていない。次のiOSリリースで更新する。
- テスト: 新規`twoOneCrossStitches.test.ts`でv5メタデータ、裏目版から横線を除いた図形、Canvas/PDF、配置範囲、v5バックアップ往復、v4バックアップの読み込みを確認。`catalog.test.ts`の固定ID・メタデータfixtureと交差の向きの組、`glyphs.test.ts`の件数、`database.test.ts`の出力v5を更新。`newStitches.test.ts`はv4で足した記号の確認として残し、カタログ版の固定値を現行版と将来版に追従させた。`scripts/stitches-page.test.mjs`の説明文の件数をカタログから取るようにした。e2eは`new-stitches.spec.ts`に2記号の選択・配置・保存・再読込を追加し、`editor.spec.ts`・`stitches.spec.ts`・`whiteout.spec.ts`・`seo.spec.ts`の件数を31に更新。
- 検証: Node 26.15.1（`.node-version`と同じ26系）で`npm ci`後に以下が成功。
- `npm run typecheck`、`npm run lint`: 成功。
- `npm test`: 106ファイル・1285件成功。
- `npm run build`、`npm run check:dist`: 成功。
- `(cd ios/Web && ../../node_modules/.bin/tsc -p tsconfig.app.json --noEmit)`: 成功。
- `(cd ios/Web && ../../node_modules/.bin/vitest run --config vite.config.ts)`: 21ファイル・165件成功。
- `sh ios/scripts/check-app-store-docs.sh`、`git diff --check`: 成功。
- `npm run test:e2e`: chromium-mobile・webkit-mobile・chromium-desktopで538件成功、8件スキップ、失敗0。`new-stitches.spec.ts`の右上2×1交差・左上2×1交差の選択・配置・保存・再読込は全プロジェクトで成功。スキップは既存のiPhone Safari専用・タッチ専用などのテストで、この変更とは関係しない。
- `npm run dev`の画面で、記号一覧に2記号が出ること、盤面に3目幅で置けることを1280×800と375×812で目視確認。
- iOS Simulatorでの確認は、マージ後のFull iOS validationに任せる。
- PRのレビューで、`public/chart-basics/index.html`の「29種類の記号」が更新漏れと指摘された。31種類に直し、`scripts/stitch-count.test.mjs`の検査対象に加えた。上の検証はこの修正を含む状態で実行した。
- デプロイ影響: マージ後にPagesとiOSの記号選択・描画が変わる。配信後はHTTPSのトップページ・ガイド・記号一覧・llms.txtの件数と、2記号の選択・配置・PNG/PDFを確認する。
