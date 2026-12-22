# 2026-12-22 — 起動時の準備が10秒を過ぎても、終わりしだい編集画面を開く

- 影響: iOS版は、起動時に端末内データの準備が10秒以内に終わらないと「編み図を読み込めませんでした」の案内を出し、後から準備が終わっても「再読み込み」を押すまで編集画面へ進まなかった（#577）。準備を打ち切るのをやめ、案内を出した後に準備が終わったら、案内を消して編集画面を開く。案内の文面と、出るまでの10秒は変えていない。案内を出している間に`.knit`の復元などで開いた編み図は、遅れて届いた結果で置き換えない。準備に失敗したときは、これまでどおり理由を出す。Web版には10秒の案内が無く、動きは同じ。
- 主なファイル: `ios/Web/src/async.ts`、`ios/Web/src/App.tsx`、`packages/editor-core/state/useEditorSession.ts`、`packages/editor-core/ui/useEditorController.ts`
- テスト: `lateInitialization.test.tsx`（遅れて開く、後から失敗する、案内の間に復元した編み図を残す）と、`App.lateStorage.test.tsx`（10秒の案内の後に編集画面が開く）を足した。直しの各部分を外すと失敗する。`async.test.ts`は新しい動きに合わせて直した。
- 検証:
  - 手元（Node 26.8.1）で`npm run typecheck`、`npm run lint`、`npm test`（107ファイル・1288件）、`npm run build`、`npm run check:dist`、iOS版Webの`tsc -p tsconfig.app.json --noEmit`と`vitest run --config vite.config.ts`（22ファイル・166件）、`npm run test:e2e`（3プロジェクトで538件成功・8件スキップ）が成功した。
  - 準備を15秒遅らせた確認用のビルド（コミットには含めない）をKE verify iPhone（iOS 27.2）で起動し、10秒を過ぎると案内が出て、準備が終わると操作なしで編集画面に変わることを、2秒ごとの画面写真で確かめた。
  - Full iOS validationはPRのブランチで流す。実機では確かめていない。
- デプロイ影響: 共通コードの変更なので、`main`へのマージでPagesへ配信される。公開後の確認は、Web版が開き、編み図を編集できること。アプリには次の版で入る。
