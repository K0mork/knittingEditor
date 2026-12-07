# 2026-12-07 — iOSのUIテストで、盤面の安定待ちを起動用の上限まで延ばす

- 影響: iOSのUIテストの補助関数`positionSaveProbeCanvas`は、盤面の枠が1秒以上変わらなくなるまで待つ。その待ち時間を10秒から`editorAppearanceTimeout`（45秒）に延ばした（#526）。`Full iOS validation`のiPhone 17で、`testBlockSaveAndFullBackupRestoreFollowGuide`がこの待機の時間切れで落ちていた（`a04c78e`のrun 47722622886では再実行でも失敗、`89bea39`のrun 46354961760でも同じ形）。1回目の判定は比べる枠が無いので必ず偽になり、通るには2回以上の判定が要る。ところが失敗した7回の待機では、どれもアクセシビリティの問い合わせが遅く、判定1回に7〜10秒かかって10秒のうちに1回（1件だけ2回）しか判定できていなかった。盤面が落ち着けば待機はすぐ終わるので、遅くない区間のテスト時間は変わらない。アプリの動作は変えていない。
- 主なファイル: `ios/UITests/KnittingEditorUITests/KnittingEditorUITests.swift`
- テスト: 上の補助関数の待ち時間とコメントだけを変えた。この補助関数を使うテスト（ブロック保存と全データの復元、文書切り替え時の保存、Homeへの移行時の保存など）の手順は変えていない。
- 検証:
  - 手元（Xcode 27.2）で`xcodegen generate --spec ios/project.yml`と`xcodebuild build-for-testing -project ios/knittingEditor.xcodeproj -scheme knittingEditor -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO`が成功した。`node scripts/check-pr-smoke-ui-tests.mjs`と`git diff --check`が成功した。
  - 手元ではSimulatorのUIテストを流していない。失敗はCIのランナーが遅い区間でだけ起きていて、手元では再現条件を作れないため。代わりに、このブランチ（`8215b60`）で`ios-full.yml`を`workflow_dispatch`で流した（run 47734531452）。全ジョブが1回目で成功し、iPhone 17の`testBlockSaveAndFullBackupRestoreFollowGuide`は1回目のiterationで通った（「保存検証の盤面が安定しない」の添付は0件）。
  - 同じジョブで、変更していない`testTwoFingerGestureDoesNotDrawOnBoard`が1回目のiterationで「2本指ジェスチャで盤面へ記号が入った」と失敗し、2回目で通った。失敗時の要素一覧では盤面は「記号0個」のままで、記号は入っていなかった。`NOT label CONTAINS "記号0個"`を待つ間に、盤面の要素が一時的に見つからなかったときに条件が成り立ったものとみて、この変更では扱わない。
- デプロイ影響: なし（UIテストだけの変更。Pagesにも、TestFlight・App Storeに出すアプリにも入らない）。
