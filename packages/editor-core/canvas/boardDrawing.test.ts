import { describe, expect, it } from 'vitest';
import { STITCHES } from '../stitches/catalog';
import {
  LIGHT_CANVAS_CHROME,
  canvasLabelMetrics,
  canvasLabels,
  fitCanvasLabels,
  glyphSearchStart,
  readCanvasChrome,
} from './boardDrawing';
import { LABEL_SIZE, canvasCellAt } from './viewportGeometry';

describe('glyphSearchStart', () => {
  it('includes off-screen anchors whose multi-cell glyph overlaps the viewport', () => {
    const maxWidth = Math.max(...STITCHES.map((stitch) => stitch.width));
    const maxHeight = Math.max(...STITCHES.map((stitch) => stitch.height));

    expect(glyphSearchStart(8, 9)).toEqual({
      row: 8 - maxHeight + 1,
      col: 9 - maxWidth + 1,
    });
    expect(glyphSearchStart(0, 0)).toEqual({ row: 0, col: 0 });
  });
});

describe('readCanvasChrome', () => {
  it('falls back to the light colors when the stylesheet defines no canvas colors', () => {
    expect(readCanvasChrome(document.createElement('div'))).toEqual(LIGHT_CANVAS_CHROME);
  });

  it('reads the surround, the number band and the numbers from the stylesheet variables', () => {
    const element = document.createElement('div');
    element.style.setProperty('--canvas-surround', '#1c221f');
    element.style.setProperty('--canvas-label-band', 'rgba(28, 34, 31, .96)');
    element.style.setProperty('--canvas-label', '#b6c2ba');
    document.body.append(element);
    expect(readCanvasChrome(element)).toEqual({ surround: '#1c221f', labelBand: 'rgba(28, 34, 31, .96)', label: '#b6c2ba' });
    element.remove();
  });
});

describe('screen label layout and hit testing', () => {
  it('excludes both bands after scrolling and at enlarged text sizes', () => {
    const view = { x: -24, y: -24, cell: 30 };
    expect(canvasCellAt({ x: 50, y: 12 }, view)).toBeUndefined();
    expect(canvasCellAt({ x: 12, y: 50 }, view)).toBeUndefined();
    expect(canvasCellAt({ x: 50, y: 50 }, view)).toEqual({ row: 2, col: 2 });
    expect(canvasCellAt({ x: 50, y: 50 }, view, 56)).toBeUndefined();
  });

  it('scales the font and band with the root font and leaves room for wide numbers', () => {
    expect(canvasLabelMetrics(24)).toEqual({ fontSize: 16.5, band: 42 });
    expect(canvasLabelMetrics(16, 25)).toEqual({ fontSize: 11, band: 33 });
  });

  it('caps the band and shrinks the font until the widest row number fits', () => {
    expect(canvasLabelMetrics(32)).toEqual({ fontSize: 22, band: LABEL_SIZE * 1.5 });
    expect(canvasLabelMetrics(64, 200)).toEqual({ fontSize: 44 * 34 / 200, band: LABEL_SIZE * 1.5 });
    // 文字の幅は大きさに比例するので、縮めた文字で測った幅に8pxを足しても帯を超えない。
    for (const [rootFontSize, digits] of [[24, 4], [32, 3], [32, 4], [48, 4], [53, 2], [64, 4]]) {
      const natural = canvasLabelMetrics(rootFontSize).fontSize;
      const widthAt = (size: number) => digits * 0.6 * size;
      const { fontSize, band } = canvasLabelMetrics(rootFontSize, widthAt(natural));
      expect(band).toBeLessThanOrEqual(LABEL_SIZE * 1.5);
      expect(fontSize).toBeLessThanOrEqual(natural);
      expect(widthAt(fontSize) + 8).toBeLessThanOrEqual(band + 1e-9);
    }
  });

  it('measures again when the real text width does not scale exactly with the font size', () => {
    // 小さい文字ほど相対的に幅が広くなる、比例しない測り方。
    const measure = (size: number) => 4 * 0.6 * size + 3;
    const { fontSize, band } = fitCanvasLabels(32, measure);
    expect(band).toBe(LABEL_SIZE * 1.5);
    expect(measure(fontSize) + 8).toBeLessThanOrEqual(band);
    expect(fitCanvasLabels(16, (size) => 2 * 0.6 * size)).toEqual({ fontSize: 11, band: LABEL_SIZE });
  });

  it('thins four-pixel cells and keeps all label extents outside the corner', () => {
    const labels = canvasLabels(1000, 0, 999, -20, 4, 28, 28, 700);
    expect(labels.length).toBeGreaterThan(0);
    labels.forEach((label, index) => {
      expect(label.number % 10).toBe(0);
      expect(label.position - 14).toBeGreaterThanOrEqual(28);
      if (index) expect(label.position - labels[index - 1].position).toBeGreaterThanOrEqual(32);
    });
  });
});
