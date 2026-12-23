import type { SaveOutcome } from '../state/useEditorSession';

export const GUIDE_NAVIGATION_SAVE_TIMEOUT_MS = 2_000;
/** 保存を待っていることを知らせるまでの時間。 */
export const GUIDE_NAVIGATION_NOTICE_DELAY_MS = 500;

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
    // 保存はふつうすぐ終わるので、待たせるときだけ理由を出す。
    const noticeTimer = setTimeout(() => notify(`${destinationLabel}を開く前に、編集を保存しています。`), GUIDE_NAVIGATION_NOTICE_DELAY_MS);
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
        notify(`保存に時間がかかっています。少し待ってから、もう一度「${destinationLabel}」を押してください。`);
      } else {
        notify(`編集を保存できなかったため、${destinationLabel}を開きませんでした。「出力」からバックアップを書き出してください。`);
      }
    } catch {
      notify(`編集を保存できなかったため、${destinationLabel}を開きませんでした。「出力」からバックアップを書き出してください。`);
    } finally {
      clearTimeout(noticeTimer);
      if (timer !== undefined) clearTimeout(timer);
      waiting = false;
    }
  };
}
