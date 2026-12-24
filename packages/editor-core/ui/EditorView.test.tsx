import 'fake-indexeddb/auto';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorAnalytics } from '../analytics';
import { Board } from '../model/Board';
import { SAVE_RESULT_UNKNOWN, type EditorPlatform } from '../platform';
import { deleteBlock, initializeStorage, listBlocks, saveBlock, type ChartDocument } from '../storage/database';
import { EditorView, GESTURE_HINT_DURATION_MS, watchHeaderLayout, type EditorViewProps } from './EditorView';
import { saveErrorMessage, useEditorController, type EditorControllerOptions } from './useEditorController';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  // jsdomにはResizeObserverとCanvas描画が無い。盤面の描画はこのテストの対象外。
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

beforeEach(async () => {
  // database.tsは接続を保持するため、DBを削除せず全ストアを空にする。
  await initializeStorage();
  const request = indexedDB.open('knitting-editor-v2');
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    const transaction = db.transaction(['documents', 'blocks', 'settings'], 'readwrite');
    for (const store of ['documents', 'blocks', 'settings']) transaction.objectStore(store).clear();
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
});

/** `act`の中では描画がまとめて反映されるので、区切りながら条件が満たされるまで待つ。 */
async function waitUntil(condition: () => boolean) {
  for (let attempt = 0; attempt < 100 && !condition(); attempt++) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  }
  expect(condition()).toBe(true);
}

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
});

/** 画面の向きを変えたことにする。リサイズの通知まで行う。 */
function setScreen(orientation: 'portrait' | 'landscape') {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: orientation === 'landscape' ? 844 : 390 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: orientation === 'landscape' ? 390 : 844 });
  act(() => { window.dispatchEvent(new Event('resize')); });
}

async function renderEditor(
  options: Partial<EditorControllerOptions> = {},
  view: Partial<Omit<EditorViewProps, 'editor'>> = {},
) {
  const platform: EditorPlatform = { saveFile: vi.fn(async () => SAVE_RESULT_UNKNOWN) };
  const controllerOptions: EditorControllerOptions = {
    initialize: async () => ({ ...await initializeStorage(), blocks: await listBlocks() }),
    platform,
    askText: async () => null,
    askConfirm: async () => false,
    ...options,
  };
  let latest!: ReturnType<typeof useEditorController>;
  let setView!: (next: Partial<Omit<EditorViewProps, 'editor'>>) => void;
  function Host() {
    const editor = useEditorController(controllerOptions);
    const [currentView, updateView] = useState<Partial<Omit<EditorViewProps, 'editor'>>>(view);
    setView = (next) => updateView((current) => ({ ...current, ...next }));
    latest = editor;
    return <EditorView
      editor={editor}
      renderTitle={(status) => <div className="app-title"><h1>題字</h1><p data-testid="status">{status}</p></div>}
      backupNote="案内"
      {...currentView}
    />;
  }
  const container = document.createElement('div');
  document.body.append(container);
  let root!: Root;
  await act(async () => {
    root = createRoot(container);
    root.render(<Host />);
  });
  // 初期化はIndexedDBを読むので、表示が切り替わるまで待つ。
  await waitUntil(() => container.querySelector('.app-shell') !== null);
  cleanup = async () => { await act(async () => root.unmount()); container.remove(); };
  const button = (label: string) => {
    const found = Array.from(container.querySelectorAll('button')).find((item) => item.textContent === label);
    if (!found) throw new Error(`button not found: ${label}`);
    return found;
  };
  const click = async (label: string) => { await act(async () => { button(label).click(); }); };
  const notify: ReturnType<typeof useEditorController>['notices']['notify'] = (...args) => latest.notices.notify(...args);
  const unmount = async () => {
    const run = cleanup;
    cleanup = undefined;
    await run?.();
  };
  return { container, platform, button, click, notify, editor: () => latest, unmount, setView };
}

describe('EditorView', () => {
  it('adds a button to a toast only when the notification carries an action', async () => {
    const { container, notify } = await renderEditor();
    const run = vi.fn();
    await act(async () => notify('写真に保存できませんでした。', { label: 'やり方を見る', run }));
    const toast = container.querySelector('.toast')!;
    expect(toast.getAttribute('role')).toBe('status');
    expect(toast.textContent).toBe('写真に保存できませんでした。やり方を見る');
    const action = toast.querySelector<HTMLButtonElement>('button.toast-action')!;
    expect(action.type).toBe('button');
    await act(async () => { action.click(); });
    expect(run).toHaveBeenCalledOnce();

    // 次の通知は、前の通知のボタンを引き継がない。
    await act(async () => notify('編み図を複製しました'));
    expect(container.querySelector('.toast')?.textContent).toBe('編み図を複製しました');
    expect(container.querySelector('.toast-action')).toBeNull();
  });

  it('shows stitch width in stitches and height in rows', async () => {
    const { container } = await renderEditor();
    await act(async () => { container.querySelector<HTMLButtonElement>('.stitch-tool')!.click(); });
    const size = (name: string) => [...container.querySelectorAll('.stitch-option')]
      .find((item) => item.querySelector('.stitch-option-name')?.textContent === name)?.querySelector('small')?.textContent;
    expect(size('すべり目')).toBe('2段×1目');
    expect(size('右上3目交差')).toBe('1段×6目');
  });

  it('shows both units for a rectangular block and preserves document size order', async () => {
    const block = { id: 'size-units-block', name: '寸法確認', rows: 2, cols: 5, anchors: [], createdAt: Date.now() };
    await saveBlock(block);
    try {
      const { container, click } = await renderEditor();
      await click('ブロック');
      const row = [...container.querySelectorAll('.block-list > div')].find((item) => item.textContent?.startsWith(block.name));
      expect(row?.querySelector('small')?.textContent).toBe('2段×5目');
      await click('閉じる');
      await click('編み図');
      expect(container.querySelector('.document-list')?.textContent).toContain('150段×60目');
    } finally {
      await deleteBlock(block.id);
    }
  });

  it('renders the host title around the document status and reports analytics', async () => {
    const analytics: EditorAnalytics = { track: vi.fn(), trackFirstEdit: vi.fn() };
    const { container, click } = await renderEditor({ analytics });

    expect(container.querySelector('h1')?.textContent).toBe('題字');
    expect(container.querySelector('[data-testid="status"]')?.textContent).toBe('新しい編み図、保存済み');
    expect(container.querySelector('footer')).toBeNull();
    expect(analytics.track).toHaveBeenCalledWith('editor_ready', { document_count_bucket: '1' });

    await click('盤面');
    expect(container.querySelector('#app-drawer-title')?.textContent).toBe('盤面設定');
    expect(analytics.track).toHaveBeenCalledWith('feature_opened', { feature_name: 'grid' });
  });

  it('keeps the measured header height for the drawer when text grows', async () => {
    const callbacks: ResizeObserverCallback[] = [];
    class TestResizeObserver {
      constructor(callback: ResizeObserverCallback) { callbacks.push(callback); }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', TestResizeObserver);
    let headerHeight = 74;
    const rect = (height: number) => ({
      x: 0, y: 0, width: 390, height, top: 0, right: 390, bottom: height, left: 0, toJSON: () => ({}),
    }) as DOMRect;
    const original = HTMLElement.prototype.getBoundingClientRect;
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('app-header') ? rect(headerHeight) : original.call(this);
    });
    try {
      const { container } = await renderEditor();
      const shell = container.querySelector<HTMLElement>('.app-shell')!;
      expect(shell.style.getPropertyValue('--app-header-height')).toBe('74px');

      // Dynamic Typeでヘッダーが伸びたら、パネルの開始位置も測り直す。
      headerHeight = 168;
      // 盤面のCanvasもResizeObserverを使うので、登録された監視すべてを動かす。
      act(() => { for (const callback of callbacks) callback([], {} as ResizeObserver); });
      expect(shell.style.getPropertyValue('--app-header-height')).toBe('168px');
    } finally {
      rectSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('switches to the large-text layout at a 21px root and back', async () => {
    document.documentElement.style.fontSize = '16px';
    const { container, unmount } = await renderEditor();
    try {
      const shell = container.querySelector<HTMLElement>('.app-shell')!;
      expect(shell.hasAttribute('data-large-text'), '既定の16pxでは大きな文字のレイアウトにしない').toBe(false);

      // Dynamic TypeのxxL（21px）から切り替える。40px（AX3）でも同じ。
      document.documentElement.style.fontSize = '20px';
      act(() => { window.dispatchEvent(new Event('resize')); });
      expect(shell.hasAttribute('data-large-text'), '20pxではまだ切り替えない').toBe(false);

      document.documentElement.style.fontSize = '21px';
      act(() => { window.dispatchEvent(new Event('resize')); });
      expect(shell.hasAttribute('data-large-text'), '21pxで切り替える').toBe(true);

      document.documentElement.style.fontSize = '40px';
      act(() => { window.dispatchEvent(new Event('resize')); });
      expect(shell.getAttribute('data-large-text'), 'AX3でも切り替えたまま').toBe('');

      // 文字サイズを戻したら、元の1行レイアウトへ戻す。
      document.documentElement.style.fontSize = '16px';
      act(() => { window.dispatchEvent(new Event('resize')); });
      expect(shell.hasAttribute('data-large-text'), '既定へ戻したら属性を外す').toBe(false);
    } finally {
      await unmount();
      document.documentElement.style.fontSize = '';
    }
  });

  it('falls back to window resize when ResizeObserver is unavailable', () => {
    document.documentElement.style.fontSize = '16px';
    const shell = document.createElement('div');
    const header = document.createElement('header');
    shell.append(header);
    document.body.append(shell);
    vi.stubGlobal('ResizeObserver', undefined);
    try {
      const stop = watchHeaderLayout(header, shell);
      expect(shell.hasAttribute('data-large-text')).toBe(false);

      document.documentElement.style.fontSize = '40px';
      window.dispatchEvent(new Event('resize'));
      expect(shell.hasAttribute('data-large-text'), 'resizeだけで大きな文字に追従する').toBe(true);

      stop();
      document.documentElement.style.fontSize = '16px';
      window.dispatchEvent(new Event('resize'));
      // 後片付けのあとは、resizeが来ても変えない。
      expect(shell.hasAttribute('data-large-text'), '後片付け後は監視しない').toBe(true);
    } finally {
      shell.remove();
      document.documentElement.style.fontSize = '';
      vi.unstubAllGlobals();
    }
  });

  it('disconnects the header observer on unmount', async () => {
    const disconnect = vi.fn();
    class TestResizeObserver {
      constructor(_callback: ResizeObserverCallback) {}
      observe() {}
      unobserve() {}
      disconnect() { disconnect(); }
    }
    vi.stubGlobal('ResizeObserver', TestResizeObserver);
    document.documentElement.style.fontSize = '16px';
    try {
      const { unmount } = await renderEditor();
      expect(disconnect).not.toHaveBeenCalled();
      await unmount();
      expect(disconnect).toHaveBeenCalled();
    } finally {
      document.documentElement.style.fontSize = '';
      vi.unstubAllGlobals();
    }
  });

  it('keeps the save status outside the chart-name clamp', async () => {
    const { container } = await renderEditor();
    const name = container.querySelector('.app-document-name-text')!;
    const status = container.querySelector('.app-document-status')!;
    expect(name.textContent).toBe('新しい編み図');
    expect(name.contains(status), '保存状態は名前のクランプの外にある').toBe(false);
    // 読み上げ用の「、保存済み」は従来どおり名前と同じ要素の中に残す。
    expect(name.parentElement?.textContent).toContain('、保存済み');
  });

  it('switches the canvas mode from the tool buttons', async () => {
    const { container, button, click } = await renderEditor();

    await click('線');
    expect(button('線').getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.gesture-hint')?.textContent).toContain('ドラッグ：線');
    await click('消す');
    expect(button('消す').getAttribute('aria-pressed')).toBe('true');
    expect(button('描く').getAttribute('aria-pressed')).toBe('false');
    // jsdomはタッチ端末として振る舞わないので、マウス向けのヒントになる。
    expect(container.querySelector('.gesture-hint')?.textContent).toMatch(/^ドラッグ：消去　ホイール：移動　(Ctrl|⌘)＋ホイール：拡大$/);
  });

  it('picks a color used in the chart and returns to drawing', async () => {
    const board = new Board(4, 4);
    board.place(0, 0, 'knit', '#264653');
    board.place(0, 1, 'knit', '#264653');
    board.place(1, 0, 'purl', '#f4a261');
    const document: ChartDocument = {
      id: 'used-colors', name: '配色', rows: board.rows, cols: board.cols,
      cells: board.cells.slice().buffer as ArrayBuffer, createdAt: 1, updatedAt: 1,
    };
    const { container, button, click } = await renderEditor({ initialize: async () => ({ documents: [document], activeId: document.id, blocks: [] }) });
    const colorButton = () => container.querySelector<HTMLButtonElement>('.color-tool')!;
    expect(colorButton().getAttribute('aria-label')).toBe('記号の色を選ぶ（現在：赤 #d33c32）');

    await click('消す');
    await act(async () => { colorButton().click(); });
    const dialog = container.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-labelledby')).toBe('color-picker-title');
    const swatches = Array.from(dialog.querySelectorAll<HTMLButtonElement>('.used-color'));
    expect(swatches.map((item) => item.getAttribute('aria-label'))).toEqual(['青緑 #264653、記号2個', 'オレンジ #f4a261、記号1個']);
    expect(swatches.every((item) => item.getAttribute('aria-pressed') === 'false')).toBe(true);

    await act(async () => { swatches[1].click(); });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(colorButton().getAttribute('aria-label')).toBe('記号の色を選ぶ（現在：オレンジ #f4a261）');
    expect(button('描く').getAttribute('aria-pressed')).toBe('true');

    await act(async () => { colorButton().click(); });
    expect(container.querySelector('.used-color.selected')?.getAttribute('aria-label')).toBe('オレンジ #f4a261、記号1個');
  });

  it('shows an empty used-color list and keeps the custom color picker', async () => {
    const { container } = await renderEditor();
    await act(async () => { container.querySelector<HTMLButtonElement>('.color-tool')!.click(); });
    const dialog = container.querySelector('[role="dialog"]')!;
    expect(dialog.querySelectorAll('.used-color')).toHaveLength(0);
    expect(dialog.textContent).toContain('まだ記号を置いていません。');
    const input = dialog.querySelector<HTMLInputElement>('input[type="color"]')!;
    expect(input.value).toBe('#d33c32');
  });

  it('describes the limited color list as descending stitch usage', async () => {
    const board = new Board(5, 5);
    for (let index = 0; index < 25; index++) board.place(Math.floor(index / 5), index % 5, 'knit', `#${(index + 1).toString(16).padStart(6, '0')}`);
    const document: ChartDocument = {
      id: 'many-colors', name: '色の順序', rows: 5, cols: 5,
      cells: board.cells.slice().buffer as ArrayBuffer, createdAt: 1, updatedAt: 1,
    };
    const { container } = await renderEditor({ initialize: async () => ({ documents: [document], activeId: document.id, blocks: [] }) });
    await act(async () => { container.querySelector<HTMLButtonElement>('.color-tool')!.click(); });
    expect(container.querySelector('.color-picker-note')?.textContent).toBe('記号の多い順に24色を表示しています。ほかに1色あります。');
  });

  it('hides the gesture hint about ten seconds after opening', async () => {
    // IndexedDBのテスト実装が使うsetImmediateなどは本物のまま動かし、ヒントのタイマーだけを進める。
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { container } = await renderEditor();
      const hint = () => container.querySelector('.gesture-hint');
      expect(hint()?.classList.contains('is-hidden')).toBe(false);
      await act(async () => { vi.advanceTimersByTime(GESTURE_HINT_DURATION_MS - 1_000); });
      expect(hint()?.classList.contains('is-hidden')).toBe(false);
      await act(async () => { vi.advanceTimersByTime(1_000); });
      expect(hint()?.classList.contains('is-hidden')).toBe(true);
      expect(hint()?.getAttribute('aria-hidden')).toBe('true');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows only the paste band when choosing a block or restarting paste', async () => {
    const block = { id: 'paste-prompt-block', name: '貼り付け案内ブロック', rows: 1, cols: 1, anchors: [], createdAt: Date.now() };
    await saveBlock(block);
    try {
      const { container, click } = await renderEditor();
      await click('ブロック');
      const blockButton = Array.from(container.querySelectorAll<HTMLButtonElement>('.block-list button'))
        .find((item) => item.textContent?.startsWith(block.name));
      await act(async () => { blockButton!.click(); });
      const expectBandWithoutToast = () => {
        expect(container.querySelector('.paste-actions')?.textContent).toContain('貼付中：左上にするマスをクリック');
        expect(container.querySelector('.toast')).toBeNull();
      };
      expectBandWithoutToast();
      await click('やめる');
      await click('貼付');
      expectBandWithoutToast();
      for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
        await click('やめる');
        await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ...modifier })); });
        expectBandWithoutToast();
      }
    } finally {
      await deleteBlock(block.id);
    }
  });

  it('shows only the paste band when copying a selection and preserves result notices', async () => {
    const { container, click, editor } = await renderEditor();
    await act(async () => { editor().range.setSelection({ top: 0, left: 0, bottom: 0, right: 0 }); });
    await click('コピー');
    expect(container.querySelector('.paste-actions')?.textContent).toContain('貼付中：左上にするマスをクリック');
    expect(container.querySelector('.toast')).toBeNull();
    await act(async () => { editor().range.handlePasteComplete(false); });
    expect(container.querySelector('.toast')?.textContent).toBe('盤面からはみ出すため貼付できません');
    expect(container.querySelector('.paste-actions')).not.toBeNull();
    await act(async () => { editor().range.handlePasteComplete(true); });
    // 結果は盤面に見えているので、読み上げだけで伝える。
    expect(container.querySelector('.toast')).toBeNull();
    expect([...container.querySelectorAll('.visually-hidden[role="status"]')].map((item) => item.textContent)).toContain('ブロックを貼付しました');
    // 続けて貼れるよう、貼付のあとも貼付中のまま。
    expect(container.querySelector('.paste-actions')).not.toBeNull();
  });

  it('words the paste band for the input that was used last', async () => {
    const { container, click, editor } = await renderEditor();
    await act(async () => { editor().range.setSelection({ top: 0, left: 0, bottom: 0, right: 0 }); });
    await click('コピー');
    const band = () => container.querySelector('.paste-actions > span')?.textContent;
    expect(band()).toBe('貼付中：左上にするマスをクリック');
    await act(async () => { window.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' })); });
    expect(band()).toBe('貼付中：左上にするマスをタップ');
    await act(async () => { window.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse' })); });
  });

  it('marks the toolbar once a copied block can be pasted', async () => {
    const { container, click, editor } = await renderEditor();
    const toolbar = () => container.querySelector('.primary-tools')!;
    expect(toolbar().classList.contains('has-paste')).toBe(false);
    await act(async () => { editor().range.setSelection({ top: 0, left: 0, bottom: 0, right: 0 }); });
    await click('コピー');
    await click('やめる');
    // 貼付中をやめても、コピーしたブロックがある間は貼付ボタンと一緒に残る。
    expect(toolbar().classList.contains('has-paste')).toBe(true);
    expect(toolbar().querySelector('button:last-child')?.textContent).toBe('貼付');
  });

  it('keeps the paste band after notices expire and lets the user stop', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const block = { id: 'paste-band', name: '帯の確認', rows: 1, cols: 1, anchors: [], createdAt: 1 };
      const { container, click, button } = await renderEditor({
        initialize: async () => ({ ...await initializeStorage(), blocks: [block] }),
      });
      await click('ブロック');
      await act(async () => { container.querySelector<HTMLButtonElement>('.block-list button')!.click(); });
      expect(container.querySelector('.paste-actions')?.textContent).toContain('貼付中：左上にするマスをクリック');
      expect(container.querySelector('.toast')).toBeNull();
      await act(async () => { vi.advanceTimersByTime(15_000); });
      expect(container.querySelector('.toast')).toBeNull();
      expect(container.querySelector('.gesture-hint')?.getAttribute('aria-hidden')).toBe('true');
      expect(container.querySelector('.paste-actions')).not.toBeNull();
      await click('やめる');
      expect(container.querySelector('.paste-actions')).toBeNull();
      expect(button('描く').getAttribute('aria-pressed')).toBe('true');
      expect(container.querySelector('canvas')?.getAttribute('aria-label')).toContain('描画モード');
    } finally {
      vi.useRealTimers();
    }
  });

  it('deletes a saved block only after the user confirms', async () => {
    const block = { id: 'confirm-block-delete', name: '削除確認ブロック', rows: 1, cols: 1, anchors: [], createdAt: Date.now() };
    await saveBlock(block);
    try {
      const askConfirm = vi.fn(async () => false);
      const { container, click } = await renderEditor({ askConfirm });
      const deleteButton = () => Array.from(container.querySelectorAll('.block-list > div'))
        .find((row) => row.textContent?.startsWith(block.name))
        ?.querySelector<HTMLButtonElement>('button:last-child');

      await click('ブロック');
      await act(async () => { deleteButton()!.click(); });
      expect(askConfirm).toHaveBeenCalledWith('ブロック「削除確認ブロック」を削除しますか？', { destructive: true });
      expect((await listBlocks()).some((item) => item.id === block.id)).toBe(true);
      expect(deleteButton()).toBeDefined();

      askConfirm.mockResolvedValue(true);
      await act(async () => { deleteButton()!.click(); });
      await waitUntil(() => deleteButton() === undefined);
      expect((await listBlocks()).some((item) => item.id === block.id)).toBe(false);
    } finally {
      await deleteBlock(block.id);
    }
  });

  it('shows all backup actions in the save panel', async () => {
    const { container, click, button } = await renderEditor();
    await click('出力');
    expect(container.querySelector('#app-drawer-title')?.textContent).toBe('出力');
    for (const label of ['この編み図を書き出す', '全データを書き出す', 'バックアップから復元']) expect(button(label)).toBeDefined();
    await click('閉じる');
    expect(container.querySelector('#app-drawer-title')).toBeNull();
  });

  it('hands the current chart backup to the platform', async () => {
    const { platform, click } = await renderEditor();

    await click('出力');
    await click('この編み図を書き出す');
    await waitUntil(() => vi.mocked(platform.saveFile).mock.calls.length > 0);
    const [blob, filename] = vi.mocked(platform.saveFile).mock.calls[0];
    expect(filename).toBe('新しい編み図.knit');
    expect(blob.type).toBe('application/gzip');
  });

  it('shows the host note after the chart list only when the host passes one', async () => {
    const withNote = await renderEditor({}, { documentsNote: <a href="/privacy/">ポリシー</a> });
    await withNote.click('編み図');
    const note = withNote.container.querySelector('#app-drawer .documents-note');
    expect(note?.querySelector('a')?.getAttribute('href')).toBe('/privacy/');
    expect(note?.previousElementSibling?.classList.contains('document-list')).toBe(true);
    await cleanup?.();
    cleanup = undefined;

    const withoutNote = await renderEditor();
    await withoutNote.click('編み図');
    expect(withoutNote.container.querySelector('#app-drawer .document-list')).not.toBeNull();
    expect(withoutNote.container.querySelector('.documents-note')).toBeNull();
  });

  it('lets the host take over the restore request before opening the file picker', async () => {
    const requestRestore = vi.fn(() => true);
    const { container, click } = await renderEditor({}, { requestRestore });
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const pick = vi.spyOn(input, 'click');

    await click('出力');
    await click('バックアップから復元');
    expect(requestRestore).toHaveBeenCalledOnce();
    expect(pick).not.toHaveBeenCalled();

    requestRestore.mockReturnValue(false);
    await click('バックアップから復元');
    expect(pick).toHaveBeenCalledOnce();
  });

  it('undoes grid changes and forgets the history when another chart opens', async () => {
    const { container, button, click } = await renderEditor({ askText: async () => '別の編み図' });
    const boardLabel = () => container.querySelector('canvas')?.getAttribute('aria-label') ?? '';
    const undo = container.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]')!;
    const redo = container.querySelector<HTMLButtonElement>('button[aria-label="やり直す"]')!;
    expect(undo.disabled).toBe(true);
    expect(redo.disabled).toBe(true);

    await click('盤面');
    await click('上に段');
    expect(boardLabel()).toContain('151段');
    expect(undo.disabled).toBe(false);

    await act(async () => { undo.click(); });
    expect(boardLabel()).toContain('150段');
    expect(undo.disabled).toBe(true);
    expect(redo.disabled).toBe(false);
    // 結果は盤面に見えているので、読み上げだけで伝える。
    expect(container.querySelector('.toast')).toBeNull();
    expect([...container.querySelectorAll('.visually-hidden[role="status"]')].map((item) => item.textContent)).toContain('元に戻しました');

    await act(async () => { redo.click(); });
    expect(boardLabel()).toContain('151段');
    expect(undo.disabled).toBe(false);

    await click('閉じる');
    await click('編み図');
    await click('新しい編み図');
    await waitUntil(() => container.querySelector('[data-testid="status"]')?.textContent?.startsWith('別の編み図') ?? false);
    expect(undo.disabled).toBe(true);
    expect(redo.disabled).toBe(true);
    expect(button('描く')).toBeDefined();
  });
});

describe('EditorView knitting mode', () => {
  const canvasPointer = async (container: HTMLElement, type: string, x: number, y: number, button = 0) => {
    const canvas = container.querySelector('canvas')!;
    canvas.setPointerCapture = () => {};
    await act(async () => {
      const event = new Event(type, { bubbles: true });
      Object.assign(event, { pointerId: 1, clientX: x, clientY: y, pointerType: 'touch', button });
      canvas.dispatchEvent(event);
    });
  };

  it('offers the entry only when the host passes knitting', async () => {
    const web = await renderEditor();
    expect(web.container.querySelector('.action-bar')?.textContent).not.toContain('編む');
    await web.unmount();

    const ios = await renderEditor({}, { knitting: {} });
    // 狭い画面で操作メニューを1段に収めるCSS（`.action-bar:has(> .knit-entry)`）の目印。
    expect(ios.button('編む').classList.contains('knit-entry')).toBe(true);
    expect(ios.button('編む').parentElement?.classList.contains('action-bar')).toBe(true);
  });

  it('hides editing, locks the board and history, and returns to the previous mode', async () => {
    const onActiveChange = vi.fn();
    const { container, button, click, editor } = await renderEditor({}, { knitting: { onActiveChange } });
    const boardLabel = () => container.querySelector('canvas')?.getAttribute('aria-label') ?? '';
    // 履歴を1件作り、範囲を選んでから入る。
    await click('盤面');
    await click('上に段');
    await click('閉じる');
    await click('範囲');
    await act(async () => { editor().range.setSelection({ top: 0, left: 0, bottom: 1, right: 1 }); });
    expect(editor().session.canUndo).toBe(true);
    expect(onActiveChange).toHaveBeenLastCalledWith(false);

    await click('編む');
    await waitUntil(() => container.querySelector('.action-bar')?.textContent === '編集に戻る全画面');
    expect(onActiveChange).toHaveBeenLastCalledWith(true);
    expect(container.querySelector('.primary-tools')).toBeNull();
    expect(container.querySelector('.header-document')).toBeNull();
    expect(container.querySelector('button[aria-label="元に戻す"]')).toBeNull();
    expect(container.querySelector('canvas')?.classList.contains('mode-knit')).toBe(true);
    expect(container.querySelector('.gesture-hint')?.textContent).toMatch(/^ドラッグ・ホイール：移動/);
    expect(editor().range.selection).toBeUndefined();

    // 盤面のタップ・右クリック、キーボードとメニューの履歴操作、コピー・貼付・消去のキーは何もしない。
    const labelBefore = boardLabel();
    expect(labelBefore).toBe('編み図編集盤面。151段、60目。記号0個。編み進めモード。1段目を編んでいます');
    const revision = editor().session.revision;
    await canvasPointer(container, 'pointerdown', 75, 75);
    await canvasPointer(container, 'pointerup', 75, 75);
    await canvasPointer(container, 'pointerdown', 75, 75, 2);
    await canvasPointer(container, 'pointerup', 75, 75, 2);
    for (const init of [{ key: 'z', metaKey: true }, { key: 'z', ctrlKey: true, shiftKey: true }, { key: 'y', ctrlKey: true }, { key: 'v', metaKey: true }, { key: 'Backspace' }]) {
      await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', init)); });
    }
    await act(async () => { editor().edits.undo(); editor().edits.redo(); editor().range.eraseSelection(); });
    expect(boardLabel()).toBe(labelBefore);
    expect(editor().session.revision).toBe(revision);
    expect(editor().session.canUndo).toBe(true);
    expect(editor().session.dirty).toBe(false);
    expect(editor().tools.mode).toBe('select');

    await click('編集に戻る');
    expect(onActiveChange).toHaveBeenLastCalledWith(false);
    expect(button('範囲').getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('canvas')?.classList.contains('mode-select')).toBe(true);
    const undo = container.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]')!;
    expect(undo.disabled).toBe(false);
    await act(async () => { undo.click(); });
    expect(boardLabel()).toContain('150段');
  });

  it('commits an unfinished stroke and saves before entering, then cancels paste', async () => {
    const { container, click, editor } = await renderEditor({ autosaveDelayMs: 60_000 }, { knitting: {} });
    await act(async () => { editor().range.startPaste(editor().session.board!.createBlock({ top: 0, left: 0, bottom: 0, right: 0 }, '貼付')); });
    expect(editor().tools.mode).toBe('paste');
    // 指を離す前の書き換え（`onEditEnd`をまだ受けていない）。
    await act(async () => {
      editor().session.board!.place(0, 0, 'knit', '#123456');
      editor().edits.strokeChanged();
    });
    expect(editor().session.dirty).toBe(true);
    expect(editor().session.canUndo).toBe(false);

    await click('編む');
    await waitUntil(() => container.querySelector('.action-bar')?.textContent === '編集に戻る全画面');
    expect(editor().session.dirty).toBe(false);
    expect(editor().session.canUndo).toBe(true);
    expect(container.querySelector('.paste-actions')).toBeNull();

    await click('編集に戻る');
    expect(editor().tools.mode).toBe('draw');
  });

  it('ignores Ctrl/Cmd+V in knitting mode for a block copied before entering and keeps the tool mode', async () => {
    const { container, click, editor } = await renderEditor({}, { knitting: {} });
    const board = editor().session.board!;
    await act(async () => {
      board.place(0, 0, 'knit', '#123456');
      editor().edits.changed();
      editor().range.setSelection({ top: 0, left: 0, bottom: 0, right: 0 });
    });
    await act(async () => { editor().range.copySelection(); });
    expect(editor().tools.mode).toBe('paste');
    await click('編む');
    await waitUntil(() => container.querySelector('.knit-row-controls') !== null);
    expect(editor().tools.mode).toBe('draw');
    const before = board.valueAt(0, 0);
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ...modifier })); });
    }
    await click('編集に戻る');
    expect(editor().tools.mode).toBe('draw');
    expect(board.valueAt(0, 0)).toBe(before);
    expect(container.querySelector('.paste-actions')).toBeNull();
  });
});

describe('EditorView knit rows', () => {
  const enterKnitting = async (options: Partial<EditorControllerOptions> = {}) => {
    const ui = await renderEditor({ knitAccess: 'pro', ...options }, { knitting: {} });
    await ui.click('編む');
    await waitUntil(() => ui.container.querySelector('.knit-row-controls') !== null);
    const control = (label: string) => ui.container.querySelector<HTMLButtonElement>(`.knit-row-controls button[aria-label="${label}"]`)!;
    const current = () => ui.container.querySelector<HTMLButtonElement>('.knit-row-current')!;
    const announced = () => ui.container.querySelector('.knit-row-controls [role="status"]')?.textContent;
    const boardLabel = () => ui.container.querySelector('canvas')?.getAttribute('aria-label') ?? '';
    const press = async (label: string) => { await act(async () => { control(label).click(); }); };
    return { ...ui, control, current, announced, boardLabel, press };
  };

  it('shows the controls only while knitting and starts from the first row', async () => {
    const ui = await enterKnitting();
    expect(ui.current().textContent).toBe('1段 / 150段');
    expect(ui.current().getAttribute('aria-label')).toBe('1段目、全150段。段番号を入力して移動');
    expect(ui.announced()).toBe('1段目');
    expect(ui.boardLabel()).toContain('編み進めモード。1段目を編んでいます');
    // ボタンの意味が読み上げで分かる。端のボタンは押せる位置に残したまま無効と伝える。
    expect(ui.control('次の段へ').getAttribute('aria-disabled')).toBeNull();
    expect(ui.control('前の段へ').getAttribute('aria-disabled')).toBe('true');
    expect(ui.control('前の段へ').disabled).toBe(false);
    await ui.click('編集に戻る');
    expect(ui.container.querySelector('.knit-row-controls')).toBeNull();
    expect(ui.boardLabel()).not.toContain('段目を編んでいます');
  });

  it('steps rows with the buttons, stops at the ends and keeps the row until the chart changes', async () => {
    const ui = await enterKnitting();
    await ui.press('前の段へ');
    expect(ui.announced()).toBe('1段目');
    await ui.press('次の段へ');
    await ui.press('次の段へ');
    expect(ui.announced()).toBe('3段目');
    expect(ui.current().textContent).toBe('3段 / 150段');
    expect(ui.boardLabel()).toContain('3段目を編んでいます');
    await ui.press('前の段へ');
    expect(ui.announced()).toBe('2段目');

    // 編集に戻って入り直しても、同じ編み図なら段は残る。
    await ui.click('編集に戻る');
    await ui.click('編む');
    await waitUntil(() => ui.announced() === '2段目');
  });

  it('jumps to a typed row, asks with a number keyboard and explains a refused input', async () => {
    const answers = ['150', '０', '12段目', null];
    const askText = vi.fn(async () => answers.shift() ?? null);
    const ui = await enterKnitting({ askText });
    await act(async () => { ui.current().click(); });
    expect(askText).toHaveBeenLastCalledWith('何段目に移動しますか？（1〜150段）', '1', { inputMode: 'numeric' });
    await waitUntil(() => ui.announced() === '150段目');
    expect(ui.control('次の段へ').getAttribute('aria-disabled')).toBe('true');
    await act(async () => { ui.control('次の段へ').click(); });
    expect(ui.announced()).toBe('150段目');

    await act(async () => { ui.current().click(); });
    await waitUntil(() => ui.container.querySelector('.toast')?.textContent === '段番号は1〜150の整数で入力してください。');
    expect(ui.announced()).toBe('150段目');

    await act(async () => { ui.current().click(); });
    expect(askText).toHaveBeenLastCalledWith('何段目に移動しますか？（1〜150段）', '150', { inputMode: 'numeric' });
    await waitUntil(() => ui.announced() === '12段目');

    // キャンセルでは動かない。
    await act(async () => { ui.current().click(); });
    expect(askText).toHaveBeenCalledTimes(4);
    expect(ui.announced()).toBe('12段目');
  });

  it('shows a host entry note as the second line and lets the host intercept the entry press', async () => {
    const onEnter = vi.fn();
    const { container, click, editor } = await renderEditor({}, { knitting: { entryNote: '10段まで無料', onEnter } });
    const entry = container.querySelector<HTMLButtonElement>('button.knit-entry')!;
    expect(entry.textContent).toBe('編む10段まで無料');
    expect(entry.getAttribute('aria-label')).toBe('編む、10段まで無料');
    expect(entry.querySelector('.knit-entry-note')?.textContent).toBe('10段まで無料');
    await click('編む10段まで無料');
    expect(onEnter).toHaveBeenCalledOnce();
    expect(editor().knitting.active).toBe(false);
  });

  it('shows the trial note with the row controls but not in full screen', async () => {
    const { container, click, editor } = await renderEditor({ knitAccess: 'trial' }, { knitting: { trialNote: '無料体験：10段まで' } });
    await click('編む');
    await waitUntil(() => container.querySelector('.knit-row-controls') !== null);
    expect(container.querySelector('.knit-row-controls .knit-trial-note')?.textContent).toBe('無料体験：10段まで');
    await click('全画面');
    expect(container.querySelector('.knit-row-controls')).toBeNull();
    expect(container.querySelector('.knit-trial-note')).toBeNull();
    expect(editor().knitting.fullScreen.active).toBe(true);
  });

  it('locks every path from the tenth trial row to the eleventh without moving', async () => {
    const answers = ['10', '11'];
    const askText = vi.fn(async () => answers.shift() ?? null);
    const { container, click, editor } = await renderEditor({ knitAccess: 'trial', askText }, { knitting: {} });
    await click('編む');
    await waitUntil(() => container.querySelector('.knit-row-controls') !== null);
    const current = () => container.querySelector<HTMLButtonElement>('.knit-row-current')!;
    const control = (label: string) => container.querySelector<HTMLButtonElement>(`.knit-row-controls button[aria-label="${label}"]`)!;
    const announce = () => container.querySelector('.knit-row-controls [role="status"]')?.textContent;
    await act(async () => { current().click(); });
    await waitUntil(() => announce() === '10段目');
    // 長い盤面でも、10段目では∧を押せる表示のまま（押すと購入の案内を開く要求になる）。
    expect(control('次の段へ').getAttribute('aria-disabled')).toBeNull();
    await act(async () => { control('次の段へ').click(); });
    expect(announce()).toBe('10段目');
    expect(editor().knitting.row).toBe(10);
    expect(editor().knitting.lockedRow).toBe(11);
    // 閉じるまで要求を覚える。閉じたら忘れる。
    await act(async () => { editor().knitting.dismissLockedRow(); });
    expect(editor().knitting.lockedRow).toBeUndefined();
    await act(async () => { editor().knitting.nextRow(); });
    expect(editor().knitting.row).toBe(10);
    expect(editor().knitting.lockedRow).toBe(11);
    await act(async () => { editor().knitting.dismissLockedRow(); });
    await act(async () => { current().click(); });
    await waitUntil(() => editor().knitting.lockedRow === 11);
    expect(editor().knitting.row).toBe(10);
    await act(async () => { editor().knitting.dismissLockedRow(); });
    await click('全画面');
    const canvas = container.querySelector('canvas')!;
    canvas.setPointerCapture = () => {};
    Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 400 });
    await act(async () => {
      for (const type of ['pointerdown', 'pointerup']) {
        const event = new Event(type, { bubbles: true });
        Object.assign(event, { pointerId: 1, clientX: 400, clientY: 50, pointerType: 'touch', button: 0 });
        canvas.dispatchEvent(event);
      }
    });
    expect(editor().knitting.row).toBe(10);
    expect(editor().knitting.lockedRow).toBe(11);
  });
});

describe('saveErrorMessage', () => {
  it('notifies only when the user started the save, because the header and the band show the others', () => {
    expect(saveErrorMessage('manual')).toBe('変更を保存できませんでした。バックアップを書き出してください。');
    expect(saveErrorMessage('autosave')).toBeUndefined();
    expect(saveErrorMessage('background')).toBeUndefined();
  });
});

describe('EditorView knit full screen', () => {
  const tap = (canvas: HTMLCanvasElement, x: number) => act(async () => {
    for (const type of ['pointerdown', 'pointerup']) {
      const event = new Event(type, { bubbles: true });
      Object.assign(event, { pointerId: 1, clientX: x, clientY: 50, pointerType: 'touch', button: 0 });
      canvas.dispatchEvent(event);
    }
  });

  it('shows only the chart, steps rows by tapping either half and returns to knit mode', async () => {
    setScreen('portrait');
    const onFullScreenChange = vi.fn();
    const onOrientationChange = vi.fn();
    const { container, button, click, editor } = await renderEditor({}, { knitting: { onFullScreenChange, onOrientationChange, canFixOrientation: true } });
    await click('編む');
    await waitUntil(() => container.querySelector('.knit-row-controls') !== null);
    expect(onFullScreenChange.mock.calls).toEqual([[false]]);
    await click('全画面');
    expect(container.querySelector('.app-shell')?.classList.contains('knit-full-screen')).toBe(true);
    expect(onFullScreenChange).toHaveBeenLastCalledWith(true);
    expect(onOrientationChange).toHaveBeenLastCalledWith('portrait');
    expect(container.querySelector('.knit-row-controls')).toBeNull();
    expect(container.querySelector('.gesture-hint')?.textContent).toBe('左をタップ：前の段　右をタップ：次の段');

    const canvas = container.querySelector('canvas')!;
    canvas.setPointerCapture = () => {};
    Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 400 });
    await tap(canvas, 300);
    await tap(canvas, 300);
    expect(editor().knitting.row).toBe(3);
    await tap(canvas, 100);
    expect(editor().knitting.row).toBe(2);
    expect(container.querySelector('.canvas-wrap [role="status"]')?.textContent).toBe('2段目');
    // VoiceOverでは、左右の領域をボタンとして押せる。
    const labelled = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    await act(async () => labelled('次の段へ').click());
    expect(editor().knitting.row).toBe(3);
    await act(async () => labelled('前の段へ').click());
    expect(editor().knitting.row).toBe(2);

    await act(async () => labelled('全画面を終える').click());
    expect(container.querySelector('.app-shell')?.classList.contains('knit-full-screen')).toBe(false);
    expect(onFullScreenChange).toHaveBeenLastCalledWith(false);
    expect(onOrientationChange).toHaveBeenLastCalledWith(undefined);
    expect(editor().knitting.active).toBe(true);
    expect(editor().knitting.row).toBe(2);
    expect(button('編集に戻る')).toBeTruthy();
  });

  it('offers no turn button when the host cannot fix the orientation', async () => {
    const onFullScreenChange = vi.fn();
    const onOrientationChange = vi.fn();
    const { container, click, editor } = await renderEditor({}, { knitting: { onFullScreenChange, onOrientationChange } });
    await click('編む');
    await waitUntil(() => container.querySelector('.knit-row-controls') !== null);
    expect(container.querySelector('.action-bar')?.textContent).toBe('編集に戻る全画面');
    await click('全画面');
    expect(onFullScreenChange).toHaveBeenLastCalledWith(true);
    expect(onOrientationChange).toHaveBeenLastCalledWith(undefined);
    await act(async () => { editor().knitting.fullScreen.exit(); });
    expect(editor().knitting.fullScreen.active).toBe(false);
    expect(editor().knitting.active).toBe(true);
  });

  it('shows one 全画面 button and small icon buttons for the row side and turning the screen', async () => {
    setScreen('portrait');
    const { container, click } = await renderEditor({}, { knitting: { canFixOrientation: true } });
    await click('編む');
    await waitUntil(() => container.querySelector('.knit-row-controls') !== null);
    const nav = container.querySelector('.action-bar')!;
    const buttons = [...nav.querySelectorAll<HTMLButtonElement>('button')];
    expect(buttons.map((button) => button.getAttribute('aria-label') ?? button.textContent)).toEqual([
      '編集に戻る', '全画面', '段送りを左へ', '画面を横向きにする',
    ]);
    // アイコンは文字を持たず、読み上げと長押しの案内は`title`と同じ。
    for (const label of ['段送りを左へ', '画面を横向きにする']) {
      const icon = buttons.find((button) => button.getAttribute('aria-label') === label)!;
      expect(icon.textContent).toBe('');
      expect(icon.title).toBe(label);
      expect(icon.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      expect(icon.classList.contains('knit-action-icon')).toBe(true);
    }
  });

  it('switches the row controls between the right and left sides and stores only the left choice', async () => {
    window.localStorage.clear();
    setScreen('portrait');
    const first = await renderEditor({}, { knitting: { canFixOrientation: true } });
    await first.click('編む');
    await waitUntil(() => first.container.querySelector('.knit-row-controls') !== null);
    const side = (label: string) => first.container.querySelector<HTMLButtonElement>(`.action-bar button[aria-label="${label}"]`);
    const controls = () => first.container.querySelector('.knit-row-controls')!;
    expect(controls().getAttribute('data-side')).toBe('right');
    expect(first.container.querySelector('.workspace')?.classList.contains('knit-controls-left')).toBe(false);
    expect(side('段送りを左へ')?.title).toBe('段送りを左へ');

    await act(async () => { side('段送りを左へ')!.click(); });
    expect(controls().getAttribute('data-side')).toBe('left');
    expect(first.container.querySelector('.workspace')?.classList.contains('knit-controls-left')).toBe(true);
    expect(window.localStorage.getItem('knitting-editor:knit-controls-side')).toBe('left');
    expect(side('段送りを右へ')?.title).toBe('段送りを右へ');

    // 入り直しても、開き直しても選んだ側のまま。右へ戻すと保存した印を消す。
    await first.click('編集に戻る');
    await first.click('編む');
    await waitUntil(() => first.container.querySelector('.knit-row-controls') !== null);
    expect(controls().getAttribute('data-side')).toBe('left');
    await first.unmount();
    const second = await renderEditor({}, { knitting: { canFixOrientation: true } });
    await second.click('編む');
    await waitUntil(() => second.container.querySelector('.knit-row-controls') !== null);
    expect(second.container.querySelector('.knit-row-controls')?.getAttribute('data-side')).toBe('left');
    await act(async () => { second.container.querySelector<HTMLButtonElement>('.action-bar button[aria-label="段送りを右へ"]')!.click(); });
    expect(second.container.querySelector('.knit-row-controls')?.getAttribute('data-side')).toBe('right');
    expect(window.localStorage.getItem('knitting-editor:knit-controls-side')).toBeNull();
    await second.unmount();
    window.localStorage.clear();
  });

  it('keeps switching sides when localStorage cannot be read or written', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
    try {
      setScreen('portrait');
      const { container, click } = await renderEditor({}, { knitting: {} });
      await click('編む');
      await waitUntil(() => container.querySelector('.knit-row-controls') !== null);
      await act(async () => { container.querySelector<HTMLButtonElement>('.action-bar button[aria-label="段送りを左へ"]')!.click(); });
      expect(container.querySelector('.knit-row-controls')?.getAttribute('data-side')).toBe('left');
      await act(async () => { container.querySelector<HTMLButtonElement>('.action-bar button[aria-label="段送りを右へ"]')!.click(); });
      expect(container.querySelector('.knit-row-controls')?.getAttribute('data-side')).toBe('right');
    } finally {
      getItem.mockRestore();
      setItem.mockRestore();
      removeItem.mockRestore();
    }
  });

  it('turns the screen with the icon button, keeps the orientation into and out of full screen, and releases it when knitting ends or the screen cannot fix it', async () => {
    setScreen('portrait');
    const onOrientationChange = vi.fn();
    const view = { knitting: { canFixOrientation: true, onOrientationChange } };
    const { container, click, setView, unmount, editor } = await renderEditor({}, view);
    await click('編む');
    await waitUntil(() => container.querySelector('.knit-row-controls') !== null);
    const turn = (label: string) => container.querySelector<HTMLButtonElement>(`.action-bar button[aria-label="${label}"]`);
    expect(turn('画面を横向きにする')?.title).toBe('画面を横向きにする');
    await act(async () => { turn('画面を横向きにする')!.click(); });
    expect(onOrientationChange).toHaveBeenLastCalledWith('landscape');
    expect(turn('画面を縦向きにする')?.title).toBe('画面を縦向きにする');

    await click('全画面');
    expect(editor().knitting.fullScreen.active).toBe(true);
    expect(onOrientationChange).toHaveBeenLastCalledWith('landscape');
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="全画面を終える"]')!.click(); });
    expect(editor().knitting.fullScreen.active).toBe(false);
    expect(onOrientationChange).toHaveBeenLastCalledWith('landscape');

    // 回した向きは、画面を固定できなくなったら解除する（iPhone Duoを開いたとき）。
    await act(async () => { setView({ knitting: { canFixOrientation: false, onOrientationChange } }); });
    expect(onOrientationChange).toHaveBeenLastCalledWith(undefined);
    expect(turn('画面を横向きにする')).toBeNull();
    expect(turn('画面を縦向きにする')).toBeNull();
    await unmount();
  });

  it('measures the row-number band for the left side, following the text size', async () => {
    document.documentElement.style.fontSize = '16px';
    const { container, click, unmount } = await renderEditor({}, { knitting: {} });
    try {
      const band = () => container.querySelector<HTMLElement>('.app-shell')!.style.getPropertyValue('--knit-row-band');
      expect(band(), '編み進めモードの外では測らない').toBe('');
      await click('編む');
      await waitUntil(() => container.querySelector('.knit-row-controls') !== null);
      expect(band()).toBe('28px');
      document.documentElement.style.fontSize = '40px';
      act(() => { window.dispatchEvent(new Event('resize')); });
      expect(band()).toBe('42px');
    } finally {
      document.documentElement.style.fontSize = '';
      await unmount();
    }
  });

  it('uses the right side by default without writing a device preference', async () => {
    window.localStorage.clear();
    setScreen('portrait');
    const { container, click } = await renderEditor({}, { knitting: {} });
    await click('編む');
    await waitUntil(() => container.querySelector('.knit-row-controls') !== null);
    expect(container.querySelector('.knit-row-controls')?.getAttribute('data-side')).toBe('right');
    expect(window.localStorage.getItem('knitting-editor:knit-controls-side')).toBeNull();
  });

  it('steps rows from the side margins without adding VoiceOver elements, and ignores drags and long presses there', async () => {
    const { container, click, editor } = await renderEditor({}, { knitting: {} });
    await click('編む');
    await waitUntil(() => container.querySelector('.knit-row-controls') !== null);
    await click('全画面');
    const previousZone = container.querySelector<HTMLElement>('.knit-full-screen-margin.previous')!;
    const nextZone = container.querySelector<HTMLElement>('.knit-full-screen-margin.next')!;
    expect(previousZone.getAttribute('aria-hidden')).toBe('true');
    expect(nextZone.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelectorAll('[aria-label="前の段へ"]')).toHaveLength(1);
    expect(container.querySelectorAll('[aria-label="次の段へ"]')).toHaveLength(1);
    const press = (target: HTMLElement, { moved = 0, held = 100, via = 10 } = {}) => act(async () => {
      for (const [type, x, time] of [['pointerdown', 10, 0], ['pointermove', via, held / 2], ['click', 10 + moved, held]] as const) {
        const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 200 });
        Object.defineProperty(event, 'timeStamp', { value: 1000 + time });
        target.dispatchEvent(event);
      }
    });
    await press(nextZone);
    await press(nextZone);
    expect(editor().knitting.row).toBe(3);
    await press(previousZone);
    expect(editor().knitting.row).toBe(2);
    // なぞったときと長く押したときは、盤面と同じく段を変えない。
    await press(nextZone, { moved: 11 });
    await press(nextZone, { via: 150 });
    await press(nextZone, { held: 501 });
    expect(editor().knitting.row).toBe(2);
    await act(async () => container.querySelector<HTMLButtonElement>('.knit-full-screen-exit')!.click());
    expect(container.querySelector('.app-shell')?.classList.contains('knit-full-screen')).toBe(false);
  });

  it('does not step rows by tapping outside the full screen', async () => {
    const { container, click, editor } = await renderEditor({}, { knitting: {} });
    await click('編む');
    await waitUntil(() => container.querySelector('.knit-row-controls') !== null);
    const canvas = container.querySelector('canvas')!;
    canvas.setPointerCapture = () => {};
    await tap(canvas, 300);
    expect(editor().knitting.row).toBe(1);
  });

  it('never reports the mode as inactive while entering and leaving full screen', async () => {
    const onActiveChange = vi.fn();
    const { container, click, editor } = await renderEditor({}, { knitting: { onActiveChange } });
    await click('編む');
    await waitUntil(() => container.querySelector('.knit-row-controls') !== null);
    expect(onActiveChange).toHaveBeenLastCalledWith(true);
    const callsAfterEntering = onActiveChange.mock.calls.length;
    await click('全画面');
    expect(editor().knitting.fullScreen.active).toBe(true);
    expect(onActiveChange.mock.calls.slice(callsAfterEntering)).not.toContainEqual([false]);
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="全画面を終える"]')!.click(); });
    expect(editor().knitting.active).toBe(true);
    expect(onActiveChange.mock.calls.slice(callsAfterEntering)).not.toContainEqual([false]);
    await click('編集に戻る');
    expect(onActiveChange).toHaveBeenLastCalledWith(false);
  });
});
