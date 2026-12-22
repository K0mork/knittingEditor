# 2026-12-22 — UIテストの盤面待ちが時間切れになったとき、判定の記録を画面写真より先に残す

- 影響: `testBlockSaveAndFullBackupRestoreFollowGuide`などが使う盤面待ち（`positionSaveProbeCanvas`）の診断を直す。アプリの動作は変わらない。
  - `feat/pro`のFull iOS validation（run 50914432683のattempt 1）で盤面待ちが時間切れになったとき（#558）、判定ごとの記録（#559で追加）が残らなかった。画面写真を先に撮り、その取得も時間切れになってテストが終わったため。
  - 判定の記録を先に添付し、画面写真はその後に撮る。
- 主なファイル: `ios/UITests/KnittingEditorUITests/KnittingEditorUITests.swift`
- テスト: 追加なし（既存のUIテストの診断だけを変えた）。
- 検証:
  - KE verify iPhone（iOS 27.2）で、盤面待ちの上限を一時的に0.2秒にして`testBlockSaveAndFullBackupRestoreFollowGuide`を流し、わざと時間切れにした。結果バンドルに「保存検証の盤面の判定」が残り、「保存検証の盤面が安定しない」（画面写真）より先に添付されていることを、7回分の時刻で確かめた。上限は元に戻した。
  - `git diff --check`が成功した。
  - 上限を戻した状態でのUIテストは、PRのCIと、このブランチの`Full iOS validation`で確かめる。
- デプロイ影響: なし。
