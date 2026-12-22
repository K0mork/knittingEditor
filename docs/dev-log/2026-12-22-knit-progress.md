# 2026-12-22 — 編み図ごとに最後に編んでいた段を覚え、次回そこから再開する（Pro）

- 影響: iOS版の編み進めモードで、編み図ごとに最後に編んでいた段を端末に保存し、編み図の切り替えやアプリの再起動の後も同じ段から再開する（#548、`feat/pro`向け）。Web版には編み進めモードが無く、段番号を読み書きしない。
  - 保存先: 既存のIndexedDBの`settings`に、購入済みの記録（`knitProgress:<編み図ID>`）と試用の記録（`knitTrialProgress:<編み図ID>`）を分けて置く。DBの版とストアの構成は変えない。編み図の記録・`.knit`・複製には入れず、編み図を削除したら一緒に消す。
  - 利用権限: `useEditorController`の`knitAccess`（`pro`／`trial`）で切り替える。試用では1〜10段の範囲だけを動かし、購入済みの記録は書き換えない。購入後に購入済みの記録があればそこから、無ければ試していた段から始める。購入状態の確認（#542）と案内（#543）が入るまで、iOS版は`pro`を渡す。
  - 段の追従: 盤面の各段に、追加・削除しても変わらない番号（`Board.rowLayout`）を持たせ、元に戻す・やり直すの履歴にも残す。元の段が消えたら編む順で一つ手前の段に、手前が無ければ1段目に移り、取り消しで段が戻ればその段に戻る。番号は端末に保存しない。
  - 保存の確かさ: 段を増減した盤面と段番号は、同じトランザクションで保存する。段送りは盤面を変えないので、段番号だけをすぐ保存する。このとき編み図があるかを同じトランザクションで確かめ、削除と競合しても消した記録を書き戻さない。バックグラウンドへの移行と使い方ページへの移動の前に、段番号の書き込みも待つ。
  - 失敗: 段番号を保存できないときは編み進めを続け、一度だけ知らせる。前の段番号を読めないときは、1段目から始めて記録を上書きしないよう、編み進めモードに入らず理由を知らせる。
  - 案内: 編んでいた段はバックアップに含まれず、移した先では1段目から始まることを、使い方の6に書いた。
- 主なファイル: `packages/editor-core/model/knitProgress.ts`、`packages/editor-core/model/Board.ts`、`packages/editor-core/model/BoardHistory.ts`、`packages/editor-core/state/knitProgressStore.ts`、`packages/editor-core/state/useEditorSession.ts`、`packages/editor-core/storage/database.ts`、`packages/editor-core/ui/useKnitRow.ts`、`packages/editor-core/ui/useKnitMode.ts`、`packages/editor-core/ui/useEditorController.ts`、`ios/Web/src/App.tsx`、`ios/Web/public/guide/index.html`、`ios/SPECIFICATION.md`、`ios/docs/PRO_PLAN.md`
- テスト:
  - Vitest: `rowLayout.test.ts`（段の追加・削除・取り消しでの番号）、`knitProgress.test.ts`（モデル。12段目の下に足すと13段目、12段目の削除で11段目、複数段・先頭段の削除、取り消し・やり直し、両方の記録の追従、試用の範囲、読み込み前の編集、壊れた記録）、`knitProgressStore.test.ts`（連続した段送りの書き込み、失敗と再試行、読み込みの失敗）、`knitRows.test.ts`（記録の分離、削除との競合、複製・`.knit`へ入れないこと、盤面との同時保存、別のタブとの競合）、`ui/knitProgress.test.tsx`（編み図の切り替え、再起動、段の編集と取り消し、購入・失効、保存と読み込みの失敗、Web版で保存しないこと）、`useKnitRow.test.tsx`、`useKnitMode.test.tsx`。iOS版Webの`App.knitMode.test.tsx`（背景移行の前に段番号の書き込みを待つこと）。
  - UI: `KnittingEditorUITests.testKnitRowResumesAfterSwitchingRelaunchingAndEditingRows`（段送りの直後にホームへ移って終了しても12段目から再開すること、編み図の切り替え、段の挿入・取り消し・削除の後の段）。PRのUIスモークには入れず、Full iOS validationで流す。
- 検証:
  - 手元（Node 26.8.1）で`npm run typecheck`、`npm run lint`、`npm test`（112ファイル・1356件）、`npm run build`、`npm run check:dist`、iOS版Webの`tsc -p tsconfig.app.json --noEmit`と`vitest run --config vite.config.ts`（22ファイル・173件）、`npm run test:e2e`（3プロジェクトで536件成功・8件スキップ）、`sh ios/scripts/check-app-store-docs.sh`、`git diff --check`が成功した。
  - KE verify iPhone（iOS 27.2）で、UIテスト`testKnitRowResumesAfterSwitchingRelaunchingAndEditingRows`と`testKnitRowStepsAndJumpsToTypedRow`が成功した（再試行なし）。
  - iOS版Webの画面をPlaywrightのWebKit（iPhone 14）で開き、段番号の保存と読み込みを失敗させて、2つの通知と使い方の6の表示を画面写真で確かめた。
  - Full iOS validationはPRのブランチで流す。
- デプロイ影響: なし（`feat/pro`へのマージではPagesもアプリも配信されない）。
