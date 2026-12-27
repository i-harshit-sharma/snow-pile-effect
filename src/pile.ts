/** Target width of one height-map column, in CSS pixels. */
const COLUMN = 2;
/** Steepness of the bare surface (rise over run) on which no snow stays. */
const TOO_STEEP = 1.6;
/** Deepest a pile gets relative to its width, so narrow things don't grow towers. */
const MAX_PROPORTION = 0.3;
/** How quickly landed snow swells into the pile, per second. */
const SWELL = 5;
/** How quickly wiped snow sinks away, per second. */
const SINK = 14;

/** Resolved corner radius: horizontal and vertical, in CSS pixels. */
export type Radius = readonly [x: number, y: number];
const SQUARE: Radius = [0, 0];

/**
 * Snow lying on one surface, stored as a height per column. All coordinates are
 * relative to the surface's top-left corner, with y pointing down.
 *
 * Each column has its own limit. Together the limits form a rounded, slightly
 * uneven drift, and columns fill more slowly as they near them, so a pile looks
 * like settled snow at every stage.
 */
export class Pile {
  width = 0;
  height = 0;
  /** Snow depth per column. */
  private depth = new Float32Array(0);
  /** Change still to come to `depth`: positive for landed snow, negative for wiped. */
  private fresh = new Float32Array(0);
  /** The most snow each column can hold. */
  private limit = new Float32Array(0);
  /** How far the bare surface sits below its own top edge (rounded corners). */
  private base = new Float32Array(0);
  /** Stretches [from, to] that something stands on, where no snow can lie. */
  private covered: number[][] = [];
  /** Makes every pile uneven in its own way. */
  private seed = Math.random() * 1000;

  /** @param walled true if the ends are walls, so that snow isn't rounded off there. */
  constructor(private maxDepth: number, private walled = false) {}

  /** Fit the pile to its surface, keeping the snow already on it. */
  resize(width: number, height: number, left: Radius = SQUARE, right: Radius = SQUARE): void {
    const n = Math.max(1, Math.round(width / COLUMN));
    if (n !== this.depth.length) {
      this.depth = resample(this.depth, n);
      this.fresh = resample(this.fresh, n);
      this.limit = new Float32Array(n);
      this.base = new Float32Array(n);
    }
    this.width = width;
    this.height = height;
    for (let i = 0; i < n; i++) {
      const x = this.centre(i);
      this.base[i] = Math.max(cornerDrop(x, left), cornerDrop(width - x, right));
    }
    this.shape();
  }

  /** Say which stretches [from, to] of the surface something is standing on. */
  cover(covered: number[][]): void {
    const same =
      covered.length === this.covered.length &&
      covered.every((c, i) => c.every((x, j) => Math.abs(x - this.covered[i][j]) < 0.5));
    if (same) return;
    this.covered = covered;
    this.shape();
  }

  /** Whether something is standing on the surface at x. */
  isCovered(x: number): boolean {
    return this.covered.some(([from, to]) => x > from && x < to);
  }

  /** The y of the snow's top at x, or undefined if x is off the surface. */
  topAt(x: number): number | undefined {
    if (x < 0 || x >= this.width) return undefined;
    const i = this.column(x);
    return this.base[i] - this.depth[i];
  }

  /** The y of the surface itself at x, under any snow. */
  bareAt(x: number): number {
    return this.base[this.column(x)];
  }

  /** Land `area` square pixels of snow around x, spread over `spread` px each side. */
  deposit(x: number, area: number, spread: number): void {
    const n = this.depth.length;
    const columnWidth = this.width / n;
    const reach = Math.max(1, Math.round(spread / columnWidth));
    const middle = this.column(x);
    for (let k = 1 - reach; k < reach; k++) {
      const i = middle + k;
      if (i < 0 || i >= n || !this.limit[i]) continue;
      // A smooth bell; its weights over all k add up to `reach`.
      const bell = (1 + Math.cos((Math.PI * k) / reach)) / 2;
      const room = this.limit[i] - this.depth[i] - this.fresh[i];
      const amount = ((area / columnWidth / reach) * bell * room) / this.limit[i];
      this.fresh[i] += Math.max(0, Math.min(room, amount));
    }
  }

  /** Take away the snow around x, up to `radius` px each side; returns its area. */
  wipe(x: number, radius: number): number {
    const columnWidth = this.width / this.depth.length;
    let area = 0;
    for (let i = 0; i < this.depth.length; i++) {
      const far = Math.abs(this.centre(i) - x) / radius;
      if (far >= 1) continue;
      // Everything in the inner half, then less and less.
      const t = Math.min(1, 2 - 2 * far);
      const amount = Math.max(0, this.depth[i] + this.fresh[i]) * t * t * (3 - 2 * t);
      this.fresh[i] -= amount;
      area += amount * columnWidth;
    }
    return area;
  }

  /** Let landed snow swell in, and wiped snow sink away, over `dt` seconds. */
  settle(dt: number): void {
    const swell = Math.min(1, SWELL * dt);
    const sink = Math.min(1, SINK * dt);
    for (let i = 0; i < this.depth.length; i++) {
      const amount = this.fresh[i] * (this.fresh[i] > 0 ? swell : sink);
      this.fresh[i] -= amount;
      this.depth[i] = Math.max(0, this.depth[i] + amount);
    }
  }

  /** Remove `amount` px of depth everywhere. */
  melt(amount: number): void {
    for (let i = 0; i < this.depth.length; i++) {
      this.depth[i] = Math.max(0, this.depth[i] - amount);
    }
  }

  /** Change the depth limit, trimming snow that is already deeper. */
  setMaxDepth(maxDepth: number): void {
    if (maxDepth === this.maxDepth) return;
    this.maxDepth = maxDepth;
    this.shape();
  }

  clear(): void {
    this.depth.fill(0);
    this.fresh.fill(0);
  }

  /** Draw the snow for a surface whose top-left corner is at (left, top). */
  draw(ctx: CanvasRenderingContext2D, left: number, top: number, color: string): void {
    const { depth, base } = this;
    const n = depth.length;
    let peak = 0;
    for (const d of depth) if (d > peak) peak = d;
    if (peak < 0.05) return;

    // Only outline the part that has snow: steep sides stay bare.
    let first = 0;
    let last = n - 1;
    while (!depth[first]) first++;
    while (!depth[last]) last--;
    const x = (i: number) => left + this.centre(i);
    const y = (i: number) => top + base[i] - depth[i];
    ctx.beginPath();
    // The ends run out to a point on the surface, except against a wall.
    const before = Math.max(0, first - 1);
    const after = Math.min(n - 1, last + 1);
    const start = first === 0 ? left : x(before);
    const end = last === n - 1 ? left + this.width : x(after);
    ctx.moveTo(start, top + base[before]);
    if (this.walled && first === 0) ctx.lineTo(start, y(first));
    for (let i = first; i < last; i++) {
      ctx.quadraticCurveTo(x(i), y(i), (x(i) + x(i + 1)) / 2, (y(i) + y(i + 1)) / 2);
    }
    if (this.walled && last === n - 1) ctx.lineTo(end, y(last));
    else ctx.lineTo(x(last), y(last));
    ctx.lineTo(end, top + base[after]);
    // The lower edge droops over the front of the surface, more in some places.
    for (let i = last; i >= first; i--) {
      const droop = Math.min(6, depth[i] * 0.35) * wave(this.centre(i) * 1.7 + this.seed * 3);
      ctx.lineTo(x(i), top + base[i] + droop);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // Shade towards the bottom, so that the pile reads as round and not flat.
    const shade = ctx.createLinearGradient(0, top - peak * 0.7, 0, top + 6);
    shade.addColorStop(0, "rgba(50,95,140,0)");
    shade.addColorStop(1, `rgba(50,95,140,${0.4 * Math.min(1, peak / 10)})`);
    ctx.fillStyle = shade;
    ctx.fill();
  }

  /** Work out how much snow each column can hold. */
  private shape(): void {
    const { width, base, limit, depth, fresh, walled } = this;
    const n = limit.length;
    const deepest = walled ? this.maxDepth : Math.min(this.maxDepth, width * MAX_PROPORTION);
    // The ends curve down over this distance.
    const shoulder = Math.min(width / 2, deepest * 1.6);
    for (let i = 0; i < n; i++) {
      const x = this.centre(i);
      let hold = this.isCovered(x) ? 0 : 1 - 0.35 * wave(x + this.seed);
      if (!walled) {
        const t = 1 - Math.min(1, Math.min(x, width - x) / shoulder);
        const a = Math.max(0, i - 1);
        const b = Math.min(n - 1, i + 1);
        const slope = b > a ? Math.abs(base[b] - base[a]) / (this.centre(b) - this.centre(a)) : 0;
        hold *= Math.sqrt(1 - t * t) * Math.max(0, 1 - (slope / TOO_STEEP) ** 2) ** 2;
      }
      limit[i] = deepest * hold;
      depth[i] = Math.min(depth[i], limit[i]);
      fresh[i] = Math.min(fresh[i], limit[i] - depth[i]);
    }
  }

  /** The x of the middle of column i. */
  private centre(i: number): number {
    return ((i + 0.5) * this.width) / this.depth.length;
  }

  private column(x: number): number {
    const n = this.depth.length;
    return Math.min(n - 1, Math.floor((x / this.width) * n));
  }
}

/** Gentle, irregular ups and downs between 0 and 1. */
function wave(x: number): number {
  return 0.5 + 0.3 * Math.sin(x / 19) + 0.2 * Math.sin(x / 8.3 + 1);
}

function resample(old: Float32Array, n: number): Float32Array<ArrayBuffer> {
  return Float32Array.from({ length: n }, (_, i) => old[Math.floor((i * old.length) / n)] ?? 0);
}

/** How far a rounded corner drops below the top edge, `x` px in from the side. */
function cornerDrop(x: number, [rx, ry]: Radius): number {
  if (x >= rx) return 0;
  const t = 1 - x / rx;
  return ry * (1 - Math.sqrt(1 - t * t));
}
