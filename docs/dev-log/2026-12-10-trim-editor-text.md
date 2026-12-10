# 2026-12-10 — Web版の編集画面で、ヘッダーのサブタイトルとパネルのリンクの括弧書きを外す

- 影響:
  - ヘッダーの「無料の棒針編み図作成サイト」を外し、iOS版と同じく見出しと編み図名だけにした。スマホの幅（iPhone 14・Pixel 7）ではヘッダーが73pxから64pxに低くなり、その分盤面が広がる。PCの幅ではボタンの高さで決まるので変わらない。ページの`meta description`、構造化データ、描画前に出す説明文（`index.html`）は変えていない。
  - 「編み図」パネルのリンクを「iPhone・iPad版アプリ」「プライバシーポリシー」にし、「（App Store）」「（アクセス解析について）」を外した。リンク先と開き方は変わらない。
- 主なファイル: `src/App.tsx`、`src/styles.css`、`packages/editor-core/ui/EditorView.tsx`（`renderTitle`のコメント。Copilotのレビューで直した）、`docs/WEB_SYNC.md`
- テスト: `tests/e2e/seo.spec.ts`（ヘッダーに説明文がないこと、パネルのプライバシーポリシーのリンク名）と`tests/e2e/app-store-links.spec.ts`（パネルのアプリのリンク名）を更新した。
- 検証: `npm run typecheck`、`npm test`（96ファイル・1222件）、`npm run build`、`npm run check:dist`、`npm run test:e2e`（505件成功、8件は条件付きのスキップ）が通った。Playwright（WebKitのiPhone 14、ChromiumのPixel 7とデスクトップ）でヘッダーと「編み図」パネルを撮り、ヘッダーの高さを変更前と比べた。#529のマージ後に`main`を取り込み（`docs/WEB_SYNC.md`の同じ行の競合を、両方の変更を残して解消）、同じ5つを実行し直して通った（E2Eは508件成功、8件は条件付きのスキップ）。
- デプロイ影響: Pagesへ配信される。配信後に本番で、ヘッダーと「編み図」パネルの表示を確かめる。
