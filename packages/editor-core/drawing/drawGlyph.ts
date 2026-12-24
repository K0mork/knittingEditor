import { GLYPH_CELL, getGlyphDefinition } from '../stitches/glyphs';

export function drawGlyph(context: CanvasRenderingContext2D, key: string, x: number, y: number, cellSize: number, color: string): void {
  const definition = getGlyphDefinition(key);
  if (!definition) return;
  context.save();
  context.translate(x, y);
  context.scale(cellSize / GLYPH_CELL, cellSize / GLYPH_CELL);
  context.beginPath();
  for (const primitive of definition.primitives) {
    if (primitive.kind === 'line') {
      context.moveTo(primitive.from.x, primitive.from.y); context.lineTo(primitive.to.x, primitive.to.y);
    } else if (primitive.kind === 'polyline') {
      primitive.points.forEach((item, index) => index === 0 ? context.moveTo(item.x, item.y) : context.lineTo(item.x, item.y));
    } else if (primitive.kind === 'ellipse') {
      context.moveTo(primitive.cx + primitive.rx, primitive.cy);
      context.ellipse(primitive.cx, primitive.cy, primitive.rx, primitive.ry, 0, 0, Math.PI * 2);
    } else {
      context.moveTo(primitive.start.x, primitive.start.y);
      for (const curve of primitive.curves) context.bezierCurveTo(curve.control1.x, curve.control1.y, curve.control2.x, curve.control2.y, curve.to.x, curve.to.y);
    }
  }
  context.strokeStyle = color;
  context.lineWidth = definition.strokeWidth;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.stroke();
  context.restore();
}
