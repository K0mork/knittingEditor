# 2026-12-24 — Proの購入・復元の処理と案内を直す

- 影響: iOS版のProの購入・復元の処理と案内を直した（`feat/pro`向け）。Web版の画面は変わらない。
  - 価格の取得と復元が重なると、価格が出ているのに「購入」を押せず再試行もできない状態が残ることがあった。商品の取得を1つの状態にまとめ、重なった要求は同じ結果を待つ。取得が遅い間に復元し、その取得が失敗したときは再試行を案内する。
  - 承認されなかった購入の「完了待ち」が、アプリを終了するまで残っていた。背面に回った後で案内を開き直したら、待つのをやめる。
  - App Storeの国が変わったら、前の国の価格を捨てて取得し直す。
  - 購入・復元の案内は、開いたときに決めた種類ではなく現在の状態で出し分ける。以前Proを確認した端末では、利用権限の確認中も失効後も、価格と「購入」を出さず復元だけにする。復元の結果から「購入に進む」を選んだときだけ、Proを失っていても購入の案内を出し続ける。
  - 復元の結果は、その復元を始めた案内にだけ出し、別の案内や読み直し前の復元には出さない。復元できた結果は、Proを失ったらモードへ入らずに閉じ、Proを使えるときだけ「続ける」でモードへ入る。
  - 以前Proを確認した端末の開始前の案内は、待機中・手続き中・失敗などの実際の状態を文で示し、購入が見つからない文は状態が準備完了か復元失敗のときだけにする。復元だけの案内では購入失敗の文を出さない。
  - 案内を閉じたら、開いた操作（「編む」、編み図の「Pro（購入・復元）」、段送り・段番号、アプリ内ダイアログを開いた操作）へフォーカスを戻す。案内から次の案内へ進んでから閉じたときも同じ。開始前の案内で「Proの購入・復元」が主なボタンのときは、そこへ最初にフォーカスする。
  - 開始前の案内の価格・状態と購入の案内の価格の変化を読み上げ、開いたときに説明と同じ文を二度読ませない。購入の案内の「サポート」は見た目を変えずタップ範囲を44pt以上にする。
  - 復元の結果の3つのボタンは幅375〜430pxで一列に収め、幅320px（表示拡大）では折り返してよいことにコメントと計画を合わせる。
  - 購入の完了待ちを、はじめての人の開始前の案内にも出す。
  - 購入の案内の文を「買い切りで、追加の定期料金はありません。」にする。
- 主なファイル: `ios/App/ProStore.swift`、`ios/App/WebViewContainer.swift`、`ios/App/KnittingEditorApp.swift`、`ios/Web/src/App.tsx`、`ios/Web/src/ProDialogs.tsx`、`ios/Web/src/proStore.ts`、`ios/Web/src/AppDialog.tsx`、`ios/Web/src/styles.css`、`packages/editor-core/ui/EditorView.tsx`、`packages/editor-core/ui/KnitRowControls.tsx`、`packages/editor-core/ui/hooks.ts`、`ios/docs/PRO_PLAN.md`、`ios/docs/NATIVE_BRIDGE.md`、`ios/project.yml`
- テスト: `ios/Tests/KnittingEditorStoreKitTests/ProStoreTests.swift`に、取得の重なり、遅い取得と復元、国の変更（承認待ちの間、取得の途中）、復元の失敗を価格で隠さないこと、承認されなかった購入を足した。`testRefundRevokesTheEntitlement`は、購入の取引を完了させてから返金する。`KnittingEditorUITests.testPurchaseContinuesKnittingAndRefundReturnsToTheTrial`で、購入→11段目→返金→試用→買い直しを通しで確かめる。`App.pro.test.tsx`・`ProDialogs.test.tsx`・`proStore.test.tsx`・`AppDialog.test.tsx`を追加・更新。ボタンの折り返しと「サポート」の押せる範囲を測る`tests/e2e/ios-pro-dialog-layout.spec.ts`を追加。文字を変えた既存の期待値と、`autoFocus`を外した確認のフォーカス手順を更新した。
- 検証: `npm run typecheck`・`npm run lint`・`npm test`（1406件）・`npm run build`・`npm run check:dist`・`npm run test:e2e`（550件成功、8件スキップ）、iOS Webの`tsc`と`vitest`（266件）が成功。iOS 27.2のiPhone Simulatorで、単体テスト、StoreKitのテスト（27件を6回繰り返し）、購入と返金の通しと無料体験のUIテストが成功（通しと無料体験は、`fix/pro-row-saving`・`fix/pro-row-controls`と合わせたビルドで実行）。WebKitで、案内を続けて進んだ後のフォーカスの戻り先、価格の取得中に復元した結果の表示を確かめた。
- デプロイ影響: なし（`feat/pro`へのマージではPagesもアプリも配信されない）
