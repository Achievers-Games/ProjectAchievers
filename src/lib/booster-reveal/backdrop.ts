const WIDTH = 96;
const HEIGHT = 45;

/**
 * Le décor plein écran derrière une carte : son image, floutée. Le flou vient de deux réductions
 * successives, sans `filter: blur`, que le navigateur recalculerait à chaque image.
 */
export function createBackdrop(canvas: HTMLCanvasElement) {
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const target = canvas.getContext('2d');
  const steps = [
    [14, 7],
    [34, 16],
  ].map(([width, height]) => Object.assign(document.createElement('canvas'), { width, height }));
  return (source: HTMLImageElement | HTMLCanvasElement) => {
    const full =
      source instanceof HTMLImageElement
        ? [source.naturalWidth, source.naturalHeight]
        : [source.width, source.height];
    if (!target || !full[0] || !full[1]) return false;
    const scale = Math.min(full[0] / WIDTH, full[1] / HEIGHT);
    let [width, height] = [WIDTH * scale, HEIGHT * scale];
    let [x, y] = [(full[0] - width) / 2, (full[1] - height) / 2];
    let image: HTMLImageElement | HTMLCanvasElement = source;
    for (const step of steps) {
      const ctx = step.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, x, y, width, height, 0, 0, step.width, step.height);
      image = step;
      x = y = 0;
      ({ width, height } = step);
    }
    target.imageSmoothingQuality = 'high';
    target.globalCompositeOperation = 'source-over';
    target.drawImage(image, 0, 0, width, height, 0, 0, WIDTH, HEIGHT);
    // Assombri, pour que la carte ressorte.
    target.globalCompositeOperation = 'multiply';
    target.fillStyle = '#b9b9b9';
    target.fillRect(0, 0, WIDTH, HEIGHT);
    return true;
  };
}
