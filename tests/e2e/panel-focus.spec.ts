import { expect, test } from './fixtures';

for (const name of ['編み図', '盤面', 'ブロック', '出力']) {
  test(`${name}のパネルを閉じると、開いたボタンへフォーカスが戻る`, async ({ page }) => {
    await page.goto('/');
    const opener = page.getByRole('button', { name, exact: true });
    const drawer = page.locator('.drawer');
    // WebKitはクリックしたボタンへフォーカスを移さないので、事前のfocus()なしで戻り先を確かめる。
    await opener.click();
    await expect(drawer.locator('h2').first()).toBeFocused();
    await drawer.getByRole('button', { name: '閉じる', exact: true }).click();
    await expect(drawer).toBeHidden();
    await expect(opener).toBeFocused();
  });
}
