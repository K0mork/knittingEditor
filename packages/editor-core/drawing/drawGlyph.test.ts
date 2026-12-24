import { describe, expect, it } from 'vitest';
import { STITCHES } from '../stitches/catalog';
import { getGlyphDefinition, type GlyphDefinition } from '../stitches/glyphs';
import { drawGlyph } from './drawGlyph';

type CanvasCall = [string, ...unknown[]];

/** Canvasへの命令を引数ごと順に記録する。strokeでは、そのときの線の色・太さ・端と角の形を残す。 */
function recordingContext() {
  const calls: CanvasCall[] = [];
  const record = (name: string) => (...args: unknown[]) => { calls.push([name, ...args]); };
  const context = {
    strokeStyle: '', lineWidth: 0, lineCap: '', lineJoin: '',
    save: record('save'),
    translate: record('translate'),
    scale: record('scale'),
    beginPath: record('beginPath'),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    ellipse: record('ellipse'),
    bezierCurveTo: record('bezierCurveTo'),
    stroke() { calls.push(['stroke', this.strokeStyle, this.lineWidth, this.lineCap, this.lineJoin]); },
    restore: record('restore'),
  };
  return { context: context as unknown as CanvasRenderingContext2D, calls };
}

const PATH_CALLS = new Set(['moveTo', 'lineTo', 'ellipse', 'bezierCurveTo']);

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

describe('Canvas glyph drawing commands', () => {
  it('draws the yarn-over circle as one ellipse subpath', () => {
    const { context, calls } = recordingContext();
    drawGlyph(context, 'yo', 10, 20, 30, '#123456');
    expect(calls).toEqual([
      ['save'],
      ['translate', 10, 20],
      ['scale', 0.3, 0.3],
      ['beginPath'],
      ['moveTo', 85, 50],
      ['ellipse', 50, 50, 35, 35, 0, 0, Math.PI * 2],
      ['stroke', '#123456', 9, 'round', 'round'],
      ['restore'],
    ]);
  });

  it('draws the twist stitch as four connected cubic curves', () => {
    const { context, calls } = recordingContext();
    drawGlyph(context, 'twist_stitch', 0, 0, 100, '#000000');
    expect(calls.filter(([name]) => PATH_CALLS.has(name))).toEqual([
      ['moveTo', 17, 82],
      ['bezierCurveTo', 30, 83, 43, 77, 58, 64],
      ['bezierCurveTo', 75, 49, 71, 16, 51, 14],
      ['bezierCurveTo', 31, 12, 25, 44, 40, 63],
      ['bezierCurveTo', 50, 76, 65, 82, 83, 82],
    ]);
  });

  it('starts a separate subpath for each line and curve of a twisted cross', () => {
    const { context, calls } = recordingContext();
    drawGlyph(context, 'purl_left_cross_twist_stitch', 0, 0, 100, '#000000');
    expect(calls.filter(([name]) => PATH_CALLS.has(name))).toEqual([
      ['moveTo', 24, 16], ['lineTo', 77, 40],
      ['moveTo', 128, 61], ['lineTo', 176, 84],
      ['moveTo', 110, 84], ['lineTo', 144, 84],
      ['moveTo', 38, 79],
      ['bezierCurveTo', 64, 85, 180, 34, 155, 16],
      ['bezierCurveTo', 128, 4, 61, 58, 78, 88],
    ]);
  });

  it('draws every polyline point after its first move', () => {
    const { context, calls } = recordingContext();
    drawGlyph(context, 'right_up_two_one', 0, 0, 100, '#000000');
    expect(calls.filter(([name]) => PATH_CALLS.has(name))).toEqual([
      ['moveTo', 36, 84], ['lineTo', 104, 50], ['lineTo', 48, 14],
      ['moveTo', 104, 50], ['lineTo', 160, 86],
    ]);
  });

  it('draws one complete stroked path for every exportable stitch', () => {
    for (const stitch of STITCHES.filter((item) => item.renderKind === 'glyph')) {
      const definition = getGlyphDefinition(stitch.key)!;
      const { context, calls } = recordingContext();
      drawGlyph(context, stitch.key, 4, 8, 20, '#123456');
      const names = calls.map(([name]) => name);
      expect(names.slice(0, 4), stitch.key).toEqual(['save', 'translate', 'scale', 'beginPath']);
      expect(names.slice(-2), stitch.key).toEqual(['stroke', 'restore']);
      expect(calls.slice(1, 3), stitch.key).toEqual([['translate', 4, 8], ['scale', 0.2, 0.2]]);
      expect(calls.at(-2), stitch.key).toEqual(['stroke', '#123456', definition.strokeWidth, 'round', 'round']);
      const path = names.slice(4, -2);
      expect(path.every((name) => PATH_CALLS.has(name)), stitch.key).toBe(true);
      expect({
        moveTo: path.filter((name) => name === 'moveTo').length,
        lineTo: path.filter((name) => name === 'lineTo').length,
        ellipse: path.filter((name) => name === 'ellipse').length,
        bezierCurveTo: path.filter((name) => name === 'bezierCurveTo').length,
      }, stitch.key).toEqual(expectedPathCounts(definition));
    }
  });
});
