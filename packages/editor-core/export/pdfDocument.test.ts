import { describe, expect, it } from 'vitest';
import { Board, packCell } from '../model/Board';
import { boardSurface } from '../model/boardColors';
import { STITCHES, STITCH_BY_KEY } from '../stitches/catalog';
import { buildPdf, pdfGuideLine, pdfMajorGridWidth, pdfMinorGridWidth, type PdfRequest } from './pdfDocument';
import { PDF_CREDIT_FOOTER, PDF_CREDIT_QR, pdfPageLayout } from './pdfLayout';
import { pdfStreams as decodedStreams } from './pdfStreams.test-helper';

function request(rows: number, cols: number, dense: boolean): PdfRequest {
  const cells = new Uint32Array(rows * cols);
  if (dense) cells.fill(packCell(STITCH_BY_KEY.get('knit')!.id, 0x111111));
  return {
    rows, cols, cells: cells.buffer,
    layout: 'single', orientation: 'portrait', cellMillimeters: 5,
  };
}

/** ページの命令から、通常の罫線を除いた太線の横線のy座標と縦線のx座標を取り出す。 */
function majorGrid(page: string): { width: number; horizontal: number[]; vertical: number[] } {
  const match = page.match(/^([\d.]+) w 0\.400 0\.400 0\.400 RG (.*)S$/m);
  if (!match) return { width: 0, horizontal: [], vertical: [] };
  const horizontal: number[] = [];
  const vertical: number[] = [];
  for (const [, x1, y1, x2, y2] of match[2].matchAll(/([\d.]+) ([\d.]+) m ([\d.]+) ([\d.]+) l/g)) {
    if (y1 === y2) horizontal.push(Number(y1));
    else if (x1 === x2) vertical.push(Number(x1));
  }
  return { width: Number(match[1]), horizontal, vertical };
}

/** ページの塗りつぶしを、色ごとにまとめた矩形として取り出す。 */
function fills(page: string): Array<{ color: string; rects: Array<{ x: number; y: number; width: number; height: number }> }> {
  return [...page.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) rg ((?:[\d.]+ [\d.]+ [\d.]+ [\d.]+ re )+)f/g)].map((match) => ({
    color: [match[1], match[2], match[3]].join(' '),
    rects: [...match[4].matchAll(/([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re /g)].map((rect) => ({
      x: Number(rect[1]), y: Number(rect[2]), width: Number(rect[3]), height: Number(rect[4]),
    })),
  }));
}

/** `#rrggbb`を、PDFの塗りと同じ0〜1の3つの値にする。 */
const pdfColor = (hex: string) => [1, 3, 5].map((index) => (parseInt(hex.slice(index, index + 2), 16) / 255).toFixed(3)).join(' ');

const gridPages = (pdf: Uint8Array) => decodedStreams(pdf).filter((stream) => stream.includes(' re W n'));

/** クレジットのQRを構成する黒い矩形。 */
function creditRects(page: string): number[][] {
  const segment = /0 g ((?:[\d.]+ [\d.]+ [\d.]+ [\d.]+ re )+)f\n/.exec(page);
  expect(segment, 'QRの矩形').not.toBeNull();
  return [...segment![1].matchAll(/([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re /g)].map(([, x, y, width, height]) => [Number(x), Number(y), Number(width), Number(height)]);
}

/** クレジットのQRの外接矩形と、サイト名・URLがページ内にあることを確かめる。 */
function expectCreditInsideMargins(page: string, layout: ReturnType<typeof pdfPageLayout>): void {
  const { pageWidth, pageHeight, margin, footer } = layout;
  expect(page).toContain('(https://knittingeditor.com/) Tj');
  const name = Array.from('棒針編み図エディタ').map((character) => character.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  expect(page).toContain(`<${name}> Tj`);
  const rects = creditRects(page);
  const left = Math.min(...rects.map((rect) => rect[0]));
  const right = Math.max(...rects.map((rect) => rect[0] + rect[2]));
  const bottom = Math.min(...rects.map((rect) => rect[1]));
  const top = Math.max(...rects.map((rect) => rect[1] + rect[3]));
  expect(rects.length).toBeGreaterThan(100);
  // QRは右下の余白内にあり、図の領域より下にある。
  expect(left).toBeGreaterThanOrEqual(pageWidth - margin - PDF_CREDIT_QR - 0.01);
  expect(right).toBeLessThanOrEqual(pageWidth - margin + 0.01);
  expect(bottom).toBeGreaterThanOrEqual(margin - 0.01);
  expect(top).toBeLessThanOrEqual(margin + footer + 0.01);
  expect(left).toBeGreaterThan(pageWidth / 2);
  expect(top).toBeLessThan(pageHeight / 2);
  // 46pt角のQRのデータ部分（4モジュールの余白を除く）に収まる。
  expect(right - left).toBeLessThanOrEqual(PDF_CREDIT_QR);
  expect(top - bottom).toBeLessThanOrEqual(PDF_CREDIT_QR);
}

describe('PDF worker', () => {
  it.each(STITCHES.filter((stitch) => stitch.width > 1 || stitch.height > 1).flatMap((stitch) =>
    [-1, 0].map((rowOffset) => ({ stitch, key: stitch.key, rowOffset })),
  ))('draws overlapping $key (row offset $rowOffset) on every intersecting tile within a board clip', ({ stitch, rowOffset }) => {
    const input: PdfRequest = { ...request(60, 70, false), layout: 'tiled' };
    const layout = pdfPageLayout(input.rows, input.cols, input);
    // 幅の広い記号は重なり列より前、2段の記号は重なり段から置く。
    const row = layout.stepRows + rowOffset;
    const col = stitch.width > 1 ? layout.stepCols - 1 : layout.stepCols;
    new Uint32Array(input.cells)[row * input.cols + col] = packCell(stitch.id, 0x123456);
    const pages = gridPages(buildPdf(input));
    layout.tiles.forEach((tile, index) => {
      const overlaps = row < tile.row + tile.rows && row + stitch.height > tile.row && col < tile.col + tile.cols && col + stitch.width > tile.col;
      expect(pages[index].includes(`/S${stitch.id} Do`)).toBe(overlaps);
      const originX = layout.margin + layout.rowLabelWidth;
      const originY = layout.pageHeight - layout.margin - layout.colLabelHeight - tile.rows * layout.cellSize;
      const clip = `q ${originX.toFixed(3)} ${originY.toFixed(3)} ${(tile.cols * layout.cellSize).toFixed(3)} ${(tile.rows * layout.cellSize).toFixed(3)} re W n`;
      expect(pages[index]).toContain(clip);
      if (overlaps) {
        expect(pages[index].indexOf(clip)).toBeLessThan(pages[index].indexOf(`/S${stitch.id} Do`));
        expect(pages[index]).toMatch(/Do Q\nQ\n0 g BT/);
      }
    });
  });

  it('writes a syntactically structured PDF', () => {
    const pdf = buildPdf(request(20, 20, true));
    const text = new TextDecoder().decode(pdf);
    expect(text.startsWith('%PDF-1.7')).toBe(true);
    expect(text.endsWith('%%EOF\n')).toBe(true);
    expect(text).toContain('/Subtype /Form');
    expect(text).not.toContain('/ImageMask true');
    expect(decodedStreams(pdf).join('\n')).toMatch(/50 12 m 50 88 l/);
  });

  it('keeps a dense one-million-cell PDF compact', () => {
    const started = performance.now();
    const pdf = buildPdf(request(1000, 1000, true));
    expect(pdf.byteLength).toBeLessThan(20_000_000);
    expect(performance.now() - started).toBeLessThan(15_000);
  }, 20_000);

  it('draws the credit inside the bottom and right margins of a single-page PDF', () => {
    const input: PdfRequest = { ...request(10, 10, false), includeCredit: true };
    const layout = pdfPageLayout(10, 10, input);
    expect(layout.footer).toBe(PDF_CREDIT_FOOTER);
    const pages = decodedStreams(buildPdf(input)).filter((stream) => stream.includes('BT'));
    expect(pages).toHaveLength(1);
    expectCreditInsideMargins(pages[0], layout);
    // QRは矩形だけで描き、画像は埋め込まない。
    expect(pages[0]).not.toContain('/Image');
  });

  it('draws the credit on every tiled page, including legend-only pages', () => {
    const glyphs = STITCHES.filter((stitch) => stitch.renderKind === 'glyph');
    const cols = glyphs.reduce((sum, stitch) => sum + stitch.width, 0) + 1;
    const board = new Board(2, cols);
    let col = 0;
    for (const stitch of glyphs) {
      expect(board.place(0, col, stitch.key, '#111111', false), stitch.key).toBe(true);
      col += stitch.width;
    }
    const legend = { legendCount: glyphs.length, legendHeights: glyphs.map((stitch) => stitch.height) };
    const input: PdfRequest = { rows: board.rows, cols: board.cols, cells: board.cells.buffer as ArrayBuffer, layout: 'tiled', orientation: 'portrait', cellMillimeters: 5, includeTitleAndLegend: true, includeCredit: true, ...legend };
    const layout = pdfPageLayout(board.rows, board.cols, input);
    expect(layout.legendPages.length).toBeGreaterThan(0);
    const pages = decodedStreams(buildPdf(input)).filter((stream) => stream.includes('BT'));
    expect(pages).toHaveLength(layout.pageCount);
    // URLとQRは、図のページにも一覧だけのページにも入る。
    for (const page of pages) expectCreditInsideMargins(page, layout);
    const legendOnly = pages.slice(layout.tiles.length);
    expect(legendOnly).toHaveLength(layout.legendPages.length);
    for (const page of legendOnly) {
      expect(page).toContain('(https://knittingeditor.com/) Tj');
      expect(creditRects(page).length).toBeGreaterThan(100);
      // 一覧だけのページには盤面のクリップがない。
      expect(page).not.toContain(' re W n');
    }
  });

  it('leaves the credit out when the option is off', () => {
    const page = decodedStreams(buildPdf(request(10, 10, false))).find((stream) => stream.includes(' re W n'))!;
    expect(pdfPageLayout(10, 10, request(10, 10, false)).footer).toBe(0);
    expect(page).not.toContain('/F2');
    expect(page).not.toContain('(https://knittingeditor.com/) Tj');
  });

  it('paints the white-out symbol in PDF instead of dropping it', () => {
    const input = request(1, 1, false);
    new Uint32Array(input.cells)[0] = packCell(STITCH_BY_KEY.get('erase')!.id, 0xffffff);
    const commands = decodedStreams(buildPdf(input)).join('\n');
    expect(commands).toMatch(/1 1 1 rg [\d.]+ [\d.]+ [\d.]+ [\d.]+ re f/);
  });

  it('references every persistent glyph in a combined PDF fixture', () => {
    const glyphs = STITCHES.filter((stitch) => stitch.renderKind === 'glyph');
    const cols = glyphs.reduce((sum, stitch) => sum + stitch.width, 0) + 1;
    const board = new Board(2, cols);
    let col = 0;
    for (const stitch of glyphs) {
      expect(board.place(0, col, stitch.key, '#123456', false), stitch.key).toBe(true);
      col += stitch.width;
    }
    expect(board.place(0, col, 'erase', '#ffffff', false)).toBe(true);

    const streams = decodedStreams(buildPdf({
      rows: board.rows, cols: board.cols, cells: board.cells.buffer as ArrayBuffer,
      layout: 'single', orientation: 'portrait', cellMillimeters: 5,
    })).join('\n');

    for (const stitch of glyphs) expect(streams).toContain(`/S${stitch.id} Do`);
    expect(streams).toMatch(/1 1 1 rg [\d.]+ [\d.]+ [\d.]+ [\d.]+ re f/);
  });

  it('numbers rows and columns on all four sides like the PNG output', () => {
    const commands = decodedStreams(buildPdf(request(20, 20, false))).join('\n');
    // 1〜20の番号が、目は上下、段は左右に1つずつで計4回ずつ現れる。
    for (const number of [1, 10, 20]) expect(commands.match(new RegExp(`\\(${number}\\) Tj`, 'g'))).toHaveLength(4);
    expect(commands).not.toContain('(21) Tj');
  });

  it('numbers each tiled page with the rows and columns on that page', () => {
    const pages = decodedStreams(buildPdf({ ...request(60, 40, false), layout: 'tiled' }))
      .filter((stream) => stream.includes(' Tj ET'));
    expect(pages.length).toBeGreaterThan(1);
    // 1ページ目は左上（最上段・左端の目）から始まる。
    expect(pages[0]).toContain('(60) Tj');
    expect(pages[0]).toContain('(40) Tj');
    expect(pages.at(-1)).toContain('(1) Tj');
  });

  it('thins the numbers on a large single-page chart instead of overlapping them', () => {
    const commands = decodedStreams(buildPdf(request(1000, 1000, false))).join('\n');
    expect(commands).toContain('(1000) Tj');
    expect(commands).toContain('(50) Tj');
    expect(commands).not.toContain('(49) Tj');
  });

  it('paints the chosen ground and 1-row stripes, and leaves a white ground to the paper', () => {
    const [white] = gridPages(buildPdf(request(3, 4, false)));
    const { cellSize } = pdfPageLayout(3, 4, request(3, 4, false));
    const whiteFills = fills(white);
    // 白い地は紙のままにし、1段おきの縞（3段なら2段分）だけを塗る。
    expect(whiteFills).toHaveLength(1);
    expect(whiteFills[0].color).toBe(pdfColor(boardSurface('#ffffff', 'pdf').stripe));
    expect(whiteFills[0].rects).toHaveLength(2);
    expect(whiteFills[0].rects.every((rect) => rect.width === 4 * cellSize && rect.height === cellSize)).toBe(true);

    const input = { ...request(3, 4, false), background: '#1e1e1e' };
    const { pageHeight, margin, rowLabelWidth, colLabelHeight, cellSize: darkCell } = pdfPageLayout(3, 4, input);
    const page = decodedStreams(buildPdf(input)).find((stream) => stream.includes(' re W n'))!;
    const [ground, stripes] = fills(page);
    expect(ground.color).toBe(pdfColor(boardSurface('#1e1e1e', 'pdf').background));
    expect(ground.rects).toHaveLength(1);
    expect(ground.rects[0].x).toBeCloseTo(margin + rowLabelWidth, 2);
    expect(ground.rects[0].y).toBeCloseTo(pageHeight - margin - colLabelHeight - 3 * darkCell, 2);
    expect(ground.rects[0].width).toBeCloseTo(4 * darkCell, 2);
    expect(ground.rects[0].height).toBeCloseTo(3 * darkCell, 2);
    // 地の色より、縞と罫線のほうが明るい。
    expect(stripes.color).toBe(pdfColor(boardSurface('#1e1e1e', 'pdf').stripe));
    const lineGray = Number(page.match(new RegExp(`${pdfMinorGridWidth(darkCell).toFixed(3)} w ([\\d.]+) [\\d.]+ [\\d.]+ RG`))![1]);
    expect(lineGray).toBeGreaterThan(Number(stripes.color.split(' ')[0]));
  });

  it.each(['#ffffff', '#808080', '#000000'])('uses the PNG stripe and grid look on the %s ground', (background) => {
    const input = { ...request(12, 11, false), background };
    const { cellSize } = pdfPageLayout(12, 11, input);
    const page = decodedStreams(buildPdf(input)).find((stream) => stream.includes(' re W n'))!;
    const png = boardSurface(background, 'png');
    expect(fills(page).map((fill) => fill.color)).toContain(pdfColor(png.stripe));
    expect(page).toContain(`${pdfMinorGridWidth(cellSize).toFixed(3)} w ${pdfColor(png.minorLine)} RG`);
    expect(page).toContain(`${pdfMajorGridWidth(cellSize).toFixed(3)} w ${pdfColor(png.majorLine)} RG`);
  });

  it('writes the grid widths from the cell size as literal PDF operators', () => {
    // 72pt（25.4mm）のマスでは、通常の線が3pt、太線が6ptになる。
    const large: PdfRequest = { ...request(12, 12, false), layout: 'tiled', cellMillimeters: 25.4 };
    expect(pdfPageLayout(12, 12, large).cellSize).toBeCloseTo(72, 6);
    const [largePage] = gridPages(buildPdf(large));
    expect(largePage).toContain('3.000 w');
    expect(largePage).toContain('6.000 w');

    // 0.5mmのマスでは、計算値が下限を下回るので0.12pt・0.24ptを書く。
    const small: PdfRequest = { ...request(12, 12, false), layout: 'tiled', cellMillimeters: 0.5 };
    expect(pdfPageLayout(12, 12, small).cellSize).toBeLessThan(2.88);
    const [smallPage] = gridPages(buildPdf(small));
    expect(smallPage).toContain('0.120 w');
    expect(smallPage).toContain('0.240 w');
  });

  it('keeps the 1-row stripes on the same board rows from page to page', () => {
    const input: PdfRequest = { ...request(60, 40, false), layout: 'tiled' };
    const layout = pdfPageLayout(60, 40, input);
    const pages = gridPages(buildPdf(input));
    layout.tiles.forEach((tile, index) => {
      const stripes = fills(pages[index]).find((fill) => fill.rects.every((rect) => Math.abs(rect.height - layout.cellSize) < 0.01))!;
      const originY = layout.pageHeight - layout.margin - layout.colLabelHeight - tile.rows * layout.cellSize;
      const rows = stripes.rects.map((rect) => tile.row + tile.rows - 1 - Math.round((rect.y - originY) / layout.cellSize));
      const expected = Array.from({ length: tile.rows }, (_, localRow) => tile.row + localRow).filter((row) => row % 2 === 0);
      expect(rows).toEqual(expected);
    });
  });

  it('counts the 1-row stripes on the whole board when a page starts on an odd row', () => {
    // 6mmのA4縦分割では1ページ44段。60段なので2ページ目は段43（0始まりの奇数）から始まる。
    const input: PdfRequest = { ...request(60, 30, false), layout: 'tiled', cellMillimeters: 6 };
    const layout = pdfPageLayout(60, 30, input);
    expect(layout.tiles).toHaveLength(2);
    expect(layout.tiles[1].row).toBe(43);
    expect(layout.tiles[1].row % 2).toBe(1);
    const pages = gridPages(buildPdf(input));
    layout.tiles.forEach((tile, index) => {
      const stripes = fills(pages[index]).find((fill) => fill.rects.every((rect) => Math.abs(rect.height - layout.cellSize) < 0.01))!;
      const originY = layout.pageHeight - layout.margin - layout.colLabelHeight - tile.rows * layout.cellSize;
      const rows = stripes.rects.map((rect) => tile.row + tile.rows - 1 - Math.round((rect.y - originY) / layout.cellSize));
      // 縞はページごとではなく、上から数えた盤面全体の段の偶奇で決まる。
      const expected = Array.from({ length: tile.rows }, (_, localRow) => tile.row + localRow).filter((row) => row % 2 === 0);
      expect(rows, `page ${index + 1}`).toEqual(expected);
      // 2ページ目の先頭は奇数段なので、ページ内の1行目には縞を置かない。
      if (index === 1) expect(rows).not.toContain(tile.row);
    });
  });

  it('draws major lines at the numbered tens of a single-page chart', () => {
    const input = request(25, 23, false);
    const { pageHeight, margin, rowLabelWidth, colLabelHeight, cellSize } = pdfPageLayout(25, 23, input);
    const [page] = gridPages(buildPdf(input));
    const originX = margin + rowLabelWidth;
    const originY = pageHeight - margin - colLabelHeight - 25 * cellSize;
    const major = majorGrid(page);
    expect(major.width).toBeCloseTo(cellSize * 2 / 24, 3);
    // PDFの座標は下が0なので、段番号nの上の線は下端からnセル上、目番号nの左の線は右端からnセル左にある。
    expect(major.horizontal.map((y) => Math.round((y - originY) / cellSize))).toEqual([20, 10]);
    expect(major.vertical.map((x) => 23 - Math.round((x - originX) / cellSize))).toEqual([20, 10]);
  });

  it('aligns the major lines on every tiled page with the board-wide numbers', () => {
    // 段数・列数が10の倍数でないと、左上から数えた位置と番号の10の倍数がずれる。
    const [totalRows, totalCols] = [65, 43];
    const input: PdfRequest = { ...request(totalRows, totalCols, false), layout: 'tiled' };
    const { pageHeight, margin, rowLabelWidth, colLabelHeight, cellSize, tiles } = pdfPageLayout(totalRows, totalCols, input);
    const pages = gridPages(buildPdf(input));
    expect(pages).toHaveLength(tiles.length);
    expect(tiles.length).toBeGreaterThan(1);
    const rowNumbers = new Set<number>();
    const colNumbers = new Set<number>();
    tiles.forEach((tile, index) => {
      const originX = margin + rowLabelWidth;
      const originY = pageHeight - margin - colLabelHeight - tile.rows * cellSize;
      const major = majorGrid(pages[index]);
      // 線の位置を盤面全体の段番号・目番号に戻す。ページの中の番号の範囲にある10の倍数だけが太線になる。
      const rows = major.horizontal.map((y) => totalRows - tile.row - tile.rows + Math.round((y - originY) / cellSize));
      const cols = major.vertical.map((x) => totalCols - tile.col - Math.round((x - originX) / cellSize));
      const expectedRows = [10, 20, 30, 40, 50, 60].filter((number) => number <= totalRows - tile.row && number >= totalRows - tile.row - tile.rows);
      const expectedCols = [10, 20, 30, 40].filter((number) => number <= totalCols - tile.col && number >= totalCols - tile.col - tile.cols);
      expect(rows.sort((a, b) => a - b), `page ${index + 1} rows`).toEqual(expectedRows);
      expect(cols.sort((a, b) => a - b), `page ${index + 1} cols`).toEqual(expectedCols);
      rows.forEach((number) => rowNumbers.add(number));
      cols.forEach((number) => colNumbers.add(number));
    });
    expect([...rowNumbers].sort((a, b) => a - b)).toEqual([10, 20, 30, 40, 50, 60]);
    expect([...colNumbers].sort((a, b) => a - b)).toEqual([10, 20, 30, 40]);
  });
});

it('線の点線を各タイルに描き、矢印は下端が途中にあるタイルにだけ描く', () => {
  const input: PdfRequest = { ...request(100, 2, false), layout: 'tiled' };
  const layout = pdfPageLayout(input.rows, input.cols, input);
  input.lines = [{ col: 0, top: 0, bottom: layout.tileRows + 5 }];
  const pages = gridPages(buildPdf(input));
  layout.tiles.forEach((tile, index) => {
    const intersects = tile.row < input.lines![0].bottom && tile.row + tile.rows > 1;
    expect(pages[index].includes('] 0 d')).toBe(intersects);
    const hasEnd = input.lines![0].bottom - 1 >= tile.row && input.lines![0].bottom < tile.row + tile.rows;
    expect(pages[index].includes(' l h f')).toBe(hasEnd);
  });
});

it('線だけを使った編み図にも一覧の最後に線の見本を加える', () => {
  const input: PdfRequest = { ...request(8, 2, false), includeTitleAndLegend: true, lines: [{ col: 0, top: 0, bottom: 4 }] };
  const pages = gridPages(buildPdf(input));
  expect(pages.join('\n')).toContain('<7dda> Tj');
  expect((pages.join('\n').match(/ l h f/g) ?? []).length).toBe(2);
});

it('PDFの点線を盤面と同じ比率で描く（線はマスの9%、矢印は長さ46%・幅52%）', () => {
  const commands = pdfGuideLine(50, 200, 100, 20, '#ffffff', true);
  expect(commands).toContain('1.800 w [2.800 2.000] 0 d 50.000 200.000 m 50.000 109.200 l S');
  expect(commands).toContain('[] 0 d 50.000 100.000 m 44.800 109.200 l 55.200 109.200 l h f');
});

it.each([-1, 0, 1, 2])('重なりのあるA4分割の境目から%i段の下端に矢印を正しいページへ1回だけ描く', (offset) => {
  const input: PdfRequest = { ...request(90, 20, false), layout: 'tiled' };
  const layout = pdfPageLayout(input.rows, input.cols, input);
  expect(layout.stepRows).toBe(layout.tileRows - 1);
  expect(layout.tiles.length).toBeGreaterThan(1);
  const bottom = layout.tiles[1].row + offset;
  input.lines = [{ col: 0, top: 0, bottom }];
  const pages = gridPages(buildPdf(input));
  expect(pages).toHaveLength(layout.tiles.length);
  expect(pages.join('\n').match(/ l h f/g)).toHaveLength(1);
  const arrowTiles = layout.tiles.filter((tile) => bottom - 1 >= tile.row && bottom < tile.row + tile.rows);
  expect(arrowTiles).toHaveLength(1);
  layout.tiles.forEach((tile, index) => {
    const hasEnd = arrowTiles.includes(tile);
    expect(pages[index].includes(' l h f'), `page ${index + 1}`).toBe(hasEnd);
    if (hasEnd) {
      const originX = layout.margin + layout.rowLabelWidth;
      const originY = layout.pageHeight - layout.margin - layout.colLabelHeight - tile.rows * layout.cellSize;
      const arrowY = originY + (tile.rows - bottom + tile.row) * layout.cellSize;
      expect(pages[index]).toContain(`[] 0 d ${(originX + layout.cellSize / 2).toFixed(3)} ${arrowY.toFixed(3)} m`);
    }
  });
});

it('一覧の線と記号の名前を同じ文字サイズで見本の縦中央に合わせる', () => {
  const input: PdfRequest = { ...request(8, 2, false), includeTitleAndLegend: true, lines: [{ col: 0, top: 0, bottom: 4 }] };
  new Uint32Array(input.cells)[0] = packCell(STITCH_BY_KEY.get('knit')!.id, 0x000000);
  const commands = gridPages(buildPdf(input)).join('\n');
  const names = [...commands.matchAll(/\/F2 ([\d.]+) Tf [\d.]+ ([\d.]+) Td <(7dda|886876ee)> Tj/g)];
  expect(names).toHaveLength(2);
  expect(names[0][1]).toBe('8');
  expect(names[1][1]).toBe(names[0][1]);
  expect(names[1][2]).toBe(names[0][2]);
  const sample = [...commands.matchAll(/\[\] 0 d [\d.]+ ([\d.]+) m [\d.]+ ([\d.]+) l [\d.]+ [\d.]+ l h f/g)].at(-1)!;
  const shaft = [...commands.matchAll(/\[[\d.]+ [\d.]+\] 0 d [\d.]+ ([\d.]+) m/g)].at(-1)!;
  const center = (Number(shaft[1]) + Number(sample[1])) / 2;
  expect(Number(names[1][2]) + 8 * (0.752 - 0.221) / 2).toBeCloseTo(center, 2);
});

describe('PDF stream test helper', () => {
  const pdf = () => buildPdf(request(3, 3, true));
  /** `index`番目の圧縮ストリームの中身の始まりの位置と長さ。 */
  function stream(bytes: Uint8Array, index: number): { start: number; length: number; header: number } {
    const binary = new TextDecoder('latin1').decode(bytes);
    const match = [...binary.matchAll(/\/Length (\d+) \/Filter \/FlateDecode >>\nstream\n/g)][index];
    return { start: match.index + match[0].length, length: Number(match[1]), header: match.index };
  }

  it('decodes every compressed stream of a generated PDF', () => {
    const bytes = pdf();
    const count = new TextDecoder('latin1').decode(bytes).split('\nstream\n').length - 1;
    const streams = decodedStreams(bytes);
    expect(streams).toHaveLength(count);
    expect(streams.join('\n')).toMatch(/50 12 m 50 88 l/);
  });

  it.each([
    ['a broken zlib header', (bytes: Uint8Array) => { bytes[stream(bytes, 0).start] = 0; }, /展開できません/],
    ['a changed compressed byte', (bytes: Uint8Array) => { const { start, length } = stream(bytes, 0); bytes[start + length - 1] ^= 0xff; }, /チェックサムが合いません/],
    ['a truncated last stream', (bytes: Uint8Array) => {
      // 最後のストリーム（ページの命令）の/Lengthを短くする。他のストリームは正常なまま。
      const binary = new TextDecoder('latin1').decode(bytes);
      const all = [...binary.matchAll(/\/Length (\d+) /g)];
      const last = all.at(-1)!;
      const shorter = String(Number(last[1]) - 1).padStart(last[1].length, '0');
      bytes.set(new TextEncoder().encode(shorter), last.index + '/Length '.length);
    }, /長さが\/Lengthと合いません/],
    ['an uncompressed stream', (bytes: Uint8Array) => {
      const { header } = stream(bytes, 0);
      bytes.set(new TextEncoder().encode('/Filter /FlateDecodX'), new TextDecoder('latin1').decode(bytes).indexOf('/Filter', header));
    }, /圧縮されていないストリーム/],
  ] as const)('fails instead of skipping %s', (_name, corrupt, message) => {
    const bytes = pdf();
    corrupt(bytes);
    expect(() => decodedStreams(bytes)).toThrow(message);
  });
});
