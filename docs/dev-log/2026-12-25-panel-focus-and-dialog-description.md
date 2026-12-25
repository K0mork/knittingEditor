# 2026-12-25 — パネルを閉じたら開いたボタンへフォーカスを戻し、確認の読み上げをボタン名に合わせる

- 影響:
  - SafariとiOS版で「編み図」「盤面」「ブロック」「出力」のパネルを閉じると、フォーカスがどこにも残らず、キーボードで続きから操作できなかった。WebKitはクリックしたボタンへフォーカスを移さないので、押したボタンを覚えて戻り先にする。タップで操作したときは、戻ったボタンに枠を出さない。
  - iOS版の「全体をクリア」の確認で、VoiceOver向けの説明が「決定」のままで、画面のボタン「消去」と違っていた。説明にもボタンと同じ名前を使う。画面の見た目は変わらない。
- 主なファイル: `packages/editor-core/ui/hooks.ts`（`usePanelFocus`）、`packages/editor-core/ui/useEditorPanel.ts`、`packages/editor-core/ui/EditorView.tsx`、`ios/Web/src/AppDialog.tsx`
- テスト: `tests/e2e/panel-focus.spec.ts`を作り、4つのパネルを閉じると開いたボタンへ戻ることを確かめる。`packages/editor-core/ui/hooks.test.tsx`に、クリックでボタンへフォーカスが移らない場合を、`ios/Web/src/AppDialog.test.tsx`に、説明とボタンの名前が同じことを足した。E2EはWebKitの4件が、説明のテストは「消去」の1件が、修正前の動作で失敗する。
- 検証:
  - `npm run typecheck`、`npm run lint`、`npm test`（113ファイル・1370件）、`npm run build`、`npm run check:dist`、`npm run test:e2e`（559件成功・8件スキップ）、iOS Webの`tsc -p tsconfig.app.json --noEmit`と`vitest run --config vite.config.ts`（22ファイル・172件）が成功した。
  - iOS版のWeb bundleをPlaywrightのWebKit（iPhone 13の大きさ）で開き、4つのパネルをタップとキーボードの両方で開け閉めした。どちらもボタンへ戻り、枠はキーボードのときだけ出た。Simulatorは手元で動かしていない。VoiceOverでは確かめていない。
- デプロイ影響: 共通コードの変更なので、`main`へのマージでPagesへ配信される。公開後の確認は、Safariでパネルを閉じると開いたボタンへフォーカスが戻ること。アプリには次の版で入る。
