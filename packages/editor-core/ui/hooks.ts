import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const FOCUSABLE_SELECTOR = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

const modalStack: HTMLElement[] = [];

/**
 * モーダル内へフォーカスを閉じ込め、Escapeで閉じ、閉じたあとは開く前の要素へ戻す。
 * 以前はiOS版だけが持っていたが、キーボード操作はWeb版でも同じように必要なので共通化した。
 */
export function useModalFocus<T extends HTMLElement>(onEscape: () => void, initialSelector?: string) {
  const ref = useRef<T | null>(null);
  const escapeRef = useRef(onEscape);
  const previousRef = useRef<HTMLElement | undefined>(undefined);
  escapeRef.current = onEscape;

  // ダイアログの中へフォーカスを移す前に、開く前の要素を覚える。
  // 中の入力欄をレイアウト時にフォーカスしても、戻り先が中の要素にならないようにする。
  useLayoutEffect(() => {
    previousRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  }, []);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    modalStack.push(root);
    // 案内から次の案内へ替わったときは、前の案内がここまでに開く前の要素へ戻しているので、それを引き継ぐ。
    const active = document.activeElement;
    const previous = active instanceof HTMLElement && !root.contains(active) ? active : previousRef.current;
    const focusable = () => Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      .filter((element) => !element.hidden && element.getClientRects().length > 0);
    const initial = initialSelector ? root.querySelector<HTMLElement>(initialSelector) : undefined;
    const frame = requestAnimationFrame(() => {
      const target = initial ?? focusable()[0];
      target?.focus();
      // window.promptと同じく初期値を選択状態にし、そのまま上書き入力できるようにする。
      if (target instanceof HTMLInputElement && target.type === 'text') target.select();
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== root || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        if (event.isComposing || event.keyCode === 229) return;
        const target = event.target;
        if (target instanceof HTMLElement) {
          const dialog = target.closest('[role="dialog"], dialog');
          if (dialog && dialog !== root) return;
          // 外部の入力欄とネイティブの色選択は、それぞれ自身のEscape操作に任せる。
          if (isEditableTarget(target) && (!root.contains(target) || (target instanceof HTMLInputElement && target.type === 'color'))) return;
        }
        event.preventDefault();
        event.stopPropagation();
        escapeRef.current();
        return;
      }
      if (event.key !== 'Tab' || !root.contains(event.target as Node)) return;
      const elements = focusable();
      if (elements.length === 0) return;
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', handleKeyDown);
      const wasTopmost = modalStack[modalStack.length - 1] === root;
      modalStack.splice(modalStack.indexOf(root), 1);
      if (wasTopmost && previous?.isConnected) previous.focus();
    };
  }, [initialSelector]);

  return ref;
}

/**
 * ドロワーを開いたときは見出しへ、閉じたときは開いたボタンへフォーカスを戻す。
 * `rememberTrigger`はパネルを開く直前に呼ぶ。WebKitはクリックしたボタンへフォーカスを移さないので、
 * 押したボタンを渡す。
 */
export function usePanelFocus<T extends HTMLElement>(open: boolean) {
  const panelRef = useRef<T | null>(null);
  const returnFocusRef = useRef<HTMLElement | undefined>(undefined);
  const wasOpenRef = useRef(false);

  const rememberTrigger = useCallback((trigger?: HTMLElement) => {
    const opener = trigger ?? document.activeElement;
    if (opener instanceof HTMLElement) returnFocusRef.current = opener;
  }, []);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (open) {
      const frame = requestAnimationFrame(() => {
        const panel = panelRef.current;
        // フレームを待つ間に利用者が入力を始めたら、そのフォーカスを奪わない。
        if (!panel || panel.contains(document.activeElement)) return;
        panel.querySelector<HTMLElement>('h2')?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }
    if (wasOpen) {
      const frame = requestAnimationFrame(() => returnFocusRef.current?.focus());
      return () => cancelAnimationFrame(frame);
    }
  }, [open]);

  return { panelRef, rememberTrigger };
}

export const NOTIFICATION_DURATION_MS = 4500;

/** トーストに添えるボタン。押したときの処理は呼び出し側が決める。 */
export interface NotificationAction {
  label: string;
  run: () => void;
}

interface Notification {
  message: string;
  action?: NotificationAction;
  /** 結果が盤面に見えている操作。画面には出さず、読み上げだけで伝える。 */
  spokenOnly?: boolean;
}

/** 一定時間で消えるトースト。続けて通知したときは前のタイマーとボタンを捨てる。 */
export function useNotifier() {
  const [notification, setNotification] = useState<Notification>({ message: '' });
  const timeoutRef = useRef<number | undefined>(undefined);

  const show = useCallback((next: Notification) => {
    setNotification(next);
    if (timeoutRef.current !== undefined) window.clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(() => {
      setNotification({ message: '' });
      timeoutRef.current = undefined;
    }, NOTIFICATION_DURATION_MS);
  }, []);
  const notify = useCallback((message: string, action?: NotificationAction) => show({ message, action }), [show]);
  const announce = useCallback((message: string) => show({ message, spokenOnly: true }), [show]);

  useEffect(() => () => {
    if (timeoutRef.current !== undefined) window.clearTimeout(timeoutRef.current);
  }, []);

  return { message: notification.message, notificationAction: notification.action, spokenOnly: notification.spokenOnly === true, notify, announce };
}

export interface ClipboardShortcutOptions {
  canCopy: boolean;
  canPaste: boolean;
  onCopy: () => void;
  onPaste: () => void;
}

/**
 * 入力欄の中のショートカットは、文字入力の取り消しなど入力欄自身の操作に任せる。
 * iOSアプリのメニューから届く元に戻す・やり直す（`ios/Web/src/nativeCommands.ts`）も同じ判定を使う。
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/** モーダルを開いている間は、背後の盤面を操作するショートカットを実行しない。 */
export function hasOpenModal(doc: Document = document): boolean {
  return doc.querySelector('[aria-modal="true"]') !== null;
}

/** Ctrl/Cmd+CとCtrl/Cmd+Vで選択範囲のコピーと貼り付けを始める。 */
export function useClipboardShortcuts({ canCopy, canPaste, onCopy, onPaste }: ClipboardShortcutOptions) {
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target) || hasOpenModal()) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === 'c' && canCopy) {
        event.preventDefault();
        onCopy();
      } else if (event.key.toLowerCase() === 'v' && canPaste) {
        event.preventDefault();
        onPaste();
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [canCopy, canPaste, onCopy, onPaste]);
}

export interface EraseShortcutOptions {
  canErase: boolean;
  onErase: () => void;
}

/** 範囲を選んでいるとき、DeleteとBackspaceで選択範囲を消す。MacのDeleteキーはBackspaceとして届く。 */
export function useEraseShortcuts({ canErase, onErase }: EraseShortcutOptions) {
  useEffect(() => {
    if (!canErase) return;
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      if (event.ctrlKey || event.metaKey || event.altKey || isEditableTarget(event.target)) return;
      // 確認などのダイアログを開いている間は、後ろの盤面を書き換えない。
      if (hasOpenModal()) return;
      event.preventDefault();
      onErase();
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [canErase, onErase]);
}

export interface HistoryShortcutOptions {
  onUndo: () => void;
  onRedo: () => void;
}

/** Ctrl/Cmd+Zで元に戻し、Ctrl/Cmd+Shift+ZとCtrl+Yでやり直す。 */
export function useHistoryShortcuts({ onUndo, onRedo }: HistoryShortcutOptions) {
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target) || event.altKey) return;
      // ダイアログを開いている間は、後ろの盤面の履歴を動かさない。入力欄での操作は上で除外する。
      if (hasOpenModal()) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) onRedo(); else onUndo();
      } else if (key === 'y' && event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        onRedo();
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [onUndo, onRedo]);
}
