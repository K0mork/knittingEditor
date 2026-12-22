import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Board } from '../model/Board';
import * as database from './database';

const { getKnitRows, saveKnitRows, saveDocument, boardFromDocument } = database;
let chart: database.ChartDocument;

beforeEach(async () => { chart = await database.createDocument('編む編み図', 20, 4); });
afterEach(async () => {
  vi.restoreAllMocks();
  for (const document of await database.listDocuments()) await database.deleteDocument(document.id);
});

describe('knit rows in the settings store', () => {
  it('keeps the purchased and the trial rows apart for each chart', async () => {
    const other = await database.createDocument('別の編み図', 20, 4);
    expect(await getKnitRows(chart.id)).toEqual({});
    await saveKnitRows(chart.id, { pro: 80 });
    await saveKnitRows(chart.id, { trial: 5 });
    await saveKnitRows(other.id, { pro: 3 });
    expect(await getKnitRows(chart.id)).toEqual({ pro: 80, trial: 5 });
    expect(await getKnitRows(other.id)).toEqual({ pro: 3 });
  });

  it('does not touch the chart itself', async () => {
    const before = await database.listDocuments();
    await saveKnitRows(chart.id, { pro: 12 });
    expect(await database.listDocuments()).toEqual(before);
  });

  it('removes both rows with the chart and does not bring them back with a late write', async () => {
    const other = await database.createDocument('残す編み図', 20, 4);
    await saveKnitRows(chart.id, { pro: 12, trial: 4 });
    await saveKnitRows(other.id, { pro: 7 });
    const early = saveKnitRows(chart.id, { pro: 13 });
    const removal = database.deleteDocuments([chart.id], other.id);
    const late = saveKnitRows(chart.id, { pro: 14, trial: 5 });
    await Promise.all([early, removal, late]);
    expect(await getKnitRows(chart.id)).toEqual({});
    expect(await getKnitRows(other.id)).toEqual({ pro: 7 });
  });

  it('is not carried over by a copy or a .knit backup', async () => {
    await saveKnitRows(chart.id, { pro: 12, trial: 4 });
    const copy = await database.duplicateDocument(chart.id);
    expect(await getKnitRows(copy.id)).toEqual({});
    const { documents } = await database.importBackup(await database.exportBackup([chart.id]));
    expect(documents).toHaveLength(1);
    expect(await getKnitRows(documents[0].id)).toEqual({});
    expect(await getKnitRows(chart.id)).toEqual({ pro: 12, trial: 4 });
  });

  it('saves the board and the rows together, or neither', async () => {
    await saveKnitRows(chart.id, { pro: 12, trial: 4 });
    const board = boardFromDocument(chart);
    board.resize(21, 4);
    await expect(saveDocument(chart, board, () => { throw new Error('rows'); })).rejects.toThrow('rows');
    expect((await database.listDocuments())[0].rows).toBe(20);
    expect(await getKnitRows(chart.id)).toEqual({ pro: 12, trial: 4 });
    const saved = await saveDocument(chart, board, () => ({ pro: 13, trial: 5 }));
    expect(saved.rows).toBe(21);
    expect(await getKnitRows(chart.id)).toEqual({ pro: 13, trial: 5 });
    await saveDocument(saved, board);
    expect(await getKnitRows(chart.id)).toEqual({ pro: 13, trial: 5 });
  });

  it('writes the rows to the new chart when another tab changed the original', async () => {
    await saveKnitRows(chart.id, { pro: 12 });
    await saveDocument(chart, new Board(20, 5));
    const conflict = await saveDocument(chart, new Board(21, 4), () => ({ pro: 13 }));
    expect(conflict.id).not.toBe(chart.id);
    expect(await getKnitRows(conflict.id)).toEqual({ pro: 13 });
    expect(await getKnitRows(chart.id)).toEqual({ pro: 12 });
  });
});
