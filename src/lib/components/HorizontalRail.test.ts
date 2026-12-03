// @vitest-environment happy-dom
import { cleanup, render, waitFor } from '@testing-library/svelte';
import { createRawSnippet, tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GameRail from './GameRail.svelte';

class ResizeMock {
  static instances: ResizeMock[] = [];
  observe = vi.fn();
  disconnect = vi.fn();
  constructor(public notify: () => void) {
    ResizeMock.instances.push(this);
  }
}
beforeEach(() => {
  ResizeMock.instances = [];
  vi.stubGlobal('ResizeObserver', ResizeMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const item = createRawSnippet<[number]>((value) => ({
  render: () => `<span>Carte ${value()}</span>`,
}));

async function setup() {
  const view = render(GameRail<number>, {
    props: {
      items: [0, 1, 2, 3],
      key: (value: number) => String(value),
      item,
      labelledby: 'games-title',
    },
  });
  await tick();
  const list = view.container.querySelector('ul')!;
  let width = 500,
    content = 1100;
  Object.defineProperties(list, {
    clientWidth: { get: () => width },
    scrollWidth: { get: () => content },
  });
  list.getBoundingClientRect = () => ({ left: 0 }) as DOMRect;
  for (const [index, child] of Array.from(list.children).entries())
    child.getBoundingClientRect = () => ({ left: index * 260 - list.scrollLeft }) as DOMRect;
  const scrollTo = vi.spyOn(list, 'scrollTo').mockImplementation((options) => {
    list.scrollLeft = (options as ScrollToOptions).left ?? 0;
    list.dispatchEvent(new Event('scroll'));
  });
  const resize = (viewport: number, size: number) => {
    width = viewport;
    content = size;
    for (const observer of ResizeMock.instances) observer.notify();
  };
  return { ...view, list, scrollTo, resize };
}
describe('navigation des listes horizontales', () => {
  it('cache les flèches sans débordement et réagit aux changements de taille', async () => {
    const view = await setup();
    view.resize(1200, 1200);
    await waitFor(() => expect(view.container.querySelectorAll('button')).toHaveLength(0));
    view.resize(500, 1100);
    await waitFor(() => expect(view.container.querySelectorAll('button')).toHaveLength(2));
    view.resize(1200, 1200);
    await waitFor(() => expect(view.container.querySelectorAll('button')).toHaveLength(0));
  });
  it('aligne le défilement sur une carte et respecte les extrémités', async () => {
    const view = await setup();
    view.resize(500, 1100);
    await waitFor(() => expect(view.container.querySelectorAll('button')).toHaveLength(2));
    const [previous, next] = view.container.querySelectorAll('button');
    expect(previous.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    expect(next.getAttribute('aria-controls')).toBe(view.list.id);
    expect(view.list.getAttribute('aria-labelledby')).toBe('games-title');
    next.click();
    expect(view.scrollTo).toHaveBeenLastCalledWith({ left: 260, behavior: 'smooth' });
    await tick();
    expect(previous.disabled).toBe(false);
    view.list.scrollLeft = 600;
    view.list.dispatchEvent(new Event('scroll'));
    await tick();
    expect(next.disabled).toBe(true);
    expect(previous.disabled).toBe(false);
  });
  it('retire les flèches avec les cartes et nettoie ses observateurs', async () => {
    const view = await setup();
    view.resize(500, 1100);
    await waitFor(() => expect(view.container.querySelectorAll('button')).toHaveLength(2));
    view.resize(500, 500);
    await view.rerender({ items: [] });
    await waitFor(() => expect(view.container.querySelectorAll('button')).toHaveLength(0));
    expect(view.list.children).toHaveLength(0);
    const observers = [...ResizeMock.instances];
    view.unmount();
    for (const observer of observers) expect(observer.disconnect).toHaveBeenCalled();
  });
});
