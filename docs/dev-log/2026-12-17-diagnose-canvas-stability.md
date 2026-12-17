# 2026-12-17 — iOSのUIテストで、盤面の安定待ちの判定を記録する

- 影響: iOSのUIテストの補助関数`positionSaveProbeCanvas`で、盤面の位置が落ち着くのを待つ判定のたびに、経過秒数と、成り立たなかった条件（盤面なし・キーボードあり・閉じるあり）または盤面の枠を記録する。時間切れのときだけ、記録を添付「保存検証の盤面の判定」と失敗メッセージ（直近30件）に出す。待つ条件と時間は変えない。アプリの挙動は変えない（#558）。
- 主なファイル: `ios/UITests/KnittingEditorUITests/KnittingEditorUITests.swift`
- テスト: 上の補助関数を変えた。
- 検証:
  - `git diff --check`、`xcrun swiftc -parse ios/UITests/KnittingEditorUITests/KnittingEditorUITests.swift`（構文だけ）が成功した。
  - Xcode 27.3、Simulator（iPhone 17、iOS 27.2）で`build-for-testing`が成功した。
  - 待ち時間を5秒、安定の条件を100秒にする一時的な変更（コミットしない）で`testBlockSaveAndFullBackupRestoreFollowGuide`を時間切れにし、失敗メッセージの先頭に「判定回数: 5」と判定5回分の記録（経過秒数、枠、安定していた秒数）が出ること、添付「保存検証の盤面の判定」が残ることを確かめた。
  - 一時的な変更なしでは、このテストの安定待ちはすべて通り、記録の添付は付かなかった。ただしテスト全体は、実行中にMacがスリープし、起動とファイルへの保存・復元の手順で900秒以上止まって失敗したため、手元では最後まで通していない。変更前の`e82ba7e`では手元で5回とも通った。
  - 別の担当（DeepSeek）が差分を読み、判定の条件・順番・戻り値が変わっていないことを確かめた。
  - このテストはPRのSimulatorジョブの一覧に無いため、ブランチで`ios-full.yml`を実行して確かめる。
- デプロイ影響: なし（UIテストだけの変更）。
