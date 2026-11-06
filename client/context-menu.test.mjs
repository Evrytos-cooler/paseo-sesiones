import assert from "node:assert/strict";
import test from "node:test";
import { bindContextMenu } from "./web.ts";

test("right-click opens at the cursor, replaces browser menu, and listeners detach", () => {
  const handlers = new Map();
  const element = { addEventListener: (name, handler) => handlers.set(name, handler), removeEventListener: name => handlers.delete(name), getBoundingClientRect: () => ({ left: 20, top: 40, width: 200, height: 50 }) };
  const points = [];
  const cleanup = bindContextMenu(element, point => points.push(point));
  let prevented = false, stopped = false;
  handlers.get("contextmenu")({ clientX: 150, clientY: 65, preventDefault: () => { prevented = true; }, stopPropagation: () => { stopped = true; } });
  assert.deepEqual(points, [{ x: 150, y: 65 }]);
  assert.equal(prevented, true); assert.equal(stopped, true);
  cleanup(); assert.equal(handlers.size, 0);
});
test("keyboard context menu works for a focused row and native refs remain untouched", () => {
  const handlers = new Map();
  const points = [];
  const cleanup = bindContextMenu({ addEventListener: (n, h) => handlers.set(n, h), removeEventListener: n => handlers.delete(n), getBoundingClientRect: () => ({ left: 20, top: 40, width: 200, height: 50 }) }, point => points.push(point));
  handlers.get("keydown")({ key: "F10", shiftKey: true, preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(points, [{ x: 100, y: 65 }]);
  handlers.get("keydown")({ key: "Enter" }); assert.equal(points.length, 1);
  cleanup();
  assert.doesNotThrow(() => bindContextMenu({ measure() {} }, () => assert.fail("Native ref is not a browser element"))());
});
