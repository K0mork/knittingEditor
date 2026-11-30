# スクリーンショット

## App Store Connect提出用（最終版）

2026-10-20に撮り直し、使う画面・枚数・文面を決めた（#290）。2026-10-29にiPhone Duoの外側・内側の画面を同じ順と文面で足した（#353、[下の節](#iphone-duo)）。2026-11-11に、画面をAppleの製品ベゼルに入れ、背景をクリームにして作り直した（#434、[下の節](#説明文と端末の枠最終版)）。2026-11-26に、1.2の画面で撮り直した（#503）。2026-11-30に、記号名を1行に収めた画面（#519）で、iPhone Duoの外側の5枚を撮り直した。

2026-11-03にApp Store Connectへ登録した（#353）。iPhoneの欄が受け付けるのは「iPhone with Dynamic Island (medium display)」の大きさ（縦1179×2556または1206×2622、横はその逆）だけで、6.9インチ（1320×2868）の画像は大きさが無効として登録できなかった。そのため、6.9インチの5枚を1206×2622に縮小した6.3インチの5枚を、iPhoneの欄に登録した。iPadの欄には13インチ（2064×2752）の5枚を登録した。6.9インチの5枚は、6.3インチの5枚の元として残す。2026-11-26に、1.2の版のiPhone・iPad・iPhone Duo（外側）の欄を、撮り直した画像に差し替えた（#439、#503）。2026-11-30に、1.2の版のiPhone Duoの欄を、撮り直した外側の5枚に差し替えた。

| 順 | 説明文 | iPhone 6.3インチ（登録用） | iPhone 6.9インチ（元） | iPad 13インチ |
| ---: | --- | --- | --- | --- |
| 1 | 29種類の編み目記号で作る | [app-store-iphone-6.3-01-editor.png](screenshots/app-store-iphone-6.3-01-editor.png) | [app-store-iphone-6.9-01-editor.png](screenshots/app-store-iphone-6.9-01-editor.png) | [app-store-ipad-13-01-editor.png](screenshots/app-store-ipad-13-01-editor.png) |
| 2 | 記号は一覧から選ぶだけ | [app-store-iphone-6.3-02-stitches.png](screenshots/app-store-iphone-6.3-02-stitches.png) | [app-store-iphone-6.9-02-stitches.png](screenshots/app-store-iphone-6.9-02-stitches.png) | [app-store-ipad-13-02-stitches.png](screenshots/app-store-ipad-13-02-stitches.png) |
| 3 | PDFにしてA4で印刷 | [app-store-iphone-6.3-03-export.png](screenshots/app-store-iphone-6.3-03-export.png) | [app-store-iphone-6.9-03-export.png](screenshots/app-store-iphone-6.9-03-export.png) | [app-store-ipad-13-03-export.png](screenshots/app-store-ipad-13-03-export.png) |
| 4 | 背景色を変えて見やすく | [app-store-iphone-6.3-04-background.png](screenshots/app-store-iphone-6.3-04-background.png) | [app-store-iphone-6.9-04-background.png](screenshots/app-store-iphone-6.9-04-background.png) | [app-store-ipad-13-04-background.png](screenshots/app-store-ipad-13-04-background.png) |
| 5 | ダークモードにも対応 | [app-store-iphone-6.3-05-dark.png](screenshots/app-store-iphone-6.3-05-dark.png) | [app-store-iphone-6.9-05-dark.png](screenshots/app-store-iphone-6.9-05-dark.png) | [app-store-ipad-13-05-dark.png](screenshots/app-store-ipad-13-05-dark.png) |

各画面に写っているもの:

1. 編集画面。アラン模様（ケーブル、ねじり目、透かし模様、ゴム編み）の40段×32目の編み図。
2. 記号の選択画面（基本・減目・交差の分類）。
3. 出力パネル（クレジットを入れる設定、PNG、PDFの構成と用紙、バックアップ）。
4. 背景色を淡いクリーム色（`#fff2d5`、「ほかの色を選ぶ」）にした盤面。iPadは盤面設定のパネルも写る。
5. ダークモードの編集画面。

取得条件:

- `main`の`cd59d8c`をXcode 27.2（27B52）でRelease設定でビルドし、Simulatorで撮った。iPhoneはiPhone 18 Pro Max、iPadはiPad Pro 13-inch (M5)で、どちらもiOS 27.2。画面の解像度がそのまま提出サイズになる。撮影用の端末は撮影のあとで削除した。
- ステータスバーは`xcrun simctl status_bar <端末> override --time 9:41 --dataNetwork wifi --wifiMode active --wifiBars 3 --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100`で固定した。
- 編み図は撮影のために作った「アラン模様のベスト」で、端末内のテストデータや個人情報は含まない。`.knit`で読み込み、名前の「（復元）」を外した。iPhoneでは盤面全体が幅に収まるよう、2本指で縮小して撮った。
- 4枚目は、`backgroundColor`（`#fff2d5`）を入れた同じ編み図の`.knit`を読み込んで撮った。Simulatorでは「ほかの色を選ぶ」から色の選択画面が開かないことがあるため。アプリの不具合ではなく、色の選択画面を出すシステムのプロセスの起動が、Simulatorの起動直後やMacが重いときに間に合わず、システムが表示をやめるためだった（Safariでも同じ）。ほかの入力欄を押してから見本を押すか、パネルを開き直すと開く。
- 説明文と端末の枠は、下の「説明文と端末の枠（最終版）」の決まりと作り方で付けた。
- 6.3インチの5枚は、6.9インチの5枚を縮小して作った。縦横比がほぼ同じなので、撮り直していない。

### iPhone Duo

2027年4月から、iOS 27.1 SDK以降でビルドしたアプリにはiPhone Duoのスクリーンショットが必要になる（[Appleの告知](https://developer.apple.com/news/?id=kkphp5qo)、2026-10-05）。このアプリは提出用のアーカイブをXcode 27.1以降で作るので（[提出チェックリスト](APP_STORE_CHECKLIST.md)）、2027年4月以降の提出では、v1.0でも更新版でも登録する。

仕様のページには外側の画面（閉じた状態、縦1398×2034）と内側の画面（開いた状態、縦2007×2853）の大きさが載っているが、どちらが必須かは書かれていない。そのため両方を撮り、どちらも上と同じ5つの画面・順・文面にした（2026-10-29、#353）。

2026-11-03にApp Store Connectで確かめた（#353）。iPhone Duoの欄は1つで、外側と内側のどちらの大きさも、縦と横のどちらの向きも受け付け、どちらかが必須という表示は無かった。欄には10枚まで入り、外側と内側の両方の5枚を入れると同じ画面が2回ずつ並ぶので、片方の5枚だけを登録する。v1.0では、製品ページで文字が大きく見える外側の5枚を登録した。

| 順 | 説明文 | 外側（1398×2034） | 内側（2007×2853） |
| ---: | --- | --- | --- |
| 1 | 29種類の編み目記号で作る | [app-store-iphone-duo-outer-01-editor.png](screenshots/app-store-iphone-duo-outer-01-editor.png) | [app-store-iphone-duo-inner-01-editor.png](screenshots/app-store-iphone-duo-inner-01-editor.png) |
| 2 | 記号は一覧から選ぶだけ | [app-store-iphone-duo-outer-02-stitches.png](screenshots/app-store-iphone-duo-outer-02-stitches.png) | [app-store-iphone-duo-inner-02-stitches.png](screenshots/app-store-iphone-duo-inner-02-stitches.png) |
| 3 | PDFにしてA4で印刷 | [app-store-iphone-duo-outer-03-export.png](screenshots/app-store-iphone-duo-outer-03-export.png) | [app-store-iphone-duo-inner-03-export.png](screenshots/app-store-iphone-duo-inner-03-export.png) |
| 4 | 背景色を変えて見やすく | [app-store-iphone-duo-outer-04-background.png](screenshots/app-store-iphone-duo-outer-04-background.png) | [app-store-iphone-duo-inner-04-background.png](screenshots/app-store-iphone-duo-inner-04-background.png) |
| 5 | ダークモードにも対応 | [app-store-iphone-duo-outer-05-dark.png](screenshots/app-store-iphone-duo-outer-05-dark.png) | [app-store-iphone-duo-inner-05-dark.png](screenshots/app-store-iphone-duo-inner-05-dark.png) |

写っているものは上の5枚と同じで、外側・内側とも40段×32目の全体が見える。iPhone Duoでは記号の選択と出力のパネルが下から出るので、2枚目・3枚目はiPadと見え方が違う。

取得条件:

- 2026-11-30に、外側の5枚を撮り直した。`main`の`89bea39`をXcode 27.2（27B52）でRelease設定でビルドし、使い回しのSimulator「KE verify iPhone Duo」（iPhone Duo、iOS 27.2）で撮った。撮影の前にアプリを入れ直し、撮影のあとでアプリを消した。内側の画面は今の画面と見え方が変わらないので、3枚目は2026-11-26に`main`の`cd59d8c`（Xcode 27.2、iOS 27.2）で、1・2・4・5枚目は2026-10-29に`main`の`1d2411d`（Xcode 27.1、iOS 27.1）で撮った画面を使っている。
- 開閉と内側の画面の向きは、Claude CodeのSimulatorを操作するツール（開閉と回転）で切り替えた（`simctl`では切り替えられない。Xcode 27の`DeviceHub.app`でも切り替えられる）。内側は開いた直後は横向きで表示されるので、縦に回してから撮った。外側の画面は、カメラとステータスバーが画面の右上に縦に並ぶ作りで、そのまま撮った。
- 画像は`xcrun simctl io <端末> screenshot --display=1`（外側）と`--display=3`（内側）で撮った。画面が2つあるので、`--display`を付けないと撮れない。
- ステータスバーは上と同じ`xcrun simctl status_bar`の指定で固定した。
- 編み図は上と同じ作り方の「アラン模様のベスト」（40段×32目）を`.knit`で読み込み、名前の「（復元）」を画面のキーボードで消した。物理キーボードのキー（Simulatorを操作するツールのキー入力を含む）を使うと、アプリがキーボードがあるとみなし、記号の一覧の説明に「Escapeで閉じます。」が足されるので、そのときはアプリを起動し直してから撮る。2本指で縮小・移動して、盤面の全体が見えるようにした。「描く」の状態で2本指を小さく動かすと、1本指で描いたと扱われることがあるので、指を大きく動かした。描いてしまったときは取り消し、アプリを起動し直して「やり直す」を使えない状態に戻してから撮った。
- 4枚目の背景色は、上と同じく`backgroundColor`を入れた`.knit`を読み込んで付けた。
- 説明文と枠は上と同じ決まりで付けた。

## 製品ページのヘッダと検索結果

iOS 27・iPadOS 27以降のApp Storeでは、製品ページの最上部（ヘッダ）と検索結果に、スクリーンショットとは別の画像や動画を出せる（Appleの呼び方はcreative assets）。どちらも任意で、入れない場合、検索結果にはスクリーンショットが出る。版の審査と一緒に審査され、公開した後も、アセットライブラリで承認された画像に版を出さずに差し替えられる（[Creative assets specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/creative-assets-specifications)、[Manage your App Store assets](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-your-app-store-assets)、[App Store asset best practices](https://developer.apple.com/app-store/asset-best-practices/)、2026-11-03に確認）。

大きさは、ヘッダが21:9（3840×1646）、検索結果が3:2（1920×1280〜3840×2560）で、両方に使える共通の16:9（5244×2950、PNGだけ）もある。透過は使えない。共通の画像をヘッダに入れ、検索結果で「Use header asset in search results」をオンにすると、同じ画像が両方に出る。

2026-11-03に、共通の1枚[app-store-creative-universal.png](screenshots/app-store-creative-universal.png)（5244×2950、透過なし）を作り、版1.0のヘッダに登録して検索結果にも使う設定にした。同じ日に、iPhoneの縦の画面で文字が切れていたので、中央にまとめた構図に作り直した（下記）。その後、利用者の判断で、質を上げてから次の版以降で入れることにし、提出前に外した（[提出の記録](RELEASE_VERIFICATION_RECORDS.md#2026-11-03-提出用アーカイブのアップロードと審査への提出)）。2026-11-05に、版1.0のヘッダと検索結果に何も入っていないことを、利用者がApp Store Connectで確かめた。2026-11-21に版1.2に登録して「プレビュー」で見たところ、iPhoneとiPadの検索結果で左端の文字が切れたので、利用者の判断で外した（[#507](https://github.com/K0mork/knittingEditor/issues/507)）。

決めたこと:

- 見出しは「棒針の編み図を、iPhoneとiPadで。」にした。Appleは、ヘッダでは伝えることを1つに絞り、検索結果では何のアプリかがひと目でわかるように、としている。
  - 2026-11-05に、v1.0のサブタイトル「iPhone・iPadで簡単に編み図を作成」が、Appleの製品名の不適切な使い方としてガイドライン5.2.5で却下された（[`APP_STORE_METADATA.md`](APP_STORE_METADATA.md#基本情報)）。却下の文は、紛らわしい語だけでなく画像も取り除くよう求めている。この画像はv1.0には入れていないが、見出しの「iPhoneとiPad」は同じ理由で却下されるおそれがあるので、入れる前に見出しを見直す。
- オフラインで使えることは機能の1つで、ブランドとして前面に出すことではないので、見出しにしない。Web版の見出しにある「無料」は、Appleが載せないよう求める価格の表示に当たるおそれがあり、有料の機能（#38）を足したときに実態と合わなくなるので、入れない。URL、©マーク、受賞歴も入れない。
- 見出しの下に、機能の行「29種類の記号・自動保存・PNG／PDF」を置く。
- 左にアイコン、アプリ名、見出し、機能の行を、右にiPadとiPhoneの編集画面を置き、全体を画像の中央にまとめる。画面は、提出用スクリーンショットの1枚目（iPad 13インチと6.9インチ）と同じ画面の画像（`ios/design/app-store-screenshots/screens/`）で、加工しない。色はアイコンの深緑とクリームに合わせ、左右の余白には編み図の方眼と記号を薄く敷く。
- 端末によって、表示される範囲が大きく違う。最初の版は、ヘッダの21:9（上下が切れる）と検索結果の3:2（左右が切れる）だけを考えて、文字を左端寄りに置いたため、App Store Connectのプレビューで、iPhoneの縦の画面では見出しの左側が切れていた。2026-11-03に、利用者から受け取ったプレビューの画面のスクリーンショット2枚（iPhoneの縦と、iPhone Duoの既定の向き）から、表示される範囲を目で読み取った。数字は5244×2950の画像の座標で、読み取りの誤差が100ほどある。ほかの端末と向き（iPad、iPhoneの横、iPhone Duoのほかの向き、検索結果）は見ていない。
  - iPhoneの縦（読み取り）：左右1281〜3963、上下30〜1830。上の左右の端（左右1373〜1703と3529〜3859、上下440〜770）に、戻るボタンと共有ボタンが重なる。
  - iPhone Duoの既定の向き（読み取り）：左右900〜4240、上下430〜1844。右端の3720より右は、タブバーとカメラで隠れる。
  - ヘッダの21:9：上下352〜2599。検索結果の3:2：左右410〜4835。この2つは仕様の縦横比から計算した範囲で、どの端末でこう切り取られるかは確かめていない。1.2のプレビュー（2026-11-21）では、iPhoneとiPadの検索結果の切り取りは左右410〜4835より狭く、左端の文字が欠けた（#507）。
- 文字とアイコンは、これらがすべて重なる範囲（左右1281〜3720、上下770〜1830）に、左右に100以上の余白を取って置く（左右1480〜2732、上下820〜1631）。端末の画面は、iPhoneの縦やiPhone Duoで一部が切れたり隠れたりしてもよい飾りとして扱う。
- この範囲は、読み取った2つと計算した2つから決めたもので、すべての端末と向きで文字が切れないことは保証しない。正確な安全範囲はAppleのテンプレート（[App Store asset best practices](https://developer.apple.com/app-store/asset-best-practices/)のFigma、Photoshop、Pixelmator、Sketch）にあるが、テンプレートは取り込んでいない。画像を変えたら、App Store Connectの「Preview」で、iPhone、iPhone Duo、iPadの縦横と、検索結果の見え方を確かめる。

作り方:

元は[`ios/design/app-store-creative/universal.html`](../design/app-store-creative/universal.html)で、画面の画像とアプリアイコンを直接読み込む。文字はmacOSのヒラギノ角ゴシックを使うので、macOSでリポジトリルートから次を実行する。

```sh
npx playwright screenshot --browser chromium --viewport-size "5244, 2950" --wait-for-timeout 1000 \
  "file://$PWD/ios/design/app-store-creative/universal.html" ios/docs/screenshots/app-store-creative-universal.png
sips -g pixelWidth -g pixelHeight -g hasAlpha ios/docs/screenshots/app-store-creative-universal.png
```

- URLの末尾に`?safe`を付けると、上の読み取った範囲と計算した範囲、ボタンの位置を破線で重ねる。目安で、正確な安全範囲ではない。確かめるときだけ使い、登録する画像には付けない。
- 見出し、機能の行、画面の画像の1枚目、アイコンを変えたときに作り直して、App Store Connectの画像も差し替える。

## 説明文と端末の枠（最終版）

2026-10-09に、最終版のスクリーンショットには機能を説明する短い文を入れると決めた（#85）。2026-10-20に上の5枚で作った。2026-11-11に、画面をAppleの製品ベゼルに入れ、背景をクリームにした（#434）。

- 1枚に1つの文を、画面の上に置く。文は全角16文字以内にし、iPhoneの縮小表示でも読める大きさにする。文字はヒラギノ丸ゴ ProN W4で、大きさは幅が1500未満の画像では幅の6.8%、それ以上では5%にする。
- 背景はアイコンの針の色のクリーム（`#f8eed8`）、文字はアイコンの背景の深緑（`#18482b`）にする（コントラスト比9.1:1）。
- 画面は、Appleが配っている製品ベゼル（[Apple Design Resources](https://developer.apple.com/design/resources/)の「iPhone 18」「iPad Pro (M5)」「iPhone Duo」）に入れる。iPhoneはiPhone 18 Pro MaxのBlack、iPadは13インチのSpace Black、iPhone DuoはNight Skyの外側（閉じた状態）と内側（開いた状態）を使う。[App Storeのマーケティングガイドライン](https://developer.apple.com/app-store/marketing/guidelines/)に従い、ベゼルは加工せず（影や反射を足さない、切り取らない）、文字はベゼルに重ねない。Apple製品を模した枠（Dynamic Islandやボタン）を自分で描かない。
- 端末は説明文の下に、縦横比を保って縮小し、左右中央に置く。説明文の領域は画像の高さの16%、端末の下の余白は3.5%にする。
- 画面の部分は撮ったものを縮小して入れ、加工しない（実際にない機能や表示を描き足さない）。
- 仕上がりの解像度は提出サイズ（iPhone 6.9インチは1320×2868、iPad 13インチは2064×2752、iPhone Duoは外側1398×2034・内側2007×2853）のままにし、透過は使わない。App Store ConnectのiPhoneの欄に登録する6.3インチ（1206×2622）は、6.9インチから縮小して作る。
- 文は、その画面で実際に見せている機能だけを書く。

作り方:

- 画面の画像は[`ios/design/app-store-screenshots/screens/`](../design/app-store-screenshots/screens/)に、`<端末>-<順>.png`の名前で置く（端末は`iphone-6.9`、`ipad-13`、`iphone-duo-outer`、`iphone-duo-inner`）。iPhone Duoの内側の1・2・4・5枚目は、2026-11-10までの帯付きの提出画像から切り出したもので、ほかはSimulatorで撮った画像そのもの。撮り直したときは、Simulatorで撮った画像に置き換える。ベゼルの画面と縦横比が同じなので、そのまま縮小して入る。
- ベゼルは、Apple Design Resourcesから「iPhone 18」「iPhone Duo」「iPad Pro (M5)」のディスクイメージをダウンロードし、開いて利用許諾に同意して使う（同意は利用者が行う）。開いたボリューム（`/Volumes/Bezel-iPhone-18`など）から読むので、書き出す間は開いたままにする。
- macOSで、リポジトリルートから次を実行すると、25枚を`ios/docs/screenshots/`に書き出す。6.3インチは、6.9インチを`sips --resampleHeight 2622`で縮小し（幅は1207になる）、`sips --cropToHeightWidth 2622 1206`で幅を1ピクセル削って作る。

```sh
node scripts/generate-app-store-screenshots.mjs
```

- 書き出したら、端末ごとに5枚を並べて目で確かめる。

ベゼルの利用許諾:

- 利用許諾（Apple Design Resources License）は、Appleのプラットフォームだけで動くアプリの画面の見本（mock-up）を作るためにだけ使うことを認め、見本を写した画像に表示することも認めている。ベゼルの画像を取り出す、加工する、単独で配ることはできないので、ベゼルはリポジトリに入れない。
- `ios/docs/screenshots/`の`app-store-iphone-*.png`と`app-store-ipad-*.png`には、Appleのベゼルが写っている。ベゼルの権利はAppleにあり、このリポジトリのライセンスの対象ではない。これらの画像を受け取った人も、ベゼルを取り出したり、Appleのプラットフォーム向けアプリの見本のほかに使ったりできない。
- 許諾は、見本のほかに文書・作品・Webサイトの内容を作ることを認めていない。App Storeの製品ページのほか（Web版のサイト、SNSなど）に使うときは、先に許諾の範囲を確かめる。

文の案（2026-10-20に、6つ目を除く5つを採用した。2つ目は「分類から」を「一覧から」に変えた）:

| 画面 | 文の案 |
| --- | --- |
| 記号を置いた編集画面 | 29種類の編み目記号で作る |
| 記号の選択画面 | 記号は分類から選ぶだけ |
| PDFの保存画面または出力したPDF | PDFにしてA4で印刷 |
| 背景色を変えた盤面 | 背景色を変えて見やすく |
| ダークモードの編集画面 | ダークモードにも対応 |
| 機内モードでの編集画面 | 通信なしで使えて自動保存 |

## 旧下書き（解像度確認用、提出には使わない）

| 対象 | 解像度 | 下書き |
| --- | ---: | --- |
| iPhone 16 Simulator | 1179×2556 | [iphone-16-editor-simulator.png](screenshots/iphone-16-editor-simulator.png) |
| iPad (10th generation) Simulator | 1640×2360 | [ipad-10-editor-simulator.png](screenshots/ipad-10-editor-simulator.png) |
| iPad (10th generation) Simulator 横画面 | 2360×1640 | [ipad-10-editor-landscape-simulator.png](screenshots/ipad-10-editor-landscape-simulator.png) |
| iPhone 18 Pro Simulator（iOS 27.0、最新OS確認用） | 368×800 | [iphone-18-pro-ios-27-editor-simulator.jpg](screenshots/iphone-18-pro-ios-27-editor-simulator.jpg) |
| iPad Pro 11-inch (M5) Simulator（iPadOS 27.0、最新OS確認用） | 1668×2420 | [ipad-pro-11-ios-27-editor-simulator.png](screenshots/ipad-pro-11-ios-27-editor-simulator.png) |
| iPhone 16 Simulator 起動画面 | 1179×2556 | [iphone-16-launch-simulator.png](screenshots/iphone-16-launch-simulator.png) |
| iPad (10th generation) Simulator 起動画面 | 1640×2360 | [ipad-10-launch-simulator.png](screenshots/ipad-10-launch-simulator.png) |

取得条件:

- `com.k0mork.knittingEditor`をSimulatorへ新規インストールし、初期の「新しい編み図」を表示した。
- iPad横画面は`testPrimaryControlsRemainUsableInPortraitAndLandscape`の横画面安定後に取得し、画面全体の主要操作が見えることを確認した。
- アプリを削除して再インストールした直後に起動し、`UILaunchScreen`表示中の画面を取得した。
- 端末内のテストデータや個人情報は含めていない。
- ステータスバーはSimulatorの表示を含む。起動画面の色・Safe Areaと解像度の確認用で、提出には使わない。提出には上の「App Store Connect提出用（最終版）」を使う。
- iOS／iPadOS 27.0の2枚は最新OSの実UI確認証跡であり、XcodeBuildMCPの最適化スクリーンショットを含むため提出用解像度ではない。
