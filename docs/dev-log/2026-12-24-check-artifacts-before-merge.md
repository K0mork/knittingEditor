# 2026-12-24 — 配信した後・マージした後にしか分からなかった誤りを、先に見つける

- 影響（アプリの動作と配信物は変わらない）:
  - `npm run check:dist`が、`CNAME`があり、中身が`knittingeditor.com`だけであることを確かめる。これまでは、間違った`CNAME`を配信した後の`smoke`で初めて失敗した。
  - `smoke`が`/analytics.js`も確かめる。静的ページの計測に使うファイルで、`/assets/`の外にあるため対象から漏れていた。
  - App Store用の画像の大きさと透過の検査を、macOSの`sips`からNodeの`ios/scripts/check-screenshots.mjs`へ移し、`npm test`でも確かめる。これまではマージ後の`release_archive`だけが見ていた。対象の31ファイルと条件は変えていない。
  - リポジトリのシェルスクリプト（提出用のものなど、CIで動かないものを含む）の構文を`npm test`で確かめる。
- 主なファイル: `scripts/check-dist.mjs`、`scripts/check-live-site.mjs`、`ios/scripts/check-screenshots.mjs`（新規）、`ios/scripts/check-release-assets.sh`
- テスト: `scripts/check-screenshots.test.mjs`と`scripts/shell-syntax.test.mjs`を足し、`check-dist`・`check-live-site`のテストに`CNAME`と`/analytics.js`を足した。それぞれの検査を外すとテストが失敗することを確かめた。
- 検証:
  - `npm run typecheck`、`npm run lint`、`npm test`（112ファイル・1328件）、`npm run build`、`npm run check:dist`が成功した。
  - `node scripts/check-live-site.mjs --attempts 1`が、今の本番に対して成功した（読み取りだけ）。
  - 31ファイルの大きさと透過が、`sips`で読んだ値と一致した。
  - `check-release-assets.sh`全体はRelease Archiveが要るので、手元では構文と、呼び出す`check-screenshots.mjs`だけを確かめた。全体は`Full iOS validation`の`release_archive`で確かめる。
  - 画面を変えないので、E2Eは手元では実行していない。
- デプロイ影響: `scripts/`の変更なので、マージ後の`main`のrunでPagesへの配信も走る。配信する中身は変わらない。そのrunの`smoke`が`/analytics.js`を含めて成功することを確かめる。
