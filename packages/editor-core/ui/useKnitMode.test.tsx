import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SaveOutcome } from '../state/useEditorSession';
import { KNIT_PENDING_MESSAGE, KNIT_PROGRESS_LOAD_ERROR_MESSAGE, useKnitMode, type KnitMode } from './useKnitMode';

declare global { var IS_REACT_ACT_ENVIRONMENT: boolean | undefined; }
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
});

function renderKnitMode(saveNow: () => Promise<SaveOutcome>, loadProgress = async () => true) {
  const notify = vi.fn();
  let latest!: KnitMode;
  let documentId: string | undefined = 'a';
  function Probe() {
    latest = useKnitMode({ activeDocumentId: documentId, loadProgress, saveNow, notify });
    return null;
  }
  root = createRoot(document.createElement('div'));
  act(() => root!.render(<Probe />));
  const setDocument = (id: string | undefined) => act(() => { documentId = id; root!.render(<Probe />); });
  return { knit: () => latest, notify, setDocument };
}

describe('useKnitMode', () => {
  for (const outcome of ['saved', 'idle'] as const) {
    it(`enters after the save finishes as ${outcome} and prepares the screen first`, async () => {
      const ui = renderKnitMode(async () => outcome);
      const prepare = vi.fn(() => expect(ui.knit().active).toBe(false));
      await act(async () => { expect(await ui.knit().enter(prepare)).toBe(true); });
      expect(prepare).toHaveBeenCalledOnce();
      expect(ui.knit().active).toBe(true);
      expect(ui.notify).not.toHaveBeenCalled();
      act(() => ui.knit().exit());
      expect(ui.knit().active).toBe(false);
    });
  }

  it('stays in the editor and explains why while the save is pending', async () => {
    const ui = renderKnitMode(async () => 'pending');
    const prepare = vi.fn();
    await act(async () => { expect(await ui.knit().enter(prepare)).toBe(false); });
    expect(ui.knit().active).toBe(false);
    expect(prepare).not.toHaveBeenCalled();
    expect(ui.notify).toHaveBeenCalledWith(KNIT_PENDING_MESSAGE);
  });

  it('stays in the editor and explains why while the last row cannot be read, then enters on the next try', async () => {
    const saveNow = vi.fn(async (): Promise<SaveOutcome> => 'saved');
    const loadProgress = vi.fn(async () => true).mockResolvedValueOnce(false);
    const ui = renderKnitMode(saveNow, loadProgress);
    await act(async () => { expect(await ui.knit().enter(() => {})).toBe(false); });
    expect(ui.knit().active).toBe(false);
    expect(ui.notify.mock.calls).toEqual([[KNIT_PROGRESS_LOAD_ERROR_MESSAGE]]);
    expect(saveNow).not.toHaveBeenCalled();
    await act(async () => { expect(await ui.knit().enter(() => {})).toBe(true); });
    expect(ui.knit().active).toBe(true);
  });

  it('leaves the failure notice to the save error and stays in the editor', async () => {
    const ui = renderKnitMode(async () => 'failed');
    const prepare = vi.fn();
    await act(async () => { expect(await ui.knit().enter(prepare)).toBe(false); });
    expect(ui.knit().active).toBe(false);
    expect(prepare).not.toHaveBeenCalled();
    expect(ui.notify).not.toHaveBeenCalled();
  });

  it('does not enter when another chart opens while saving, and ignores a second request', async () => {
    let finish!: (outcome: SaveOutcome) => void;
    const saveNow = vi.fn(() => new Promise<SaveOutcome>((resolve) => { finish = resolve; }));
    const ui = renderKnitMode(saveNow);
    let first!: Promise<boolean>;
    act(() => { first = ui.knit().enter(() => {}); });
    await act(async () => { expect(await ui.knit().enter(() => {})).toBe(false); });
    expect(saveNow).toHaveBeenCalledOnce();
    ui.setDocument('b');
    await act(async () => { finish('saved'); expect(await first).toBe(false); });
    expect(ui.knit().active).toBe(false);
  });

  it('does not enter behind a dialog that opened while the save was running', async () => {
    let finish!: (outcome: SaveOutcome) => void;
    const saveNow = vi.fn(() => new Promise<SaveOutcome>((resolve) => { finish = resolve; }));
    const ui = renderKnitMode(saveNow);
    const prepare = vi.fn();
    let entering!: Promise<boolean>;
    await act(async () => { entering = ui.knit().enter(prepare); });
    document.body.innerHTML = '<section role="dialog" aria-modal="true"></section>';
    await act(async () => { finish('saved'); expect(await entering).toBe(false); });
    expect(ui.knit().active).toBe(false);
    expect(prepare).not.toHaveBeenCalled();
  });

  it('enters from a dialog that is still on the screen while it closes', async () => {
    document.body.innerHTML = '<section role="dialog" aria-modal="true"></section>';
    const ui = renderKnitMode(async () => 'idle');
    await act(async () => { expect(await ui.knit().enter(() => {})).toBe(true); });
    expect(ui.knit().active).toBe(true);
  });

  it('returns to editing when another chart opens and does not come back with the first chart', async () => {
    const ui = renderKnitMode(async () => 'saved');
    await act(async () => { await ui.knit().enter(() => {}); });
    expect(ui.knit().active).toBe(true);
    ui.setDocument('b');
    expect(ui.knit().active).toBe(false);
    ui.setDocument('a');
    expect(ui.knit().active).toBe(false);
  });

  it('cannot enter before a chart is open', async () => {
    const saveNow = vi.fn(async (): Promise<SaveOutcome> => 'saved');
    const ui = renderKnitMode(saveNow);
    ui.setDocument(undefined);
    await act(async () => { expect(await ui.knit().enter(() => {})).toBe(false); });
    expect(saveNow).not.toHaveBeenCalled();
  });
});
