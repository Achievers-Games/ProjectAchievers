// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdScroll, scrollSpeed } from './hold-scroll';

describe('flèche tenue', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'performance',
        'requestAnimationFrame',
        'cancelAnimationFrame',
      ],
    });
  });
  afterEach(() => void vi.useRealTimers());

  const setup = (length = 1000) => {
    const log = { at: 0, steps: 0, started: 0, stopped: 0 };
    const arrow = holdScroll({
      onstep: (direction) => {
        log.at += direction;
        log.steps++;
      },
      onscroll: (direction, count) => {
        log.at = Math.max(0, Math.min(length, log.at + direction * count));
        return log.at < length;
      },
      onstart: () => log.started++,
      onstop: () => log.stopped++,
    });
    return { log, arrow };
  };

  it('avance d’un seul pas à chaque appui bref', () => {
    const { log, arrow } = setup();
    for (let index = 0; index < 3; index++) {
      arrow.press(1);
      vi.advanceTimersByTime(120);
      arrow.release();
    }
    vi.advanceTimersByTime(2000);
    expect(log).toEqual({ at: 3, steps: 3, started: 0, stopped: 0 });
  });

  it('accélère tant qu’elle est tenue et s’arrête au lâcher', () => {
    const { log, arrow } = setup();
    arrow.press(1);
    vi.advanceTimersByTime(1350);
    const first = log.at;
    vi.advanceTimersByTime(1000);
    expect(first).toBeGreaterThan(10);
    expect(log.at - first).toBeGreaterThan(first * 1.5);
    arrow.release();
    const end = log.at;
    vi.advanceTimersByTime(1000);
    expect(log).toMatchObject({ at: end, steps: 1, started: 1, stopped: 1 });
    expect(scrollSpeed(60)).toBe(scrollSpeed(30));
  });

  it('s’arrête seule au bout de la liste', () => {
    const { log, arrow } = setup(12);
    arrow.press(1);
    vi.advanceTimersByTime(5000);
    expect(log).toMatchObject({ at: 12, started: 1, stopped: 1 });
    arrow.release();
    expect(log.stopped).toBe(1);
  });
});
