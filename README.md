# knittingEditor

スマホを中心に設計した、ブラウザとiPhone・iPadで動作する棒針編み図エディタです。Canvasによる仮想描画で最大1000×1000セルを扱い、データは端末のIndexedDBへ自動保存します。

Web版とiOS版はこのリポジトリで管理します。盤面、記号、`.knit`形式、PNG/PDF生成の共通実装は `packages/editor-core` にあり、Web版はルート、iOS版は `ios/` に配置しています。iOSのXcodeビルドはルートworkspaceから `ios/Web` を生成し、生成物をアプリへ同梱します。

旧`knittingEditor_app`リポジトリは統合前の履歴参照用です。現在の開発、Issue、CI、Web公開はすべてこのリポジトリで行います。

## 主な機能

- 31種類の編み目記号と色指定
- 1本指・マウスドラッグによる連続入力
- 2本指パン・ピンチズーム、PCのホイール操作
- 行・列の追加、挿入、削除、盤面サイズ変更
- 複数の名前付き編み図を端末内で管理
- 矩形パターンをブロックとして保存・貼付
- PNG、1ページPDF、A4分割PDFへの出力
- `.knit`バックアップの書出し・復元
- 旧版`localStorage`データの自動移行

## 開発

Node.js 26を使用します。版はルートの`.node-version`に書いてあり、CIも同じ版を使います。

```sh
npm ci
npm run dev
```

品質確認は次のコマンドで実行します。

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run check:dist
npx playwright install chromium webkit
npm run test:e2e
```

iOS側のWeb bundleを確認する場合は、ルートで依存関係を導入した後に実行します。

```sh
cd ios
./scripts/build-web.sh
cd Web
../../node_modules/.bin/tsc -p tsconfig.app.json --noEmit
../../node_modules/.bin/vitest run --config vite.config.ts
```

## 配布

`main`への変更は、利用者がレビューしたPRのマージだけで行います（直接pushとforce pushはルールセットで禁止し、マージには`ci-gate`の成功が必要です）。マージ後、`.github/workflows/ci.yml`が変更範囲に応じた検証を実行します。Webまたは共通コードに影響する変更では、その成功後に、生成した`dist/`だけをGitHub Pagesへ公開します。iOSアプリのSimulatorでの全テストは`.github/workflows/ios-full.yml`が別に実行し、公開はこれを待ちません。公開後は`smoke`ジョブが、本番のHTMLが配信した成果物と一致することと、主要な資産・`CNAME`・HTTPSへの転送を確認します（手元では`npm run check:live`）。iOS専用変更ではPagesを再公開しません。公開先は[knittingeditor.com](https://knittingeditor.com/)です。

編み図はブラウザ内に保存されるため、重要なデータは「出力」メニューから定期的に`.knit`バックアップを取得してください。

未完了の作業はWeb版・iOS版とも[GitHub Issues](https://github.com/K0mork/knittingEditor/issues)で管理します。iOS版のリリースごとの作業は、版の名前の[マイルストーン](https://github.com/K0mork/knittingEditor/milestones)にまとめています。

## ドキュメント

- [AGENTS.md](AGENTS.md): 開発・公開・記録の規則（エージェント向けを兼ねる）
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): Web・iOS共通基盤の構成、CIと公開の流れ
- [docs/WEB_SYNC.md](docs/WEB_SYNC.md): Web版とiOS版で共通にするコードと、分けるファイル
- [docs/ANALYTICS.md](docs/ANALYTICS.md): Web版で送る製品イベントと計測の範囲
- [docs/GA4_ANALYSIS.md](docs/GA4_ANALYSIS.md): GA4での集計・分析手順とカスタム定義
- [packages/editor-core/README.md](packages/editor-core/README.md): 共通コードの範囲と永続記号ID
- [docs/dev-log/](docs/dev-log/README.md): PRごとの変更と検証の記録（2026-10-06までは[DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md)）
- [ios/README.md](ios/README.md): iOS・iPadOSアプリの文書の入口

## ライセンス

ソースコードは公開していますが、オープンソースではありません（All rights reserved）。閲覧と、Issue・Pull Requestのための複製・変更は自由です。提出されたPull Requestの内容は、有料のアプリを含む公式版で利用します（著作権は提出した人に残ります）。許可なく再配布したり、アプリやWebサイトとして公開したりすることはできません。公式版で作成した編み図と出力ファイルの権利は利用者にあります。詳細は[`LICENSE`](LICENSE)を参照してください。
