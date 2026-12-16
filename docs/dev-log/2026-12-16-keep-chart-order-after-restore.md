# 2026-12-16 — 全データの書き出しで、開いているだけの編み図の更新日時を保つ

- 影響: 未編集の編み図を開いたまま全データを書き出すと、その編み図だけ更新日時が書き出した時刻になり、復元先の一覧で先頭へ移っていた（#537）。書き出す記録は、未保存の変更があるときだけ更新日時を書き出した時刻にし、無いときは保存済みの更新日時のままにする。未保存の盤面は従来どおり書き出す。書き出しを記録する日時は、編み図の更新日時を使わず書き出した時刻にする。編み図の古い更新日時で記録すると、最後のバックアップが過去の日時と表示され、全データの書き出しでほかの編み図にも勧めが出直すため。
- 主なファイル: `packages/editor-core/state/useEditorSession.ts`、`packages/editor-core/ui/useEditorController.ts`
- テスト: `state/useEditorSessionTransitions.test.tsx`に、書き出す記録の更新日時が未編集・未保存・保存後で正しいことを追加。新規の`ui/backupRestoreOrder.test.tsx`で、10日前と9日前の編み図の古い方を開き、未編集・未保存の両方で全データの書き出しから復元までを通し、書き出しの記録日時、両方の編み図で勧めが出ないこと、復元後の更新日時と順序を確かめる。`tests/e2e/backup-pipeline.spec.ts`に、ダウンロードした全データを空の端末へ復元し、ファイル内と復元後の更新日時、一覧の順序、出力パネルの最後のバックアップ日時を確かめるE2Eを2件追加。修正前のコードでは、追加した単体テストとE2Eの未編集のケースが失敗することを確かめた。
- 検証:
  - `npm ci` 成功（0 vulnerabilities）。
  - `npm run typecheck` 成功。
  - `npm test` 成功（98ファイル、1259テスト）。
  - iOS Web: `ios/Web`で`../../node_modules/.bin/tsc -p tsconfig.app.json --noEmit`、`../../node_modules/.bin/vitest run --config vite.config.ts` 成功（21ファイル、165テスト）。
  - `npm run build` 成功、`npm run check:dist` 成功（`dist verified: 3285.4 KiB`）。
  - `npm run test:e2e` 成功（532 passed、8 skipped）。端末内にだけある編み図を守る`tests/e2e/stored-chart-preservation.spec.ts`も全プロジェクトで成功。
  - iOS Simulatorでは手元で確かめていない。共有コードの変更なので、マージ後のFull iOS validationで確かめる。
- デプロイ影響: マージ後にPagesへ配信される。iOSアプリは共有コードの変更を次回のリリースで取り込む。配信後、古い編み図を開いたまま全データを書き出して復元し、一覧の順序が元のままになることを確かめる。
