import test from "node:test";
import assert from "node:assert/strict";
import {
  DRAG_ARM_DELAY_MS,
  decideDragMove,
  isStationary,
} from "./drag-gesture.ts";

test("long press stays pending for tiny movement before arming", () => {
  assert.equal(
    decideDragMove({
      dragArmed: false,
      didStartDrag: false,
      startPoint: { x: 0, y: 0 },
      currentPoint: { x: 3, y: 2 },
    }),
    "none",
  );
});

test("large undirected drift cancels the pending long press", () => {
  assert.equal(
    decideDragMove({
      dragArmed: false,
      didStartDrag: false,
      startPoint: { x: 0, y: 0 },
      currentPoint: { x: 8, y: 8 },
    }),
    "cancel_long_press",
  );
});

test("clearly vertical motion yields to scrolling before arming", () => {
  assert.equal(
    decideDragMove({
      dragArmed: false,
      didStartDrag: false,
      startPoint: { x: 0, y: 0 },
      currentPoint: { x: 2, y: 7 },
    }),
    "vertical_scroll",
  );
});

test("diagonal motion without a dominant axis stays neutral", () => {
  assert.equal(
    decideDragMove({
      dragArmed: false,
      didStartDrag: false,
      startPoint: { x: 0, y: 0 },
      currentPoint: { x: 5, y: 7 },
    }),
    "none",
  );
});

test("clearly horizontal motion yields to swipes before arming", () => {
  assert.equal(
    decideDragMove({
      dragArmed: false,
      didStartDrag: false,
      startPoint: { x: 0, y: 0 },
      currentPoint: { x: -10, y: 2 },
    }),
    "horizontal_swipe",
  );
});

test("after arming, movement past the drag slop starts the drag", () => {
  assert.equal(
    decideDragMove({
      dragArmed: true,
      didStartDrag: false,
      startPoint: { x: 0, y: 0 },
      currentPoint: { x: 0, y: 9 },
    }),
    "start_drag",
  );
  assert.equal(
    decideDragMove({
      dragArmed: true,
      didStartDrag: false,
      startPoint: { x: 0, y: 0 },
      currentPoint: { x: 4, y: 4 },
    }),
    "none",
  );
});

test("once dragging, further moves are ignored by the arbiter", () => {
  assert.equal(
    decideDragMove({
      dragArmed: true,
      didStartDrag: true,
      startPoint: { x: 0, y: 0 },
      currentPoint: { x: 20, y: 20 },
    }),
    "none",
  );
});

test("stationary check uses the arm slop and arm delay matches the sidebar", () => {
  assert.equal(isStationary({ x: 0, y: 0 }, { x: 3, y: 2 }), true);
  assert.equal(isStationary({ x: 0, y: 0 }, { x: 4, y: 4 }), false);
  assert.equal(DRAG_ARM_DELAY_MS, 180);
});
