# 2026-12-25 — 端末に書き込めないときも、保存済みの編み図を開く

- 影響: 起動のたびに「最後に開いた編み図」の記録を書き直し、空き容量不足などでこの書き込みが失敗すると、保存済みの編み図を読めていてもエラー画面で止まっていた。編み図を開けず、`.knit`のバックアップも書き出せなかった。記録が変わらないときは書き直さず、書けなかったときも読めた編み図を開く。Web版だけにある旧データ移行の完了印も、書けないときは次の起動で付け直す。編み図を読めない場合と、編み図が1つも無くて最初の編み図を作れない場合は、これまでどおりエラー画面を出す。書けなかったことはこの時点では知らせず、編集後の保存に失敗したときに今までの案内を出す。
- 主なファイル: `packages/editor-core/storage/database.ts`、`src/storage/database.ts`
- テスト: `packages/editor-core/storage/database.test.ts`と`src/storage/database.test.ts`に、設定を書けないときも編み図を開くことを足した。`tests/e2e/stored-chart-preservation.spec.ts`に、書き込みがすべて失敗する状態で起動しても、編み図が開き、保存済みの編み図とブロックが変わらないことを足した。どれも修正前のコードで失敗する。
- 検証:
  - `npm run typecheck`、`npm run lint`、`npm test`（113ファイル・1372件）、`npm run build`、`npm run check:dist`、`npm run test:e2e`（553件成功・8件スキップ）、iOS Webの`tsc -p tsconfig.app.json --noEmit`と`vitest run --config vite.config.ts`（22ファイル・166件）が成功した。
  - 書き込みの失敗はテストで起こした。空き容量が足りない実機では確かめていない。
- デプロイ影響: 共通コードの変更なので、`main`へのマージでPagesへ配信される。公開後の確認は、保存済みの編み図が開くこと。アプリには次の版で入る。
