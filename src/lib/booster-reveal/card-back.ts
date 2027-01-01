import { CARD_HEIGHT } from '#lib/card-frame';

/** Les fêlures du dos, partant du centre, en trois vagues. Toujours les mêmes, calculées une fois. */
export const CRACKS = (() => {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 18 }, (_, index) => {
    let angle = (index / 18) * Math.PI * 2 + random() * 0.3;
    let x = 460;
    let y = CARD_HEIGHT / 2;
    let path = `M460 ${y}`;
    for (let step = 0; step < 6; step++) {
      angle += (random() - 0.5) * 1.1;
      const length = 34 + random() * 62;
      x = Math.max(8, Math.min(912, x + Math.cos(angle) * length * 1.3));
      y = Math.max(8, Math.min(CARD_HEIGHT - 8, y + Math.sin(angle) * length));
      path += `L${x.toFixed(0)} ${y.toFixed(0)}`;
    }
    return { path, wave: index % 3 };
  });
})();

/** Le dos vole en éclats, chacun avec son morceau d'image. */
export function shatter(host: HTMLElement, image: string, force: number, light: boolean) {
  const sides = light ? 9 : 14;
  const layer = document.createElement('div');
  layer.style.cssText = 'position:absolute;inset:0;z-index:6;perspective:900px;pointer-events:none';
  const angles = Array.from(
    { length: sides },
    (_, index) => ((index + 0.5 * Math.random()) / sides) * Math.PI * 2,
  );
  const point = (angle: number, reach: number) =>
    `${50 + Math.cos(angle) * reach * 74}% ${50 + Math.sin(angle) * reach * 74}%`;
  for (const outer of [false, true])
    angles.forEach((from, index) => {
      const to = angles[index + 1] ?? angles[0]! + Math.PI * 2;
      const middle = (from + to) / 2;
      const shape = outer
        ? [point(from, 0.42), point(from, 1.05), point(to, 1.05), point(to, 0.42)]
        : ['50% 50%', point(from, 0.42), point(to, 0.42)];
      const piece = document.createElement('i');
      piece.style.cssText = `position:absolute;inset:0;background:url(${image}) 0 0/100% 100%;clip-path:polygon(${shape.join()});transform-origin:${point(middle, outer ? 0.68 : 0.22)}`;
      layer.append(piece);
      const throwing = (outer ? 62 : 38) * force * (0.7 + Math.random() * 0.7);
      const x = Math.cos(middle) * throwing;
      const y = Math.sin(middle) * throwing * 1.4;
      const spin = `${Math.random()},${Math.random()},.4,${(Math.random() - 0.5) * 340}deg`;
      piece.animate(
        [
          { transform: 'none', opacity: 1 },
          {
            transform: `translate3d(${x}%,${y}%,0) rotate3d(${spin}) scale(${outer ? 1.1 : 0.7})`,
            opacity: 0,
          },
        ],
        {
          duration: 620 + Math.random() * 480,
          easing: 'cubic-bezier(.1,.7,.4,1)',
          fill: 'forwards',
        },
      );
    });
  host.append(layer);
  setTimeout(() => layer.remove(), 1200);
}
