/** What makes one snowball look different from the next. */
export interface Look {
  /** Distance of the crumbly outline from the centre, at equal angles; at most 1. */
  outline: number[];
  /** How far the texture is turned, in radians. */
  turn: number;
  /** The ball as last drawn, reused until it looks different. */
  picture?: Picture;
}

interface Picture {
  key: string;
  canvas: HTMLCanvasElement;
  /** Where its top-left corner goes, from the pixel that the centre is in. */
  dx: number;
  dy: number;
}

const POINTS = 56;
/** The shadow colour of snow. */
const SHADOW = "70,112,155";
/** Smallest and largest width of the texture, in device pixels. */
const TEXTURE_SIZES = [32, 512];
/** The bumps, from clumps to grain: how many across the texture, and how strong. */
const LAYERS = [[7, 1], [15, 0.6], [32, 0.4], [70, 0.25]];

export function createLook(): Look {
  // Slow waves make it slightly lopsided, the random part makes it crumbly.
  const [a, b] = [Math.random() * 7, Math.random() * 7];
  const rough = Array.from({ length: POINTS }, (_, i) => {
    const t = (i / POINTS) * Math.PI * 2;
    return 0.014 * Math.sin(2 * t + a) + 0.014 * Math.sin(5 * t + b) + 0.075 * Math.random() ** 2;
  });
  const highest = Math.max(...rough);
  return { outline: rough.map((bump) => 1 + bump - highest), turn: Math.random() * 7 };
}

/**
 * Draw a snowball. With `lying`, it is lowered until its lowest bump touches
 * the ground, `r` below the centre.
 */
export function drawBall(
  ctx: CanvasRenderingContext2D,
  look: Look,
  { x, y, r, angle }: { x: number; y: number; r: number; angle: number },
  color: string,
  lying: boolean,
): void {
  // Work in device pixels: the picture is painted for exactly the spot where it
  // goes, so that the browser never has to scale or shift it.
  const { a: scale, e, f } = ctx.getTransform();
  const [px, py] = [x * scale + e, y * scale + f];
  const [column, row] = [Math.floor(px), Math.floor(py)];
  const spot = [(px - column).toFixed(1), (py - row).toFixed(1)];
  const key = [(r * scale).toFixed(1), angle.toFixed(2), color, lying, ...spot].join();
  if (look.picture?.key !== key) {
    const canvas = look.picture?.canvas ?? document.createElement("canvas");
    const corner = paint(canvas, look, px - column, py - row, r * scale, angle, color, lying);
    look.picture = { key, canvas, ...corner };
  }
  const { canvas, dx, dy } = look.picture;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(canvas, column + dx, row + dy);
  ctx.restore();
}

/** Paint a ball with its centre at (x, y); returns where the canvas's corner is. */
function paint(
  canvas: HTMLCanvasElement,
  look: Look,
  x: number,
  y: number,
  r: number,
  angle: number,
  color: string,
  lying: boolean,
): { dx: number; dy: number } {
  const points = look.outline.map((distance, i) => {
    const t = angle + (i / POINTS) * Math.PI * 2;
    return [Math.cos(t) * distance * r, Math.sin(t) * distance * r];
  });
  const middle = (i: number) => {
    const [p, q] = [points[i % POINTS], points[(i + 1) % POINTS]];
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  };

  let lowest = 0;
  const path = new Path2D();
  path.moveTo(middle(0)[0], middle(0)[1]);
  for (let i = 1; i <= POINTS; i++) {
    const [px, py] = points[i % POINTS];
    const [mx, my] = middle(i);
    path.quadraticCurveTo(px, py, mx, my);
    // The lowest the curve gets near this point.
    lowest = Math.max(lowest, my, (middle(i - 1)[1] + py * 2 + my) / 4);
  }
  if (lying) y += r - lowest;

  const dx = Math.floor(x - r) - 1;
  const dy = Math.floor(y - r) - 1;
  // Setting the size also clears the canvas.
  canvas.width = canvas.height = Math.ceil(2 * r) + 4;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(x - dx, y - dy);
  ctx.fillStyle = color;
  ctx.fill(path);
  // From here on, paint only on the ball.
  ctx.globalCompositeOperation = "source-atop";

  // Relief: the same bumps twice, first as shadow towards the lower right. The
  // bumps turn with the ball, but the light stays where it is.
  for (const [tint, offset, alpha] of [[`rgb(${SHADOW})`, 0.05, 0.34], [color, 0, 0.85]] as const) {
    ctx.save();
    ctx.translate(offset * r, offset * 1.3 * r);
    ctx.rotate(angle + look.turn);
    ctx.globalAlpha = alpha;
    ctx.drawImage(texture(tint, r * 2.2), -r * 1.1, -r * 1.1, r * 2.2, r * 2.2);
    ctx.restore();
  }

  // Roundness: bright where the light falls, darker below.
  const shade = ctx.createRadialGradient(-r * 0.35, -r * 0.45, r * 0.2, -r * 0.1, -r * 0.15, r * 1.2);
  shade.addColorStop(0, `rgba(${SHADOW},0)`);
  shade.addColorStop(0.45, `rgba(${SHADOW},0.08)`);
  shade.addColorStop(1, `rgba(${SHADOW},0.58)`);
  ctx.fillStyle = shade;
  ctx.fillRect(-r, -r, 2 * r, 2 * r);
  return { dx, dy };
}

/** The bumps in each size and colour used so far, shared by all snowballs. */
const textures = new Map<string, HTMLCanvasElement>();
const masks = new Map<number, ImageData>();

/** The texture in one colour, at least as sharp as `width` device pixels needs. */
function texture(color: string, width: number): HTMLCanvasElement {
  const [min, max] = TEXTURE_SIZES;
  const size = Math.min(max, Math.max(min, 2 ** Math.ceil(Math.log2(width))));
  const key = size + color;
  let canvas = textures.get(key);
  if (canvas) return canvas;
  canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  let mask = masks.get(size);
  if (!mask) masks.set(size, (mask = createMask(ctx, size)));
  ctx.putImageData(mask, 0, 0);
  // Colour the bumps and leave the rest transparent.
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, size, size);
  // A colour picker can go through a lot of colours.
  if (textures.size > 24) textures.clear();
  textures.set(key, canvas);
  return canvas;
}

/** Irregular bumps: noise at several scales. The same bumps at every size. */
function createMask(ctx: CanvasRenderingContext2D, size: number): ImageData {
  const image = ctx.createImageData(size, size);
  // Grain finer than a few pixels would only look like pixels.
  const layers = LAYERS.filter(([cells]) => size / cells >= 4);
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const [u, v] = [(column + 0.5) / size, (row + 0.5) / size];
      let height = 0;
      for (const [cells, weight] of layers) {
        // Each layer is turned, so that the grids behind them don't show.
        const [c, s] = [Math.cos(cells) * cells, Math.sin(cells) * cells];
        height += weight * noise(u * c - v * s, u * s + v * c);
      }
      const alpha = smooth(Math.min(1, Math.max(0, (height + 0.3) / 0.42)));
      image.data[(row * size + column) * 4 + 3] = 255 * alpha;
    }
  }
  return image;
}

/** Gradient noise, roughly between -0.7 and 0.7. */
function noise(x: number, y: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [s, t] = [x - i, y - j];
  const corner = (a: number, b: number) => {
    // A direction that is always the same for this grid point.
    const hash = Math.sin((i + a) * 127.1 + (j + b) * 311.7) * 43758.5453;
    const angle = (hash - Math.floor(hash)) * Math.PI * 2;
    return Math.cos(angle) * (s - a) + Math.sin(angle) * (t - b);
  };
  const [u, v] = [smooth(s), smooth(t)];
  const top = corner(0, 0) * (1 - u) + corner(1, 0) * u;
  const bottom = corner(0, 1) * (1 - u) + corner(1, 1) * u;
  return top * (1 - v) + bottom * v;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}
