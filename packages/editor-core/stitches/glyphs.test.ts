import { describe, expect, it } from 'vitest';
import { STITCHES } from './catalog';
import { getGlyphDefinition, glyphPdfCommands, glyphSvg, type GlyphDefinition } from './glyphs';

/** 記号定義の各要素から、描かれるべきパス命令の数を数える。 */
function expectedPathCounts(definition: GlyphDefinition) {
  const counts = { moveTo: 0, lineTo: 0, ellipse: 0, bezierCurveTo: 0 };
  for (const primitive of definition.primitives) {
    counts.moveTo += 1;
    if (primitive.kind === 'line') counts.lineTo += 1;
    else if (primitive.kind === 'polyline') counts.lineTo += primitive.points.length - 1;
    else if (primitive.kind === 'ellipse') counts.ellipse += 1;
    else counts.bezierCurveTo += primitive.curves.length;
  }
  return counts;
}

/** PDFの描画命令から、前後の座標変換・線の設定と、パス部分の演算子と数値の組を取り出す。 */
function parsePdfGlyph(commands: string) {
  const match = /^q 1 0 0 -1 0 (\S+) cm (\S+) w 1 J 1 j (.+) S Q$/.exec(commands);
  if (!match) throw new Error(`unexpected PDF glyph commands: ${commands}`);
  const operations: Array<{ operator: string; operands: number[] }> = [];
  let operands: number[] = [];
  for (const token of match[3].split(' ')) {
    if (/^[mlc]$/.test(token)) {
      operations.push({ operator: token, operands });
      operands = [];
    } else {
      operands.push(Number(token));
    }
  }
  expect(operands, 'operands after the last path operator').toEqual([]);
  return { height: Number(match[1]), strokeWidth: Number(match[2]), operations };
}

describe('glyph regression coverage', () => {
  it('sizes every picker SVG to its symbol slot, including whiteout', () => {
    for (const stitch of STITCHES) {
      expect(glyphSvg(stitch.key), stitch.key).toMatch(/<svg\b[^>]*style="width:100%;height:100%"/);
    }
  });

  it('keeps a glyph definition and SVG for every persistent stitch ID', () => {
    expect(STITCHES).toHaveLength(31);
    for (const stitch of STITCHES.filter((item) => item.key !== 'erase')) {
      expect(getGlyphDefinition(stitch.key), stitch.key).toBeDefined();
      expect(glyphSvg(stitch.key), stitch.key).toContain('<svg');
    }
  });
});

describe('PDF glyph drawing commands', () => {
  it('approximates the yarn-over circle with four cubic curves', () => {
    expect(glyphPdfCommands('yo')).toEqual({
      width: 100,
      height: 100,
      commands: 'q 1 0 0 -1 0 100 cm 9 w 1 J 1 j 85 50 m'
        + ' 85 69.33 69.33 85 50 85 c 30.67 85 15 69.33 15 50 c'
        + ' 15 30.67 30.67 15 50 15 c 69.33 15 85 30.67 85 50 c S Q',
    });
  });

  it('writes every cubic curve of the twist stitch', () => {
    expect(glyphPdfCommands('twist_stitch')?.commands).toBe(
      'q 1 0 0 -1 0 100 cm 9 w 1 J 1 j 17 82 m 30 83 43 77 58 64 c 75 49 71 16 51 14 c'
        + ' 31 12 25 44 40 63 c 50 76 65 82 83 82 c S Q',
    );
  });

  it('starts a separate subpath for each line and curve of a twisted cross', () => {
    expect(glyphPdfCommands('purl_left_cross_twist_stitch')).toEqual({
      width: 200,
      height: 100,
      commands: 'q 1 0 0 -1 0 100 cm 9 w 1 J 1 j 24 16 m 77 40 l 128 61 m 176 84 l 110 84 m 144 84 l'
        + ' 38 79 m 64 85 180 34 155 16 c 128 4 61 58 78 88 c S Q',
    });
  });

  it('writes every polyline point after its first move', () => {
    expect(glyphPdfCommands('right_up_two_one')?.commands).toBe(
      'q 1 0 0 -1 0 100 cm 9 w 1 J 1 j 36 84 m 104 50 l 48 14 l 104 50 m 160 86 l S Q',
    );
  });

  it('writes a complete path for every exportable stitch', () => {
    for (const stitch of STITCHES.filter((item) => item.renderKind === 'glyph')) {
      const definition = getGlyphDefinition(stitch.key)!;
      const pdf = glyphPdfCommands(stitch.key);
      expect(pdf, stitch.key).toBeDefined();
      expect([pdf!.width, pdf!.height], stitch.key).toEqual([definition.width, definition.height]);
      const { height, strokeWidth, operations } = parsePdfGlyph(pdf!.commands);
      expect([height, strokeWidth], stitch.key).toEqual([definition.height, definition.strokeWidth]);
      for (const { operator, operands } of operations) {
        expect(operands, `${stitch.key} ${operator}`).toHaveLength(operator === 'c' ? 6 : 2);
        expect(operands.every(Number.isFinite), `${stitch.key} ${operator}`).toBe(true);
      }
      const counts = expectedPathCounts(definition);
      expect({
        m: operations.filter(({ operator }) => operator === 'm').length,
        l: operations.filter(({ operator }) => operator === 'l').length,
        c: operations.filter(({ operator }) => operator === 'c').length,
      }, stitch.key).toEqual({ m: counts.moveTo, l: counts.lineTo, c: counts.ellipse * 4 + counts.bezierCurveTo });
    }
  });

  it('has no drawing commands for whiteout or unknown keys', () => {
    expect(glyphPdfCommands('erase')).toBeUndefined();
    expect(glyphPdfCommands('missing')).toBeUndefined();
  });
});
