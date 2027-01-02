/** Une flèche tenue plus longtemps que cela défile au lieu d'avancer d'un pas. */
const HOLD_MS = 350;
const SLOWEST = 10;
const FASTEST = 90;
/** Gain de vitesse, en pas par seconde, à chaque seconde passée à tenir. */
const GAIN = 22;

/** La vitesse du défilement, en pas par seconde, après `seconds` passées à tenir la flèche. */
export const scrollSpeed = (seconds: number) => Math.min(FASTEST, SLOWEST + GAIN * seconds);

/**
 * Une flèche, à l'écran ou au clavier : un appui avance d'un pas, tenue elle défile de plus en plus
 * vite. Un seul déplacement par image affichée, de plusieurs pas s'il le faut.
 */
export function holdScroll({
  onstep,
  onscroll,
  onstart,
  onstop,
}: {
  onstep: (direction: 1 | -1) => void;
  /** Avance de `count` pas ; `false` arrête tout, au bout de la liste. */
  onscroll: (direction: 1 | -1, count: number) => boolean;
  onstart: () => void;
  onstop: () => void;
}) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame: number | undefined;

  function release() {
    clearTimeout(timer);
    timer = undefined;
    if (frame === undefined) return;
    cancelAnimationFrame(frame);
    frame = undefined;
    onstop();
  }

  function run(direction: 1 | -1) {
    onstart();
    const from = performance.now();
    let last = from;
    let due = 1;
    const next = (now: number) => {
      // Un onglet qui se réveille ne rattrape pas son retard d'un coup.
      due += (Math.min(100, Math.max(0, now - last)) / 1000) * scrollSpeed((now - from) / 1000);
      last = now;
      const count = Math.floor(due);
      due -= count;
      frame = requestAnimationFrame(next);
      if (count && !onscroll(direction, count)) release();
    };
    frame = requestAnimationFrame(next);
  }

  return {
    press(direction: 1 | -1) {
      release();
      onstep(direction);
      timer = setTimeout(() => run(direction), HOLD_MS);
    },
    release,
  };
}
