import { delayAutosave, expectAutosaveDelayed, expectAutosaved } from './board-helpers';
import { expect, test, type Page } from './fixtures';

/** 編集画面から同一タブで開く内部リンク。 */
const destinations = [
  { label: '編み図のテンプレート', path: '/templates/', heading: '編み図のテンプレート' },
  { label: 'プライバシーポリシー', path: '/privacy/', heading: 'プライバシーポリシー' },
] as const;

/** 自動保存を止めたまま盤面を編集し、編集画面の案内からリンクを押せる状態にする。 */
async function editWithAutosaveHeld(page: Page, label: string) {
  const canvas = page.getByLabel('編み図編集盤面', { exact: false });
  await expect(canvas).toBeVisible();
  await delayAutosave(page);
  const box = await canvas.boundingBox();
  await page.mouse.click(box!.x + 75, box!.y + 75);
  await expect(canvas).toHaveAttribute('aria-label', /記号1個/);
  await expectAutosaveDelayed(page);
  await page.getByRole('button', { name: '編み図', exact: true }).click();
  const link = page.locator('#app-drawer').getByRole('link', { name: label, exact: true });
  await expect(link).toBeVisible();
  return { canvas, link };
}

for (const destination of destinations) {
  test(`saves an edit made immediately before opening ${destination.path}`, async ({ page }) => {
    await page.goto('/');
    const { canvas, link } = await editWithAutosaveHeld(page, destination.label);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${destination.path}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(destination.heading);

    // 戻って読み込み直し、画面の状態ではなく端末内から編集が復元されることを確かめる。
    await page.goBack();
    await expect(page.getByRole('heading', { name: '棒針編み図エディタ' })).toBeVisible();
    await page.reload();
    await expect(canvas).toHaveAttribute('aria-label', /記号1個/);
  });

  test(`keeps the edited board when saving before ${destination.path} fails`, async ({ page }) => {
    await page.goto('/');
    // 起動時の編み図の作成が終わる前に書き込みを失敗させると、盤面自体が出なくなる。
    // 盤面が出て初期状態が保存されてから、編み図の書き込みだけを失敗させる。
    const canvas = page.getByLabel('編み図編集盤面', { exact: false });
    await expect(canvas).toBeVisible();
    await expectAutosaved(page);
    await page.evaluate(() => {
      const original = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'documents') throw new DOMException('test quota', 'QuotaExceededError');
        return original.apply(this, args);
      };
    });
    const { link } = await editWithAutosaveHeld(page, destination.label);
    await link.click();
    const notice = `編集を保存できなかったため、${destination.label}を開きませんでした。「出力」からバックアップを書き出してください。`;
    await expect(page.locator('.toast')).toHaveText(notice);
    await page.waitForTimeout(1_000);
    await expect(page.locator('.toast')).toHaveText(notice);
    await expect(page.getByRole('heading', { name: '棒針編み図エディタ' })).toBeVisible();
    await expect(canvas).toHaveAttribute('aria-label', /記号1個/);
  });
}
