import { afterEach, describe, expect, it, vi } from 'vitest';
import { Board } from '../model/Board';
import { BoardHistory } from '../model/BoardHistory';
import { renderPdf } from './pdfRenderer';

describe('renderPdf worker failures', () => {
  const options = { layout: 'single', orientation: 'portrait', cellMillimeters: 5 } as const;
  afterEach(() => vi.unstubAllGlobals());

  function mockWorker(reply: (worker: Worker) => void) {
    const terminate = vi.fn();
    vi.stubGlobal('Worker', class {
      onmessage: Worker['onmessage'] = null;
      onerror: Worker['onerror'] = null;
      constructor() { queueMicrotask(() => this.onmessage?.call(this as unknown as Worker, { data: { ready: true } } as MessageEvent)); }
      terminate = terminate;
      postMessage() { queueMicrotask(() => reply(this as unknown as Worker)); }
    });
    return terminate;
  }

  it.each([undefined, '', '   '])('explains retry without recommending reload for an empty error message (%s)', async (message) => {
    const terminate = mockWorker((worker) => worker.onerror?.call(worker, message === undefined ? new Event('error') as ErrorEvent : { message } as ErrorEvent));
    await expect(renderPdf(new Board(1, 1), options)).rejects.toThrow('PDFを生成できませんでした。もう一度お試しください。');
    expect(terminate).toHaveBeenCalledOnce();
  });

  it('preserves an error message from PDF generation', async () => {
    const terminate = mockWorker((worker) => worker.onmessage?.call(worker, { data: { ok: false, error: '生成中の例外' } } as MessageEvent));
    await expect(renderPdf(new Board(1, 1), options)).rejects.toThrow('生成中の例外');
    expect(terminate).toHaveBeenCalledOnce();
  });

  it('rejects a constructor exception and allows a subsequent successful attempt', async () => {
    vi.stubGlobal('Worker', class { constructor() { throw new Error('Workerを開始できません'); } });
    await expect(renderPdf(new Board(1, 1), options)).rejects.toThrow('Workerを開始できません');
    mockWorker((worker) => worker.onmessage?.call(worker, { data: { ok: true, pdf: new ArrayBuffer(8) } } as MessageEvent));
    expect((await renderPdf(new Board(1, 1), options)).type).toBe('application/pdf');
  });
});


describe('renderPdf board snapshot', () => {
  const options = { layout: 'single', orientation: 'portrait', cellMillimeters: 5 } as const;
  afterEach(() => vi.unstubAllGlobals());

  /** readyを手で送るWorker。送られた要求と転送リストを記録する。 */
  function heldWorker() {
    const state = { instance: undefined as Worker | undefined, postMessage: vi.fn() };
    vi.stubGlobal('Worker', class {
      onmessage = null;
      terminate() {}
      postMessage = state.postMessage;
      constructor() { state.instance = this as unknown as Worker; }
    });
    const message = (data: unknown) => state.instance!.onmessage?.call(state.instance!, { data } as MessageEvent);
    return { state, message };
  }

  it('copies PDF cells once when export starts and transfers that copy after ready', async () => {
    const { state, message } = heldWorker();
    const board = new Board(2, 2);
    board.place(1, 1, 'knit', '#111111', false);
    const slice = vi.spyOn(board.cells, 'slice');
    const pending = renderPdf(board, options);
    expect(slice).toHaveBeenCalledOnce();
    expect(state.postMessage).not.toHaveBeenCalled();
    message({ ready: true });
    const [request, transfer] = state.postMessage.mock.calls[0];
    expect(request.cells).not.toBe(board.cells.buffer);
    expect(new Uint32Array(request.cells)).toEqual(board.cells);
    expect(transfer).toEqual([request.cells]);
    expect(transfer[0]).toBe(request.cells);
    // 重複したreadyでは送り直さない。
    message({ ready: true });
    expect(state.postMessage).toHaveBeenCalledOnce();
    expect(slice).toHaveBeenCalledOnce();
    message({ ok: true, pdf: new ArrayBuffer(8) });
    const blob = await pending;
    expect(blob.type).toBe('application/pdf');
    expect(blob.size).toBe(8);
  });

  it.each(['undo', 'insert row'] as const)('exports the board as it was when export started after %s before the worker is ready', async (change) => {
    const { state, message } = heldWorker();
    const board = new Board(4, 2);
    const history = new BoardHistory(board);
    board.place(0, 0, 'knit', '#c83264', false);
    board.addLine(1, 0, 2);
    history.record(board);
    const cells = Array.from(board.cells);
    const lines = board.lines;
    const pending = renderPdf(board, options, '#1e1e1e');
    // Workerの起動を待つ間に盤面を変える。
    if (change === 'undo') expect(history.undo(board)).toBe(true);
    else board.insertRow(0);
    expect(Array.from(board.cells)).not.toEqual(cells);
    expect(board.lines).not.toEqual(lines);
    message({ ready: true });
    const [request] = state.postMessage.mock.calls[0];
    expect(request).toMatchObject({ rows: 4, cols: 2, background: '#1e1e1e', layout: 'single' });
    expect(Array.from(new Uint32Array(request.cells))).toEqual(cells);
    expect(request.lines).toEqual([{ col: 1, top: 0, bottom: 2 }]);
    expect(request.lines).toBe(lines);
    message({ ok: true, pdf: new ArrayBuffer(8) });
    await pending;
  });

  it.each([
    { ok: true },
    { ok: true, pdf: null },
    { ok: false },
    {},
  ])('rejects a malformed PDF response with the retry message: %o', async (response) => {
    const { message } = heldWorker();
    const pending = renderPdf(new Board(1, 1), options);
    message({ ready: true });
    message(response);
    await expect(pending).rejects.toThrow('PDFを生成できませんでした。もう一度お試しください。');
  });
});
