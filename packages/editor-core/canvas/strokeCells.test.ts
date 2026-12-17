import { describe, expect, it } from 'vitest';
import { rasterLine } from './strokeCells';

describe('rasterLine', () => {
  it('returns the single cell when both endpoints are the same', () => {
    expect(rasterLine({ row: 2, col: 3 }, { row: 2, col: 3 })).toEqual([{ row: 2, col: 3 }]);
  });

  it('returns every cell along horizontal and vertical lines', () => {
    expect(rasterLine({ row: 1, col: 1 }, { row: 1, col: 3 })).toEqual([
      { row: 1, col: 1 }, { row: 1, col: 2 }, { row: 1, col: 3 },
    ]);
    expect(rasterLine({ row: 1, col: 1 }, { row: 3, col: 1 })).toEqual([
      { row: 1, col: 1 }, { row: 2, col: 1 }, { row: 3, col: 1 },
    ]);
  });

  it('returns the cells along a diagonal in both directions', () => {
    expect(rasterLine({ row: 0, col: 0 }, { row: 2, col: 2 })).toEqual([
      { row: 0, col: 0 }, { row: 1, col: 1 }, { row: 2, col: 2 },
    ]);
    expect(rasterLine({ row: 2, col: 2 }, { row: 0, col: 0 })).toEqual([
      { row: 2, col: 2 }, { row: 1, col: 1 }, { row: 0, col: 0 },
    ]);
  });
});
