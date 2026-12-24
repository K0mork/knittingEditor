# 2026-12-24 — 画面を回しても、盤面を編み始めからずらさない

- 影響: iOS版で端末を回すと、ときどき盤面が横へずれ、1目めが画面の外に出たまま戻らなかった。WKWebViewの`innerWidth`・`innerHeight`が、ページと盤面の大きさより遅れて変わることがあり、画面が回ったと判定できないまま新しい大きさを覚えていたため。ページの幅（`document.documentElement.clientWidth`）の変化も「画面が回った」と扱い、右下からの距離を保つ。選択・貼り付けの帯やパネルで盤面だけの大きさが変わったときと、キーボードを出したときの位置は、これまでどおり変えない。
- 主なファイル: `packages/editor-core/canvas/useBoardViewport.ts`、`packages/editor-core/canvas/viewportGeometry.ts`（`resizeViewport`の引数`always`）。`feat/pro`の#597と同じ書き方にした。
- テスト: `BoardCanvas.test.ts`に、`innerWidth`・`innerHeight`が遅れて変わる回転を繰り返しても編み始めが右下に残ることを足した。直す前のコードで失敗する。
- 検証:
  - 手元（Node 26.8.1）: `npm run typecheck`、`npm run lint`、`npm test`（110ファイル・1297件）、`npm run build`、`npm run check:dist`、`npm run test:e2e`（3プロジェクトで544件成功・8件スキップ）、iOS版Webの`tsc -p tsconfig.app.json --noEmit`と`vitest run --config vite.config.ts`（22ファイル・166件）が成功した。
  - KE verify iPhone Duo（iOS 27.2、閉じた状態）で、アプリを開いて一度タップしてから端末を回した。
    - 直す前: 計測を入れない`main`のビルドで再現した。縦→横→縦と回すと右端が8目めになり、続けて回しても戻らなかった。毎回は起きず、ほかの18回の回転では起きなかった。
    - 直した後: 20回回して、すべて1目めが右端に残った。ずれる条件（`innerWidth`・`innerHeight`の両方の遅れ）がこの間に起きたかは、測れていない。
    - 自然な遅れはまれなので、一時的なスクリプトで両方を50ミリ秒遅らせて比べた（コミットしていない）。`main`は横向きで1目めが右端から離れ、1〜7段目が隠れた。直した後は4回の回転すべてで編み始めが右下に残った。
  - KE verify iPhone（iOS 27.2）では、`main`のビルドを36回回しても遅れとずれは起きなかった。
  - 実機とiPad、開いたDuoでは確かめていない。Simulatorの全テストは、マージ後の`Full iOS validation`で確かめる。
- デプロイ影響: 共通コードの変更なので、`main`へのマージでPagesへ配信される。公開後の確認は、画面を回しても編み始めが右下に残ること。アプリには次の版で入る。
