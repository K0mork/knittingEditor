import { expect, test } from './fixtures';
import { storedCharts } from './storage-helpers';

for (const [name, id] of [['右増し目', 27], ['左増し目', 28], ['浮き目', 29], ['右上2×1交差', 30], ['左上2×1交差', 31]] as const) {
  test(`selects and persists ${name} from 編み目記号`, async ({ page }) => {
    await page.goto('/');
    await expect(page.getByLabel('編み図編集盤面')).toBeVisible();
    await page.getByRole('button', { name: '編み目記号を選ぶ' }).click();
    const picker = page.getByRole('dialog', { name: '編み目記号' });
    const option = picker.getByRole('button', { name: new RegExp(`^${name}`) });
    await expect(option.locator('svg')).toBeVisible();
    await option.click();
    await expect(picker).not.toBeVisible();
    await expect(page.locator('.stitch-tool-name')).toHaveText(name);
    const canvas = page.getByLabel('編み図編集盤面');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + 28 + (box!.width - 28) / 2, box!.y + 28 + (box!.height - 28) / 2);
    const storedIds = async () => (await storedCharts(page))
      .flatMap((document) => document.cells.filter(Boolean).map((value) => value >>> 24));
    await expect.poll(storedIds).toEqual([id]);
    await page.reload();
    await expect(page.getByLabel('編み図編集盤面')).toBeVisible();
    await expect.poll(storedIds).toEqual([id]);
  });
}
