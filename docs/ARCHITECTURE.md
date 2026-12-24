# Web・iOS共通基盤

このリポジトリは、GitHub Pagesで公開するWeb版と、`ios/`のSwiftUI・WKWebViewアプリを同じGit履歴で管理する。公開URL、Web版のルート配置、`public/CNAME`、`base: '/'`は変更しない。

## 共通コード

`packages/editor-core`は、Web版とiOS版が共有する盤面モデル、記号カタログとベクター記号、盤面・PNG・PDFで共有する描画（`drawing/`）、IndexedDBと`.knit`入出力、PNG/PDF出力、盤面Canvasコンポーネント、そして編集画面そのもの（状態と操作の`ui/useEditorController.ts`、画面の`ui/EditorView.tsx`）を提供する。Web版の`src/`とアプリ版の`ios/Web/src/`は共通コードを直接importし、環境固有の差分だけを持つ。再エクスポートだけのファイルは置かない。共通コードのテストもこのパッケージに置き、ルートの`npm test`が実行する。

層の分け方とimportできる向きは[`packages/editor-core/README.md`](../packages/editor-core/README.md)の「依存の向き」を正とする。`export/`と`canvas/`はブラウザAPIを使うが、Web固有・iOS固有の分岐を持たない。共通化しないファイルとその理由は[`WEB_SYNC.md`](WEB_SYNC.md)の表を正とする。

`packages/*`またはルートの依存・共通ビルド設定に変更がある場合は、マージ前にWeb検証とiOS Webの型検査・Vitestを行い、Simulatorを使うiOS検証はマージ後のFull iOS validationで行う（iOSアプリは手動リリースなので、マージ前のSimulatorは省く）。Web固有コードはWeb検証、iOS固有コードはiOS検証を行う。IndexedDBのDB名、アプリの固定origin、`.knit`の形式・バージョン・カタログバージョン、永続記号IDは互換試験なしに変更しない。

## 実行環境の境界

- Web固有: SEO、CNAME、サイトマップ、分析、旧Safari `localStorage` 移行、ブラウザのダウンロード。
- iOS固有: `WKWebView`ブリッジ、Files・共有シート、Document Picker、scene phase、オフラインbundle検査。
- 生成物: Webの`dist/`とiOSの`ios/AppResources/Web/`。いずれもソースから生成し、Gitへ追加しない。

共通コードから環境固有の機能を呼ぶ必要がある場合は、`packages/editor-core/platform.ts`の`EditorPlatform`へ足して各ビルドのアダプタで実装する。現在の項目は生成ファイルの受け渡し（`saveFile`）だけで、Web版はダウンロード、iOS版は`WKWebView`ブリッジ経由でFiles・共有シートへ渡す。呼び出し元のない項目を先に置かない。

入力ダイアログ（`askText`・`askConfirm`）と分析（`EditorAnalytics`）も`useEditorController`の引数として各ビルドが渡す。制作量の判定は共通の`packages/editor-core/chartProgress.ts`に置くが、Web版で解析が有効なときだけ動かし、iOS版では計測状態の作成・保存も行わない。分析の送信実装はWeb版の`src/analytics.ts`だけが持ち、iOS版は何も渡さないので共通の`NO_ANALYTICS`のまま一切送らない。ネイティブのバックアップ読込み、保留保存のflush、使い方ページ遷移前の保存はiOS版の`App.tsx`が扱い、実行時の外部依存・通信APIをアプリbundleへ含めない。利用者が選んだときだけ外部を開くリンクの例外は[`ios/SPECIFICATION.md`](../ios/SPECIFICATION.md)の「3. オフライン・ネットワーク仕様」を正とし、`ios/scripts/check-app-bundle.sh`が同梱資産を検査する。編集・保存・ヘルプの閲覧はオフラインで完結する。

## 公開ページを追加するとき

`public/<name>/index.html`に置いたHTMLは、`vite build`がそのまま`dist/<name>/index.html`へ含める。CSPのmetaは`scripts/content-security-policy.mjs`が`dist/`のすべてのHTMLへ付けるため、ページごとの登録は要らない。開発中の`public-directory-index`も、`public/`にあるディレクトリの`index.html`を一般的に扱う。

一方で、次の一覧は手で足す。足し忘れてもビルドは通るので、新しいページを作ったときにまとめて確認する。

- `public/sitemap.xml`と`public/llms.txt`: 公開URL。`llms.txt`に載せた内部リンクは`tests/e2e/seo.spec.ts`が200を返すことを確かめる。
- `scripts/check-dist.mjs`: `required`の配信物と、OG画像・アイコンを確認するページの一覧。
- `scripts/check-live-site.mjs`: 本番で確認する`LIVE_SITE_FILES`。`smoke`は`/`・`/guide/`・`/third-party-notices/`が配信物と一致するまで待ち、そのうえで一覧のすべてを確認する。
- 計測するページ: `public/analytics.js`を外部スクリプトとして読み込み、`data-analytics`を付けたリンクを置く。`scripts/static-page-analytics.test.mjs`の`STATIC_PAGES`・`PAGE_NAMES`と、`public/privacy/index.html`の計測対象の文・`link_clicked`の文に足す。
- ブラウザで確認するページ: `tests/e2e/csp.spec.ts`の`PAGES`と、`tests/e2e/contrast.spec.ts`のページ一覧、`tests/e2e/seo.spec.ts`のサイトマップの確認。
- 既存ページからの内部リンク。

追加したら、直接アクセスと再読み込みを確かめ、[`AGENTS.md`](../AGENTS.md)の必須検証と「Deployment Procedure」の公開後の確認に従う。CSPの付与・検査がすべてのHTMLを対象にすることは、固定リストへの登録漏れを自動で見つけることとは別である。

## ビルドと公開

この節は実際のCIジョブ構成の正本で、各ジョブが何を実行し、`ci-gate`がどのジョブを必須にするかを書く。マージと公開の手順、完了確認の条件はルートの[`AGENTS.md`](../AGENTS.md)の「Deployment Procedure」を正とする。

ルートの`package.json`と`package-lock.json`をworkspaceの唯一のNode依存定義とする。iOSの`ios/scripts/build-web.sh`はルート依存を使って`ios/Web`をビルドし、`ios/AppResources/Web/`へコピーする。

`.github/workflows/ci.yml`は変更範囲を判定し、必要なジョブだけを実行する。

- `changes`: 変更範囲を判定する。判定できないときは、Webの配信・E2E・iOS Web・Simulatorのすべてを必要とみなす。E2Eの要否は`e2e`、Simulatorの要否は`ios_native`で分ける。
- `unit`: 変更範囲によらず常に`npm run typecheck`、`npm run lint`、`npm test`とワークフローの構文検査を実行する。`npm test`は`packages/**`、`src/**`、`scripts/**`のテストを対象とし、文書やiOSのファイルを読むテストも含む。
- `web`: `npm run build`、`npm run check:dist`、`npm run test:e2e`を実行し、配信する成果物を作る。Playwrightは`chromium-mobile`・`webkit-mobile`・`chromium-desktop`で実行する。Web・共通コード・ワークフローの変更と、E2Eが読むiOSのファイル（`ios/Web/`、`ios/test-fixtures/`）の変更で走る。
- `ios_web`: `ios/Web`の型検査とVitestを実行する。共通コード、iOS、ワークフローの変更で走る。
- `ios`: PRで`ios/`（文書と画像の`ios/docs/`・`ios/design/`を除く）または`.github/workflows/`の変更があるときと、手動実行のときだけ、iPhone 17で、`ios/project.yml`から得たすべての`bundle.unit-test`ターゲット、`ios/UITests/pr-smoke-ui-tests.txt`のUIスモークテスト、Debugオフラインbundle検査を実行する。コミットした`ios/knittingEditor.xcodeproj`が`ios/project.yml`と揃っていることも確かめる。共通コードだけの変更は、マージ後のFull iOS validationで確かめる。`main`へのpushでは走らせず、配信を待たせない。
- `app_store_docs`: 変更範囲によらず常に実行し、App Store提出文書とPR UIスモーク一覧を検査する。
- `ci-gate`: `changes`、`unit`、`app_store_docs`、変更範囲に応じた`web`・`ios_web`・`ios`の結果を検査する。`ios_web`と`ios`は、それぞれ走る条件に当たるときに必須とする。必要なジョブのskip・失敗・キャンセルも失敗として扱う。
- `main`へのpushでWebまたは共通コードの変更を含むときは、`ci-gate`成功後にPages artifactをデプロイし、`deploy`の後に`smoke`で本番を確認する。iOS専用更新では再公開しない。やり直したrunの`deploy`は、より新しい版が配信されていれば失敗する。本番を配信し直すときは、`main`で`ci.yml`を手動実行する。

`.github/workflows/ios-full.yml`は、関連する`main`へのマージ後、毎晩（18:23 UTC）、手動実行時に、Pagesのゲートとは別に実行する。夜間は、同じコミットの成功した実行があれば走らせない。

- `ios_full`: iPhone 17・iPad (A16)の全単体／UIテストとDebug bundle検査、iPhone SE (3rd generation)での`ios/UITests/device-ui-tests.txt`の一覧のUIテスト。iPadのUI除外一覧は使わない。
- `app_update`: iPhone 17で、最新のリリースのタグから作ったアプリが保存した編み図を、今のコミットのアプリへ更新したあとに読めることを確認する。端末の形に依存しないため、iPadでは繰り返さない。
- `release_archive`: 提出用のアーカイブを作る手元のXcodeと同じ版でunsigned Release Archiveを作り、同梱資産を検査する。Simulatorを使うジョブのXcodeは、CIのイメージにあるiOS Simulatorの版に合わせる。

`.github/workflows/ios-full-failure.yml`は、Full iOS validationが`main`（push・夜間・手動実行）で失敗して終わったときに動く。時間の上限（`timeout-minutes`）で止まったジョブも失敗として扱い、人や新しいpushが取り消した実行では何もしない。判断は`scripts/ios-full-failure.mjs`が行う。

- 1回目の失敗では、失敗したジョブを1回だけ再実行する。`main`で後から始まった実行があるときは、その実行が新しいコミットを検証するので、再実行しない。
- 再実行でも失敗したとき、または失敗したテストが過去14日以内の`main`の別の実行でもジョブを失敗させていたとき（ジョブのログから判定する）に、`bug`・`priority:P1`・`platform:ios`付きIssueを作成する。同名の未完了Issueがある場合は、そこへコメントする。
- どの失敗を調べるかの方針は、[`AGENTS.md`](../AGENTS.md)の「Intermittent iOS test failures」を正とする。

iOS・共通コードの完了確認の条件（マージ後のコミットでの全検証、リスクの高い変更のマージ前実行を含む）は、[`AGENTS.md`](../AGENTS.md)の「Deployment Procedure」を正とする。

本番公開後は、`CI and deploy Pages`の必要なゲートジョブと`deploy`・`smoke`、`https://knittingeditor.com/`のHTTPS応答、主要編集、PNG/PDF、`.knit`入出力を確認し、マージしたPRへのコメントで報告する。
