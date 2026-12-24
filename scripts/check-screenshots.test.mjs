// @vitest-environment node
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkScreenshots, SCREENSHOTS } from '../ios/scripts/check-screenshots.mjs';

const screenshotsDirectory = fileURLToPath(new URL('../ios/docs/screenshots/', import.meta.url));
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');

function pngChunk(type, data = Buffer.alloc(0)) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length, 0);
  header.write(type, 4, 'ascii');
  return Buffer.concat([header, data, Buffer.alloc(4)]);
}

function png(width, height, { colorType = 2, chunks = [] } = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  return Buffer.concat([PNG_SIGNATURE, pngChunk('IHDR', ihdr), ...chunks, pngChunk('IEND')]);
}

const temporaryDirectories = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

// 表のすべてのファイルを正しい大きさの合成PNGで置き、指定したファイルだけを変えて確かめる。
function editedDirectory(edit = () => {}) {
  const directory = mkdtempSync(join(tmpdir(), 'check-screenshots-'));
  temporaryDirectories.push(directory);
  for (const { file, width, height } of SCREENSHOTS) writeFileSync(join(directory, file), png(width, height));
  edit(directory);
  return directory;
}

describe('checkScreenshots', () => {
  it('accepts the screenshots in the repository', () => {
    expect(() => checkScreenshots(screenshotsDirectory)).not.toThrow();
  });

  it('reports every screenshot with a wrong size at once', () => {
    const directory = editedDirectory((folder) => {
      writeFileSync(join(folder, 'app-store-iphone-6.9-01-editor.png'), png(1320, 2867));
      writeFileSync(join(folder, 'app-store-ipad-13-02-stitches.png'), png(2063, 2752));
    });
    expect(() => checkScreenshots(directory)).toThrow(/app-store-iphone-6\.9-01-editor\.png: 1320x2867[\s\S]*app-store-ipad-13-02-stitches\.png: 2063x2752/);
  });

  it('reports a missing screenshot', () => {
    const directory = editedDirectory((folder) => unlinkSync(join(folder, 'app-store-iphone-duo-inner-03-export.png')));
    expect(() => checkScreenshots(directory)).toThrow(/missing screenshot app-store-iphone-duo-inner-03-export\.png/);
  });

  it('reports a file that is not a PNG', () => {
    const directory = editedDirectory((folder) => writeFileSync(join(folder, 'iphone-16-editor-simulator.png'), 'not a png'));
    expect(() => checkScreenshots(directory)).toThrow(/iphone-16-editor-simulator\.png is not a PNG/);
  });

  it.each([
    ['color type 4', { colorType: 4 }],
    ['color type 6', { colorType: 6 }],
    ['a tRNS chunk', { colorType: 2, chunks: [pngChunk('tRNS', Buffer.from([0, 0, 0]))] }],
  ])('rejects a creative asset with %s', (_, options) => {
    const directory = editedDirectory((folder) => {
      writeFileSync(join(folder, 'app-store-creative-universal.png'), png(5244, 2950, options));
    });
    expect(() => checkScreenshots(directory)).toThrow(/App Store creative asset must not have an alpha channel/);
  });
});
