# 2026-12-22 — StoreKit 2でProの購入・復元と利用権限を確認する（Pro）

- 影響: iOS版に、買い切りのPro（`com.k0mork.knittingEditor.pro`）の購入・復元と利用権限の確認を加えた（#542、`feat/pro`向け）。画面はまだ変わらない。購入と無料範囲の案内（#543）が入るまで、iOS版は全段を使える扱い（`KNIT_ACCESS`）のままにする。Web版には購入処理を入れない。
  - 利用権限: 端末内で署名を検証できた、Proの買い切りの取引だけで決める。返金された取引は除き、真偽値は保存しない。起動時に確認し、外部での購入・承認・返金は`Transaction.updates`で受け取る。確認中は「未確認」とし、未購入と区別する。
  - 取引: 対象の取引を反映した後に完了させる。検証できない取引と別の商品の取引は、反映も完了もしない。
  - 失敗: 価格の取得・購入・復元に失敗しても、確認済みの利用権限は変えない。購入とサインインの取りやめは失敗として扱わない。
  - 価格: 通信が要るので起動時には取得せず、Web側が必要としたときに取得する。取得が長引いていても、購入と復元は始められる。
  - Web側への通知: `webReady`の後に最新の状態を1回送り、以降は変わったときに送る。メッセージは`ios/docs/NATIVE_BRIDGE.md`に定めた。
- 主なファイル: `ios/App/ProStore.swift`、`ios/App/NativeBridgeMessage.swift`、`ios/App/WebViewContainer.swift`、`ios/App/WebViewModel.swift`、`ios/App/KnittingEditorApp.swift`、`ios/Web/src/nativeBridge.ts`、`ios/Tests/StoreKit/Pro.storekit`、`ios/project.yml`、`ios/docs/NATIVE_BRIDGE.md`、`ios/docs/PRO_PLAN.md`
- テスト:
  - XCTest: `ProStoreTests`（StoreKitTestで、購入、取りやめ、失敗と再試行、承認待ち、復元とその失敗、返金、検証できない取引、別の商品、外部での購入と重複、遅い確認と価格の取得、Webへの通知と読み直し、Webからの要求）、`NativeBridgeMessageTests.testDecodeStoreMessages`。商品の定義はテストにだけ含め、価格は実際のものではない。
  - 単体テストの入れ物として起動したアプリは、購入の確認を始めない。先にApp Storeへつなぐと、その後のテストもSandboxにつながり、StoreKitTestの商品を使えないため。
  - Vitest: `nativeBridge.test.ts`（要求、状態の受け取り、形の合わない通知）、`nativeBridge.contract.test.ts`（状態と失敗の理由の名前がSwiftと一致すること）。
- 検証:
  - 手元（Node 26.8.1）で`npm run typecheck`、`npm run lint`、`npm test`（115ファイル・1392件）、iOS版Webの`tsc -p tsconfig.app.json --noEmit`と`vitest run --config vite.config.ts`（24ファイル・190件）、`sh ios/scripts/check-app-store-docs.sh`、`node scripts/check-pr-smoke-ui-tests.mjs`、`git diff --check`が成功した。共通コードとWeb版は変えていないので、`npm run build`・`check:dist`・`test:e2e`は流していない。
  - KE verify iPhone（iOS 27.2）で、`knittingEditorTests`（188件、1件スキップ）が成功した。`ProStoreTests`は繰り返しても失敗しなかった。完了の呼び出し・商品の照合・署名の検証・返金の反映・復元の失敗時の扱い・古い確認や取得の結果の扱いをわざと壊すと、対応するテストが失敗した。
  - KE verify iPad（iOS 27.2）で、Sandboxにつながる状態で起動し、未購入と判定され、サインインを求められないことを確かめた。
  - Full iOS validationはPRのブランチで流す。
  - Sandboxでの購入・復元は、商品をApp Store Connectに登録した後に実機で確かめる（#544）。
- デプロイ影響: なし（`feat/pro`へのマージではPagesもアプリも配信されない）。
