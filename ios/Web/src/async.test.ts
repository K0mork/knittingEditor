import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notifyWhenDelayed } from './async';

describe('notifyWhenDelayed', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('returns the operation result and clears its timer', async () => {
    const onDelay = vi.fn();
    const result = notifyWhenDelayed(Promise.resolve('完了'), 1000, onDelay);
    expect(vi.getTimerCount()).toBe(1);
    await expect(result).resolves.toBe('完了');
    // 結果が先に届いたら、案内の予約は残さない。
    expect(vi.getTimerCount()).toBe(0);
    expect(onDelay).not.toHaveBeenCalled();
  });

  it('passes the operation failure through and clears its timer', async () => {
    const onDelay = vi.fn();
    const result = notifyWhenDelayed(Promise.reject(new Error('読み込めませんでした')), 1000, onDelay);
    await expect(result).rejects.toThrow('読み込めませんでした');
    expect(vi.getTimerCount()).toBe(0);
    expect(onDelay).not.toHaveBeenCalled();
  });

  it('reports the delay once and still returns the late result', async () => {
    const onDelay = vi.fn();
    let finish!: (value: string) => void;
    const result = notifyWhenDelayed(new Promise<string>((resolve) => { finish = resolve; }), 1000, onDelay);
    await vi.advanceTimersByTimeAsync(999);
    expect(onDelay).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(onDelay).toHaveBeenCalledOnce();
    finish('遅れて完了');
    await expect(result).resolves.toBe('遅れて完了');
  });
});
