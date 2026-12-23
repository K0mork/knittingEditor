import type { Locator } from '@playwright/test';
import { expect, test, type Page } from './fixtures';

/** 部品の大きさと間隔をそろえ、通知が操作するボタンを隠さないことを確かめる。 */

async function box(locator: Locator) {
  await expect(locator).toBeVisible();
  return (await locator.boundingBox())!;
}

const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function openEditor(page: Page) {
  await page.goto('/');
  await expect(page.getByLabel('編み図編集盤面')).toBeVisible();
}

async function selectRange(page: Page) {
  await page.getByRole('button', { name: '範囲', exact: true }).click();
  const board = await box(page.getByLabel('編み図編集盤面'));
  await page.mouse.move(board.x + 80, board.y + 80);
  await page.mouse.down();
  await page.mouse.move(board.x + 160, board.y + 160, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole('toolbar', { name: '選択範囲の操作' })).toBeVisible();
}

test('gives form controls and panel buttons matching sizes and gaps', async ({ page }) => {
  await openEditor(page);
  const drawer = page.locator('#app-drawer');

  await page.getByRole('button', { name: '出力', exact: true }).click();
  const save = await box(drawer.getByRole('button', { name: 'PNGを保存' }));
  for (const label of ['構成', '用紙']) expect((await box(drawer.getByLabel(label))).height, label).toBe(save.height);
  const slider = await box(drawer.getByLabel('1マスの画素数'));
  const value = await box(drawer.locator('output'));
  expect(Math.abs(slider.y + slider.height / 2 - (value.y + value.height / 2))).toBeLessThanOrEqual(1);
  await expect(drawer.locator('p', { hasText: 'ページ' })).toHaveCount(0);
  await drawer.getByRole('button', { name: '閉じる' }).click();

  await page.getByRole('button', { name: '盤面', exact: true }).click();
  const change = await box(drawer.getByRole('button', { name: '変更', exact: true }));
  expect((await box(drawer.getByLabel('段数'))).height).toBe(change.height);
  const presets = await Promise.all(['白', 'グレー', '黒'].map((name) => box(drawer.getByRole('button', { name, exact: true }))));
  for (const preset of presets) expect(Math.abs(preset.width - presets[0].width)).toBeLessThanOrEqual(1);
  await drawer.getByRole('button', { name: '閉じる' }).click();

  const range = await box(page.getByRole('button', { name: '範囲', exact: true }));
  const line = await box(page.getByRole('button', { name: '線', exact: true }));
  expect(Math.abs(range.width - line.width)).toBeLessThanOrEqual(1);

  await selectRange(page);
  await page.getByRole('button', { name: 'ブロック', exact: true }).click();
  const copy = await box(drawer.getByRole('button', { name: '保存せずコピーして貼付' }));
  const saveBlock = await box(drawer.getByRole('button', { name: '選択範囲をブロック保存' }));
  expect(saveBlock.width).toBe(copy.width);
  expect(saveBlock.y - (copy.y + copy.height)).toBe(8);
});

test('keeps notices off the buttons of the open panel and the selection toolbar', async ({ page }) => {
  await openEditor(page);
  await page.getByRole('button', { name: '編み図', exact: true }).click();
  const drawer = page.locator('#app-drawer');
  await drawer.getByRole('button', { name: '新しい編み図を複製' }).click();
  const toast = page.locator('.toast');
  await expect(toast).toHaveText('編み図を複製しました');
  expect(overlaps(await box(toast), await box(drawer))).toBe(false);
  await drawer.getByRole('button', { name: '閉じる' }).click();

  await selectRange(page);
  await page.getByRole('button', { name: '消去', exact: false }).filter({ hasText: '消去' }).click();
  await expect(toast).toHaveText('選択範囲に消すものがありません');
  expect(overlaps(await box(toast), await box(page.getByRole('toolbar', { name: '選択範囲の操作' })))).toBe(false);
});
