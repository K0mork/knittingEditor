import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SaveOutcome } from '../state/useEditorSession';
import { createGuideNavigation, GUIDE_NAVIGATION_NOTICE_DELAY_MS, GUIDE_NAVIGATION_SAVE_TIMEOUT_MS } from './guideNavigation';

afterEach(() => vi.useRealTimers());

describe('internal link navigation after saving', () => {
  it.each(['saved', 'idle'] as const)('navigates only after %s', async (outcome) => {
    vi.useFakeTimers();
    let complete!: (result: SaveOutcome) => void;
    const save = vi.fn(() => new Promise<SaveOutcome>((resolve) => { complete = resolve; }));
    const navigate = vi.fn();
    const notify = vi.fn();
    const open = createGuideNavigation({ save, navigate, notify });
    const pending = open('/guide/', '使い方');
    expect(navigate).not.toHaveBeenCalled();
    await open('/guide/', '使い方');
    expect(save).toHaveBeenCalledTimes(1);
    // すぐ終わる保存では何も知らせない。
    await vi.advanceTimersByTimeAsync(GUIDE_NAVIGATION_NOTICE_DELAY_MS - 1);
    expect(notify).not.toHaveBeenCalled();
    complete(outcome);
    await pending;
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/guide/');
    await vi.advanceTimersByTimeAsync(GUIDE_NAVIGATION_SAVE_TIMEOUT_MS);
    expect(notify).not.toHaveBeenCalled();
  });

  it.each(['failed', 'pending'] as const)('keeps the editor and explains %s, allowing retry', async (outcome) => {
    const save = vi.fn<() => Promise<SaveOutcome>>().mockResolvedValueOnce(outcome).mockResolvedValueOnce('saved');
    const navigate = vi.fn();
    const notify = vi.fn();
    const open = createGuideNavigation({ save, navigate, notify });
    await open('/guide/', '使い方');
    expect(navigate).not.toHaveBeenCalled();
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining(outcome === 'failed' ? 'バックアップ' : 'もう一度'));
    await open('/guide/', '使い方');
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/guide/');
  });

  it.each([
    ['/templates/', '編み図のテンプレート'],
    ['/privacy/', 'プライバシーポリシー'],
  ] as const)('names the destination in the pending and failure notices for %s', async (destination, destinationLabel) => {
    const save = vi.fn<() => Promise<SaveOutcome>>()
      .mockResolvedValueOnce('pending')
      .mockResolvedValueOnce('failed');
    const navigate = vi.fn();
    const notify = vi.fn();
    const open = createGuideNavigation({ save, navigate, notify });

    await open(destination, destinationLabel);
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining(`「${destinationLabel}」`));

    await open(destination, destinationLabel);
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining(`${destinationLabel}を開きませんでした`));
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps the editor after timeout even if the original save finishes later', async () => {
    vi.useFakeTimers();
    let complete!: (result: SaveOutcome) => void;
    const navigate = vi.fn();
    const notify = vi.fn();
    const open = createGuideNavigation({
      save: () => new Promise<SaveOutcome>((resolve) => { complete = resolve; }), navigate, notify,
    });
    const pending = open('/privacy/', 'プライバシーポリシー');
    await vi.advanceTimersByTimeAsync(GUIDE_NAVIGATION_NOTICE_DELAY_MS);
    expect(notify).toHaveBeenCalledExactlyOnceWith('プライバシーポリシーを開く前に、編集を保存しています。');
    await vi.advanceTimersByTimeAsync(GUIDE_NAVIGATION_SAVE_TIMEOUT_MS - GUIDE_NAVIGATION_NOTICE_DELAY_MS);
    await pending;
    expect(navigate).not.toHaveBeenCalled();
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining('保存に時間がかかっています'));
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining('「プライバシーポリシー」'));
    complete('saved');
    await Promise.resolve();
    expect(navigate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('shares one in-flight guard across different destinations', async () => {
    let complete!: (result: SaveOutcome) => void;
    const save = vi.fn(() => new Promise<SaveOutcome>((resolve) => { complete = resolve; }));
    const navigate = vi.fn();
    const open = createGuideNavigation({ save, navigate, notify: vi.fn() });
    const first = open('/templates/', '編み図のテンプレート');
    // 保存中に別のリンクを押しても、2つ目の保存を始めない。
    await open('/privacy/', 'プライバシーポリシー');
    expect(save).toHaveBeenCalledTimes(1);
    complete('saved');
    await first;
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/templates/');
  });

  it('keeps the editor if saving throws', async () => {
    const navigate = vi.fn();
    const notify = vi.fn();
    await createGuideNavigation({ save: async () => { throw new Error('storage'); }, navigate, notify })('/guide/', '使い方');
    expect(navigate).not.toHaveBeenCalled();
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining('バックアップ'));
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining('使い方を開きませんでした'));
  });
});
