import { gzipSync, gunzipSync, strFromU8, strToU8 } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { Board, packCell } from '../model/Board';
import { decodeBackup, encodeBackup } from '../storage/backupCodec';
import { bytesToBase64 } from '../util/base64';
import { STITCH_BY_KEY, STITCH_CATALOG_VERSION } from './catalog';
import { drawCell } from '../drawing/drawCell';
import { getGlyphDefinition, glyphPdfCommands } from './glyphs';

const additions = [
  ['right_up_two_one_cross', 30, '右上2×1交差', 'purl_right_up_two_cross'],
  ['left_up_two_one_cross', 31, '左上2×1交差', 'purl_left_up_two_cross'],
] as const;

describe('knit 2×1 cable stitches', () => {
  it('pins catalog v5 and the metadata of both symbols', () => {
    expect(STITCH_CATALOG_VERSION).toBe(5);
    for (const [key, id, name] of additions) {
      expect(STITCH_BY_KEY.get(key)).toMatchObject({
        id, key, name, width: 3, height: 1, consumes: 3, produces: 3,
        category: 'cable', standardStatus: 'extension', standardReference: 'JIS交差記号の拡張', renderKind: 'glyph',
      });
    }
  });

  it.each(additions)('draws %s like its purl version without the purl bar', (key, _id, _name, purlKey) => {
    const glyph = getGlyphDefinition(key)!;
    const purl = getGlyphDefinition(purlKey)!;
    expect(glyph).toMatchObject({ width: 300, height: 100, strokeWidth: 9 });
    // 裏目版は、交差の線のあとに裏目を表す短い横線を1本足している。
    expect(glyph.primitives).toEqual(purl.primitives.slice(0, -1));
    expect(glyph.primitives.every((primitive) => primitive.kind !== 'line' || primitive.from.y !== primitive.to.y)).toBe(true);
  });

  it.each(additions)('draws %s on the board/PNG and PDF from the same geometry', (key, id) => {
    const context = {
      save: vi.fn(), translate: vi.fn(), scale: vi.fn(), beginPath: vi.fn(),
      moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), restore: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    drawCell(context, packCell(id, 0x123456), 10, 20, 30);
    expect(context.stroke).toHaveBeenCalledOnce();
    expect(context.strokeStyle).toBe('#123456');
    const lines = getGlyphDefinition(key)!.primitives.map((primitive) => {
      if (primitive.kind !== 'line') throw new Error(`${key} uses ${primitive.kind}`);
      return primitive;
    });
    expect(vi.mocked(context.moveTo).mock.calls).toEqual(lines.map(({ from }) => [from.x, from.y]));
    expect(vi.mocked(context.lineTo).mock.calls).toEqual(lines.map(({ to }) => [to.x, to.y]));
    expect(glyphPdfCommands(key)!.commands).toMatch(/^q 1 0 0 -1 0 100 cm 9 w 1 J 1 j .* S Q$/);
    expect(STITCH_BY_KEY.get(key)!.svg).toContain('viewBox="0 0 300 100"');
  });

  it('round-trips both IDs, colors and footprints in a v5 backup', () => {
    const board = new Board(1, 6);
    expect(board.place(0, 0, 'right_up_two_one_cross', '#123456', false)).toBe(true);
    expect(board.place(0, 3, 'left_up_two_one_cross', '#abcdef', false)).toBe(true);
    expect(board.ownerAt(0, 2)).toBe(board.ownerAt(0, 0));
    expect(board.ownerAt(0, 5)).toBe(board.ownerAt(0, 3));
    const encoded = encodeBackup([{ id: 'fixture', name: '2×1交差', rows: 1, cols: 6, cells: board.cells.buffer as ArrayBuffer, createdAt: 0, updatedAt: 0 }], []);
    expect(JSON.parse(strFromU8(gunzipSync(encoded))).stitchCatalogVersion).toBe(5);
    expect(new Uint32Array(decodeBackup(encoded).documents[0].cells)).toEqual(board.cells);
  });

  it('still reads v4 backups', () => {
    const values = new Uint32Array([packCell(28, 0x123456), 0]);
    const fixture = gzipSync(strToU8(JSON.stringify({
      format: 'knitting-editor', version: 2, stitchCatalogVersion: 4,
      documents: [{ name: 'v4', rows: 1, cols: 2, cells: bytesToBase64(new Uint8Array(values.buffer)) }], blocks: [],
    })));
    expect(new Uint32Array(decodeBackup(fixture).documents[0].cells)).toEqual(values);
  });
});
