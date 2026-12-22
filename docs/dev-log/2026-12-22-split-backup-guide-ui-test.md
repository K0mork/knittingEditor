# 2026-12-22 — ブロックの貼付と、全データの書き出し・復元のUIテストを分ける

- 影響: UIテストだけの変更で、アプリの動きは変わらない（#573）。`testBlockSaveAndFullBackupRestoreFollowGuide`は、編み図2枚の作成から復元までを1つのテストで行い、CIの遅い区間に当たると6分の上限を超えていた。上限を超えたテストは再試行されないため、1回の停止でジョブが失敗していた。`testBlockSaveAndPasteFollowGuide`と`testFullBackupRestoreFollowsGuide`に分け、どちらも上限まで余裕を持たせる。確かめる内容は変えていない。
- 主なファイル: `ios/UITests/KnittingEditorUITests/KnittingEditorUITests.swift`
- テスト: 上記の2つのUIテスト。PRのUIスモークには入っていないため、Full iOS validationで流す。
- 検証: KE verify iPhone（iOS 27.2）で、`testBlockSaveAndPasteFollowGuide`（104秒）と`testFullBackupRestoreFollowsGuide`（148秒）が成功した（再試行なし）。`node scripts/check-pr-smoke-ui-tests.mjs`と`sh ios/scripts/check-app-store-docs.sh`が成功した。
- デプロイ影響: なし。
