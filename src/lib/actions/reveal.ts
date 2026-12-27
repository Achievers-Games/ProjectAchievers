/** Un bloc se dévoile un peu après son entrée à l'écran, pas au tout premier pixel. */
const INSET = 40;

let observer: IntersectionObserver | undefined;
let watched = 0;
/** La durée du glissement, dans `app.css` : ensuite, le bloc retrouve ses propres transitions. */
const DURATION = 500;
/** Les blocs déjà vus une fois par l'observateur : cachés, ils attendent leur tour. */
const waiting = new WeakSet<Element>();

function show(node: HTMLElement) {
  observer?.unobserve(node);
  if (!waiting.delete(node)) return;
  node.dataset.reveal = 'shown';
  setTimeout(() => delete node.dataset.reveal, DURATION + 50);
}

function seen(entries: IntersectionObserverEntry[]) {
  for (const { target, isIntersecting, boundingClientRect } of entries) {
    if (!(target instanceof HTMLElement)) continue;
    // Seul un bloc encore sous l'écran se cache : rien de déjà visible ne disparaît, et un retour
    // arrière retrouve la page telle quelle.
    if (!waiting.has(target) && boundingClientRect.top >= window.innerHeight) {
      waiting.add(target);
      target.dataset.reveal = 'pending';
    } else if (isIntersecting || boundingClientRect.top < window.innerHeight - INSET) {
      show(target);
    }
  }
}

/**
 * Les blocs directs de cet élément apparaissent en glissant quand on descend jusqu'à eux, y
 * compris ceux qui arrivent après coup. Sans JavaScript ou avec moins d'animations, tout reste
 * affiché.
 */
export function revealChildren(parent: HTMLElement) {
  if (
    typeof IntersectionObserver === 'undefined' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return;

  observer ??= new IntersectionObserver(seen, { rootMargin: `0px 0px -${INSET}px 0px` });
  watched += 1;
  const watch = (node: Node) => {
    if (node instanceof HTMLElement && !(node instanceof HTMLDialogElement))
      observer?.observe(node);
  };
  for (const child of parent.children) watch(child);

  const arrivals = new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach(watch);
      record.removedNodes.forEach((node) => {
        if (node instanceof Element) observer?.unobserve(node);
      });
    }
  });
  arrivals.observe(parent, { childList: true });

  return {
    destroy() {
      arrivals.disconnect();
      for (const child of parent.children) observer?.unobserve(child);
      watched -= 1;
      if (!watched) {
        observer?.disconnect();
        observer = undefined;
      }
    },
  };
}
