# 2026-12-24 — CIの検査の抜けと余分な待ち時間を減らす

- 影響（アプリの動作は変わらない）:
  - 型検査・lint・`npm test`を、変更範囲によらず常に走る`unit`ジョブに分けた。文書だけ、または`ios/`だけの変更では、それらを読むテスト（記号の数、プライバシーポリシーのイベント一覧、句読点、使い方のページ、アイコンなど）が動かずに`ci-gate`が通っていた。`ios_web`のlintは`unit`と重なるので外した。
  - E2Eが読む`ios/Web/`と`ios/test-fixtures/`の変更でも`web`ジョブを走らせる。要否を`e2e`として配信の要否（`web`）と分け、iOS専用の変更では再配信しない。
  - `main`へのpushでは、`ci.yml`の`ios`（Simulator）を走らせない。同じコミットの`Full iOS validation`がより広いテストを流すのに、配信はこのジョブが終わるまで待っていた（直近1週間の8回で6〜35分）。12-14には、このジョブの失敗で#539の配信が2日止まった。`main`でも残すとした2026-10-06の判断は、`Full iOS validation`がまだ無かったときのもの。
  - やり直した古いrunの`deploy`は、より新しい版が配信されていれば失敗させる。これまでは本番を古い版へ戻せて、`smoke`も成功していた。
  - 時間の上限が無かった`changes`・`web`・`ios_web`・`ci-gate`・`deploy`・`release_archive`に上限を付けた。XcodeGenの取得にも付けた。
  - `release_archive`を、提出用のアーカイブを作る手元と同じXcode 27.3にした。1.2.1から27.3で提出しているのに、CIは27.2のままだった。Simulatorを使うジョブは、イメージにあるSimulatorがiOS 27.2までなので27.2のままにする。
  - コミットした`ios/knittingEditor.xcodeproj`が`ios/project.yml`と揃っているかを、`ios`と`release_archive`で確かめる。
  - `LICENSE`などのリポジトリの設定と、App Store用の画像だけの変更では、`web`とSimulatorのジョブを走らせない。`ios-full.yml`は、iOSの入力ではない設定ファイルとほかのワークフローの変更では走らせない。
  - CIのE2Eを2並列から3並列にした。
- 主なファイル: `.github/workflows/ci.yml`、`.github/workflows/ios-full.yml`、`scripts/last-pages-deployment.sh`（新規）、`playwright.config.ts`、`ios/scripts/install-xcodegen.sh`
- 文書: `docs/ARCHITECTURE.md`、`AGENTS.md`（PRのUIテストの時間の目安を実測に合わせた）、`ios/AGENTS.md`、`ios/docs/RELEASE_RUNBOOK.md`（手元のXcodeを上げたらCIも上げる）
- テスト: `scripts/ci-gating.test.mjs`を足した。`ci.yml`の変更範囲の判定・`ci-gate`・配信前の確認のスクリプトを取り出し、`git`と`gh`を置き換えて実際に動かす。E2Eが読むiOSのファイルが判定から漏れると失敗する。設定をわざと壊した11通りで、どれも失敗することを確かめた。文字列だけを見ていた`ios-workflow-gating.test.mjs`の判定の検査は置き換え、夜間の検査は`ios-full-workflow.test.mjs`に残した。
  - `tests/e2e/backup-pipeline.spec.ts`の20件のバックアップのテストは、復元が速く終わると、処理中の表示を見に行く前に消えて失敗することがあった（手元の3並列で1回）。表示が出たことをページの中で記録して確かめる形にした。表示を出さないようにすると失敗することを確かめた。
- 検証:
  - `npm run typecheck`、`npm run lint`、`npm test`（111ファイル・1336件）、`sh ios/scripts/check-app-store-docs.sh`、`npm run build`、`npm run check:dist`が成功した。
  - `CI=1 npm run test:e2e`（3並列）: 546件成功、8件skip、上のテスト1件が失敗した。直した後は、そのテストを3プロジェクトで6回ずつ実行して18回とも成功した。
- デプロイ影響: ワークフローと`playwright.config.ts`の変更なので、マージ後の`main`のrunでPagesへの配信も走る。配信する中身は変わらない。そのrunで、`unit`・`web`・`ci-gate`・`deploy`・`smoke`が成功し、`ios`がskipされることと、`Full iOS validation`の`release_archive`がXcode 27.3で成功することを確かめる。
