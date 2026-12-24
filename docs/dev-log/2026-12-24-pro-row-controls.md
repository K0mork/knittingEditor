# 2026-12-24 — 編み進めモードの段送り・画面の向き・全画面の操作を直す（Pro）

- 影響: iOS版の編み進めモード（Pro）の操作を直した。Web版には編み進めモードが無く、動きは変わらない。
  - 段送り（∧∨）に縁取りと影を付け、白地・黒地でも、無効時も輪郭が分かるようにした。大きさは48×48ptのまま、押している間だけ背景を濃くする。
  - 操作メニューの左右の矢印で、段送り・段数・無料体験の案内を右下（既定）と左下（段番号の帯の右、左揃え）に切り替えられる。左のときは操作のヒントを右へ移す。選んだ位置は端末の`localStorage`（`knitting-editor:knit-controls-side`、左のときだけ`left`）に覚え、`.knit`には含めない。保存領域を読めない・書けない環境でも切り替えは続く。
  - 「全画面（縦）」「全画面（横）」を全端末で1つの「全画面」にし、今の画面の向きで全画面に入る。iPhoneではその向きに固定する。
  - 同じ操作メニューに画面の向きを縦横入れ替えるアイコンボタンを置いた。画面の向きを固定できる端末（`useCanFixOrientation`）だけに出し、固定は全画面の出入りでは保ち、編み進めモードを抜けるか、開いたiPhone Duoの内側の画面になって固定できなくなると解く。
  - 操作メニューは「編集に戻る」「全画面」を同じ幅で1行に並べ、右端に44pt以上のアイコンボタン2つ（段送りを左へ／右へ、画面を横向き／縦向きにする）を置く。広い画面の右列ではアイコン2つを1行に並べる。
  - iOSのブリッジで`knitFullScreen`から`orientation`を外し、固定する向きは`knitOrientation`で送る。向きが無いメッセージは端末の向きに従う。ネイティブは編み進めモードを抜けたとき・読み直したとき・ページを置き換えたときに固定を解く。Swiftの型とファイルの名前を`KnitOrientation`に改めた。
  - ハードウェアキーボードの↑・↓で段が動かない不具合を直した。WKWebViewが盤面でのキーをページへ渡さないため、Swiftの`pressesBegan`で受けて`knittingEditorNativeCommand`で送る。全画面を終えるEscも同じ経路にし、ページ側の`keydown`の処理は外した。
  - キーボードで縮んだ盤面の間に段番号で段が変わったら、元の高さが戻った時点で今の段を見せ直す。途中で利用者が盤面を動かしたらその位置を保ち、段が変わっていなければ位置は変えない。
  - 今の段の番号札が画面の上下端で切れるときも、行の中心が見えている間は札を帯の内側へ収めて描く。隣の番号は札の文字と重なるときだけ省く。
  - 全画面の左右のセーフエリア（横向きiPhoneの余白）のタップでも、左を前の段、右を次の段へ送る。ドラッグと長押しでは動かさず、VoiceOverには要素を足さず、×・番号の帯・盤面の位置は変えない。
  - 全画面の段送りは離した位置が画面の右半分なら次、左半分なら前とする。画面中央をまたぐ10px以内のタップも離した位置で決める。Apple Pencilのタップとトラックパッド・マウスのクリックも段送りにする。
  - 使い方・仕様・計画・ブリッジ文書を新しい操作に合わせた。
- 主なファイル: `packages/editor-core/ui/KnitRowControls.tsx`、`packages/editor-core/ui/knitControlsSide.ts`、`packages/editor-core/ui/useKnitFullScreen.ts`、`packages/editor-core/ui/EditorView.tsx`、`packages/editor-core/ui/KnitFullScreenControls.tsx`、`packages/editor-core/canvas/useBoardViewport.ts`、`packages/editor-core/canvas/boardDrawing.ts`、`packages/editor-core/styles/base.css`、`ios/Web/src/App.tsx`、`ios/Web/src/nativeBridge.ts`、`ios/App/NativeBridgeMessage.swift`、`ios/App/WebViewModel.swift`、`ios/App/WebViewContainer.swift`、`ios/App/KnitOrientation.swift`、`ios/App/FoldRegion.swift`、`ios/App/EditorCommands.swift`、`ios/Web/src/nativeCommands.ts`、`ios/Web/public/guide/index.html`、`ios/SPECIFICATION.md`、`ios/docs/PRO_PLAN.md`、`ios/docs/NATIVE_BRIDGE.md`、`docs/WEB_SYNC.md`
- テスト: `packages/editor-core/canvas/boardDrawing.test.ts`（端の段の札の収め方、重ならない隣の番号を残すこと）、`packages/editor-core/canvas/BoardCanvas.input.test.tsx`（キーボード復帰後の段の見せ直し・利用者操作・段が変わらない場合、10px/500msの境界、中央をまたぐタップ、ピンチ、Apple Pencil・マウス）、`packages/editor-core/ui/EditorView.test.tsx`（左右マージンのタップ、ドラッグ・長押し、VoiceOverの要素数、×）、`packages/editor-core/ui/useKnitFullScreen.test.tsx`（全画面開始時の向き、回転と保持、固定の解除、モード終了での初期化）、`packages/editor-core/ui/EditorView.test.tsx`（操作メニューの1行化とアイコン、左右の切り替えと端末保存・保存領域の障害、画面の回転と全画面の出入り・固定解除、帯の幅）、`ios/Web/src/nativeBridge.test.ts`（`knitFullScreen`と`knitOrientation`のメッセージ）、`ios/Web/src/App.knitMode.test.tsx`（向きの通知と`canFixOrientation`の受け渡し）、`ios/Tests/KnittingEditorAppTests/NativeBridgeMessageTests.swift`（`knitOrientation`の読み取りと拒否）、`ios/Tests/KnittingEditorAppTests/KnitFullScreenTests.swift`（向きの固定と解除）、`ios/Tests/KnittingEditorAppTests/EditorCommandsTests.swift`・`ios/Web/src/nativeCommands.test.ts`（キーと操作の対応、ダイアログ中とモードの外では動かないこと）、`ios/UITests/KnittingEditorUITests/KeyboardCommandUITests.swift`（↑↓の段送り）、`ios/UITests/KnittingEditorUITests/KnittingEditorUITests.swift`（新しい「全画面」と回すボタン、固定と解除の確認）。`ios/UITests/device-ui-tests.txt`に編み進めモードのテスト2件を足した
- 検証: （リーダーが記入）
- デプロイ影響: なし（`feat/pro`へのマージではPagesもアプリも配信されない）。iOS版に同梱されるWeb bundleとSwiftが変わる。次回のTestFlight／App Store提出前に、実機で段送りの左右切り替え・画面の回転・全画面の出入りを確認する。
