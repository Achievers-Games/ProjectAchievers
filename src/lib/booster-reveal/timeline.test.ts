import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createTimeline, Skipped } from './timeline';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('un clic écourte une pause, sauf une pause solide', async () => {
  const line = createTimeline(() => false);
  const ended = vi.fn();
  void line.wait(1000).then(ended);
  line.next();
  await vi.advanceTimersByTimeAsync(0);
  expect(ended).toHaveBeenCalledOnce();

  void line.wait(1000, true).then(ended);
  line.next();
  await vi.advanceTimersByTimeAsync(999);
  expect(ended).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  expect(ended).toHaveBeenCalledTimes(2);
});

it('« Tout ouvrir » interrompt l’attente en cours et toutes les suivantes', async () => {
  const line = createTimeline(() => false);
  const waiting = expect(line.wait(60_000)).rejects.toBeInstanceOf(Skipped);
  line.skip();
  await waiting;
  await expect(line.pause()).rejects.toBeInstanceOf(Skipped);
  await expect(line.after(Promise.resolve(1))).rejects.toBeInstanceOf(Skipped);
});

it('rien ne continue derrière une scène fermée', async () => {
  const line = createTimeline(() => false);
  const settled = vi.fn();
  void line.wait(100).then(settled, settled);
  line.close();
  line.skip();
  await vi.advanceTimersByTimeAsync(1000);
  expect(settled).not.toHaveBeenCalled();
});

it('en mouvement réduit, les pauses durent 300 ms au plus', async () => {
  const line = createTimeline(() => true);
  const ended = vi.fn();
  void line.wait(5000).then(ended);
  await vi.advanceTimersByTimeAsync(300);
  expect(ended).toHaveBeenCalledOnce();
});
