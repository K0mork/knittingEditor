# 2026-12-23 — mainの変更をfeat/proに取り込む

- 影響: `main`の画面の部品と文言の整理（#587）と、iOS 1.2.3の版番号と新機能の文（#583）を`feat/pro`に入れた。編み進めモード・購入と復元の動きは変えていない。
- 競合の解消:
  - `useEditCommands.ts`・`useSelectionCommands.ts`・`useEditorController.ts`: 編み進めモードで編集を止める`locked`（`feat/pro`）と、元に戻す・やり直す・貼付の結果を読み上げだけで伝える`announce`（`main`）を両方残した。自動保存の失敗で通知を出さない`saveErrorMessage`は`main`にそろえた。
  - `ios/Web/src/App.tsx`: `main`がなくした物理キーボードの判定（`noteHardwareKeyboard`）を外し、編み進めモードの間のメニュー操作の案内は残した。
- 主なファイル: 上の4つ
- テスト: 追加なし。両方のブランチのテストをそのまま使う。
- 検証: 手元（Node 26.8.1）で`npm run typecheck`、`npm run lint`、`npm test`（115ファイル・1406件）、`npm run build`、`npm run check:dist`、`npm run test:e2e`（3プロジェクトで548件成功・8件スキップ）、iOS版Webの`tsc -p tsconfig.app.json --noEmit`と`vitest run --config vite.config.ts`（27ファイル・238件）、`ios/scripts/check-app-store-docs.sh`、`node scripts/check-pr-smoke-ui-tests.mjs`が成功した。Simulatorのテストは手元では流さず、PRのCIと、PRのブランチで流すFull iOS validationに任せる。
- デプロイ影響: なし。`feat/pro`はPagesにもアプリにも配信されない。
