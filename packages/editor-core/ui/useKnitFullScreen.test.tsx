import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useKnitFullScreen, type KnitFullScreen } from './useKnitFullScreen';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let current: KnitFullScreen;
function Host({ knitting }: { knitting: boolean }) { current = useKnitFullScreen(knitting); return null; }
const render = (knitting: boolean) => act(() => root.render(<Host knitting={knitting} />));
const press = (key: string) => {
  const event = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true });
  act(() => { window.dispatchEvent(event); });
  return event.defaultPrevented;
};

beforeEach(() => { root = createRoot(document.createElement('div')); });
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; });

describe('useKnitFullScreen', () => {
  it('keeps the chosen orientation until it is closed', () => {
    render(true);
    expect(current).toMatchObject({ active: false, orientation: undefined });
    act(() => current.enter('landscape'));
    expect(current).toMatchObject({ active: true, orientation: 'landscape' });
    act(() => current.exit());
    expect(current).toMatchObject({ active: false, orientation: undefined });
    act(() => current.enter());
    expect(current).toMatchObject({ active: true, orientation: undefined });
  });

  it('ends with knit mode and does not come back when knitting starts again', () => {
    render(true);
    act(() => current.enter('portrait'));
    render(false);
    expect(current.active).toBe(false);
    render(true);
    expect(current.active).toBe(false);
  });

  it('closes with Escape only while it is shown and no dialog is open', () => {
    render(true);
    expect(press('Escape')).toBe(false);
    act(() => current.enter());
    document.body.innerHTML = '<div aria-modal="true"></div>';
    expect(press('Escape')).toBe(false);
    expect(current.active).toBe(true);
    document.body.innerHTML = '';
    expect(press('a')).toBe(false);
    expect(press('Escape')).toBe(true);
    expect(current.active).toBe(false);
  });
});
