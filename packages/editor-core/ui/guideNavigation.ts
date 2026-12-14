import type { SaveOutcome } from '../state/useEditorSession';

export const GUIDE_NAVIGATION_SAVE_TIMEOUT_MS = 2_000;

interface GuideNavigationOptions {
  save: () => Promise<SaveOutcome>;
  notify: (message: string) => void;
  navigate: (destination: string) => void;
}

/**
 * 同一タブで開く内部リンクの遷移前に保存を確認し、保存結果を確かめるまで編集画面を残す。
 * `destinationLabel`は案内文に出す遷移先の名前（例：「使い方」「プライバシーポリシー」）。
 * タイムアウト後の完了では遷移しない。
 */
export function createGuideNavigation({ save, notify, navigate }: GuideNavigationOptions) {
  let waiting = false;
  return async (destination: string, destinationLabel: string): Promise<void> => {
    if (waiting) return;
    waiting = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    notify(`${destinationLabel}を開く前に、編集を保存しています。`);
    try {
      const outcome = await Promise.race([
        save(),
        new Promise<'timeout'>((resolve) => {
          timer = setTimeout(() => resolve('timeout'), GUIDE_NAVIGATION_SAVE_TIMEOUT_MS);
        }),
      ]);
      if (outcome === 'saved' || outcome === 'idle') {
        navigate(destination);
      } else if (outcome === 'pending') {
        notify(`保存中に新しい編集が入りました。少し待ってから、もう一度「${destinationLabel}」を押してください。`);
      } else if (outcome === 'timeout') {
        notify(`保存の完了を2秒以内に確認できませんでした。少し待ってから、もう一度「${destinationLabel}」を押してください。`);
      } else {
        notify(`編集を保存できなかったため、${destinationLabel}を開きませんでした。「出力」からバックアップを保存してください。`);
      }
    } catch {
      notify(`編集を保存できなかったため、${destinationLabel}を開きませんでした。「出力」からバックアップを保存してください。`);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      waiting = false;
    }
  };
}
