# Web資産と共通コード

Web版とiOS版は同じリポジトリで管理する。以前の固定コミット参照と`rsync --delete`によるコピー同期は廃止し、共通コードはルートの`packages/editor-core`から両方のビルドへ解決する。

## iOS用Web bundle

`ios/scripts/build-web.sh`は、ルートの`package-lock.json`で依存関係を導入し、`ios/Web`をルートworkspaceのVite・TypeScriptでビルドする。生成物は`ios/AppResources/Web/`に置くが、生成物自体はGit管理しない。Xcodeのpre-build scriptも同じスクリプトを呼び出す。

ビルドをスキップするかどうかの入力ハッシュは、`ios/Web`、`packages`、ルートの`package.json`・`package-lock.json`・`tsconfig.base.json`・`vite.shared.ts`・`scripts/third-party-notices.mjs`、このスクリプト自身と`CONFIGURATION`を対象にする。リポジトリ全体を走査すると`.git`やテスト成果物の更新でスタンプが毎回変わり、さらに走査中に消えたファイルで`shasum`が失敗してビルドフェーズごと落ちる。テスト（`*.test.ts`・`*.test.tsx`）とMarkdownはbundleに入らないので、ハッシュ対象から外す。共通のビルド設定を新しいファイルへ切り出すときは、このハッシュ対象と、CIの変更判定（`.github/workflows/ci.yml`の`changes`ジョブと`ios-full.yml`の`paths`）のすべてへ必ず追加する。

## 共通コードと複製の境界

`packages/editor-core`が正本で、Web版とiOS版は共通コードを直接importする。再エクスポートだけのファイルは置かない。対象は盤面モデル、記号カタログ・ベクター記号、IndexedDBと`.knit`入出力、PNG/PDF出力とそのレイアウト計算、盤面Canvasコンポーネント、編集セッション（`state/useEditorSession.ts`）、編集画面（`ui/useEditorController.ts`・`ui/EditorView.tsx`）、共通UI部品（`ui/`）、共通CSS（`styles/base.css`）。永続記号IDの一覧は`packages/editor-core/README.md`にある。

共通化した主なものは次のとおり。画面の挙動の仕様は[`ios/SPECIFICATION.md`](../ios/SPECIFICATION.md)にあり、表の「挙動は2.1」などはその節番号を指す。この表には、実装の置き場所と、WebとiOSで扱いが分かれるところだけを書く。

| 共通ファイル | 内容 |
|---|---|
| `state/useEditorSession.ts` | 編み図の読み込み、自動保存、即時保存、編み図切り替え、`beforeunload`確認。保存経路はここ1本にまとめ、自動保存も即時保存も同じ世代番号の確認を通す。保存後は結果の1件だけを一覧へ反映し、全件を読み直さない。書き切れていないときは盤面を差し替えず、`switchDocument`が中止理由（`switched`／`pending`／`failed`）を返す。`failed`は`onSaveError`が通知するので、呼び出し側は`pending`のときだけ自前で通知する。 |
| `chartProgress.ts` | 制作量・編集日・編集後の出力の区分と端末内の重複排除。Web版で解析が有効なときだけ動かし、iOS版は計測状態の作成・保存も行わない。送信実装はWeb固有の`src/analytics.ts`に置く。 |
| `ui/useEditorController.ts` | 編集画面の状態と操作。記号・色・モード・選択範囲・貼り付け・パネル、編み図とブロックの操作、PNG/PDF出力、バックアップと復元。入力ダイアログ（`askText`・`askConfirm`）、ファイルの受け渡し（`platform`）、分析（`analytics`、省略時は送らない）、保存成功の通知（`onSaveSuccess`、省略時は呼ばない）、編み進めモードの利用権限（`knitAccess`、省略時は`trial`）を引数で受け取る。保存失敗の文言は`saveErrorMessage`にまとめる。戻り値は役割ごとに`session`・`tools`・`panels`・`edits`・`range`・`charts`・`blocks`・`exports`・`backups`・`notices`・`canvas`・`dialogs`・`knitting`（現在の段、段送り、無料範囲を超える要求の`lockedRow`と、それを忘れる`dismissLockedRow`、全画面と画面の向き）に分けて返す。 |
| `ui/EditorView.tsx` | 編集画面の組み立て。見出し（`renderTitle`）、使い方リンクの処理（`onGuideClick`）、復元要求の横取り（`requestRestore`）、案内文（`backupNote`）、「編み図」パネルの一覧の後ろの案内（`documentsNote`、段落で渡す。省略時は出さない）、盤面の上の段に出す案内（`notice`）、重ねる要素（`children`）、編み進めモードの入口（`knitting`。iOS版だけが渡す。`entryNote`・`onEnter`・`trialNote`・`canFixOrientation`・`onFullScreenChange`・`onOrientationChange`を含む）を各ビルドから受け取る。盤面の上の段は1つだけ出し、保存失敗の警告、`notice`、書き出しの勧めの順に優先する。`notice`と勧めは、パネルを開いている間と処理中は出さない。`trialNote`は全画面では出さない。 |
| `ui/StitchPicker.tsx` | 記号ピッカー。フォーカストラップとEscapeでの閉じ方を含む。 |
| `ui/ColorPicker.tsx` | 記号の色の選択（挙動は2.1）。使っている色の一覧は`model/usedColors.ts`で作る。 |
| `ui/GridControls.tsx` | 盤面設定。位置入力と確認は`askText`・`askConfirm`で受け取る。地の色の選択も持つ（挙動は2.1）。色は`ChartDocument.backgroundColor`に入り、縞と罫線の色は`model/boardColors.ts`が地の色から作る。 |
| `ui/DocumentList.tsx` | 編み図パネルの一覧（挙動は2.3）。縮小画像は`model/thumbnail.ts`、寸法と更新日時の文言は`ui/documentListText.ts`で作る。 |
| `ui/ExportControls.tsx` | 出力。PDFのページ数は`export/pdfLayout.ts`をPDF Workerと共有する。 |
| `state/backupReminder.ts`・`state/useBackupReminder.ts`・`ui/BackupReminderBar.tsx` | 最後の`.knit`書き出し日時の記録と、書き出しを勧める帯（出す条件は2.6）。Web版もブラウザのデータ消去やSafariの保存期限で端末内データが消えうるので、iOS版と同じ表示を出し、差分は設けない。日時は`EditorPlatform.saveFile`の`saved`が`false`（取りやめた）なら記録しない。Web版はiPhone・iPadのSafariの確認ダイアログと共有シートの結果を返し、ダウンロードは`undefined`（不明）を返す。iOS版はネイティブの保存画面・共有シート・確認アラートの結果を`knittingEditorNativeExportFinished`で受け取って返し（#122、[`NATIVE_BRIDGE.md`](../ios/docs/NATIVE_BRIDGE.md)）、保存・共有を終えた日時だけを記録する。 |
| `ui/hooks.ts` | モーダルのフォーカス管理、ドロワーのフォーカス復帰、トースト、コピー／貼り付けのショートカット。 |
| `styles/base.css` | 共通の見た目。環境で変える寸法はカスタムプロパティ（`--tap-size`など）で受け取る。色もカスタムプロパティにまとめ、`@media (prefers-color-scheme: dark)`でダーク用の値に差し替える（#116、挙動は2.7）。盤面の外側と段・目番号の帯の色は`--canvas-*`で、`BoardCanvas`が読み、外観が変わると描き直す。地の色（`:root`の`background`）を変えるときは、iOS版の`AppColors.editorPageBackground`（ライト・ダーク）もそろえる（`AppAppearanceTests`が同梱のCSSと比べる）。 |

共通CSSは各ビルドの`main.tsx`が`styles.css`より先に読み込む。**環境固有のCSSは共通CSSのメディアクエリより後ろに置かれる。**画面幅で切り替えている宣言（`.workspace`・`.action-bar`・`.drawer`のレイアウト）を環境側で上書きすると、メディアクエリの指定を打ち消すので、そうした値は共通CSS側へ入れるかカスタムプロパティにする。

次のファイルは共通化せず、両ビルドで別々に持つ。**片方だけ直した差分をここへ書き足さないまま放置しない。**

| ファイル | 差分の理由 |
|---|---|
| `src/App.tsx`・`ios/Web/src/App.tsx` | `useEditorController`と`EditorView`へ差分を渡す。両版とも共通の`ui/guideNavigation.ts`の`createGuideNavigation`で、同一タブで開く内部リンクの遷移前に保存を確認する。Web版は使い方・編み図のテンプレート・プライバシーポリシーのリンクを通し、保存中・保存待ち・タイムアウト・失敗の案内には遷移先の名前を入れる。Web版だけは修飾キー付きクリックや主ボタン以外のクリックをブラウザ本来の動作に任せる（App Storeは新しいタブで開くため対象外）。iOS版はネイティブブリッジ、アプリ内ダイアログ（`AppDialog.tsx`、`window.prompt`/`confirm`の代替）、起動時の端末内データの準備が10秒を過ぎたときの案内（準備は続け、終われば編集画面を開く）、DEBUG限定の空コンテナへのブリッジ計測データ生成（`debugBridgeIO.ts`、生成時のみ初期化待機を180秒へ延長）、DEBUG限定のアプリ更新確認fixtureの書き込み（`debugAppUpdateSeed.ts`、`KNITTING_EDITOR_APP_UPDATE_FIXTURE`が「1」のときだけ。既存文書があるときは何も書かない）、バックグラウンド移行前の保存flushを持つ。Web版は`window.prompt`・`window.confirm`、旧データ移行つきの初期化、GA4を持つ。`useShareOffer`で共有確認ダイアログを管理し、`shareDialog`を`EditorView`の`children`へ渡す。また、`documentsNote`でテンプレート集（`/templates/`）、iPhone・iPad版アプリのApp Storeの製品ページ（新しいタブで開く）、プライバシーポリシー（`/privacy/`）へのリンクを渡す。iPhone・iPadのブラウザ（Safari以外も。アプリが動かない古いiOSと読めるときと、自動操作のブラウザを除く）では、`appStoreNotice.tsx`のアプリの案内を`notice`で渡す。閉じるかApp Storeを開いたら、その日時を端末内の設定（IndexedDB）へ記録し、二度と出さない。iOS版はアクセス解析を送らず、自分自身へのリンクも要らないので、`notice`は渡さない。`documentsNote`には「Pro（購入・復元）」のボタンを常に渡す。編み進めモードの画面の向きは`useCanFixOrientation`で固定できる画面だけに回すボタンを出し、`knitOrientation`でネイティブへ伝える。Proの購入状態は`proStore.ts`の`useProStore`が`webReady`より前に`listenNativeStore`で購読し、`pro === true`のときだけ`knitAccess`を`pro`にする（ほかは`trial`）。端末内の確認済みの印は案内の出し分けだけに使い、購入済みの判定には使わない。開始前の案内と購入・復元は`ProDialogs.tsx`で出し、編むボタンの`entryNote`・`onEnter`と試用中の`trialNote`はiOS版だけが渡す。 |
| `src/analytics.ts` | Web版だけが持ち、Webのビルド時に埋め込む短いコミット識別子を全製品イベントへ付け、GA4を初期化して`EditorAnalytics`を実装する。iOS版にはファイル自体が無く、分析を渡さないのでイベントも外部スクリプトも発生させない。 |
| `src/persistentStorage.ts` | Web版だけが持ち、`navigator.storage.persist()`でIndexedDBの永続化を求める（#486）。Chromeは空き容量が足りなくなると永続化していないサイトのIndexedDBを消すことがあるため。最初の編み図の保存が成功した後（`useEditorController`の`onSaveSuccess`）、ページ読み込みにつき1回だけ、`navigator.storage`に対応し永続化されていないときだけ呼ぶ。Firefoxは確認を出すのでこの時機にした。拒否・未対応・失敗では何も表示しない。iOS版にはファイル自体が無く、永続化を求めない。 |
| `src/workerPrefetch.ts` | Web版だけが持ち、`fetch`でWorkerの中身を先読みし、起動できないときにWorkerのファイルが404かを確かめる（`main.tsx`が共通の`workerStarter`へ渡す）。iOS版にはファイル自体が無く、同梱Web資産に通信APIを含めない（`ios/scripts/check-app-bundle.sh`が検査する）。 |
| `src/main.tsx`・`ios/Web/src/main.tsx` | iOS版は`initializeAnalytics()`を呼ばない。Workerの先読みも呼ばず、同梱URLから起動する。最初の描画より前に`capRootFontSize()`（`ios/Web/src/textSizeCap.ts`）を呼び、ルートの文字サイズをAX1（28px）で頭打ちにする。Web本番版だけページ読み込み後にPDF・バックアップWorkerを先読みし、保持した内容のBlobからタスクごとに起動する。開発サーバーはURLから起動する。 |
| `src/styles.css`・`ios/Web/src/styles.css` | 共通CSSへの差分だけ。iOS版はタップ領域44px、Dynamic Type（AX1まで）、テキスト自動拡大の抑止、長押しの文字選択とメニュー（コピー・調べる）の抑止、アプリ内ダイアログの様式。文字選択は入力欄（`input`・`textarea`と、`contenteditable="false"`でない`[contenteditable]`）だけ元に戻し、編み図名などを選択・コピー・貼り付けできるようにする。Web版は編み図名の表示で、文字選択は抑えない（ブラウザでは見出しを選んでコピーできるのが普通で、長押しのメニューもWebページとして自然なため）。 |
| `src/platform.ts`・`ios/Web/src/platform.ts` | `EditorPlatform`の実装。Web版はダウンロード、iOS版は`WKWebView`ブリッジ経由でFiles・共有シートへ渡す。Web版でもiPhone・iPadのSafariだけは、`<a download>`のPDFが編集中のタブを置き換えるため、`ShareFileDialog.tsx`の「共有・保存」ボタンから共有シート（Web Share API）で渡す。共有シートは利用者のタップの中でしか開けないので、生成後にもう一度押してもらう。iOS版だけ、共有シートへサイト名とURLの文面を`ios/App/ShareCreditItemSource.swift`がネイティブ側で添える（#474。Web版は添えない）。 |
| `src/storage/database.ts` | Web版だけが持ち、旧Safari `localStorage`からの移行と、それを先に行う`initializeStorage`を置く。iOS版にはファイル自体が無く、共通の`initializeStorage`を直接使うので移行を含めない。 |
| `index.html`・`public/`（Web）、`ios/Web/index.html`・`ios/Web/public/guide/`（iOS） | Web版はSEO、canonical、CNAME、サイトマップを持つ。Web版だけがWebアプリマニフェスト（`public/manifest.webmanifest`）を`index.html`から読み込む（#486）。AndroidのChromeでホーム画面に追加してアプリのように開くためで、iOS版の同梱ページには置かない。サポート（`public/support/`）、テンプレート（`public/templates/`）、プライバシーポリシー（`public/privacy/`）はWeb版だけに置く。Web版の使い方とサポートには、Apple公式の日本語の「App Storeからダウンロード」バッジ（`public/app-store-badge.svg`、Appleの配布物を変えずに置く）で製品ページへのリンクを置き、フッターにAppleの商標の表記を入れる。iOS版の使い方には置かない。プライバシーポリシーはWeb版のGA4の送信を公表するページで、アクセス解析を送らないiOS版には同梱しない（アプリのポリシーの正本は`public/privacy/app/index.html`、公開URLは`https://knittingeditor.com/privacy/app/`。同梱の使い方から、サポートと同様にタップ時だけSafariで開く）。iOS版は同梱ページとして動作し、文言をアプリ前提にする。iOS版の使い方ページは、アプリから受け取ったバージョンとビルド番号を末尾に表示する（[`NATIVE_BRIDGE.md`](../ios/docs/NATIVE_BRIDGE.md)の「アプリ情報」）。どちらの使い方ページも、ビルド時に生成する`/third-party-notices/`（`scripts/third-party-notices.mjs`）へリンクする。iOS版の編集画面はviewportを`maximum-scale=1, user-scalable=no`にし、盤面の外のピンチやダブルタップで画面全体を拡大しない（文字の拡大はDynamic Typeと端末の「ズーム」で行う）。Web版は`maximum-scale=5`のままで、ブラウザの拡大を残す。iOS版の使い方ページは編集画面の文字サイズの頭打ちの対象外で、すべてのDynamic Typeの大きさに追従する。ページの拡大と文字選択は残す。リンクの長押しプレビューは`WKWebView.allowsLinkPreview = false`で両ページとも出さない。 |
| `vite.config.ts`・`ios/Web/vite.config.ts` | iOS版は`modulePreload`を切り、ソースマップを同梱しない。Web版は本番ビルドの出力するすべてのHTMLへContent-Security-Policyのmetaを入れる（`scripts/content-security-policy.mjs`、`npm run check:dist`が検査）。`worker-src`は`'self' blob:`を許可し、スクリプトのインライン実行は許可しない。開発サーバーには入れない。iOS版には入れない（#135で判断）。iOS版はアプリに同梱したファイルだけを`knitting-local:`スキームで配信し、外部のスクリプトやアクセス解析を読み込まず、外部への送信もしない（`LocalWebSchemeHandlerTests`が実行時の通信APIの呼び出しを検出する）。CSPで絞れる読み込み元と送信先が元々ないため入れない。外部への通信や外部の資産を読み込む処理を加えるときは、あわせて見直す。 |

`packages/editor-core`にも同名のファイルがある。`platform.ts`の`EditorPlatform`、`analytics.ts`の`EditorAnalytics`、`storage/database.ts`の`initializeStorage`は共有側の型・共通実装で、表のホスト側ファイルはその実装を持つ。`src/analytics.ts`はWebだけのGA4送信実装で、`ios/Web/src/analytics.ts`は無い。

### そのほかのホスト差分

トラックパッドの拡大案内は、iOSホストが`useEditorController`へ`pointerZoomGesture: 'pinch'`を渡す。Webホストは省略して従来の修飾キー＋ホイールの案内を保つ。盤面の倍率変更は共通の`canvas.zoomBoard` APIで行い、ネイティブイベントの受信・検証はiOS Webだけに置く。

折り姿勢のホスト差分（#96）は`App/FoldRegion.swift`とiOS Webの`nativeBridge.ts`／`nativeFoldLayout.ts`／`main.tsx`／`styles.css`に置く。`knittingEditorNativeFoldChanged`の帯を`data-fold`と`--fold-start`／`--fold-end`へ反映し、ダイアログを縦帯の右・横帯の上へ出し、帯と重なるオーバーレイだけを同じ側へ動かす（詳細は[`NATIVE_BRIDGE.md`](../ios/docs/NATIVE_BRIDGE.md)の「折り目の操作禁止帯」）。Webホストにはこのイベント購読やCSSを追加しない。キャンバスサイズ変更時の右下固定と背景色ラベルの折り返し防止は共通コードで両ホストに適用する。

## テストの置き場所

共通コードのテストは`packages/editor-core`に置き、ルートの`npm test`で実行する。Web固有・iOS固有の検証だけを各ビルドの`src/`へ置く。

現在の内訳は次のとおりで、共通テストの二重管理は解消済みである。

- `packages/editor-core`：盤面モデル、記号カタログ、ベクター記号、Canvas、PNG/PDF出力、PDFレイアウト計算、IndexedDBと`.knit`入出力（大盤面の保存・復元を含む）、編集セッション、編集画面、最後のバックアップ日時と書き出しの勧め（既存データの読み出しを含む）、base64変換、分析バケット。
- `src/`（Web固有）：旧Safari `localStorage`からの移行、GA4アナリティクス、アプリの案内を出す端末と閉じた記録（`appStoreNotice.test.tsx`）、iPhone・iPad Safariの共有シート判定と確認ダイアログ、Worker先読みローダー（`workerPrefetch.test.ts`）、端末内データの永続化を求める時機（`persistentStorage.test.ts`、`App.persistence.test.tsx`）、同一タブの内部リンク（使い方・編み図のテンプレート・プライバシーポリシー）の遷移前の保存確認と修飾キー付き・主ボタン以外のクリック（`App.guide.test.tsx`）。
- `ios/Web/src/`（iOS固有）：ネイティブブリッジ、ネイティブ操作と入力欄のフォーカス監視（`nativeCommands.test.ts`）、自動保存間隔（`nativeEditorConfiguration.test.ts`）、アプリ内ダイアログ（`AppDialog.test.tsx`）、Proの購入状態と案内（`proStore.test.tsx`・`ProDialogs.test.tsx`・`App.pro.test.tsx`）、使い方ページ遷移前の保存確認（`App.guide.test.tsx`）、バックグラウンド移行前の保存（`App.backgroundSave.test.tsx`）、ネイティブズーム（`App.zoom.test.tsx`）、共有失敗時の案内（`shareResult.test.tsx`）、折り目の操作禁止帯（`nativeFold.test.ts`）、WebViewのviewport設定（`webViewBehaviors.test.ts`）、編集画面の文字サイズの上限（`textSizeCap.test.ts`）、`webReady`を編集画面が画面に出てから送ること（`editorReady.test.ts`）、起動の準備が10秒を過ぎたときの案内とその後の動き（`async.test.ts`・`App.lateStorage.test.tsx`）、使い方ページのバージョン表示（`guideVersion.test.ts`）とフッターのリンク（`guideFooter.test.ts`）、ファイル受け渡し（`platform.test.ts`）、ブリッジ経由の`.knit`入出力と`.knit`相互運用fixture（`backupInterchange.test.ts`、`ios/test-fixtures/`）。

両ビルドのVitest設定は`*.test.tsx`に対応するが、対象ディレクトリは異なる。ルートの`npm test`は`packages/`の共通テストに加えて、`src/`のWeb固有テストと`scripts/`のリポジトリテストを実行する（CIでは`unit`ジョブ）。iOS単独のVitestは`ios/Web/src/`の固有テストだけを実行し、共通テストは実行しない。テストの前の準備（`packages/editor-core/vitest.setup.ts`）は、`vite.shared.ts`から両ビルドで読む。

## 同期ではなく同時検証

共通コードの変更は、コピーで同期するのではなく、同じPRでWeb（`web`）とiOS Web（`ios_web`）を検証し、Simulatorを使うiOSの検証はマージ後のFull iOS validationで行う。CIの構成と完了の確かめ方は[`ARCHITECTURE.md`](ARCHITECTURE.md)の「ビルドと公開」を正とする。

Web版で生成した`.knit`をiOS版で読み込み、iOS側のブリッジ出力をWeb版で読み込む双方向試験を維持する。

永続記号ID、`STITCH_CATALOG_VERSION`、IndexedDBのDB名、アプリの固定originは、既存fixtureとの互換性を確認せずに変更しない。
