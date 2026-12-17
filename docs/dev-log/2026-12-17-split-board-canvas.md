# 2026-12-17 — 盤面キャンバスを描画・表示位置・ポインタ操作に分ける

- 影響: 挙動は変えない（#411の一部）。`BoardCanvas.tsx`から、表示位置と倍率の計算（`viewportGeometry.ts`）、盤面の描画（`boardDrawing.ts`）、なぞった2点の間のマス（`strokeCells.ts`）を純粋な関数として分け、表示位置の状態とホイール・ズーム（`useBoardViewport.ts`）、ポインタとジェスチャの処理（`useBoardPointers.ts`）、再描画の予約と描画（`useBoardRenderer.ts`）をフックに分けた。`BoardCanvas`はそれらを組み立てるだけになり、propsと、ホストが使う`CanvasMode`・`CANVAS_MODE_LABELS`・`BoardZoom`・`BOARD_ZOOM_FACTOR`は変わらない。
- 主なファイル: `packages/editor-core/canvas/BoardCanvas.tsx`と、分けた先の同じディレクトリの`viewportGeometry.ts`・`boardDrawing.ts`・`strokeCells.ts`・`useBoardViewport.ts`・`useBoardPointers.ts`・`useBoardRenderer.ts`
- テスト: 純粋な関数のテストを`BoardCanvas.test.ts`から`viewportGeometry.test.ts`・`boardDrawing.test.ts`へそのまま移した。2本指のピンチの計算と`rasterLine`の単体テストを足した。コンポーネントと入力のテストは`BoardCanvas.test.ts`・`BoardCanvas.input.test.tsx`に残した。
- 検証:
  - 手元（Node 26.8.1）で`npm run typecheck`、`npm run lint`、`npm test`（101ファイル・1267件）、`npm run build`、`npm run check:dist`、iOS Webの`tsc -p tsconfig.app.json --noEmit`と`vitest run --config vite.config.ts`（21ファイル・165件）、`npm run test:e2e`（3プロジェクトで532件成功・8件スキップ）が成功した。`stored-chart-preservation.spec.ts`も3プロジェクトで成功した。変更前の`origin/main`でも`npm run test:e2e`は532件成功・8件スキップだった。
  - `origin/main`と突き合わせ、ポインタ処理と描画の式、その時点のpropsと最新のpropsのどちらを読むか、各effectが実行される条件が変わっていないことを確かめた。
  - 手元で実行していないこと: SimulatorでのiOSのテスト。共通コードだけの変更なので、マージ後のFull iOS validationで確かめる。
- デプロイ影響: Pagesへ配信されるが、挙動は変わらない。配信後に、盤面で描く・消す・範囲を選ぶ・線を引く・ホイールとピンチで動かす操作が従来どおりできることを確かめる。
