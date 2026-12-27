import assert from "node:assert/strict";
import { test } from "node:test";
import { Snowballs } from "../dist/ball.js";
import { createLook } from "../dist/look.js";
import { Pile } from "../dist/pile.js";

/** A snowy surface at (100, 200) with a larger area around it. */
function setup({ width = 300, radius = [0, 0] } = {}) {
  const pile = new Pile(24);
  pile.resize(width, 100, radius, radius);
  for (let i = 0; i < width * 20; i++) pile.deposit((i * 37) % width, 20, 12);
  pile.settle(1);
  const surface = { pile, left: 100, top: 200 };
  const snowballs = new Snowballs();
  const step = (placed = [surface]) => {
    snowballs.step(1 / 60, placed, width + 200, 600);
    pile.settle(1 / 60);
  };
  const run = (seconds, each = () => {}) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      step();
      each();
    }
  };
  const depth = (x) => pile.bareAt(x) - pile.topAt(x);
  /** How far a ball overlaps the element, which is 100 px tall. */
  const overlap = (ball) => {
    const x = Math.min(100 + width, Math.max(100, ball.x));
    const y = Math.min(300, Math.max(200, ball.y));
    return ball.r - Math.hypot(ball.x - x, ball.y - y);
  };
  return { pile, surface, snowballs, step, run, depth, overlap };
}

test("a clicked ball rolls gently, slows down, grows and stops on the surface", () => {
  const { surface, snowballs, run, depth } = setup({ width: 800 });
  const ball = snowballs.scoop(surface, 480, 195);
  const { x, r } = ball;
  snowballs.rollAway(ball, surface);
  let speed = Infinity;
  run(6, () => {
    assert.ok(Math.abs(ball.vx) <= Math.min(speed, 65) + 1e-6, "never speeds up");
    speed = Math.abs(ball.vx);
  });
  assert.equal(speed, 0);
  assert.ok(x - ball.x > 35 && x - ball.x < 120, `rolled ${x - ball.x}`);
  assert.ok(ball.r > r);
  assert.ok(depth(x - 100 - 20) < 2, "track");
  assert.ok(depth(700) > 10, "untouched side");
});

test("a ball rolls off the near end around the corner, never through the element", () => {
  const { surface, snowballs, run, overlap } = setup();
  const ball = snowballs.scoop(surface, 140, 195);
  snowballs.rollAway(ball, surface);
  run(6, () => assert.ok(overlap(ball) < 0.01, `overlap ${overlap(ball)}`));
  assert.equal(snowballs.balls.length, 0);
});

test("a held ball lies on the surface while it grows, even with the hand below it", () => {
  const { surface, snowballs, step } = setup();
  const ball = snowballs.scoop(surface, 150, 205);
  const { r } = ball;
  for (let x = 150; x <= 350; x += 4) {
    snowballs.hold(ball, x, 260, 0);
    step();
    assert.ok(Math.abs(ball.y + ball.r - 200) < 0.01, `bottom at ${ball.y + ball.r}`);
  }
  assert.ok(Math.abs(ball.x - 350) < 1);
  assert.ok(ball.r > r);
});

test("a ball carried around the element stays outside it", () => {
  const { surface, snowballs, step, overlap } = setup();
  const ball = snowballs.scoop(surface, 350, 195);
  for (const [x, y] of [[390, 210], [420, 240], [380, 280], [380, 330], [250, 290], [250, 150]]) {
    for (let i = 0; i < 10; i++) {
      snowballs.hold(ball, x, y, 0);
      step();
      assert.ok(overlap(ball) < 0.01, `overlap ${overlap(ball)}`);
    }
  }
});

test("a ball at its largest still clears the snow, without growing", () => {
  const { surface, snowballs, step, depth } = setup({ width: 1200 });
  const ball = snowballs.scoop(surface, 150, 195);
  let largest = 0;
  for (let x = 150; x <= 1200; x += 5) {
    snowballs.hold(ball, x, 180, 0);
    step();
    if (x === 800) largest = ball.r;
  }
  assert.equal(largest, 40);
  assert.equal(ball.r, 40);
  for (const x of [750, 850, 950, 1050]) assert.ok(depth(x) < 1, `snow left at ${x}`);
});

test("a thrown ball flies, and is gone once it leaves the area", () => {
  const { surface, snowballs, step, run } = setup();
  const ball = snowballs.scoop(surface, 250, 190);
  for (let i = 0; i <= 10; i++) {
    snowballs.hold(ball, 250 + i * 7, 150 - i * 8, i * 16);
    step();
  }
  snowballs.release(ball, 170, [surface]);
  assert.ok(ball.vx > 300 && ball.vy < -300, `${ball.vx} ${ball.vy}`);
  run(5);
  assert.equal(snowballs.balls.length, 0);
});

test("holding still before letting go is not a throw", () => {
  const { surface, snowballs, step } = setup();
  const ball = snowballs.scoop(surface, 250, 190);
  snowballs.hold(ball, 250, 190, 0);
  snowballs.hold(ball, 300, 100, 50);
  for (let i = 0; i < 20; i++) step();
  snowballs.release(ball, 380, [surface]);
  assert.equal(Math.hypot(ball.vx, ball.vy), 0);
});

test("a flick between two frames of a slow page is still a throw", () => {
  const { surface, snowballs } = setup();
  const ball = snowballs.scoop(surface, 250, 190);
  for (let i = 0; i <= 8; i++) snowballs.hold(ball, 250 + i * 10, 190 - i * 10, i * 12);
  snowballs.release(ball, 100, [surface]);
  assert.ok(ball.vx > 600 && ball.vy < -600, `${ball.vx} ${ball.vy}`);
  assert.ok(Math.abs(ball.x - 330) < 1 && Math.abs(ball.y - 110) < 1);
});

test("a ball pressed onto its surface isn't thrown into it", () => {
  const { surface, snowballs } = setup();
  const ball = snowballs.scoop(surface, 200, 190);
  for (let i = 0; i <= 8; i++) snowballs.hold(ball, 200 + i * 4, 190 + i * 10, i * 12);
  snowballs.release(ball, 100, [surface]);
  assert.ok(ball.vx > 100 && Math.abs(ball.vy) < 50, `${ball.vx} ${ball.vy}`);
});

test("a ball breaks only when it falls further than breakHeight", () => {
  for (const [fall, breaks] of [[80, false], [95, false], [105, true], [180, true]]) {
    const { surface, snowballs, run } = setup();
    snowballs.breakHeight = 100;
    const ball = snowballs.scoop(surface, 250, 190);
    surface.pile.clear();
    ball.y = 200 - ball.r - fall;
    snowballs.push(ball, 0, 0);
    run(1);
    assert.equal(snowballs.balls.length, breaks ? 0 : 1, `fall of ${fall}`);
  }
});

test("an unbreakable ball survives, and the lowest setting doesn't break a ball at rest", () => {
  const { surface, snowballs, run } = setup();
  const ball = snowballs.scoop(surface, 250, 190);
  snowballs.breakHeight = Infinity;
  snowballs.push(ball, 0, 2400);
  run(1);
  snowballs.breakHeight = 0;
  run(1);
  assert.equal(snowballs.balls.length, 1);
});

test("a broken ball flies apart in chunks that become snow again", () => {
  const { pile, surface, snowballs, step, run, depth } = setup({ width: 1000 });
  const ball = snowballs.scoop(surface, 600, 190);
  pile.clear();
  const area = Math.PI * ball.r ** 2;
  ball.y = 100;
  snowballs.push(ball, 0, 1500);
  while (snowballs.balls.length) step();
  assert.ok(snowballs.chunks.length >= 5);
  assert.ok(snowballs.chunks.every((c) => c.y <= 200 && c.r < ball.r / 1.5), "chunks start above");
  run(3);
  assert.equal(snowballs.chunks.length, 0);
  let snow = 0;
  for (let x = 1; x < 1000; x += 2) snow += depth(x) * 2;
  // Some is lost where the pile is already nearly full.
  assert.ok(snow > area * 0.5 && snow < area * 1.05, `${snow} of ${area}`);
});

test("a ball rolls off a round top", () => {
  const { surface, snowballs, run } = setup({ radius: [150, 50] });
  const ball = snowballs.scoop(surface, 300, 190);
  snowballs.push(ball, 0, 0);
  run(10);
  assert.equal(snowballs.balls.length, 0);
});

test("a resting ball moves along with its surface", () => {
  const { surface, snowballs, step, run } = setup();
  const ball = snowballs.scoop(surface, 250, 190);
  snowballs.push(ball, 0, 0);
  run(0.5);
  const { x, y } = ball;
  step([{ ...surface, left: 130, top: 120 }]);
  assert.ok(Math.abs(ball.x - x - 30) < 1);
  assert.ok(Math.abs(ball.y - y + 80) < 1);
});

test("a ball on a card isn't pushed out of a panel around that card", () => {
  const { surface, snowballs, step } = setup();
  const panel = { pile: new Pile(24), left: 0, top: 50 };
  panel.pile.resize(500, 500);
  const ball = snowballs.scoop(surface, 250, 190);
  snowballs.push(ball, 0, 0);
  for (let i = 0; i < 60; i++) step([panel, surface]);
  assert.ok(Math.abs(ball.x - 250) < 1 && Math.abs(ball.y + ball.r - 200) < 0.1);
});

test("every snowball has its own uneven outline, within its radius", () => {
  const [a, b] = [createLook(), createLook()];
  assert.notDeepEqual(a.outline, b.outline);
  assert.ok(Math.abs(Math.max(...a.outline) - 1) < 1e-9);
  assert.ok(Math.min(...a.outline) > 0.85 && Math.min(...a.outline) < 0.98);
});
