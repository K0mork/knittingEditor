// App Store提出用のスクリーンショットと旧下書きのPNGが、表の解像度と透過の条件を満たすか確かめる。
//   node ios/scripts/check-screenshots.mjs
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SHOTS = ['01-editor', '02-stitches', '03-export', '04-background', '05-dark'];
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');

export const SCREENSHOTS = [
  // App Store Connectが要求する提出サイズ。
  ...SHOTS.map((shot) => ({ file: `app-store-iphone-6.9-${shot}.png`, width: 1320, height: 2868 })),
  // App Store ConnectのiPhoneの欄はmedium displayの大きさしか受け付けない（#353）。
  ...SHOTS.map((shot) => ({ file: `app-store-iphone-6.3-${shot}.png`, width: 1206, height: 2622 })),
  ...SHOTS.map((shot) => ({ file: `app-store-ipad-13-${shot}.png`, width: 2064, height: 2752 })),
  // iPhone Duoは閉じたときの外側の画面と、開いたときの内側の画面（どちらも縦）。
  ...SHOTS.map((shot) => ({ file: `app-store-iphone-duo-outer-${shot}.png`, width: 1398, height: 2034 })),
  ...SHOTS.map((shot) => ({ file: `app-store-iphone-duo-inner-${shot}.png`, width: 2007, height: 2853 })),
  // 製品ページのヘッダと検索結果に共通で使う画像（16:9）。
  // この画像は透過を含められない。
  { file: 'app-store-creative-universal.png', width: 5244, height: 2950, opaque: true },
  // 解像度確認用の旧下書き。
  { file: 'iphone-16-editor-simulator.png', width: 1179, height: 2556 },
  { file: 'ipad-10-editor-simulator.png', width: 1640, height: 2360 },
  { file: 'ipad-10-editor-landscape-simulator.png', width: 2360, height: 1640 },
  { file: 'iphone-16-launch-simulator.png', width: 1179, height: 2556 },
  { file: 'ipad-10-launch-simulator.png', width: 1640, height: 2360 },
];

/** PNGの署名とIHDRから幅・高さ・透過の有無を読む。PNGでなければ`undefined`。 */
function parsePng(buffer) {
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return undefined;
  if (buffer.toString('ascii', 12, 16) !== 'IHDR' || buffer.readUInt32BE(8) !== 13) return undefined;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  // 色の種類が4（グレースケール＋アルファ）か6（RGB＋アルファ）なら透過を持つ。
  let transparent = buffer[25] === 4 || buffer[25] === 6;
  // tRNSチャンクは、色の種類0・2・3の画像に透過を足す。
  for (let offset = 8; offset + 12 <= buffer.length;) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    if (type === 'tRNS') transparent = true;
    if (type === 'IEND') break;
    offset += 12 + length;
    if (offset > buffer.length) return undefined;
  }
  return { width, height, transparent };
}

/** 指定したフォルダーの画像が表の条件を満たすか確かめる。問題をすべて並べてErrorを投げる。 */
export function checkScreenshots(directory) {
  const problems = [];
  for (const { file, width, height, opaque } of SCREENSHOTS) {
    let buffer;
    try {
      buffer = readFileSync(resolve(directory, file));
    } catch (error) {
      if (error.code === 'ENOENT') {
        problems.push(`missing screenshot ${file}`);
        continue;
      }
      throw error;
    }
    const png = parsePng(buffer);
    if (!png) {
      problems.push(`${file} is not a PNG`);
      continue;
    }
    if (png.width !== width || png.height !== height) problems.push(`unexpected screenshot size for ${file}: ${png.width}x${png.height}`);
    if (opaque && png.transparent) problems.push(`App Store creative asset must not have an alpha channel: ${file}`);
  }
  if (problems.length > 0) throw new Error(problems.join('\n'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkScreenshots(fileURLToPath(new URL('../docs/screenshots/', import.meta.url)));
  console.log('screenshots have the expected sizes and the creative asset is opaque');
}
