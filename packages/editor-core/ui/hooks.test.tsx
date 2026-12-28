import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { createTestRoot } from '../util/reactRoot.test-helper';
import { NOTIFICATION_DURATION_MS, useClipboardShortcuts, useEraseShortcuts, useHistoryShortcuts, useModalFocus, useNotifier, usePanelFocus } from './hooks';

it('handles only the topmost modal and respects composition, inputs, and other handlers', async () => {
  const opener = document.createElement('button');
  document.body.append(opener);
  const { container, render, unmount } = createTestRoot();
  opener.focus();
  const lowerClose = vi.fn();
  const upperClose = vi.fn();
  function Modal({ close }: { close: () => void }) {
    const ref = useModalFocus<HTMLElement>(close);
    return <section ref={ref} role="dialog"><button>閉じる</button><input type="text" /><input type="color" /></section>;
  }
  const dispatch = (target: EventTarget, options: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...options });
    target.dispatchEvent(event);
    return event;
  };
  try {
    await render(<><Modal close={lowerClose} /><Modal close={upperClose} /></>);
    expect(dispatch(document.body, { isComposing: true }).defaultPrevented).toBe(false);
    expect(dispatch(document.body, { keyCode: 229 }).defaultPrevented).toBe(false);
    const prevented = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    prevented.preventDefault();
    document.body.dispatchEvent(prevented);
    const outsideInput = document.createElement('input');
    const otherDialog = document.createElement('section');
    otherDialog.setAttribute('role', 'dialog');
    document.body.append(outsideInput, otherDialog);
    dispatch(outsideInput);
    dispatch(otherDialog);
    outsideInput.remove();
    otherDialog.remove();
    dispatch(container.querySelectorAll('input[type="color"]')[1]);
    expect(upperClose).not.toHaveBeenCalled();
    expect(dispatch(document.body).defaultPrevented).toBe(true);
    expect(upperClose).toHaveBeenCalledTimes(1);
    expect(lowerClose).not.toHaveBeenCalled();
    // 入力ダイアログ内の通常のEscapeキャンセルは維持する。
    dispatch(container.querySelectorAll('input[type="text"]')[1]);
    expect(upperClose).toHaveBeenCalledTimes(2);
    await render(<Modal close={lowerClose} />);
    dispatch(document.body);
    expect(lowerClose).toHaveBeenCalledTimes(1);
    await unmount();
    expect(document.activeElement).toBe(opener);
    dispatch(document.body);
    expect(lowerClose).toHaveBeenCalledTimes(1);
  } finally {
    await unmount();
    opener.remove();
  }
});

it('keeps focus in the front modal when only the background modal closes', async () => {
  const opener = document.createElement('button');
  document.body.append(opener);
  const { container, render, unmount } = createTestRoot();
  opener.focus();
  function Modal({ label }: { label: string }) {
    const ref = useModalFocus<HTMLElement>(() => undefined);
    return <section ref={ref} role="dialog"><button>{label}</button></section>;
  }
  function Modals({ showBack }: { showBack: boolean }) {
    return <>{showBack && <Modal label="背面" />}<Modal label="前面" /></>;
  }
  try {
    await render(<Modals showBack />);
    const front = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === '前面');
    front?.focus();
    await render(<Modals showBack={false} />);
    expect(document.activeElement).toBe(front);
  } finally {
    await unmount();
    opener.remove();
  }
});

it('clears a toast and its action together after the notification duration', async () => {
  vi.useFakeTimers();
  const { render, unmount } = createTestRoot();
  let latest!: ReturnType<typeof useNotifier>;
  function Probe() {
    latest = useNotifier();
    return null;
  }
  try {
    await render(<Probe />);
    const action = { label: 'やり方を見る', run: vi.fn() };
    await act(async () => latest.notify('案内', action));
    expect(latest.message).toBe('案内');
    expect(latest.notificationAction).toBe(action);
    await act(async () => { vi.advanceTimersByTime(NOTIFICATION_DURATION_MS - 1); });
    expect(latest.notificationAction).toBe(action);
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(latest.message).toBe('');
    expect(latest.notificationAction).toBeUndefined();
    expect(action.run).not.toHaveBeenCalled();
  } finally {
    await unmount();
    vi.useRealTimers();
  }
});

it('cycles Tab and Shift+Tab between visible enabled modal controls only', async () => {
  vi.useFakeTimers();
  // jsdomにはレイアウトがないため、表示中の要素にだけ矩形を与える。
  const rects = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    return (this.dataset.offscreen ? [] : [{}]) as unknown as DOMRectList;
  });
  const { container, render, unmount } = createTestRoot();
  function Modal() {
    const ref = useModalFocus<HTMLElement>(() => undefined);
    return <section ref={ref}><button hidden>非表示</button><button disabled>無効</button>
      <button data-offscreen="true">矩形なし</button><button>最初</button><input /><button>最後</button></section>;
  }
  const tab = (target: HTMLElement, shiftKey = false) => {
    const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  try {
    await render(<Modal />);
    await act(async () => { vi.advanceTimersByTime(20); });
    const first = container.querySelectorAll('button')[3];
    const last = container.querySelectorAll('button')[4];
    expect(document.activeElement).toBe(first);
    expect(tab(first, true)).toBe(true);
    expect(document.activeElement).toBe(last);
    expect(tab(last)).toBe(true);
    expect(document.activeElement).toBe(first);
    expect(tab(first)).toBe(false);
    expect(tab(document.body)).toBe(false);
  } finally {
    await unmount();
    rects.mockRestore();
    vi.useRealTimers();
  }
});

it('moves drawer focus to its heading, preserves user input focus, and returns to its trigger', async () => {
  vi.useFakeTimers();
  const view = createTestRoot();
  const { container } = view;
  function Drawer({ open }: { open: boolean }) {
    const { panelRef, rememberTrigger } = usePanelFocus<HTMLElement>(open);
    return <><button onClick={() => rememberTrigger()}>開く</button>{open && <section ref={panelRef}>
      <h2 tabIndex={-1}>設定</h2><input /></section>}</>;
  }
  const render = async (open: boolean) => { await view.render(<Drawer open={open} />); };
  const frame = async () => { await act(async () => { vi.advanceTimersByTime(20); }); };
  try {
    await render(false);
    const trigger = container.querySelector('button')!;
    trigger.focus();
    await act(async () => trigger.click());
    await render(true);
    await frame();
    expect(document.activeElement).toBe(container.querySelector('h2'));
    await render(false);
    await frame();
    expect(document.activeElement).toBe(trigger);
    await render(true);
    const input = container.querySelector('input')!;
    input.focus();
    await frame();
    expect(document.activeElement).toBe(input);
    await render(false);
    await frame();
    expect(document.activeElement).toBe(trigger);
    // 開くフレームを待つ前に閉じても、見出しへ移動する処理が残らない。
    await render(true);
    await render(false);
    await frame();
    expect(document.activeElement).toBe(trigger);
  } finally {
    await view.unmount();
    vi.useRealTimers();
  }
});

it('returns drawer focus to the given trigger when the click did not focus it', async () => {
  vi.useFakeTimers();
  const view = createTestRoot();
  function Drawer({ open }: { open: boolean }) {
    const { panelRef, rememberTrigger } = usePanelFocus<HTMLElement>(open);
    return <><button onClick={(event) => rememberTrigger(event.currentTarget)}>開く</button>{open && <section ref={panelRef}>
      <h2 tabIndex={-1}>設定</h2></section>}</>;
  }
  const frame = async () => { await act(async () => { vi.advanceTimersByTime(20); }); };
  try {
    await view.render(<Drawer open={false} />);
    const trigger = view.container.querySelector('button')!;
    // WebKitと同じく、クリックしてもフォーカスはbodyに残る。
    await act(async () => trigger.click());
    expect(document.activeElement).toBe(document.body);
    await view.render(<Drawer open />);
    await frame();
    expect(document.activeElement).toBe(view.container.querySelector('h2'));
    await view.render(<Drawer open={false} />);
    await frame();
    expect(document.activeElement).toBe(trigger);
  } finally {
    await view.unmount();
    vi.useRealTimers();
  }
});

it('erases the selection with Delete or Backspace only while a selection exists and nothing else takes the key', async () => {
  const { container, render, unmount } = createTestRoot();
  const onErase = vi.fn();
  function Host({ canErase }: { canErase: boolean }) {
    useEraseShortcuts({ canErase, onErase });
    return <input type="text" />;
  }
  const dispatch = (target: EventTarget, key: string, options: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
    target.dispatchEvent(event);
    return event;
  };
  try {
    await render(<Host canErase={false} />);
    dispatch(document.body, 'Delete');
    expect(onErase).not.toHaveBeenCalled();

    await render(<Host canErase />);
    expect(dispatch(document.body, 'Delete').defaultPrevented).toBe(true);
    expect(dispatch(document.body, 'Backspace').defaultPrevented).toBe(true);
    expect(onErase).toHaveBeenCalledTimes(2);
    // 入力欄の中、修飾キー付き、ほかのキーでは消さない。
    expect(dispatch(container.querySelector('input')!, 'Backspace').defaultPrevented).toBe(false);
    dispatch(document.body, 'Backspace', { metaKey: true });
    dispatch(document.body, 'Delete', { ctrlKey: true });
    dispatch(document.body, 'Backspace', { altKey: true });
    dispatch(document.body, 'x');
    expect(onErase).toHaveBeenCalledTimes(2);
    // iOSアプリの確認ダイアログなど、モーダルを開いている間は後ろの盤面を消さない。
    const dialog = document.createElement('section');
    dialog.setAttribute('aria-modal', 'true');
    document.body.append(dialog);
    expect(dispatch(document.body, 'Delete').defaultPrevented).toBe(false);
    dialog.remove();
    expect(onErase).toHaveBeenCalledTimes(2);
  } finally {
    await unmount();
  }
});

it('ignores history shortcuts behind a modal unless a text field has focus', async () => {
  const { render, unmount } = createTestRoot();
  const onUndo = vi.fn();
  const onRedo = vi.fn();
  function Host() {
    useHistoryShortcuts({ onUndo, onRedo });
    return null;
  }
  const dispatch = (target: EventTarget, key: string, options: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
    target.dispatchEvent(event);
    return event;
  };
  try {
    await render(<Host />);
    // モーダルがなければ、Ctrl/Cmd+Z・Ctrl/Cmd+Shift+Z・Ctrl+Yで盤面の履歴を操作する。
    expect(dispatch(document.body, 'z', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(dispatch(document.body, 'z', { metaKey: true, shiftKey: true }).defaultPrevented).toBe(true);
    expect(dispatch(document.body, 'y', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).toHaveBeenCalledTimes(2);

    const modal = document.createElement('section');
    modal.setAttribute('aria-modal', 'true');
    const close = document.createElement('button');
    const input = document.createElement('input');
    modal.append(close, input);
    document.body.append(modal);
    close.focus();
    // モーダル内のボタンにフォーカスがある間は、後ろの盤面を戻さない。
    for (const [key, options] of [
      ['z', { ctrlKey: true }],
      ['z', { metaKey: true, shiftKey: true }],
      ['y', { ctrlKey: true }],
    ] as const) {
      expect(dispatch(close, key, options).defaultPrevented).toBe(false);
    }
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).toHaveBeenCalledTimes(2);

    // モーダル内の入力欄では、文字の取り消しを従来どおりブラウザへ任せる。
    input.focus();
    expect(dispatch(input, 'z', { metaKey: true }).defaultPrevented).toBe(false);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).toHaveBeenCalledTimes(2);
    modal.remove();
  } finally {
    await unmount();
  }
});

it('ignores clipboard shortcuts behind a modal unless a text field has focus', async () => {
  const { render, unmount } = createTestRoot();
  const onCopy = vi.fn();
  const onPaste = vi.fn();
  function Host() {
    useClipboardShortcuts({ canCopy: true, canPaste: true, onCopy, onPaste });
    return null;
  }
  const dispatch = (target: EventTarget, key: string, options: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
    target.dispatchEvent(event);
    return event;
  };
  try {
    await render(<Host />);
    // モーダルがなければ、Ctrl/Cmd+CとCtrl/Cmd+Vでコピーと貼付モードを始める。
    expect(dispatch(document.body, 'c', { metaKey: true }).defaultPrevented).toBe(true);
    expect(dispatch(document.body, 'v', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onPaste).toHaveBeenCalledTimes(1);

    const modal = document.createElement('section');
    modal.setAttribute('aria-modal', 'true');
    const close = document.createElement('button');
    const input = document.createElement('input');
    modal.append(close, input);
    document.body.append(modal);
    close.focus();
    // モーダル内のボタンにフォーカスがある間は、後ろの盤面をコピー・貼付しない。
    expect(dispatch(close, 'c', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(dispatch(close, 'v', { metaKey: true }).defaultPrevented).toBe(false);
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onPaste).toHaveBeenCalledTimes(1);

    // モーダル内の入力欄では、文字のコピー・貼り付けを従来どおりブラウザへ任せる。
    input.focus();
    expect(dispatch(input, 'c', { metaKey: true }).defaultPrevented).toBe(false);
    expect(dispatch(input, 'v', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onPaste).toHaveBeenCalledTimes(1);
    modal.remove();
  } finally {
    await unmount();
  }
});
