/** Au doigt : posé ce temps sans bouger de plus de `SLOP` px, il incline la carte. Avant, la page défile. */
const HOLD_MS = 180;
const SLOP = 10;
/** Tenu au-delà, ou déplacé : relâcher le doigt n'ouvre pas la carte. Un appui un peu lent l'ouvre. */
const LONG_MS = 450;

/** One stable pointer plane and one time-based smoothing pass for frame, light and artwork. */
export function cardTilt(node: HTMLElement, enabled = true) {
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let lastTime = 0;
  let x = 0;
  let y = 0;
  let hover = 0;
  let targetX = 0;
  let targetY = 0;
  let targetHover = 0;
  let holding: ReturnType<typeof setTimeout> | undefined;
  let held = false;
  let moved = false;
  let down = { x: 0, y: 0, time: 0 };
  node.dataset.cardMotion = '';

  function paint() {
    node.style.setProperty('--tilt-x', `${-y * 5.5}deg`);
    node.style.setProperty('--tilt-y', `${x * 7}deg`);
    node.style.setProperty('--hover-lift', `${-hover * 4}px`);
    node.style.setProperty('--shine', `${hover}`);
    node.style.setProperty('--light-x', `${50 + x * 50}%`);
    node.style.setProperty('--light-y', `${50 + y * 50}%`);
    node.style.setProperty('--foil-x', `${50 + x * 30}%`);
    node.style.setProperty('--light-angle', `${100 + (x - y) * 22}deg`);
    node.style.setProperty('--parallax-x', `${x * 2}px`);
    node.style.setProperty('--parallax-y', `${y * 1.5}px`);
    const look = { x: x * 0.6, y: y * 0.6 };
    node.style.setProperty('--look-x', `${look.x}`);
    node.style.setProperty('--look-y', `${look.y}`);
    node.dispatchEvent(new CustomEvent('achievers:card-motion', { detail: look }));
  }
  function tick(now: number) {
    const dt = lastTime ? Math.min(250, now - lastTime) : 16;
    lastTime = now;
    const blend = 1 - Math.exp(-dt / 65);
    x += (targetX - x) * blend;
    y += (targetY - y) * blend;
    hover += (targetHover - hover) * blend;
    const settled =
      Math.abs(targetX - x) + Math.abs(targetY - y) + Math.abs(targetHover - hover) < 0.002;
    if (settled) {
      x = targetX;
      y = targetY;
      hover = targetHover;
    }
    paint();
    if (!settled) frame = requestAnimationFrame(tick);
    else {
      frame = lastTime = 0;
      if (!targetHover) node.removeAttribute('data-tilting');
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function rest() {
    targetX = targetY = targetHover = 0;
    schedule();
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = lastTime = 0;
    x = y = hover = targetX = targetY = targetHover = 0;
    node.removeAttribute('data-tilting');
    paint();
  }

  function move(event: PointerEvent) {
    if (!enabled || media.matches) return;
    // Au doigt, seul un objet qu'on tient (`data-grabbed`) suit le geste tout de suite.
    if (event.pointerType === 'touch' && !('grabbed' in node.dataset)) return;
    if (node.hasAttribute('data-dragging')) {
      stop();
      return;
    }
    aim(event.clientX, event.clientY);
  }
  function aim(clientX: number, clientY: number) {
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    // Saturate smoothly at the edges instead of amplifying small pointer changes.
    const axis = (position: number, start: number, length: number) =>
      Math.sin((Math.max(-1, Math.min(1, ((position - start) / length) * 2 - 1)) * Math.PI) / 2);
    targetX = axis(clientX, rect.left, rect.width);
    targetY = axis(clientY, rect.top, rect.height);
    targetHover = 1;
    node.dataset.tilting = '';
    schedule();
  }

  function drop() {
    clearTimeout(holding);
    if (held) rest();
    held = false;
  }
  function touchStart(event: TouchEvent) {
    drop();
    const [touch] = event.touches;
    if (!enabled || media.matches || !touch || event.touches.length > 1) return;
    down = { x: touch.clientX, y: touch.clientY, time: event.timeStamp };
    moved = false;
    holding = setTimeout(() => {
      held = true;
      aim(down.x, down.y);
    }, HOLD_MS);
  }
  function touchMove(event: TouchEvent) {
    const touch = event.touches[0]!;
    if (Math.hypot(touch.clientX - down.x, touch.clientY - down.y) > SLOP) {
      moved = true;
      if (!held) clearTimeout(holding);
    }
    if (!held) return;
    // Le défilement a déjà commencé : la page garde le geste.
    if (!event.cancelable) return drop();
    event.preventDefault();
    aim(touch.clientX, touch.clientY);
  }
  function touchEnd(event: TouchEvent) {
    if (held && event.cancelable && (moved || event.timeStamp - down.time > LONG_MS))
      event.preventDefault();
    drop();
  }
  /** L'appui long incline la carte : ni menu de lien, ni menu d'image. À la souris, le menu reste. */
  function menu(event: MouseEvent) {
    if (held) event.preventDefault();
  }

  const motionChanged = () => {
    if (!media.matches) return;
    drop();
    stop();
  };
  paint();
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerleave', rest);
  node.addEventListener('pointercancel', rest);
  node.addEventListener('focusout', rest);
  node.addEventListener('touchstart', touchStart, { passive: true });
  node.addEventListener('touchmove', touchMove, { passive: false });
  node.addEventListener('touchend', touchEnd);
  node.addEventListener('touchcancel', drop);
  node.addEventListener('contextmenu', menu);
  media.addEventListener('change', motionChanged);
  return {
    update(value: boolean) {
      enabled = value;
      if (enabled) return;
      drop();
      stop();
    },
    destroy() {
      drop();
      stop();
      delete node.dataset.cardMotion;
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerleave', rest);
      node.removeEventListener('pointercancel', rest);
      node.removeEventListener('focusout', rest);
      node.removeEventListener('touchstart', touchStart);
      node.removeEventListener('touchmove', touchMove);
      node.removeEventListener('touchend', touchEnd);
      node.removeEventListener('touchcancel', drop);
      node.removeEventListener('contextmenu', menu);
      media.removeEventListener('change', motionChanged);
    },
  };
}
