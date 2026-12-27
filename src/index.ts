import { type Ball, type Placed, Snowballs } from "./ball.js";
import { Pile, type Radius } from "./pile.js";

/**
 * An element, or a string naming one. A string is tried as an element id first
 * ("card" or "#card"), then as a CSS selector, which may match several elements.
 */
export type SnowTarget = string | Element;

/** Settings that can also be changed later, with `update()`. */
export interface SnowSettings {
  /** Also pile snow along the bottom of the snowing area. Default: false. */
  floor?: boolean;
  /** Number of flakes in the air. Default: scales with the area, up to 400. */
  count?: number;
  /** Smallest and largest flake radius in px. Default: [1, 3.5]. */
  size?: readonly [min: number, max: number];
  /** Flake width relative to its height; 2 is twice as wide as tall. Default: 1. */
  aspect?: number;
  /** Fall speed of the largest flakes in px/s; small ones are slower. Default: 90. */
  speed?: number;
  /** Sideways drift in px/s; negative blows left. Default: 0. */
  wind?: number;
  /** Peak speed of the side-to-side sway in px/s. Default: 18. */
  sway?: number;
  /** Any CSS colour. Default: "#fff". */
  color?: string;
  /**
   * Share of the flakes that fall past the surfaces as if they weren't there,
   * from 0 to 1. They still land on the floor. Default: 0.
   */
  passThrough?: number;
  /** How fast snow builds up; 6 is twice as fast as the default. Default: 3. */
  accumulation?: number;
  /** Deepest a pile can get, in px. Narrow elements hold less. Default: 24. */
  maxDepth?: number;
  /** How fast piles melt, in px of depth per second; 0 turns it off. Default: 0.1. */
  melt?: number;
  /**
   * What happens when someone presses piled-up snow. "clear": it disappears, and
   * dragging wipes more. "ball": a click rolls a snowball away; dragging holds
   * the ball, and letting go throws it. Default: "none".
   */
  interaction?: "none" | "clear" | "ball";
  /**
   * A snowball breaks up when it falls further than this, in px, or is thrown
   * as hard. Infinity makes balls unbreakable. Default: 200.
   */
  breakHeight?: number;
}

export interface SnowOptions extends SnowSettings {
  /** Element to snow inside. Default: the whole viewport. */
  container?: string | HTMLElement;
  /** Elements that catch snow. Flakes fall past everything else. */
  surfaces?: SnowTarget | Iterable<SnowTarget>;
  /** z-index of the canvas. Default: 9999. */
  zIndex?: number;
  /** Stay still for users who ask for reduced motion. Default: true. */
  respectReducedMotion?: boolean;
}

export interface Snow {
  /**
   * Change settings while it snows, keeping the snow that is already there.
   * Settings you leave out stay as they are; undefined restores the default.
   */
  update(settings: SnowSettings): void;
  /** Let more elements catch snow. */
  addSurface(target: SnowTarget): void;
  /** Stop elements catching snow, and drop the snow on them. */
  removeSurface(target: SnowTarget): void;
  /** Remove all piled-up snow and snowballs. */
  clear(): void;
  /** Freeze the animation. */
  pause(): void;
  /** Continue after pause(), or start despite a reduced-motion preference. */
  resume(): void;
  /** Stop and remove everything this instance added to the page. */
  destroy(): void;
}

interface Flake {
  x: number;
  y: number;
  /** Where the flake lies between the smallest (0) and largest (1) size. */
  scale: number;
  /** Phase of the side-to-side sway, in radians. */
  phase: number;
  /** Random, 0 to 1; below `passThrough`, the flake falls past surfaces. */
  chance: number;
}

const DEFAULTS = {
  floor: false,
  count: undefined as number | undefined,
  size: [1, 3.5] as readonly [number, number],
  aspect: 1,
  speed: 90,
  wind: 0,
  sway: 18,
  color: "#fff",
  passThrough: 0,
  accumulation: 3,
  maxDepth: 24,
  melt: 0.1,
  interaction: "none" as "none" | "clear" | "ball",
  breakHeight: 200,
};
/** Most pixels the canvas may have; phones refuse to draw larger ones. */
const MAX_PIXELS = 16e6;
/** How far from the snow a press still counts, px. */
const REACH = 10;
/** Pointer travel that turns a click into a drag, px. */
const DRAG = 5;
/** How much is wiped to each side of the pointer, px. */
const WIPE = 45;
/** Slack for a flake that drifts sideways into a rounded corner, px. */
const CATCH = 2;

export function createSnow(options: SnowOptions = {}): Snow {
  const { surfaces = [], zIndex = 9999, respectReducedMotion = true } = options;
  const settings = { ...DEFAULTS };
  applySettings(options);

  const container = options.container === undefined ? null : resolve(options.container)[0];
  if (container === undefined) {
    throw new Error(`createSnow: no element matches container "${options.container}"`);
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("createSnow: canvas 2D is not available");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    `position:${container ? "absolute" : "fixed"};top:0;left:0;width:100%;height:100%;` +
    `max-width:none;max-height:none;margin:0;border:0;padding:0;pointer-events:none;z-index:${zIndex}`;

  // The canvas is positioned against the container, so that has to be positioned.
  const inlinePosition = container?.style.position;
  const madeRelative = !!container && getComputedStyle(container).position === "static";
  if (madeRelative) container.style.position = "relative";
  (container ?? document.body).appendChild(canvas);

  const piles = new Map<Element, Pile>();
  let ground: Pile | null = null;
  const flakes: Flake[] = [];
  let width = 0;
  let height = 0;
  let scroll = "";
  let request = 0;
  let last: number | undefined;

  const snowballs = new Snowballs();
  let placed: Placed[] = [];
  let listening: AbortController | null = null;
  /** Where the mouse is, in client coordinates, to show a hand over snow. */
  let mouse: { x: number; y: number } | null = null;
  let press: {
    id: number;
    /** The ball in hand and the surface it came from; both absent when wiping. */
    ball?: Ball;
    from?: Placed;
    /** Where the press began. */
    x: number;
    y: number;
    dragged: boolean;
  } | null = null;

  function applySettings(changes: SnowSettings): void {
    for (const key of Object.keys(DEFAULTS) as (keyof SnowSettings)[]) {
      if (key in changes) Object.assign(settings, { [key]: changes[key] ?? DEFAULTS[key] });
    }
  }

  function addSurface(target: SnowTarget): void {
    const elements = resolve(target);
    if (!elements.length) console.warn(`snow: no element matches surface "${target}"`);
    for (const el of elements) if (!piles.has(el)) piles.set(el, new Pile(settings.maxDepth));
  }

  /** Keep the canvas and the number of flakes in step with the snowing area. */
  function fit(): void {
    if (container) {
      // Keep the canvas over the visible part of a scrolled container.
      const next = `translate(${container.scrollLeft}px,${container.scrollTop}px)`;
      if (next !== scroll) canvas.style.transform = scroll = next;
    }
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    // One canvas pixel for each pixel of the screen, also when zoomed in. The
    // pixel ratio includes the browser's zoom, but not pinching. That goes in
    // steps, as the canvas is slow to resize.
    const box = canvas.getBoundingClientRect();
    const pinch = Math.min(4, Math.ceil((window.visualViewport?.scale ?? 1) * 2 - 0.01) / 2);
    const ratio = Math.min(
      (window.devicePixelRatio || 1) * Math.max(1, pinch),
      Math.sqrt(MAX_PIXELS / (box.width * box.height || 1)),
    );
    const w = Math.round(box.width * ratio);
    const h = Math.round(box.height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx!.setTransform(w / (width || 1), 0, 0, h / (height || 1), 0, 0);

    if (!settings.floor) ground = null;
    else ground ??= new Pile(settings.maxDepth, true);
    if (ground && ground.width !== width) ground.resize(width, 0);

    const target = Math.round(settings.count ?? Math.min(400, (width * height) / 6000));
    while (flakes.length < target) {
      flakes.push({
        x: Math.random() * width,
        // Start above the area, so that the snow arrives gradually.
        y: -Math.random() * height,
        scale: Math.random(),
        phase: Math.random() * Math.PI * 2,
        chance: Math.random(),
      });
    }
    flakes.length = target;
  }

  /** Where each visible surface is right now, in canvas coordinates. */
  function locate(): Placed[] {
    const box = canvas.getBoundingClientRect();
    // Not 1 when an ancestor is scaled with a CSS transform.
    const scale = box.width / width || 1;
    const placed: Placed[] = [];
    for (const [el, pile] of piles) {
      const rect = el.getBoundingClientRect();
      if (!rect.width) continue; // Hidden or detached.
      const w = rect.width / scale;
      const h = rect.height / scale;
      if (w !== pile.width || h !== pile.height) pile.resize(w, h, ...topRadii(el, w, h));
      placed.push({ pile, left: (rect.left - box.left) / scale, top: (rect.top - box.top) / scale });
    }
    if (ground) placed.push({ pile: ground, left: 0, top: height });

    // Where an element stands on another surface, or on the floor, no snow lies.
    for (const { pile, left, top } of placed) {
      const standing = placed.filter(
        (p) =>
          p.top < top - 1 &&
          p.top + p.pile.height > top - 2 &&
          p.left < left + pile.width &&
          p.left + p.pile.width > left,
      );
      pile.cover(standing.map((p) => [p.left - left, p.left - left + p.pile.width]));
    }
    return placed;
  }

  function frame(now: number): void {
    request = requestAnimationFrame(frame);
    // Capped, so that returning to a background tab doesn't make flakes jump.
    const dt = Math.min((now - (last ?? now)) / 1000, 0.05);
    last = now;
    step(dt);
  }

  /** Advance the snow by `dt` seconds and draw it. */
  function step(dt: number): void {
    const { size: [minR, maxR], aspect, speed, wind, sway, color, accumulation, melt, passThrough } =
      settings;
    fit();
    if (!width || !height) return;
    placed = locate();

    ctx!.clearRect(0, 0, width, height);
    ctx!.fillStyle = color;
    ctx!.beginPath();

    for (const flake of flakes) {
      const r = minR + flake.scale * (maxR - minR);
      const rx = r * aspect;
      const before = flake.y;
      flake.phase += dt;
      flake.y += speed * (0.4 + (0.6 * r) / maxR) * dt;
      // Wrap sideways, so that wind doesn't empty one side.
      const span = width + 2 * rx;
      const x = flake.x + rx + (wind + Math.sin(flake.phase) * sway) * dt;
      flake.x = (((x % span) + span) % span) - rx;

      let gone = flake.y > height + r;
      for (const { pile, left, top } of placed) {
        if (flake.chance < passThrough && pile !== ground) continue;
        const snowTop = pile.topAt(flake.x - left);
        if (snowTop === undefined || flake.y < top + snowTop) continue;
        if (pile.isCovered(flake.x - left)) continue;
        // Only a flake that comes from above the bare surface lands. One that is
        // already in front of the element keeps falling. Comparing with the snow
        // instead would lose flakes that a fast-growing pile has just buried.
        if (before > top + pile.bareAt(flake.x - left) + CATCH) continue;
        pile.deposit(flake.x - left, Math.PI * rx * r * accumulation, 8 + rx * 4);
        gone = true;
        break;
      }
      if (gone) {
        flake.x = Math.random() * width;
        flake.y = -r;
        flake.chance = Math.random();
      }
      ctx!.moveTo(flake.x + rx, flake.y);
      ctx!.ellipse(flake.x, flake.y, rx, r, 0, 0, Math.PI * 2);
    }
    ctx!.fill();

    for (const { pile, left, top } of placed) {
      if (melt) pile.melt(melt * dt);
      pile.settle(dt);
      pile.draw(ctx!, left, top, color);
    }
    snowballs.breakHeight = settings.breakHeight;
    snowballs.step(dt, placed, width, height);
    snowballs.draw(ctx!, color);
    if (listening) hover();
  }

  /** Client coordinates to canvas coordinates. */
  function toCanvas(clientX: number, clientY: number): { x: number; y: number } {
    const box = canvas.getBoundingClientRect();
    const scale = box.width / width || 1;
    return { x: (clientX - box.left) / scale, y: (clientY - box.top) / scale };
  }

  function snowAt(x: number, y: number): Placed | undefined {
    if (x < 0 || x > width || y < 0 || y > height) return undefined;
    return placed.find(({ pile, left, top }) => {
      const snowTop = pile.topAt(x - left);
      if (snowTop === undefined) return false;
      const bare = pile.bareAt(x - left);
      return bare - snowTop > 1 && y > top + snowTop - REACH && y < top + bare + REACH;
    });
  }

  /** The canvas takes the mouse only over snow; elsewhere the page gets it. */
  function hover(): void {
    const at = mouse && toCanvas(mouse.x, mouse.y);
    const ball = settings.interaction === "ball";
    const over = !!at && !!((ball && snowballs.at(at.x, at.y, REACH)) || snowAt(at.x, at.y));
    const events = press || over ? "auto" : "none";
    const cursor = !ball ? "pointer" : press ? "grabbing" : "grab";
    if (canvas.style.pointerEvents !== events) canvas.style.pointerEvents = events;
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
  }

  function wipe(x: number, y: number): void {
    const target = snowAt(x, y);
    if (target && target.pile.wipe(x - target.left, WIPE) > 40) snowballs.puff(x, y, 5, 130);
  }

  function onDown(event: PointerEvent): void {
    if (press || event.button !== 0 || !request) return;
    const { x, y } = toCanvas(event.clientX, event.clientY);
    const from = snowAt(x, y);
    let ball: Ball | undefined;
    if (settings.interaction === "ball") {
      ball = snowballs.at(x, y, REACH) ?? (from && snowballs.scoop(from, x, y));
      if (!ball) return;
      snowballs.hold(ball, x, y, event.timeStamp);
    } else {
      if (!from) return;
      wipe(x, y);
    }
    press = { id: event.pointerId, ball, from: ball?.on ?? from, x, y, dragged: false };
  }

  function onMove(event: PointerEvent): void {
    if (event.pointerType === "mouse") mouse = { x: event.clientX, y: event.clientY };
    if (event.pointerId !== press?.id) return;
    const { x, y } = toCanvas(event.clientX, event.clientY);
    if (Math.hypot(x - press.x, y - press.y) > DRAG) press.dragged = true;
    if (press.ball) snowballs.hold(press.ball, x, y, event.timeStamp);
    else wipe(x, y);
  }

  function onUp(event: PointerEvent): void {
    if (event.pointerId === press?.id) letGo(event.timeStamp);
  }

  /** Without a time, the ball is dropped and not thrown. */
  function letGo(now = Infinity): void {
    if (!press) return;
    const { ball, from, dragged } = press;
    press = null;
    if (!ball) return;
    if (!dragged && from) snowballs.rollAway(ball, from);
    else snowballs.release(ball, now, placed);
  }

  /** While snow is being handled, don't also select text, scroll or click. */
  function block(event: Event): void {
    if (press && event.cancelable) event.preventDefault();
  }

  /** Listen to the pointer only while there is something to do with it. */
  function listen(): void {
    const wanted = settings.interaction !== "none" && !destroyed;
    if (wanted === !!listening) return;
    if (!wanted) {
      listening!.abort();
      listening = mouse = null;
      canvas.style.pointerEvents = "none";
      return;
    }
    listening = new AbortController();
    const { signal } = listening;
    window.addEventListener("pointerdown", onDown, { signal });
    window.addEventListener("pointermove", onMove, { signal });
    window.addEventListener("pointerup", onUp, { signal });
    window.addEventListener("pointercancel", onUp, { signal });
    window.addEventListener("mousedown", block, { signal });
    window.addEventListener("touchstart", block, { signal, passive: false });
  }

  function pause(): void {
    letGo();
    canvas.style.pointerEvents = "none";
    cancelAnimationFrame(request);
    request = 0;
    last = undefined;
  }

  let destroyed = false;
  function resume(): void {
    if (!request && !destroyed) request = requestAnimationFrame(frame);
  }

  function redrawIfPaused(): void {
    if (!request && !destroyed) step(0);
  }

  const targets = typeof surfaces === "string" || surfaces instanceof Element ? [surfaces] : surfaces;
  for (const target of targets) addSurface(target);
  listen();
  // While it snows, every frame checks the zoom.
  const resizing = new AbortController();
  for (const target of [window, window.visualViewport]) {
    target?.addEventListener("resize", redrawIfPaused, { signal: resizing.signal });
  }
  if (!respectReducedMotion || !matchMedia("(prefers-reduced-motion: reduce)").matches) resume();

  return {
    update(changes) {
      const { interaction } = settings;
      applySettings(changes);
      if (settings.interaction !== interaction) letGo();
      listen();
      for (const pile of piles.values()) pile.setMaxDepth(settings.maxDepth);
      ground?.setMaxDepth(settings.maxDepth);
      redrawIfPaused();
    },
    addSurface,
    removeSurface(target) {
      for (const el of resolve(target)) piles.delete(el);
      redrawIfPaused();
    },
    clear() {
      for (const pile of piles.values()) pile.clear();
      ground?.clear();
      press = null;
      snowballs.clear();
      redrawIfPaused();
    },
    pause,
    resume,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      pause();
      resizing.abort();
      listen();
      canvas.remove();
      piles.clear();
      if (madeRelative) container.style.position = inlinePosition!;
    },
  };
}

function resolve<T extends Element = HTMLElement>(target: string | T): T[] {
  if (typeof target !== "string") return [target];
  const byId = document.getElementById(target.replace(/^#/, ""));
  return byId ? [byId as Element as T] : [...document.querySelectorAll<T>(target)];
}

/** The element's top corner radii as they are drawn, in px. */
function topRadii(el: Element, width: number, height: number): [Radius, Radius] {
  const style = getComputedStyle(el);
  const corner = (value: string): Radius => {
    const [x, y = x] = value.split(" ");
    const px = (v: string, full: number) =>
      (parseFloat(v) || 0) * (v.endsWith("%") ? full / 100 : 1);
    return [px(x, width), px(y, height)];
  };
  const tl = corner(style.borderTopLeftRadius);
  const tr = corner(style.borderTopRightRadius);
  const bl = corner(style.borderBottomLeftRadius);
  const br = corner(style.borderBottomRightRadius);
  // CSS shrinks all radii together when neighbouring corners would overlap.
  const fit = Math.min(
    1,
    width / (tl[0] + tr[0]),
    width / (bl[0] + br[0]),
    height / (tl[1] + bl[1]),
    height / (tr[1] + br[1]),
  );
  return [
    [tl[0] * fit, tl[1] * fit],
    [tr[0] * fit, tr[1] * fit],
  ];
}
