# 2026-12-24 — テストの準備の重複を共通の補助へまとめる

- 影響: アプリの動きと、テストが確かめる内容は変わらない。
  - 単体テスト: 各ファイルにあったReactの`act`の設定と`ResizeObserver`の代わりを、Web版とiOS版の両方が最初に読む`vitest.setup.ts`へ移した。画面の立ち上げと片付け、条件の待ち、IndexedDBの消去、Canvasの代わりも補助にまとめた。
  - E2E: 各ファイルに直接書いていたIndexedDBの読み書きを`storage-helpers.ts`にまとめた。アプリの保存処理は使わない。
  - `stored-chart-preservation`・`overlapping-stitch-repair`は、初期データの投入だけを共通にし、検査の読み出しは各ファイルに残した。`legacy-migration`は変えていない。投入は厳しいほうの処理にそろえたので、アプリより先にDBを作れたことを`overlapping-stitch-repair`でも確かめる。
  - `feat/pro`が準備の部分を変えている`BoardCanvas.input.test.tsx`は変えていない。
- 主なファイル: `vite.shared.ts`、`packages/editor-core/vitest.setup.ts`、`packages/editor-core/util/reactRoot.test-helper.ts`、`packages/editor-core/util/canvas.test-helper.ts`、`packages/editor-core/storage/database.test-helper.ts`、`tests/e2e/storage-helpers.ts`
- テスト: 追加・削除なし。変更の前後で、実行したテストの名前・件数・結果が同じ（`npm test`は1295件、iOS Webは166件）。`playwright test --list`も552件で同じ。
- 検証:
  - `npm run typecheck`、`npm run lint`、`npm test`、`npm run build`、`npm run check:dist`、`npm run test:e2e`（3プロジェクト）、iOS Webの型検査と単体テストが成功した。
  - 保存処理を一時的に壊すと、置き換えたE2Eが失敗することを確かめて戻した。編み図のマスと線の保存、復元、設定とバックアップ日時の記録、起動時の原本の書き換え、表せない更新日時の表示を壊した。
  - `origin/feat/pro`と衝突しない。仮に合わせた状態で、型検査とlintが成功した。単体テストは、処理時間の上限を確かめる2件（`pdf.worker.test.ts`・`thumbnail.test.ts`）だけがマシンの負荷が高いときに失敗し、単独の再実行で成功した。
  - iOSのSimulatorのテストは手元で実行していない（PRとマージ後のCIで確かめる）。
- デプロイ影響: マージするとPagesは再配信されるが、アプリのコードは変えていない。
