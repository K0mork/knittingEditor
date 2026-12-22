import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { useCanFixOrientation } from './screenOrientation';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function setup(userAgent: string, unfolded: boolean) {
  const listeners = new Set<() => void>();
  const media = { matches: unfolded, addEventListener: (_: string, listener: () => void) => listeners.add(listener), removeEventListener: (_: string, listener: () => void) => listeners.delete(listener) };
  vi.stubGlobal('matchMedia', () => media);
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
  let current: boolean | undefined;
  function Host() { current = useCanFixOrientation(); return null; }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Host />));
  return {
    value: () => current,
    fold: (next: boolean) => act(() => { media.matches = next; listeners.forEach((listener) => listener()); }),
    close: () => { act(() => root.unmount()); return listeners.size; },
  };
}

it('follows folding and unfolding on iPhone', () => {
  const ui = setup('Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X)', false);
  expect(ui.value()).toBe(true);
  ui.fold(true);
  expect(ui.value()).toBe(false);
  ui.fold(false);
  expect(ui.value()).toBe(true);
  expect(ui.close()).toBe(0);
});

it('never fixes the orientation on iPad', () => {
  const ui = setup('Mozilla/5.0 (iPad; CPU OS 27_2 like Mac OS X)', false);
  expect(ui.value()).toBe(false);
  ui.close();
});
