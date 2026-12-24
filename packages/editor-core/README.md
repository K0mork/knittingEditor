# Editor core

Web版（ルートの`src/`）とiOS版（`ios/Web/src/`）が共有する実装を置く。両方のビルドは
ここを直接importし、実装を複製しない。

## 収録範囲

| 範囲 | 内容 |
|---|---|
| `model/` | packed盤面、色、記号の配置、編み図一覧の縮小画像（`thumbnail.ts`）。 |
| `stitches/` | 記号カタログと、記号の定義・SVG・PDF描画命令。`catalog.ts`と`glyphs.ts`は一体で扱う。 |
| `drawing/` | 盤面・PNG・PDFで共有するCanvas描画（記号、罫線、点線、番号の間引き）。Reactを使わない。 |
| `storage/` | IndexedDBと`.knit`バックアップの入出力・検証。 |
| `export/` | PNGの寸法と描画、PDFの文書生成・Worker・用紙分割計算、ファイルのダウンロード。Canvas APIを使う。 |
| `canvas/` | 盤面のCanvasコンポーネント。Reactを使う。 |
| `state/` | 編集セッション。読み込み・自動保存・即時保存・編み図切り替えを1本にまとめる。 |
| `ui/` | 編集画面（`useEditorController.ts`が状態と操作、`EditorView.tsx`が画面）、記号ピッカー、盤面設定、出力設定と、それらが使う共通フック。 |
| `util/` | エラー文言への変換、base64変換、Workerの起動などの小さな共通処理。 |
| `analytics.ts` | 分析イベントの受け口の型と、盤面寸法・件数のバケット。送信の実装は置かない。 |
| `analyticsFailure.ts` | 例外を分析用の固定分類（`FAILURE_REASONS`）へ変換する。 |
| `chartProgress.ts` | 制作量・編集日・編集後の出力の区分と端末内の重複排除。Web版で解析が有効なときだけ動かす。 |
| `styles/` | 共通CSS。環境で変える寸法はカスタムプロパティで受け取る。 |
| `platform.ts` | WebとiOSで実装が分かれるhost機能の型。 |

層の分け方とimportできる向きは「依存の向き」に従う。`export/`と`canvas/`はブラウザAPIを使うが、
Web固有・iOS固有の分岐は持たない。分岐が要るものは`platform.ts`へ足すのではなく、
まず各ビルド側に置けないかを検討する。`platform.ts`には、両方で実際に呼ばれる操作だけを置く。

`ui/`の部品は環境固有の処理をpropsで受け取る。`window.prompt`とアプリ内ダイアログの違いは
`askText`・`askConfirm`、ファイルの受け渡しは`platform`、分析は`analytics`、見出し・
案内文の違いは`EditorView`の`renderTitle`・`backupNote`・`documentsNote`・`notice`で渡し、部品の中で分岐させない。
PDFのページ数は`export/pdfLayout.ts`をPDF Workerと共有し、用紙寸法をUI側へ書き写さない。

ここへ置かないもの: SEO、分析、旧Safari移行、`WKWebView`ブリッジ、Files・共有シート、
そして`App.tsx`と`styles.css`（両ビルドで内容が異なる。`App.tsx`は共通の編集画面へ差分を渡すだけにする）。差分の一覧は
[`docs/WEB_SYNC.md`](../../docs/WEB_SYNC.md)にある。

## 依存の向き

```
util → stitches → model → drawing → { export, canvas, storage } → state → ルート（analytics.ts・analyticsFailure.ts・chartProgress.ts・platform.ts）→ ui
```

層は左にある層と自分自身だけをimportできる。`export`・`canvas`・`storage`は互いをimportせず、
`storage`は`drawing`もimportしない。`util`・`stitches`・`model`・`drawing`・`export`・`storage`では
`react`と`react-dom`を使わない。この向きは`npm run lint`（`.oxlintrc.json`の`no-restricted-imports`）が、
`model`と`stitches`がDOM APIに依存しないことは`npm run typecheck`（`tsconfig.model.json`）が検査する。
同じパッケージをパッケージ名でimportすることと、本番コードから`*.test-helper`をimportすることも禁止する。
テスト（`*.test.ts(x)`・`*.test-helper.ts`・`*TestHarness.tsx`）は層の規則から除く。
層のディレクトリを足すときは、`.oxlintrc.json`の各層の規則にも足す。

## 変更するときに見る場所

| 変えたいこと | 見る場所 |
|---|---|
| 記号を足す | `stitches/catalog.ts`・`stitches/glyphs.ts`（描画は`drawing/drawGlyph.ts`・`drawing/drawCell.ts`） |
| 盤面の編集規則 | `model/Board.ts`・`model/BoardHistory.ts` |
| 保存形式・移行 | `storage/database.ts`・`storage/chartDocument.ts`（旧`localStorage`からの移行はWeb版の`src/storage/database.ts`） |
| `.knit` | `storage/backupCodec.ts`・`storage/backupTask.ts`・`storage/backup.worker.ts` |
| PNG | `export/pngLayout.ts`・`export/pngRenderer.ts`・`export/annotations.ts`・`export/credit.ts` |
| PDF | `export/pdfDocument.ts`・`export/pdfRenderer.ts`・`export/pdf.worker.ts`・`export/pdfLayout.ts` |
| 盤面の操作（ポインタ・表示位置） | `canvas/useBoardPointers.ts`・`canvas/useBoardViewport.ts`・`canvas/BoardCanvas.tsx` |
| 編集画面の部品・操作 | `ui/useEditorController.ts`・`ui/EditorView.tsx` |
| 計測 | `analytics.ts`・`analyticsFailure.ts`・`chartProgress.ts`（送信はWeb版の`src/analytics.ts`） |
| 環境で違う処理 | `platform.ts`（実装はWeb版の`src/platform.ts`とiOS版の`ios/Web/src/platform.ts`） |

## 永続記号IDスナップショット

`.knit`とIndexedDBに保存される永続値。カタログの配列順ではなくこのIDが正で、
変更・再利用・配列位置からの再採番をしない。`STITCH_CATALOG_VERSION`は現在5。

| ID | key | ID | key |
|---:|---|---:|---|
| 1 | `knit` | 14 | `purl_left_cross_twist_stitch` |
| 2 | `purl` | 15 | `middle_up_three_one` |
| 3 | `yo` | 16 | `right_up_three_one` |
| 4 | `right_up_two_one` | 17 | `left_up_three_one` |
| 5 | `left_up_two_one` | 18 | `right_up_two_cross` |
| 6 | `purl_left_up_two_one` | 19 | `left_up_two_cross` |
| 7 | `right_cross` | 20 | `right_up_three_cross` |
| 8 | `left_cross` | 21 | `left_up_three_cross` |
| 9 | `purl_right_cross` | 22 | `slip_stitch` |
| 10 | `purl_left_cross` | 23 | `twist_stitch` |
| 11 | `purl_right_up_two_cross` | 24 | `purl_twist_stitch` |
| 12 | `purl_left_up_two_cross` | 25 | `erase` |
| 13 | `purl_right_cross_twist_stitch` | 26 | `purl_right_up_two_one` |
| 27 | `right_increase` | 28 | `left_increase` |
| 29 | `float_stitch` | 30 | `right_up_two_one_cross` |
| 31 | `left_up_two_one_cross` | | |

IndexedDBのDB名`knitting-editor-v2`、`.knit`の`format`・`version`・`stitchCatalogVersion`も
同じ扱いとし、既存fixtureとの互換性を確認せずに変更しない。

## テスト

共通コードのテストはこのパッケージ内に置き、ルートの`npm test`で実行する
（`vite.config.ts`の`test.include`が`packages/**/*.test.{ts,tsx}`を拾う）。
Web固有・iOS固有の検証だけを各ビルドの`src/`へ置く。

テストの準備は次を使い、各ファイルに同じ処理を書かない。`src/`と`ios/Web/src/`のテストからも使う。

- `vitest.setup.ts`：すべてのテストの前に、Reactの`act`の設定と`ResizeObserver`の代わりを用意する。
- `util/reactRoot.test-helper.ts`：画面の立ち上げと片付け（`createTestRoot`）、条件が満たされるまでの待ち（`waitUntil`）。
- `util/canvas.test-helper.ts`：Canvasの描画と大きさ、`requestAnimationFrame`の代わり。
- `storage/database.test-helper.ts`：IndexedDBの全ストアの消去（`clearStorage`）。
