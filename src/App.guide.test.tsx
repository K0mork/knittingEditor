import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveOutcome } from '@knitting-editor/editor-core/state/useEditorSession';
import type { EditorViewProps } from '@knitting-editor/editor-core/ui/EditorView';
import App from './App';

const mocks = vi.hoisted(() => ({ save: vi.fn<() => Promise<SaveOutcome>>(), notify: vi.fn(), navigate: vi.fn() }));
vi.mock('@knitting-editor/editor-core/ui/useEditorController', () => ({
  useEditorController: () => ({ session: { saveNow: mocks.save }, notices: { notify: mocks.notify } }),
}));
vi.mock('@knitting-editor/editor-core/ui/EditorView', () => ({
  EditorView: ({ onGuideClick, documentsNote }: EditorViewProps) => <>
    <a href="/guide/" onClick={onGuideClick}>使い方</a>
    {documentsNote}
  </>,
}));
vi.mock('@knitting-editor/editor-core/ui/guideNavigation', async (importOriginal) => {
  const original = await importOriginal<typeof import('@knitting-editor/editor-core/ui/guideNavigation')>();
  return { ...original, createGuideNavigation: (options: Parameters<typeof original.createGuideNavigation>[0]) =>
    original.createGuideNavigation({ ...options, navigate: mocks.navigate }) };
});
vi.mock('./ShareFileDialog', () => ({ useShareOffer: () => ({ offerShare: vi.fn(), dialog: null }) }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let container: HTMLDivElement;
beforeEach(async () => {
  mocks.save.mockReset(); mocks.notify.mockReset(); mocks.navigate.mockReset();
  container = document.createElement('div'); document.body.append(container);
  await act(async () => { root = createRoot(container); root.render(<App />); });
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); });

/** Web版が同一タブで開く内部リンク。案内文に出す遷移先の名前も持つ。 */
const internalLinks = [
  { label: '使い方', selector: 'a[href="/guide/"]', destination: /\/guide\/$/ },
  { label: '編み図のテンプレート', selector: 'a[href="/templates/"]', destination: /\/templates\/$/ },
  { label: 'プライバシーポリシー', selector: 'a[href="/privacy/"]', destination: /\/privacy\/$/ },
] as const;

function link(selector: string) {
  const element = container.querySelector<HTMLAnchorElement>(selector);
  if (!element) throw new Error(`リンクが見つかりません: ${selector}`);
  return element;
}

/** 既定の遷移を止めたうえで、ホストの処理がpreventDefaultを呼んだかを返す。 */
function dispatchClick(selector: string, init: MouseEventInit) {
  const prevented: boolean[] = [];
  const guard = (event: MouseEvent) => { prevented.push(event.defaultPrevented); event.preventDefault(); };
  window.addEventListener('click', guard);
  try {
    link(selector).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
  } finally {
    window.removeEventListener('click', guard);
  }
  return prevented[0];
}

for (const target of internalLinks) {
  describe(`Web internal link: ${target.label}`, () => {
    it.each(['saved', 'idle'] as const)('navigates after %s', async (outcome) => {
      mocks.save.mockResolvedValue(outcome);
      await act(async () => link(target.selector).click());
      expect(mocks.save).toHaveBeenCalledTimes(1);
      expect(mocks.navigate).toHaveBeenCalledTimes(1);
      expect(mocks.navigate.mock.calls[0]?.[0]).toMatch(target.destination);
    });

    it.each(['failed', 'pending'] as const)('keeps the editor and names the destination when %s', async (outcome) => {
      mocks.save.mockResolvedValue(outcome);
      await act(async () => link(target.selector).click());
      expect(mocks.save).toHaveBeenCalledTimes(1);
      expect(mocks.navigate).not.toHaveBeenCalled();
      expect(mocks.notify).toHaveBeenCalledTimes(2);
      expect(mocks.notify).toHaveBeenNthCalledWith(1, `${target.label}を開く前に、編集を保存しています。`);
      expect(mocks.notify).toHaveBeenLastCalledWith(outcome === 'failed'
        ? `編集を保存できなかったため、${target.label}を開きませんでした。「出力」からバックアップを保存してください。`
        : `保存中に新しい編集が入りました。少し待ってから、もう一度「${target.label}」を押してください。`);
    });

    it('keeps the editor after timeout', async () => {
      vi.useFakeTimers();
      mocks.save.mockImplementation(() => new Promise(() => {}));
      await act(async () => link(target.selector).click());
      expect(mocks.navigate).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(mocks.navigate).not.toHaveBeenCalled();
      expect(mocks.notify).toHaveBeenLastCalledWith(
        `保存の完了を2秒以内に確認できませんでした。少し待ってから、もう一度「${target.label}」を押してください。`,
      );
    });

    it('leaves modified and non-primary clicks to the browser', async () => {
      await act(async () => {
        for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
          expect(dispatchClick(target.selector, init), JSON.stringify(init)).toBe(false);
        }
      });
      expect(mocks.save).not.toHaveBeenCalled();
    });
  });
}

it('saves once and keeps the first destination when two links are clicked quickly', async () => {
  let complete!: (outcome: SaveOutcome) => void;
  mocks.save.mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
  await act(async () => {
    link('a[href="/templates/"]').click();
    link('a[href="/privacy/"]').click();
  });
  // 3リンクで1つの保存判定を共有する。2つ目のリンクは保存を始めず、先に押した遷移先だけを開く。
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(mocks.navigate).not.toHaveBeenCalled();
  await act(async () => complete('saved'));
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(mocks.navigate).toHaveBeenCalledTimes(1);
  expect(mocks.navigate).toHaveBeenCalledWith(expect.stringMatching(/\/templates\/$/));
});
