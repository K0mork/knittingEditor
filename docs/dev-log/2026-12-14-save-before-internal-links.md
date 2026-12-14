# 2026-12-14 — テンプレート・プライバシーポリシーへの移動前にも未保存の編集を保護する

- 影響: Web版の「編み図」パネルにある「編み図のテンプレート」（`/templates/`）と「プライバシーポリシー」（`/privacy/`）のリンクを、使い方リンクと同じ保存確認の経路に通した。自動保存の待機中（400ms）や保存失敗中に押しても、保存が完了してから同一タブで遷移する。保存中に新しい編集が入った場合、2秒以内に保存を確認できなかった場合、保存に失敗した場合は編集画面を残し、遷移先の名前（「使い方」「編み図のテンプレート」「プライバシーポリシー」）を案内文に入れる。修飾キー付きクリックと主ボタン以外のクリックは従来どおりブラウザ本来の動作に任せ、App Storeの新しいタブのリンクは変えない。iOS版は共通APIの引数追加に追従するだけで、挙動は変えない。
- 主なファイル: `packages/editor-core/ui/guideNavigation.ts`、`src/App.tsx`、`ios/Web/src/App.tsx`、`docs/WEB_SYNC.md`
- テスト: `packages/editor-core/ui/guideNavigation.test.ts` に遷移先の名前を含む保存中・保存待ち・タイムアウト・失敗の案内と、異なる遷移先でも保存を1回に抑える in-flight ガードを追加。`src/App.guide.test.tsx` を3リンク共通の表に変え、保存成功・失敗・タイムアウト・修飾キー付き・主ボタン以外のクリックを検証。2つのリンクを続けて押しても保存と遷移が1回だけになることも追加検証。`tests/e2e/save-before-internal-links.spec.ts` を追加し、自動保存を止めた状態で盤面を編集して両リンクを押し、遷移先の見出しを確認したあと編集画面へ戻って再読み込みし、記号が残ることを検証する。保存失敗時は、盤面が出て初期状態が保存されたことを確かめてから `IDBObjectStore.prototype.put` のうち編み図（`documents`）の書き込みだけを失敗させ、遷移せず案内が1秒後も残ることを検証する。起動時の書き込みまで失敗させると盤面が出ず、テストが不安定になるため。
- 検証:
  - `npm ci`: 成功（83 packages、脆弱性0件）。
  - `npm run typecheck`: 成功。
  - `npx vitest run packages/editor-core/ui/guideNavigation.test.ts src/App.guide.test.tsx`: 2ファイル・28テスト成功。
  - `npm test`: 96ファイル・1238テスト成功（`Test Files 96 passed`、`Tests 1238 passed`）。初回は無関係な既存の性能上限テスト（`thumbnail.test.ts`）が負荷で1回だけ時間超過したが、単独実行と再実行で成功。
  - `ios/Web` は `package.json` を持たないため、CIと同じ `../../node_modules/.bin/tsc -p tsconfig.app.json --noEmit` で型検査し成功、`../../node_modules/.bin/vitest run --config vite.config.ts` で21ファイル・165テスト成功。
  - `npm run build`: 成功。`npm run check:dist`: `dist verified: 3279.4 KiB`。
  - `npx playwright test --list tests/e2e/save-before-internal-links.spec.ts tests/e2e/save-before-guide.spec.ts`: 19テストを列挙でき、新規specの構文を確認。
  - `npx playwright test tests/e2e/save-before-internal-links.spec.ts --repeat-each=5`: 3プロジェクトで60テスト成功。
  - `npm run test:e2e`: 523 passed、8 skipped。
  - iOS Simulatorでは手元で確かめていない。共有コードの変更なので、マージ後のFull iOS validationで確かめる。
- デプロイ影響: Pagesへ配信される。配信後に、編集直後に「編み図のテンプレート」と「プライバシーポリシー」を開き、戻って再読み込みしても編集が残ることを確認する。iOS版は共通APIへの追従のみで、アプリの挙動は変わらない。
