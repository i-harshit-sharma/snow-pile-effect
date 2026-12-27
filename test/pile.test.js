import assert from "node:assert/strict";
import { test } from "node:test";
import { Pile } from "../dist/pile.js";

const make = (width = 200, maxDepth = 24, ...radii) => {
  const pile = new Pile(maxDepth);
  pile.resize(width, 100, ...radii);
  return pile;
};
const depthAt = (pile, x) => pile.bareAt(x) - pile.topAt(x);
const columns = (pile) => Array.from({ length: pile.width / 2 }, (_, i) => i * 2 + 1);
const settle = (pile) => {
  for (let i = 0; i < 300; i++) pile.settle(1 / 60);
};
const fill = (pile, flakes = 5000) => {
  for (let i = 0; i < flakes; i++) pile.deposit((i * 37) % pile.width, 20, 12);
  settle(pile);
};

test("snow lands where it is dropped and nowhere else", () => {
  const pile = make();
  pile.deposit(100, 12, 6);
  settle(pile);
  assert.ok(depthAt(pile, 100) > 0);
  assert.equal(depthAt(pile, 20), 0);
  assert.equal(pile.topAt(-1), undefined);
  assert.equal(pile.topAt(200), undefined);
});

test("a flake adds about its own area to an empty surface", () => {
  const pile = make();
  pile.deposit(100, 30, 12);
  settle(pile);
  const area = columns(pile).reduce((sum, x) => sum + depthAt(pile, x) * 2, 0);
  assert.ok(Math.abs(area - 30) < 0.5, `${area}`);
});

test("landed snow swells in gradually", () => {
  const pile = make();
  pile.deposit(100, 100, 12);
  assert.equal(depthAt(pile, 100), 0);
  pile.settle(1 / 60);
  const first = depthAt(pile, 100);
  settle(pile);
  assert.ok(first > 0 && first < depthAt(pile, 100) / 5);
});

test("a full pile is a rounded, uneven drift within maxDepth, not a trapezium", () => {
  const piles = 40;
  const mean = new Array(200).fill(0);
  for (let p = 0; p < piles; p++) {
    const pile = make(400);
    fill(pile, 6000);
    const depths = columns(pile).map((x) => depthAt(pile, x));
    depths.forEach((d, i) => (mean[i] += d / piles));
    assert.ok(Math.max(...depths) <= 24);
    // The middle is never flat for long, and has no jumps.
    const middle = depths.slice(30, -30);
    assert.ok(Math.max(...middle) - Math.min(...middle) > 2);
    for (let i = 1; i < middle.length; i++) assert.ok(Math.abs(middle[i] - middle[i - 1]) < 1.5);
  }
  // Each pile is uneven, so look at the ends on average: they curve, steep at
  // the edge and flattening further in.
  assert.ok(mean[0] < 8);
  assert.ok(mean[4] - mean[0] > 2 * (mean[16] - mean[12]));
});

test("a narrow surface doesn't grow a tower", () => {
  const pile = make(30, 100);
  fill(pile);
  assert.ok(depthAt(pile, 15) <= 9);
});

test("snow reaches the ends only when they are walls", () => {
  const walled = new Pile(24, true);
  walled.resize(200, 0);
  const open = make();
  fill(walled);
  fill(open);
  assert.ok(depthAt(walled, 1) > 12);
  assert.ok(depthAt(open, 1) < 8);
});

test("the surface follows rounded corners", () => {
  const pile = make(200, 24, [50, 50], [0, 0]);
  assert.ok(pile.topAt(1) > 35);
  assert.equal(pile.topAt(100), 0);
  assert.equal(pile.topAt(199), 0);
});

test("no snow sticks to the steep sides of a round surface", () => {
  const pile = make(100, 24, [50, 50], [50, 50]);
  fill(pile);
  assert.equal(depthAt(pile, 1), 0);
  assert.equal(depthAt(pile, 99), 0);
  assert.ok(depthAt(pile, 50) > 10);
});

test("resizing keeps the snow, melting and clearing remove it", () => {
  const pile = make();
  fill(pile, 100);
  const depth = depthAt(pile, 100);
  pile.resize(400, 100);
  assert.ok(Math.abs(depthAt(pile, 200) - depth) < 0.5);
  const before = depthAt(pile, 200);
  pile.melt(1);
  assert.ok(Math.abs(depthAt(pile, 200) - (before - 1)) < 0.01);
  pile.clear();
  assert.equal(depthAt(pile, 200), 0);
});

test("lowering maxDepth trims existing snow", () => {
  const pile = make();
  fill(pile);
  pile.setMaxDepth(5);
  for (const x of columns(pile)) assert.ok(depthAt(pile, x) <= 5);
  assert.ok(depthAt(pile, 100) > 3);
});

test("no snow lies where something stands on the surface", () => {
  const pile = new Pile(24, true);
  pile.resize(400, 0);
  fill(pile);
  pile.cover([[100, 180]]);
  assert.equal(depthAt(pile, 140), 0);
  fill(pile);
  for (let x = 102; x < 179; x += 2) assert.equal(depthAt(pile, x), 0);
  assert.ok(depthAt(pile, 90) > 10 && depthAt(pile, 190) > 10);
  pile.cover([]);
  fill(pile);
  assert.ok(depthAt(pile, 140) > 10);
});
