/** Cartes animées en même temps : chacune tient un contexte WebGL, et le navigateur les compte. */
const MAX_ON_STAGE = 6;

const waiting = new Set<() => void>();
let onStage = 0;

/**
 * Donne une place sur scène à une carte visible : `onchange(true)` quand elle peut s'animer,
 * `onchange(false)` quand elle sort de l'écran. Les places rendues passent aux cartes qui attendent.
 */
export function stage(node: HTMLElement, onchange: ((active: boolean) => void) | null) {
  // Une image fixe ne prend pas la place d'une carte animée.
  if (!onchange) return;
  let active = false;
  const enter = () => {
    if (active) return;
    if (onStage >= MAX_ON_STAGE) {
      waiting.add(enter);
      return;
    }
    waiting.delete(enter);
    active = true;
    onStage++;
    onchange(true);
  };
  const leave = () => {
    waiting.delete(enter);
    if (!active) return;
    active = false;
    onStage--;
    onchange(false);
    const [next] = waiting;
    next?.();
  };
  const observer = new IntersectionObserver(
    ([entry]) => (entry?.isIntersecting ? enter() : leave()),
    { threshold: 0.5 },
  );
  observer.observe(node);
  return {
    destroy() {
      observer.disconnect();
      leave();
    },
  };
}
