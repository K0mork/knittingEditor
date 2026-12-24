import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures';

/*
 * iOS版のProの案内のうち、寸法が決まっているところを測る。ダイアログはWebビルドに無いので、
 * `ios/Web/src/ProDialogs.tsx`と同じ要素を、アプリと同じ文字の大きさ（17px）とCSSで置く。
 */
const IOS_CSS = ['../../packages/editor-core/styles/base.css', '../../ios/Web/src/styles.css']
  .map((path) => readFileSync(new URL(path, import.meta.url), 'utf8')).join('\n');

/** 44px。LinuxのWebKitは、44pxの要素を43.99999pxと返すことがある。 */
const TAP_SIZE = 43.99;

const dialog = (body: string, actions: string) => `<!doctype html><html lang="ja"><head><style>${IOS_CSS}
  :root { font-size: 17px !important; }</style></head><body><div class="app-dialog-backdrop"><section class="app-dialog pro-dialog">
  <h2>購入が見つかりませんでした</h2><div class="pro-dialog-body">${body}</div><div class="app-dialog-actions">${actions}</div>
  </section></div></body></html>`;

test('復元の結果の3つのボタンを、標準の幅のiPhoneで一列に収める @phone @webkit-only', async ({ page }) => {
  await page.setContent(dialog('<p>購入したときのApple Accountでサインインしているか確かめてください。</p>',
    '<a class="primary" href="#">問い合わせる</a><button type="button">購入に進む</button><button type="button">閉じる</button>'));
  for (const width of [375, 390, 402, 430]) {
    await page.setViewportSize({ width, height: 800 });
    const boxes = await page.locator('.app-dialog-actions > *').evaluateAll((controls) => controls.map((control) => {
      const { top, height } = control.getBoundingClientRect();
      return { top: Math.round(top), height, clipped: control.scrollWidth > control.clientWidth + 1 };
    }));
    expect(new Set(boxes.map((box) => box.top)).size, `幅${width}pxで折り返した`).toBe(1);
    for (const box of boxes) {
      expect(box.height).toBeGreaterThanOrEqual(TAP_SIZE);
      expect(box.clipped, `幅${width}pxで文字が欠けた`).toBe(false);
    }
  }
});

test('購入の案内の「サポート」は44px四方以上を押せて、行の高さは変えない @phone @webkit-only', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.setContent(dialog('<p class="pro-dialog-note"><a href="#">サポート</a></p>', '<button type="button">閉じる</button>'));
  const link = (await page.locator('.pro-dialog-note a').boundingBox())!;
  expect(link.width).toBeGreaterThanOrEqual(TAP_SIZE);
  expect(link.height).toBeGreaterThanOrEqual(TAP_SIZE);
  const note = (await page.locator('.pro-dialog-note').boundingBox())!;
  expect(note.height).toBeLessThan(30);
});
