import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect } from 'vitest';

/**
 * `document.body`の末尾に要素を足し、Reactの画面を描く場所を作る。`render`と`unmount`は`act`の完了まで待つ。
 * 同期の`act`で操作するテストは`root`を直接使い、`container`も自分で取り除く。
 */
export function createTestRoot() {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  return {
    container,
    root,
    render: (node: ReactNode) => act(async () => root.render(node)),
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

export type TestRoot = ReturnType<typeof createTestRoot>;

/** `act`の中では描画がまとめて反映されるので、区切りながら条件が満たされるまで待つ。 */
export async function waitUntil(condition: () => boolean) {
  for (let attempt = 0; attempt < 100 && !condition(); attempt++) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  }
  expect(condition()).toBe(true);
}
