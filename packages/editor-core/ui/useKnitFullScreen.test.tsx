import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useKnitFullScreen, type KnitFullScreen } from './useKnitFullScreen';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let current: KnitFullScreen;
const setScreen = (orientation: 'portrait' | 'landscape') => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: orientation === 'landscape' ? 844 : 390 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: orientation === 'landscape' ? 390 : 844 });
  act(() => { window.dispatchEvent(new Event('resize')); });
};
function Host({ knitting }: { knitting: boolean }) { current = useKnitFullScreen(knitting); return null; }
const render = (knitting: boolean) => act(() => root.render(<Host knitting={knitting} />));

beforeEach(() => {
  root = createRoot(document.createElement('div'));
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; });

describe('useKnitFullScreen', () => {
  it('captures the current orientation when full screen starts and releases it when full screen ends', () => {
    render(true);
    expect(current).toMatchObject({ active: false, orientation: undefined, displayedOrientation: 'portrait' });
    act(() => current.enter());
    expect(current).toMatchObject({ active: true, orientation: 'portrait' });
    setScreen('landscape');
    // 全画面に入ったときの向きに固定したままにする。
    expect(current).toMatchObject({ active: true, orientation: 'portrait' });
    act(() => current.exit());
    expect(current).toMatchObject({ active: false, orientation: undefined });
    act(() => current.enter());
    expect(current).toMatchObject({ active: true, orientation: 'landscape' });
  });

  it('turns the orientation and keeps it until knitting ends, across full screen', () => {
    render(true);
    act(() => current.turn());
    expect(current).toMatchObject({ active: false, orientation: 'landscape', displayedOrientation: 'landscape' });
    act(() => current.enter());
    expect(current).toMatchObject({ active: true, orientation: 'landscape' });
    act(() => current.exit());
    expect(current).toMatchObject({ active: false, orientation: 'landscape' });
    act(() => current.turn());
    expect(current).toMatchObject({ orientation: 'portrait', displayedOrientation: 'portrait' });
    render(false);
    expect(current).toMatchObject({ active: false, orientation: undefined });
    render(true);
    expect(current).toMatchObject({ active: false, orientation: undefined });
  });

  it('releases the fixed orientation without leaving full screen', () => {
    render(true);
    act(() => current.turn());
    act(() => current.enter());
    expect(current).toMatchObject({ active: true, orientation: 'landscape' });
    act(() => current.releaseOrientation());
    expect(current).toMatchObject({ active: true, orientation: undefined, displayedOrientation: 'portrait' });
  });

  it('ends with knit mode and does not come back when knitting starts again', () => {
    render(true);
    act(() => current.enter());
    render(false);
    expect(current.active).toBe(false);
    render(true);
    expect(current.active).toBe(false);
  });
});
