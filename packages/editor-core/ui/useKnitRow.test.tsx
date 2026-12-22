import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Board } from '../model/Board';
import type { KnitRows } from '../model/knitProgress';
import { KnitProgressStore } from '../state/knitProgressStore';
import {
  clampKnitRow, KNIT_ROW_SAVE_ERROR_MESSAGE, parseKnitRowInput, useKnitRow, useKnitRowShortcuts,
  type KnitRow, type KnitRowOptions,
} from './useKnitRow';

declare global { var IS_REACT_ACT_ENVIRONMENT: boolean | undefined; }
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

/** 保存先の無い（メモリ上だけの）編み図。 */
const chart = (rows: number, id = 'a') => new KnitProgressStore(new Board(rows, 2), id);

function renderKnitRow(initial: Partial<KnitRowOptions> & { store: KnitProgressStore }) {
  const notify = vi.fn();
  let options: KnitRowOptions = { total: initial.store.board.rows, access: 'pro', active: true, notify, ...initial };
  let latest!: KnitRow;
  function Probe() {
    latest = useKnitRow(options);
    return null;
  }
  root = createRoot(document.createElement('div'));
  act(() => root!.render(<Probe />));
  const update = (next: Partial<KnitRowOptions>) => act(() => { options = { ...options, ...next }; root!.render(<Probe />); });
  const run = <T,>(action: (knitRow: KnitRow) => T): T => {
    let result!: T;
    act(() => { result = action(latest); });
    return result;
  };
  return { knitRow: () => latest, update, run, notify };
}

describe('clampKnitRow', () => {
  it('keeps the row between the first and the last row', () => {
    expect(clampKnitRow(0, 20)).toBe(1);
    expect(clampKnitRow(12, 20)).toBe(12);
    expect(clampKnitRow(25, 20)).toBe(20);
    expect(clampKnitRow(3, 0)).toBe(1);
  });
});

describe('parseKnitRowInput', () => {
  it('accepts whole numbers in range, full-width digits and a trailing 段 or 段目', () => {
    expect(parseKnitRowInput('12', 80)).toEqual({ ok: true, row: 12 });
    expect(parseKnitRowInput(' 1 ', 80)).toEqual({ ok: true, row: 1 });
    expect(parseKnitRowInput('８０', 80)).toEqual({ ok: true, row: 80 });
    expect(parseKnitRowInput('12段', 80)).toEqual({ ok: true, row: 12 });
    expect(parseKnitRowInput('12段目', 80)).toEqual({ ok: true, row: 12 });
  });

  it('refuses blanks, fractions, signs, other text and rows out of range with the same reason', () => {
    const refused = { ok: false, message: '段番号は1〜80の整数で入力してください。' };
    for (const text of ['', '  ', '1.5', '-3', '+3', '1e2', '十二', '12目', '0', '81', '0012x']) {
      expect(parseKnitRowInput(text, 80), text).toEqual(refused);
    }
  });
});

describe('useKnitRow', () => {
  it('starts at the first row and stops at both ends', () => {
    const ui = renderKnitRow({ store: chart(3) });
    expect(ui.knitRow().row).toBe(1);
    expect(ui.run((knitRow) => knitRow.previous())).toBe(false);
    expect(ui.knitRow().row).toBe(1);
    expect(ui.run((knitRow) => knitRow.next())).toBe(true);
    expect(ui.run((knitRow) => knitRow.next())).toBe(true);
    expect(ui.knitRow().row).toBe(3);
    expect(ui.run((knitRow) => knitRow.next())).toBe(false);
    expect(ui.knitRow().row).toBe(3);
    expect(ui.run((knitRow) => knitRow.previous())).toBe(true);
    expect(ui.knitRow().row).toBe(2);
  });

  it('counts every press made before the next render', () => {
    const ui = renderKnitRow({ store: chart(10) });
    ui.run((knitRow) => { knitRow.next(); knitRow.next(); knitRow.next(); });
    expect(ui.knitRow().row).toBe(4);
  });

  it('jumps only to whole rows within the board', () => {
    const ui = renderKnitRow({ store: chart(80) });
    for (const target of [0, 81, 2.5, Number.NaN, -1]) expect(ui.run((knitRow) => knitRow.goTo(target)), String(target)).toBe(false);
    expect(ui.knitRow().row).toBe(1);
    expect(ui.run((knitRow) => knitRow.goTo(80))).toBe(true);
    expect(ui.knitRow().row).toBe(80);
    expect(ui.run((knitRow) => knitRow.goTo(80))).toBe(true);
  });

  it('stays at the first row while no chart is open', () => {
    const ui = renderKnitRow({ store: chart(80) });
    ui.update({ store: undefined, total: 0 });
    expect(ui.knitRow().row).toBe(1);
    expect(ui.run((knitRow) => knitRow.next())).toBe(false);
  });

  it('keeps the trial inside the free rows and leaves the purchased row alone', async () => {
    const write = vi.fn(async (_id: string, _rows: KnitRows) => undefined);
    const store = new KnitProgressStore(new Board(150, 2), 'a', { read: async () => ({ pro: 80 }), write });
    await store.load();
    const ui = renderKnitRow({ store, access: 'trial' });
    expect(ui.knitRow().row).toBe(1);
    ui.run((knitRow) => knitRow.goTo(10));
    expect(ui.run((knitRow) => knitRow.next())).toBe(false);
    expect(ui.run((knitRow) => knitRow.goTo(11))).toBe(false);
    expect(ui.knitRow().row).toBe(10);
    await act(async () => { await ui.knitRow().save(); });
    expect(store.progress.rows()).toEqual({ pro: 80, trial: 10 });
    expect(write.mock.calls.every(([, rows]) => rows.pro === undefined)).toBe(true);
    // 購入が確認できたら購入済みの記録へ、失効したら試用の記録へ戻る。どちらの記録も書き換えない。
    ui.update({ access: 'pro' });
    expect(ui.knitRow().row).toBe(80);
    ui.update({ access: 'trial' });
    expect(ui.knitRow().row).toBe(10);
    expect(store.progress.rows()).toEqual({ pro: 80, trial: 10 });
  });

  it('continues from the tried row after the first purchase', async () => {
    const write = vi.fn(async (_id: string, _rows: KnitRows) => undefined);
    const store = new KnitProgressStore(new Board(150, 2), 'a', { read: async () => ({}), write });
    await store.load();
    const ui = renderKnitRow({ store, access: 'trial' });
    ui.run((knitRow) => knitRow.goTo(7));
    await act(async () => { await ui.knitRow().save(); });
    ui.update({ access: 'pro' });
    expect(ui.knitRow().row).toBe(7);
    ui.run((knitRow) => knitRow.goTo(11));
    await act(async () => { await ui.knitRow().save(); });
    expect(store.progress.rows()).toEqual({ pro: 11, trial: 7 });
    expect(write).toHaveBeenLastCalledWith('a', { pro: 11 });
  });

  it('reports a failed save once until a save succeeds', async () => {
    const write = vi.fn(async (_id: string, _rows: KnitRows) => undefined);
    const store = new KnitProgressStore(new Board(20, 2), 'a', { read: async () => ({}), write });
    await store.load();
    const ui = renderKnitRow({ store });
    await act(async () => { await ui.knitRow().save(); });
    write.mockRejectedValue(new Error('quota'));
    for (let press = 0; press < 2; press++) await act(async () => { ui.knitRow().next(); expect(await ui.knitRow().save()).toBe(false); });
    expect(ui.knitRow().row).toBe(3);
    expect(ui.notify.mock.calls).toEqual([[KNIT_ROW_SAVE_ERROR_MESSAGE]]);
    write.mockResolvedValue(undefined);
    await act(async () => { expect(await ui.knitRow().save()).toBe(true); });
    expect(write).toHaveBeenLastCalledWith('a', { pro: 3 });
    write.mockRejectedValue(new Error('quota'));
    await act(async () => { ui.knitRow().next(); await ui.knitRow().save(); });
    expect(ui.notify).toHaveBeenCalledTimes(2);
  });

  it('creates no record until knitting starts', async () => {
    const write = vi.fn(async (_id: string, _rows: KnitRows) => undefined);
    const store = new KnitProgressStore(new Board(20, 2), 'a', { read: async () => ({}), write });
    await store.load();
    const ui = renderKnitRow({ store, active: false });
    expect(await ui.knitRow().save()).toBe(true);
    expect(write).not.toHaveBeenCalled();
    ui.update({ active: true });
    await act(async () => { await ui.knitRow().save(); });
    expect(write.mock.calls).toEqual([['a', { pro: 1 }]]);
  });
});

describe('useKnitRowShortcuts', () => {
  function renderShortcuts(active: boolean) {
    const next = vi.fn();
    const previous = vi.fn();
    function Probe({ on }: { on: boolean }) {
      useKnitRowShortcuts({ active: on, next, previous });
      return null;
    }
    root = createRoot(document.createElement('div'));
    act(() => root!.render(<Probe on={active} />));
    const setActive = (on: boolean) => act(() => root!.render(<Probe on={on} />));
    const press = (init: KeyboardEventInit, target: EventTarget = window) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      act(() => { target.dispatchEvent(event); });
      return event;
    };
    return { next, previous, setActive, press };
  }

  it('sends ↑ to the next row and ↓ to the previous row only while knitting', () => {
    const keys = renderShortcuts(false);
    keys.press({ key: 'ArrowUp' });
    expect(keys.next).not.toHaveBeenCalled();
    keys.setActive(true);
    expect(keys.press({ key: 'ArrowUp' }).defaultPrevented).toBe(true);
    keys.press({ key: 'ArrowDown' });
    expect(keys.next).toHaveBeenCalledOnce();
    expect(keys.previous).toHaveBeenCalledOnce();
    keys.setActive(false);
    keys.press({ key: 'ArrowDown' });
    expect(keys.previous).toHaveBeenCalledOnce();
  });

  it('ignores held keys, modifier keys, text fields and open dialogs', () => {
    const keys = renderShortcuts(true);
    expect(keys.press({ key: 'ArrowUp', repeat: true }).defaultPrevented).toBe(true);
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const) keys.press({ key: 'ArrowUp', [modifier]: true });
    const input = document.body.appendChild(document.createElement('input'));
    keys.press({ key: 'ArrowUp' }, input);
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('aria-modal', 'true');
    keys.press({ key: 'ArrowUp' });
    keys.press({ key: 'ArrowLeft' });
    expect(keys.next).not.toHaveBeenCalled();
    expect(keys.previous).not.toHaveBeenCalled();
  });
});
