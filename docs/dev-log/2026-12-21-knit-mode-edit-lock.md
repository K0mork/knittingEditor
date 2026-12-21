# 2026-12-21 — 編み進めモードの切り替えと編集ロック（Pro）

- 影響: iOS版の操作メニューに「編む」を足した（#541、`feat/pro`向け）。Web版には入口を出さない。
  - 入るとき: なぞり描きの途中の書き換えを履歴に確定し、盤面の保存を終えてから切り替える。保存が保留中なら理由を通知し、失敗したら既存の保存失敗の通知に任せて、どちらも編集の状態のままにする。開いているパネル・選択範囲・貼り付け待ちは解除する。
  - モード中: 道具列・記号と色の一覧・「編み図」・元に戻す／やり直す・パネルを隠し、操作メニューを「編集に戻る」だけにする。盤面はタップ・なぞり・右クリック・2本指で書き換わらず、`onChange`・`onEditEnd`も呼ばない。Cmd/Ctrl+Z・Shift+Cmd+Z・Ctrl+Y・Cmd/Ctrl+C／V・Backspaceは効かない。1本指のドラッグで盤面を縦横に動かし、2本指のピンチ・移動、ホイール、トラックパッドは従来どおり。指が1本から2本、2本から1本へ変わっても、残った指を起点にして盤面が飛ばない。操作のヒントと読み上げの文言も、編み進めモード用にした。
  - 戻るとき: 入る前の描画モード（貼り付け待ちだったときは「描く」）と編集履歴に戻る。別の編み図に替わったら、編み進めモードを抜ける。
  - iOS: Webが`knitMode`メッセージで出入りを知らせ、Swiftはモード中で、かつアプリが前面にある間だけ画面の自動消灯を止める。使い方ページなどへの移動、WebContentプロセスの終了、WebViewの作り直しでは止めるのをやめる。メニューの新しい編み図・開く・元に戻す・やり直す・選んだ範囲を消去は、モード中は実行せず「編集に戻る」を押すよう通知する。Pencilのダブルタップは何もしない。書き出し・拡大縮小・使い方は使える。
  - レイアウト: 横長の画面の右の列の操作メニューのグリッドを、5項目（「編む」を含む）に合わせた。Web版の4項目の位置は変わらない。縦長の画面では、幅が約370ptより狭いとき（iPadのSlide Overなど）や文字を大きくしたとき、操作メニューが既存の折り返しで2段になる。iPhone SEの幅（375pt）の標準の文字サイズでは1段に収まる。
- 主なファイル: `packages/editor-core/ui/useKnitMode.ts`、`packages/editor-core/ui/useEditorController.ts`、`packages/editor-core/ui/EditorView.tsx`、`packages/editor-core/ui/useEditCommands.ts`、`packages/editor-core/ui/useSelectionCommands.ts`、`packages/editor-core/canvas/BoardCanvas.tsx`、`packages/editor-core/canvas/useBoardPointers.ts`、`packages/editor-core/ui/inputEnvironment.ts`、`packages/editor-core/styles/base.css`、`ios/Web/src/App.tsx`、`ios/Web/src/nativeBridge.ts`、`ios/Web/src/nativeCommands.ts`、`ios/App/NativeBridgeMessage.swift`、`ios/App/WebViewModel.swift`、`ios/App/WebViewContainer.swift`、`ios/App/KnittingEditorApp.swift`、`ios/docs/NATIVE_BRIDGE.md`
- テスト:
  - Vitest: `useKnitMode.test.tsx`（保存の保留・失敗、保存中の編み図の切り替え、二重の要求、編み図の切り替えで抜けること）、`EditorView.test.tsx`（入口はiOSだけ、モード中の盤面・ショートカット・履歴の固定、戻ると描画モードと履歴が残ること、入るときの確定・保存・貼り付け待ちの解除）、`BoardCanvas.input.test.tsx`（タップ・ドラッグ・右クリック・2本指で書き換わらないこと、1本指のスクロール、指の本数が変わるときの起点、なぞりの途中で切り替えたときの破棄）、`inputEnvironment.test.tsx`（ヒントの文言）。iOS版Webの`nativeCommands.test.ts`（`knitMode`の送信、モード中のメニュー操作の制限、入力欄の取り消しは使えること）と`App.knitMode.test.tsx`（メニューの元に戻す・やり直すを無効にすること、通知、Pencilのダブルタップ）を足し、既存のAppのテストのモックを新しい戻り値に合わせた。
  - Swift: `NativeBridgeMessageTests.testDecodeKnitMode`、`KnitModeIdleTimerTests`（前面にあるモード中だけ止めること、背景から前面へ戻ったとき、ページの移動とWebContentの終了で戻すこと）。
  - UI: `KnittingEditorUITests.testKnitModeScrollsWithoutEditingAndKeepsHistory`（「編む」→1本指のドラッグで盤面が動き、タップでも記号数が変わらない→「編集に戻る」で描画モードと元に戻すが残る）。PRのUIスモークには入れず、Full iOS validationで流す。
  - Playwright: `toolbar-paste-and-panels.spec.ts`の「keeps the knit mode entry out of the web action menu」（タグなし、全プロジェクト）。
- 検証:
  - 手元（Node 26.8.1）で`npm run typecheck`、`npm run lint`、`npm test`（106ファイル・1288件）、`npm run build`、`npm run check:dist`、iOS版Webの`tsc -p tsconfig.app.json --noEmit`と`vitest run --config vite.config.ts`（22ファイル・171件）、`npm run test:e2e`（3プロジェクトで535件成功・8件スキップ。右の列のグリッドを直したあとにも`npm run build`・`npm run check:dist`とあわせて流し直し、同じ結果）が成功した。`stored-chart-preservation.spec.ts`も3プロジェクトで成功した。
  - `xcodegen generate`、`xcodebuild build-for-testing`（KE verify iPhone、iOS 27.2）、`knittingEditorTests`（166件、失敗0、機内モードの手動テスト1件がスキップ）、UIテスト`testKnitModeScrollsWithoutEditingAndKeepsHistory`・`testPrimaryControlsRemainUsableInPortraitAndLandscape`・`testCoreEditorControlsExposeAccessibleNamesAndState`・`testTwoFingerGestureDoesNotDrawOnBoard`が成功した（再試行なし）。これらは右の列のグリッドを直す前に流した。
  - iPhone（縦・横）とiPadのSimulatorで、編み進めモードの表示、1本指のスクロール、「編集に戻る」を確かめた。iOS版Webのビルド結果をPlaywrightで開き、320〜375pt・大きな文字での操作メニューの段数と、横長の画面の右の列の位置を測った。
  - 手元で実行していないこと: iPadとiPhone SEのUIテスト、Release Archive。PRの前にFull iOS validationを機能ブランチで流し、`feat/pro`へのマージ後にも`gh workflow run ios-full.yml --ref feat/pro`で確かめる。自動消灯は実機でしか目で確かめられないため、Pro版の実機確認（`ios/docs/DEVICE_TESTING.md`）で確かめる。
- デプロイ影響: なし（`feat/pro`へのマージではPagesもアプリも配信されない）。Pro版を`main`へ入れたあとの配信では、Web版の操作メニューに「編む」が出ないことを確かめる。
