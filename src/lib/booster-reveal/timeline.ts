/** Levée quand le joueur demande à tout ouvrir : la scène s'arrête là et laisse place au bilan. */
export class Skipped extends Error {}

/**
 * Le fil de la scène. `skip` interrompt l'attente en cours, `next` la termine plus tôt, et `close`
 * la laisse en suspens pour toujours : rien ne continue derrière une scène fermée.
 */
export function createTimeline(reduced: () => boolean) {
  let skipped = false;
  let closed = false;
  let finish: (() => void) | null = null;
  let interrupt!: (reason: Skipped) => void;
  const skip = new Promise<never>((_, reject) => (interrupt = reject));
  skip.catch(() => {});

  /** Attend `work`, sauf si le joueur passe ou ferme entre-temps. */
  const after = <T>(work: Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      Promise.race([work, skip]).then(
        (value) => !closed && (skipped ? reject(new Skipped()) : resolve(value)),
        (error: unknown) => !closed && reject(error),
      );
    });

  return {
    get skipped() {
      return skipped;
    },
    get closed() {
      return closed;
    },
    after,
    /** Une pause. Un clic du joueur l'écourte, sauf si elle est `solid`. */
    wait(ms: number, solid = false) {
      return after(
        new Promise<void>((resolve) => {
          const end = () => {
            clearTimeout(timer);
            if (finish === end) finish = null;
            resolve();
          };
          const timer = setTimeout(end, reduced() ? Math.min(ms, 300) : ms);
          if (!solid) finish = end;
        }),
      );
    },
    /** Attend un geste du joueur, sans limite de temps. */
    pause() {
      return after(
        new Promise<void>((resolve) => {
          finish = () => {
            finish = null;
            resolve();
          };
        }),
      );
    },
    /** Fait avancer `step` de 0 à 1. Ne rejette jamais : il peut tourner sans être attendu. */
    tween(ms: number, step: (value: number) => void, ease = (value: number) => value) {
      return new Promise<void>((resolve) => {
        const start = performance.now();
        const duration = reduced() ? 1 : ms;
        const frame = (now: number) => {
          if (closed) return;
          const value = skipped ? 1 : Math.min(1, Math.max(0, (now - start) / duration));
          step(ease(value));
          if (value < 1) requestAnimationFrame(frame);
          else resolve();
        };
        requestAnimationFrame(frame);
      });
    },
    /** Joue une animation et garde son état final. Ne rejette jamais. */
    play(node: Element, frames: Keyframe[], ms: number, easing = 'linear') {
      const animation = node.animate(frames, {
        duration: skipped || reduced() ? 1 : ms,
        easing,
        fill: 'forwards',
      });
      return animation.finished.then(
        () => {},
        () => {},
      );
    },
    next: () => finish?.(),
    skip() {
      skipped = true;
      interrupt(new Skipped());
    },
    close() {
      closed = true;
    },
  };
}
export type Timeline = ReturnType<typeof createTimeline>;

export const smooth = (value: number) => value * value * (3 - 2 * value);
