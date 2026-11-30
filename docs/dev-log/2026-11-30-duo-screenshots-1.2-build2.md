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
  - 1.2 (2): 利用者の判断で、#519を1.2に入れ、ビルド2を`89bea39`から作った。ビルド1（`8bc5ad9`）のあとの#515（iOS版の文字サイズをAX1で止める）なども入る。`89bea39`で`CI and deploy Pages`（`ci-gate`・`deploy`・`smoke`を含む）と`Full iOS validation`（全6ジョブが1回目で成功）が成功した。Xcode 27.2（27B52）のReleaseで汎用のiOS実機向けにアーカイブを作り（`CURRENT_PROJECT_VERSION=2`）、`ios/scripts/check-release-assets.sh`が成功した。アーカイブのアプリは`CFBundleShortVersionString=1.2`、`CFBundleVersion=2`、`DTSDKName=iphoneos27.2`、`DTXcodeBuild=27B52`。`xcodebuild -exportArchive`（`method`が`app-store-connect`、`destination`が`upload`、Automatic署名、`manageAppVersionAndBuildNumber`をオン）で1.2 (2)としてアップロードし、TestFlightで提出準備完了になったのを確かめてから、タグ`ios-v1.2-build2`を`89bea39`に付けた。
  - App Store Connectの1.2の版: 「iPhone Duo」の欄の5枚を撮り直した外側の5枚に入れ替え、読み込み直して5枚が順に登録されていることを確かめた。デバイスプレビューのiPhone Duoの製品ページで、1・2・4・5枚目に新しい画像が出て、「表目」が1行で、説明文と枠が切れていないことを確かめた。ビルドを1.2 (2)に替えて保存し、読み込み直して確かめた。審査には出していない。
  - 実機の提出前の確認（`ios/docs/DEVICE_TESTING.md`の提出前）は、まだ`89bea39`で行っていない。提出の前に行う。
- デプロイ影響: Pagesの配信物は変わらない。App Store Connectの1.2の版は、ビルドが1.2 (2)、iPhone Duoの画像が今回の5枚になった。
