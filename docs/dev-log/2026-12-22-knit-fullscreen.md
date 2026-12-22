# 2026-12-22 — 編み進めモードに全画面表示を足し、左右のタップで段を送る（Pro）

- 影響: iOS版の編み進めモードで、編み図だけを画面いっぱいに表示できる（#511、`feat/pro`向け）。Web版には編み進めモードが無く、動きは変わらない。
  - 入口: 操作メニューの「編集に戻る」の横に、iPhoneは「全画面（縦）」「全画面（横）」、iPadは「全画面」を置く。開いたiPhone Duoの内側の画面は、OSがアプリの向きの指定を受け付けないので、iPadと同じにする。
  - 段送り: 画面の右側のタップで次の段、左側で前の段へ移る。動きが10px以内で0.5秒以内に離した1本指の接触だけをタップとみなし、ドラッグ・ピンチ・長押し・2本目が触れた接触では段を変えない。入ったときに、左右のタップの説明を5秒だけ出す。
  - 終え方: 段と目の番号の帯が交わる左上の角の×。見た目は帯の幅に収め、押せる範囲は48pxにした。ステータスバーを隠すと上のセーフエリアが0になるiPadと開いたDuoでは、画面の丸い角で欠けない高さまで下げる。ハードウェアキーボードではEscでも終わる。
  - iOS: Webが`knitFullScreen`メッセージで出入りと向きを知らせ、Swiftは全画面の間だけ、ステータスバーとホームインジケータを隠し、WebViewを上端まで広げ、iPhoneでは選んだ向きに固定する。使い方ページなどへの移動、WebContentプロセスの終了、WebViewの作り直しでは、Webからの通知を待たずに元へ戻す。
  - 段の位置: 編み始めと編み終わりの段では、編み図の端より外に余白を作らない。全画面でない編み進めモードでも同じ。メニューとキーボードで拡大・縮小したときと、画面の大きさが変わったときも、見えていた今の段を画面の外へ出さない。全画面の出入りで操作列が消えて盤面の幅が変わっても、右下からの距離を保つ。
  - 案内: 使い方に「編みながら見る」の節を足した。
- 主なファイル: `packages/editor-core/ui/useKnitFullScreen.ts`、`packages/editor-core/ui/KnitFullScreenControls.tsx`、`packages/editor-core/ui/EditorView.tsx`、`packages/editor-core/ui/useEditorController.ts`、`packages/editor-core/canvas/useBoardPointers.ts`、`packages/editor-core/canvas/useBoardViewport.ts`、`packages/editor-core/canvas/viewportGeometry.ts`、`packages/editor-core/styles/base.css`、`ios/Web/src/App.tsx`、`ios/Web/src/nativeBridge.ts`、`ios/Web/src/screenOrientation.ts`、`ios/App/KnitFullScreenOrientation.swift`、`ios/App/WebViewModel.swift`、`ios/App/NativeBridgeMessage.swift`、`ios/App/KnittingEditorApp.swift`、`ios/App/EditorCommands.swift`、`ios/Web/public/guide/index.html`、`ios/SPECIFICATION.md`、`ios/docs/NATIVE_BRIDGE.md`、`ios/docs/PRO_PLAN.md`
- テスト:
  - Vitest: `viewportGeometry.test.ts`（端の段で余白を作らないこと、余白の詰め方、大きさが変わったときの右下の固定）、`BoardCanvas.input.test.tsx`（左右のタップ、指のわずかな揺れ、ドラッグ・長押し・取り消し・副ボタン・2本目の指では段を送らず盤面も書き換えないこと、拡大と大きさの変化の後の段の位置）、`useKnitFullScreen.test.tsx`（向きの保持、編み進めモードと一緒に終わること、Esc）、`EditorView.test.tsx`（表示する操作、左右のタップとVoiceOver用のボタン、×、入口の出し分け）。iOS版Webの`screenOrientation.test.tsx`（iPhone・開閉・iPad）、`App.knitMode.test.tsx`。
  - Swift: `KnitFullScreenTests`（全画面の間だけ向きを固定すること、Webの通知を待たずに戻すこと）、`NativeBridgeMessageTests`（`knitFullScreen`の読み取りと拒否）。
  - UI: `KnittingEditorUITests.testKnitFullScreenStepsRowsByTappingEitherSide`（iPhoneの縦・横とiPadで、左右のタップ、動かす・拡大する・端末を回した後の段と×の位置、×で戻ること）。PRのUIスモークには入れず、Full iOS validationで流す。
- 検証:
  - 手元（Node 26.8.1）で`npm run typecheck`、`npm run lint`、`npm test`（113ファイル・1372件）、`npm run build`、`npm run check:dist`、iOS版Webの`tsc -p tsconfig.app.json --noEmit`と`vitest run --config vite.config.ts`（23ファイル・176件）、`npm run test:e2e`（3プロジェクトで536件成功・8件スキップ）、`sh ios/scripts/check-app-store-docs.sh`、`node scripts/check-pr-smoke-ui-tests.mjs`、`git diff --check`が成功した。
  - KE verify iPhone・iPad・iPhone Duo（閉じた状態、iOS 27.2）で、UIテスト`testKnitFullScreenStepsRowsByTappingEitherSide`と、`KnitFullScreenTests`・`NativeBridgeMessageTests`が成功した（再試行なし）。
  - iPhone（縦・横）、iPad、iPhone Duo（閉じた・半開き・開いた状態）のSimulatorで、画面の形で切り抜いた写真を見て、×と番号の帯が丸い角・ステータスバー・折り目に掛からないことを確かめた。操作メニュー・段の位置・保存失敗の通知は、PlaywrightのWebKitでiPhone・iPhone SE・iPad・Duoの大きさと大きな文字の画面を撮って確かめた。
  - Full iOS validationはPRのブランチで流す。
- デプロイ影響: なし（`feat/pro`へのマージではPagesもアプリも配信されない）。
