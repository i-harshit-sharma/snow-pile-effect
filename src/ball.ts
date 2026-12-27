import { createLook, drawBall, type Look } from "./look.js";
import type { Pile } from "./pile.js";

/** A pile and where its surface is, in canvas coordinates. */
export interface Placed {
  pile: Pile;
  left: number;
  top: number;
}

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  angle: number;
  /** Turning speed, radians per second. */
  spin: number;
  /** Where the hand holding it is; null when it is free. */
  hand: { x: number; y: number } | null;
  /** Where the hand was lately, to know how fast the ball is thrown. */
  trail: { x: number; y: number; t: number }[];
  /** What it is lying on, and where that was, to move along with it. */
  on: Placed | null;
  look: Look;
}

/** Where a ball touches a surface. */
interface Contact {
  /** Direction from the surface to the ball's centre. */
  nx: number;
  ny: number;
  /** How far the ball is inside the surface. */
  depth: number;
}

interface Puff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

/** A piece of a broken ball. */
interface Chunk extends Puff {
  angle: number;
  spin: number;
  look: Look;
}

const GRAVITY = 1400;
const MIN_RADIUS = 6;
const MAX_RADIUS = 40;
const MAX_BALLS = 20;
/** Speed at which a clicked ball sets off, px/s. */
const ROLL = 65;
const MAX_THROW = 2500;
/** Share of a broken ball that flies off in chunks; the rest stays put. */
const CHUNK_SHARE = 0.65;
/** Friction against a surface, as a share of the force pressing on it. */
const FRICTION = 0.01;
/** Rolling resistance, per second: a fixed part, and one that grows with speed. */
const DRAG = 0.2;
const DRAG_PER_SPEED = 1 / 150;
/** Enough to follow the hand across a large screen in one frame. */
const MAX_CARRY_STEPS = 400;
/** Hold still for this long before letting go, and it isn't a throw, ms. */
const THROW_TIME = 100;

/** Snowballs, and the pieces they break into. */
export class Snowballs {
  /** A ball breaks when it falls further than this, or hits as hard, px. */
  breakHeight = 200;
  readonly balls: Ball[] = [];
  readonly chunks: Chunk[] = [];
  private puffs: Puff[] = [];

  /** The ball at a point, if any. `slack` makes small ones easier to hit. */
  at(x: number, y: number, slack: number): Ball | undefined {
    return this.balls.find((b) => Math.hypot(b.x - x, b.y - y) <= b.r + slack);
  }

  /** Scoop the snow around x into a ball that lies on the surface, in the hand. */
  scoop({ pile, left, top }: Placed, x: number, y: number): Ball | undefined {
    const area = pile.wipe(x - left, 32);
    if (area < 1) return undefined;
    const r = clamp(Math.sqrt(area / Math.PI), MIN_RADIUS, MAX_RADIUS);
    const ball: Ball = {
      x,
      y: Math.min(y, top + pile.bareAt(x - left) - r),
      vx: 0,
      vy: 0,
      r,
      angle: 0,
      spin: 0,
      hand: { x, y },
      trail: [],
      on: null,
      look: createLook(),
    };
    this.balls.push(ball);
    if (this.balls.length > MAX_BALLS) this.balls.shift();
    return ball;
  }

  /** Take hold of a ball, or move the hand that holds it, at time `t` in ms. */
  hold(ball: Ball, x: number, y: number, t: number): void {
    if (!ball.hand) ball.trail = [];
    ball.hand = { x, y };
    ball.trail.push({ x, y, t });
    if (ball.trail.length > 60) ball.trail.shift();
  }

  /**
   * Let go of a ball at time `t`. It flies on at the speed of the hand, which is
   * measured from the hand's own positions: on a slow page, a whole flick can
   * happen between two frames.
   */
  release(ball: Ball, t: number, placed: Placed[]): void {
    const { hand, trail } = ball;
    const b = trail[trail.length - 1];
    if (!hand || !b || t - b.t > THROW_TIME) return this.push(ball, 0, 0);
    const a = [...trail].reverse().find((p) => b.t - p.t >= THROW_TIME / 2) ?? trail[0];
    const seconds = (b.t - a.t) / 1000;
    let vx = seconds && (b.x - a.x) / seconds;
    let vy = seconds && (b.y - a.y) / seconds;
    // If something keeps the ball from the hand, it can't move that way.
    this.carry(ball, hand, placed);
    const [dx, dy] = [hand.x - ball.x, hand.y - ball.y];
    const distance = Math.hypot(dx, dy);
    if (distance > 1) {
      const blocked = Math.max(0, (vx * dx + vy * dy) / distance);
      vx -= (blocked * dx) / distance;
      vy -= (blocked * dy) / distance;
    }
    this.push(ball, vx, vy);
  }

  /** Let go of a ball so that it rolls towards the nearer end of its surface. */
  rollAway(ball: Ball, { pile, left }: Placed): void {
    this.push(ball, ball.x - left < pile.width / 2 ? -ROLL : ROLL, 0);
  }

  /** Set a ball free at some speed. */
  push(ball: Ball, vx: number, vy: number): void {
    const slow = Math.min(1, MAX_THROW / (Math.hypot(vx, vy) || 1));
    ball.hand = null;
    ball.vx = vx * slow;
    ball.vy = vy * slow;
  }

  step(dt: number, placed: Placed[], width: number, height: number): void {
    for (const ball of [...this.balls]) {
      this.follow(ball, placed);
      if (ball.hand) this.carry(ball, ball.hand, placed);
      else if (!this.move(ball, dt, placed)) {
        this.remove(ball);
        continue;
      }
      this.gather(ball, placed);
      // It may have grown: lift it, so that it lies on the surface and not in it.
      for (const surface of placed) {
        const hit = touch(ball, surface);
        if (hit) separate(ball, hit);
      }
      const { x, y, r } = ball;
      if (!ball.hand && (x < -r || x > width + r || y > height + r)) this.remove(ball);
    }
    for (const chunk of [...this.chunks]) {
      if (this.fly(chunk, dt, placed) && chunk.y < height + chunk.r) continue;
      this.chunks.splice(this.chunks.indexOf(chunk), 1);
    }
    for (const puff of this.puffs) {
      puff.vy += GRAVITY * 0.5 * dt;
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.r -= 4 * dt;
    }
    this.puffs = this.puffs.filter((p) => p.r > 0.3);
  }

  /** Throw up a few bits of snow. */
  puff(x: number, y: number, count: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI * Math.random();
      const v = speed * (0.3 + 0.7 * Math.random());
      const r = 1.2 + Math.random() * 2.2;
      this.puffs.push({ x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, r });
    }
  }

  clear(): void {
    this.balls.length = 0;
    this.chunks.length = 0;
    this.puffs = [];
  }

  draw(ctx: CanvasRenderingContext2D, color: string): void {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const { x, y, r } of this.puffs) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();

    for (const chunk of this.chunks) drawBall(ctx, chunk.look, chunk, color, false);
    for (const ball of this.balls) drawBall(ctx, ball.look, ball, color, !!ball.on);
  }

  /** Go along with the surface it lies on when the page scrolls. */
  private follow(ball: Ball, placed: Placed[]): void {
    const now = ball.on && placed.find((p) => p.pile === ball.on!.pile);
    if (now && !ball.hand) {
      ball.x += now.left - ball.on!.left;
      ball.y += now.top - ball.on!.top;
    }
    ball.on = null;
  }

  /** Move a held ball towards the hand, around whatever is in the way. */
  private carry(ball: Ball, hand: { x: number; y: number }, placed: Placed[]): void {
    let hits: Contact[] = [];
    for (let i = 0; i < MAX_CARRY_STEPS; i++) {
      let dx = hand.x - ball.x;
      let dy = hand.y - ball.y;
      // Slide along what it touches instead of pushing into it.
      for (const { nx, ny } of hits) {
        const into = Math.min(0, dx * nx + dy * ny);
        dx -= into * nx;
        dy -= into * ny;
      }
      const distance = Math.hypot(dx, dy);
      if (distance < 0.05) break;
      // Steps shorter than the ball, so that it can't skip through a surface.
      const share = Math.min(1, ball.r / 2 / distance);
      const { x } = ball;
      ball.x += dx * share;
      ball.y += dy * share;
      hits = [];
      for (const surface of placed) {
        const hit = touch(ball, surface);
        if (!hit) continue;
        separate(ball, hit);
        hits.push(hit);
        ball.on = surface;
      }
      // It turns only when it rolls over something, not in the air.
      if (hits.length) ball.angle += (ball.x - x) / ball.r;
    }
    ball.spin = 0;
  }

  /** Break a ball that hit a surface into chunks and powder. */
  private shatter(ball: Ball, { nx, ny }: Contact, { pile, left }: Placed): void {
    const area = Math.PI * ball.r ** 2;
    const [x, y] = [ball.x - nx * ball.r, ball.y - ny * ball.r];
    if (ny < -0.5) pile.deposit(x - left, area * (1 - CHUNK_SHARE), ball.r * 2);

    const count = 5 + Math.round(ball.r / 8);
    const shares = Array.from({ length: count }, () => 0.4 + Math.random());
    const total = shares.reduce((sum, share) => sum + share, 0);
    shares.forEach((share, i) => {
      // Spread like a fan, away from the surface, keeping some of the ball's speed.
      const fan = ((i + 0.5) / count - 0.5) * Math.PI * 0.9 + (Math.random() - 0.5) * 0.3;
      const [cos, sin] = [Math.cos(fan), Math.sin(fan)];
      const [dx, dy] = [nx * cos - ny * sin, ny * cos + nx * sin];
      const speed = 150 + Math.random() * 170;
      const along = ball.vx * -ny + ball.vy * nx;
      this.chunks.push({
        x: x + nx * 3 + dx * ball.r * 0.6,
        y: y + ny * 3 + dy * ball.r * 0.6,
        vx: dx * speed + along * -ny * 0.4,
        vy: dy * speed + along * nx * 0.4,
        r: Math.sqrt((area * CHUNK_SHARE * share) / total / Math.PI),
        angle: Math.random() * 7,
        spin: (Math.random() - 0.5) * 16,
        look: createLook(),
      });
    });
    this.puff(x, y, 14 + Math.round(ball.r / 2), 280);
  }

  /** Move a chunk; returns false once it has landed and become part of a pile. */
  private fly(chunk: Chunk, dt: number, placed: Placed[]): boolean {
    const before = chunk.y;
    chunk.vy += GRAVITY * dt;
    chunk.x += chunk.vx * dt;
    chunk.y += chunk.vy * dt;
    chunk.angle += chunk.spin * dt;
    if (chunk.vy < 0) return true;
    for (const { pile, left, top } of placed) {
      const x = chunk.x - left;
      const snowTop = pile.topAt(x);
      if (snowTop === undefined || pile.isCovered(x)) continue;
      if (chunk.y < top + snowTop || before > top + pile.bareAt(x) + 2) continue;
      pile.deposit(x, Math.PI * chunk.r ** 2, 8 + chunk.r * 2);
      this.puff(chunk.x, top + snowTop, 3, 90);
      return false;
    }
    return true;
  }

  /** Move a free ball; returns false if it broke. */
  private move(ball: Ball, dt: number, placed: Placed[]): boolean {
    // The speed it would have after falling that far. Lying still isn't a fall.
    const breakSpeed = Math.sqrt(2 * GRAVITY * Math.max(5, this.breakHeight));
    // Steps shorter than the ball, so that it can't skip through a surface.
    const reach = (Math.hypot(ball.vx, ball.vy) + GRAVITY * dt) * dt;
    const steps = Math.max(1, Math.ceil(reach / (ball.r / 2)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      ball.vy += GRAVITY * h;
      ball.x += ball.vx * h;
      ball.y += ball.vy * h;
      ball.angle += ball.spin * h;
      for (const surface of placed) {
        const hit = touch(ball, surface);
        if (!hit) continue;
        const { nx, ny } = hit;
        separate(ball, hit);
        const into = -(ball.vx * nx + ball.vy * ny);
        if (into > breakSpeed) {
          this.shatter(ball, hit, surface);
          return false;
        }
        // Snow doesn't bounce: only the speed along the surface is left, less
        // friction, which is stronger the harder the ball is pressed on.
        const along = ball.vx * -ny + ball.vy * nx;
        const slowed = Math.max(0, Math.abs(along) - FRICTION * Math.max(0, into));
        const speed = Math.sign(along) * slowed * Math.exp(-(DRAG + slowed * DRAG_PER_SPEED) * h);
        if (into > 0) {
          ball.vx = speed * -ny;
          ball.vy = speed * nx;
        }
        ball.spin = speed / ball.r;
        if (ny < -0.3) ball.on = surface;
      }
    }
    return true;
  }

  /**
   * Pick up the snow under a ball. It grows up to a limit; past that it still
   * clears the snow. Pushing through snow slows it down either way.
   */
  private gather(ball: Ball, placed: Placed[]): void {
    for (const { pile, left, top } of placed) {
      const x = ball.x - left;
      const snowTop = pile.topAt(x);
      if (snowTop === undefined) continue;
      if (ball.y + ball.r < top + snowTop || ball.y > top + pile.bareAt(x)) continue;
      const area = Math.PI * ball.r ** 2;
      const total = area + pile.wipe(x, ball.r);
      ball.r = Math.max(ball.r, Math.min(MAX_RADIUS, Math.sqrt(total / Math.PI)));
      const slow = (area / total) ** 0.25;
      ball.vx *= slow;
      ball.vy *= slow;
      ball.spin *= slow;
    }
  }

  private remove(ball: Ball): void {
    const i = this.balls.indexOf(ball);
    if (i >= 0) this.balls.splice(i, 1);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Where a ball touches an element, if it does. The element is solid. */
function touch(ball: Ball, surface: Placed): Contact | null {
  const { pile, left, top } = surface;
  const { width, height } = pile;
  const { r } = ball;
  const x = ball.x - left;
  const y = ball.y - top;
  if (x <= -r || x >= width + r || y <= -r || y >= height + r) return null;
  const over = x >= 0 && x <= width;
  // A ball can't get its middle inside an element it runs into. If it is there,
  // the ball is in front of the element, such as a panel around the surface.
  if (over && y > pile.bareAt(x) && y < height) return null;

  // Find the nearest point of the outline.
  let nearest = Infinity;
  let px = 0;
  let py = 0;
  const consider = (cx: number, cy: number) => {
    const distance = Math.hypot(x - cx, y - cy);
    if (distance < nearest) [nearest, px, py] = [distance, cx, cy];
  };
  const inside = clamp(x, 0, width);
  consider(inside, pile.bareAt(inside));
  for (let cx = Math.max(0, x - r); cx <= Math.min(width, x + r); cx += 1) {
    consider(cx, pile.bareAt(cx));
  }
  if (!over) consider(inside, clamp(y, pile.bareAt(inside), height));
  if (y > height) consider(inside, height);
  if (nearest >= r || nearest === 0) return null;
  return { nx: (x - px) / nearest, ny: (y - py) / nearest, depth: r - nearest };
}

function separate(ball: Ball, { nx, ny, depth }: Contact): void {
  ball.x += nx * depth;
  ball.y += ny * depth;
}
