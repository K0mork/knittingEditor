# 2026-12-17 — 編集コントローラと編集画面を責務ごとに分ける

- 影響: 挙動は変えない（#411の一部）。`useEditorController`を、分析と進捗計測、道具の状態、パネル、編集と履歴、範囲の操作、編み図とブロックの管理、PNG/PDFの出力、`.knit`の書き出しと復元のフックに分け、自身はそれらを組み立てて従来と同じ返り値を返すだけにした。`EditorView`は受け取る`editor`を変えずに、道具列、貼付と範囲のツールバー、元に戻す・やり直す、ドロワーの枠、編み図とブロックのパネルを、必要な値だけを受け取る部品に分けた。`react/exhaustive-deps`の抑制は、進捗の基準を開き直す`useEffect`の1か所を`useEffectEvent`で不要にした。`ColorPicker`・`ExportControls`の2か所は、その場で書き換わる盤面を`revision`・`settledRevision`で数え直す設計で、外すと編集後に数え直さなくなるため残し、理由の文だけを直した。
- 主なファイル: `packages/editor-core/ui/useEditorController.ts`、`packages/editor-core/ui/EditorView.tsx`と、分けた先の同じディレクトリの`useEditorAnalytics.ts`・`useEditorTools.ts`・`useEditorPanel.ts`・`useEditCommands.ts`・`useSelectionCommands.ts`・`useDocumentCommands.ts`・`useExportCommands.ts`・`useBackupCommands.ts`・`reportFailure.ts`・`EditorToolbar.tsx`・`SelectionToolbars.tsx`・`HistoryButtons.tsx`・`EditorDrawer.tsx`・`DocumentsPanel.tsx`・`BlocksPanel.tsx`
- テスト: 既存のテストは変えずに通した。背景色を変えても進捗の基準を開き直さず、編み図を切り替えると開き直すことを確かめるテストを`useEditorController.progress.test.tsx`に、共通にした失敗の通知の単体テストを`reportFailure.test.ts`に足した。
- 検証:
  - 手元（Node 26.8.1）で`npm run typecheck`、`npm run lint`、`npm test`（99ファイル・1263件）、`npm run build`、`npm run check:dist`、iOS Webの`tsc -p tsconfig.app.json --noEmit`と`vitest run --config vite.config.ts`（21ファイル・165件）、`npm run test:e2e`（3プロジェクトで532件成功・8件スキップ）が成功した。`stored-chart-preservation.spec.ts`も3プロジェクトで成功した。変更前の`origin/main`でも`npm run test:e2e`は532件成功・8件スキップだった。
  - `origin/main`と突き合わせ、`useEditorController`の返り値の各メンバーとその同一性、画面の文言、分析イベント、フックとeffectの順序、`EditorView`のDOMが変わっていないことを確かめた。
  - 手元で実行していないこと: SimulatorでのiOSのテスト。共通コードだけの変更なので、マージ後のFull iOS validationで確かめる。
- デプロイ影響: Pagesへ配信されるが、挙動は変わらない。配信後に、編集画面で描く・範囲を選んでコピーする・各パネルを開く・PNGを保存する操作が従来どおりできることを確かめる。
