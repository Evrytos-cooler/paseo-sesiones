import test from "node:test";
import assert from "node:assert/strict";
import { perimeterPoint, orbitFrames } from "./tag-orbit.ts";
test("status orbit follows a closed rounded rectangle and stays on its boundary", () => {
  for (const [width, height] of [
    [62, 18],
    [95, 22],
    [20, 20],
  ]) {
    const first = perimeterPoint(width, height, 0),
      last = perimeterPoint(width, height, 1);
    assert.ok(Math.abs(first.x - last.x) < 1e-8);
    assert.ok(Math.abs(first.y - last.y) < 1e-8);
    for (let i = 0; i <= 100; i++) {
      const p = perimeterPoint(width, height, i / 100);
      assert.ok(p.x >= 1 - 1e-8 && p.x <= width - 1 + 1e-8);
      assert.ok(p.y >= 1 - 1e-8 && p.y <= height - 1 + 1e-8);
      assert.ok(
        p.y < height / 2 - 1 ||
          p.y > height / 2 + 1 ||
          p.x < width / 2 - 1 ||
          p.x > width / 2 + 1,
      );
    }
  }
});
test("orbit samples close without a jump for each trailing segment", () => {
  const frames = orbitFrames(62, 18, 0.07);
  assert.equal(frames.input.length, 65);
  assert.equal(frames.input[0], 0);
  assert.equal(frames.input.at(-1), 1);
  assert.ok(Math.abs(frames.x[0] - frames.x.at(-1)) < 1e-8);
  assert.ok(Math.abs(frames.y[0] - frames.y.at(-1)) < 1e-8);
});
