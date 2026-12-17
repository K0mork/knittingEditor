# 2026-12-17 — iOSのUIテストで、盤面の安定待ちの判定を記録する

- 影響: iOSのUIテストの補助関数`positionSaveProbeCanvas`で、盤面の位置が落ち着くのを待つ判定のたびに、経過秒数と、成り立たなかった条件（盤面なし・キーボードあり・閉じるあり）または盤面の枠を記録する。時間切れのときだけ、記録を添付「保存検証の盤面の判定」と失敗メッセージ（直近30件）に出す。待つ条件と時間は変えない。アプリの挙動は変えない（#558）。
- 主なファイル: `ios/UITests/KnittingEditorUITests/KnittingEditorUITests.swift`
- テスト: 上の補助関数を変えた。
- 検証:
  - `git diff --check`、`xcrun swiftc -parse ios/UITests/KnittingEditorUITests/KnittingEditorUITests.swift`（構文だけ）が成功した。
  - リーダーの検証: （リーダーが追記する）
- デプロイ影響: なし（UIテストだけの変更）。
