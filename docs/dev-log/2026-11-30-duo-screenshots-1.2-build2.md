# 2026-11-30 — iPhone Duoの外側のスクリーンショットを、記号名が1行の画面で撮り直す

- 影響: 1.2に#519（記号のボタンの「表目」を1文字ずつ2行に割らない）を入れるため、iPhone Duoの外側の5枚を`89bea39`の画面で撮り直した。#503で撮った外側の5枚は「表目」が2行に折り返して写っていた。#519が変えるのは、ツールバーの中身に使える幅が417px以下の画面と、貼付が出ているときだけなので、iPhone 6.9インチ（440pt）・iPad 13インチ・iPhone Duoの内側（669pt）の画像は撮り直していない。説明文と枠の決まりは変えていない。アプリとWebの動作は変えていない。
- 主なファイル:
  - `ios/design/app-store-screenshots/screens/iphone-duo-outer-0*.png`: 撮り直した外側の5枚。
  - `ios/docs/screenshots/app-store-iphone-duo-outer-0*.png`: 作り直した枠付きの5枚。
  - `ios/docs/SCREENSHOTS.md`: 外側の取得条件を今回の撮影に合わせ、名前を直すときに物理キーボードのキーを使わない注意を足した。
- テスト: なし（画像と文書だけ）。
- 検証（Node v26.8.1、Xcode 27.2（27B52））:
  - 撮影: `main`の`89bea39`をRelease設定でSimulator向けにビルドし、使い回しの「KE verify iPhone Duo」（iOS 27.2）の外側の画面で撮った。撮影のあとでアプリと読み込んだ`.knit`を消し、ステータスバーの固定を外した。
  - `node scripts/generate-app-store-screenshots.mjs`で作り直し、変わったのが外側の5枚だけであることを`git status`で確かめた。5枚を並べて、「表目」が1行で写り、説明文と枠が切れていないことを目で確かめた。
  - `sh ios/scripts/check-app-store-docs.sh`: 成功。
  - `sh ios/scripts/check-release-assets.sh <上のReleaseの.app>`: 成功。
  - `node scripts/check-pr-smoke-ui-tests.mjs`、`git diff --check`: 成功。
  - `npm test -- scripts`: 24ファイル・333件成功。
- デプロイ影響: なし。文書と画像だけで、Pagesの配信物もアプリも変わらない。
