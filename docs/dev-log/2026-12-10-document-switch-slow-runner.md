# 2026-12-10 — iOSのUIテストで、文書切り替えの保存の確認を短くし、失敗したら止める

- 影響: `Full iOS validation`のiPhone 17で、`testDocumentSwitchSavesWithoutAutosave`が`992377c`のrun 47789898974で、失敗したジョブの再実行でも失敗した（#441）。
  - 1回目は、再起動の直後に端末内データの準備がアプリの上限（10秒）を超え、「編み図を読み込めませんでした」が出た。そのあとも待機が続いてテストの上限（6分）を超えた。
  - 再実行では、タップ1回や要素の問い合わせに十数〜三十秒かかる区間があり、最後の位置の確認の途中で上限を超えた。
  - 上限を超えたテストは、組み込みの再試行に回らない。11-10以降に成功した実行では、このテストに152〜257秒（中央値は約180秒）かかっていて、上限の半分ほどだった。
- 変更:
  - 再起動後の位置の確認を短くした。これまではマスごとに「消去→元に戻す→描画モード」を行い、そのたびに盤面が落ち着くのを待っていた。これからは文書ごとに消去モードへ1回切り替え、記号のあるマスを順に消す。消すたびに記号が1個減ることで位置を確かめるので、確かめる内容は変わらない。文書の切り替えも3回から2回に減らした。
  - このテストは、失敗した時点で止めて（`continueAfterFailure = false`）、組み込みの再試行に回す。
  - 再起動後に編み図名が出ないときは、画面写真を残す。
  - 端末内データの準備が上限を超えた原因は分かっていない。その実行ではアプリの起動に37秒かかり、ランナー全体が遅かった。ただし、遅さだけで起きたのかは確かめられていない。11月以降の失敗ログでこの表示が出たのは、この1回だけだった。原因が分かるまで#441は開いたままにする。
  - アプリの動作は変えていない。
- 主なファイル: `ios/UITests/KnittingEditorUITests/KnittingEditorUITests.swift`
- テスト: `testDocumentSwitchSavesWithoutAutosave`の再起動後の確かめ方を変えた。補助関数`assertSaveProbePosition`を、消去だけで確かめる`assertSaveProbeStitches`に置き換えた。`waitForDocumentSave`は、失敗時に画面写真を添付する。
- 検証:
  - 手元（Xcode 27.2）で`xcodegen generate --spec ios/project.yml`のあと、KE verify iPhone（iPhone 17、iOS 27.2）で、CIと同じ時間の設定（`-test-timeouts-enabled YES -default-test-execution-time-allowance 300 -maximum-test-execution-time-allowance 360`）を付けて、このテストだけを流した。成功した（204.0秒）。押し直し（`TAPRETRY`）は起きなかった。
  - `node scripts/check-pr-smoke-ui-tests.mjs`、`ios/scripts/check-app-store-docs.sh`、`git diff --check`が成功した。
  - このテストはPRの`ios`ジョブのUIスモークに入っていないので、このブランチ（`577e225`）で`ios-full.yml`を`workflow_dispatch`で流した（run 48444925841）。全ジョブが1回目で成功し、このテストはiPhone 17の1回目のiterationで通った（200.2秒）。起動し直したあと、盤面が落ち着くのを最初に待ち始めてから終わるまでは約53秒だった。変更前（12-08のrun 47999841033）は、同じ区間に約67秒かかっていた。この実行では、起動し直して編み図名が出るまでに約35秒かかっていた（変更前は約16秒）。そのため、テスト全体の時間は変更前と同じくらいだった。
  - 同じジョブで、変更していない`testEditorChromeIgnoresPageZoomAndTextSelection`が1回目のiterationで失敗し、2回目で通った。失敗時の要素一覧は使い方のページのもので、ヘッダーの「使い方」を長押ししたあと、使い方のページへ移っていた。この変更では扱わない。
- デプロイ影響: なし。UIテストだけの変更で、Pagesにも、TestFlight・App Storeに出すアプリにも入らない。
