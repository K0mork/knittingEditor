import { expect, test } from './fixtures';
import { seedStoredCharts } from './storage-helpers';

/**
 * 修正前に復元された編み図など、日時として表せない`updatedAt`が端末に残っている状態を再現する。
 * アプリを読み込む前に、アプリと同じoriginでDBを作り、範囲外の更新日時を1件だけ置く。
 */
test('lists a stored chart whose update date Date cannot represent, after reload', async ({ page }) => {
  await seedStoredCharts(page, {
    documents: [{
      id: 'invalid-updated-at', name: '壊れた日時', rows: 1, cols: 1,
      cells: [0], createdAt: 1_760_000_000_000, updatedAt: Number.MAX_VALUE,
    }],
    activeDocumentId: 'invalid-updated-at',
  });

  await page.goto('/');
  await expect(page.getByLabel('編み図編集盤面')).toBeVisible();
  await page.getByRole('button', { name: '編み図', exact: true }).click();

  const item = page.locator('.document').first();
  await expect(item.locator('.document-name')).toHaveText('壊れた日時');
  // 日時が表せなくても一覧を描き、`<time>`の日時属性だけを省く。
  await expect(item.locator('time')).toHaveText('更新 日時不明');
  await expect(item.locator('time')).not.toHaveAttribute('datetime');
  await expect(page.getByRole('button', { name: '壊れた日時、1段×1目、更新 日時不明' })).toBeVisible();
});
