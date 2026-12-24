# 2026-12-24 — Full iOS validationの失敗の報告を、やり直しと時間切れに合わせる

- 影響（アプリの動作は変わらない）:
  - 1回目に失敗し、組み込みのやり直しで通ったテストを、失敗したテストに数えない。同じジョブが別の理由で失敗すると、通ったテストまでIssueに載り、「繰り返し失敗した」と判定されることがあった。実行時間の上限を超えたテストは、その後に通っても失敗として残す。
  - 時間の上限（`timeout-minutes`）で止まったジョブも失敗として扱う。GitHubはこのとき実行の結論を`failure`ではなく`cancelled`にするので、再実行もIssueの作成もされていなかった。取り消されたジョブの注釈（`The job has exceeded the maximum execution time of …`）で見分け、人や新しいpushが取り消した実行では、これまでどおり何もしない。
  - 時間切れがある実行は、止まったのがそのジョブだけならそのジョブを、ほかにも失敗したジョブがあれば実行全体をやり直す。`rerun-failed-jobs`が取り消されたジョブを含むとは、GitHubの文書に書かれていないため。
  - Issueと要約に、時間切れのジョブの名前を書く。
  - GitHub APIの1回の取得を30秒、ジョブ全体を10分で打ち切る。
- 主なファイル: `scripts/ios-full-failure.mjs`、`.github/workflows/ios-full-failure.yml`（対象の結論、`checks: read`、`timeout-minutes`）
- テスト: `scripts/ios-full-failure.test.mjs`に、やり直しで通ったテスト、時間切れ（1ジョブ・複数・失敗と混ざる場合・2回目・後の実行がある場合）、人と新しいpushによる取り消し、取り消す前に失敗したジョブがある場合、ジョブの一覧を読めない場合を足した。時間切れとやり直しのテストは、直す前のコードで失敗することを確かめた。
- 検証:
  - `npm run typecheck`、`npm run lint`、`npm test`（110ファイル・1321件）、`npm run build`、`npm run check:dist`が成功した。
  - 実際のログ: run 51027000334のiPadでは、やり直しで通った`testPendingPurchaseUnlocksOnlyAfterApproval`が一覧から消え、2回とも失敗した`testRestoreDuringAPendingPurchaseKeepsWaiting`が残った。
  - 書き込みなしの実行（`node scripts/ios-full-failure.mjs --run-id <run> --attempt <n> --dry-run`）: 失敗したrun 51461767331では従来どおりIssueの対象になり、45分の上限で止まったrun 42940183729では`ios_full (iPad (A16))`を時間切れと判定した。
  - E2EとSimulatorは、対象のコードを変えていないので手元では実行していない。
- デプロイ影響: ワークフローとスクリプトの変更なので、マージ後の`main`のrunでPagesへの配信も走る。配信する中身は変わらない。
