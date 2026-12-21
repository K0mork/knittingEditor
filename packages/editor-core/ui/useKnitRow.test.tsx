import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clampKnitRow, parseKnitRowInput, useKnitRow, useKnitRowShortcuts, type KnitRow, type KnitRowOptions } from './useKnitRow';

declare global { var IS_REACT_ACT_ENVIRONMENT: boolean | undefined; }
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

function renderKnitRow(initial: KnitRowOptions) {
  let options = initial;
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
  return { knitRow: () => latest, update, run };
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
    const ui = renderKnitRow({ documentId: 'a', total: 3 });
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
    const ui = renderKnitRow({ documentId: 'a', total: 10 });
    ui.run((knitRow) => { knitRow.next(); knitRow.next(); knitRow.next(); });
    expect(ui.knitRow().row).toBe(4);
  });

  it('jumps only to whole rows within the board', () => {
    const ui = renderKnitRow({ documentId: 'a', total: 80 });
    for (const target of [0, 81, 2.5, Number.NaN, -1]) expect(ui.run((knitRow) => knitRow.goTo(target)), String(target)).toBe(false);
    expect(ui.knitRow().row).toBe(1);
    expect(ui.run((knitRow) => knitRow.goTo(80))).toBe(true);
    expect(ui.knitRow().row).toBe(80);
    expect(ui.run((knitRow) => knitRow.goTo(80))).toBe(true);
  });

  it('asks whether a row can be reached before moving there', () => {
    const canReachRow = vi.fn((row: number) => row <= 2);
    const ui = renderKnitRow({ documentId: 'a', total: 20, canReachRow });
    expect(ui.run((knitRow) => knitRow.next())).toBe(true);
    expect(ui.run((knitRow) => knitRow.next())).toBe(false);
    expect(ui.run((knitRow) => knitRow.goTo(12))).toBe(false);
    expect(ui.knitRow().row).toBe(2);
    expect(canReachRow.mock.calls.map(([row]) => row)).toEqual([2, 3, 12]);
  });

  it('shows the last row when the board loses rows and keeps the stored row when they come back', () => {
    const ui = renderKnitRow({ documentId: 'a', total: 20 });
    ui.run((knitRow) => knitRow.goTo(15));
    ui.update({ total: 10 });
    expect(ui.knitRow().row).toBe(10);
    expect(ui.run((knitRow) => knitRow.next())).toBe(false);
    ui.update({ total: 20 });
    expect(ui.knitRow().row).toBe(15);
  });

  it('starts again from the first row in another chart', () => {
    const ui = renderKnitRow({ documentId: 'a', total: 20 });
    ui.run((knitRow) => knitRow.goTo(7));
    ui.update({ documentId: 'b' });
    expect(ui.knitRow().row).toBe(1);
    ui.run((knitRow) => knitRow.next());
    expect(ui.knitRow().row).toBe(2);
    ui.update({ documentId: 'a' });
    expect(ui.knitRow().row).toBe(1);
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
