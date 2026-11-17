import test from "node:test";
import assert from "node:assert/strict";
import {
  dropTarget,
  pruneRects,
  pruneWorkspaceRects,
  scrollStep,
  shiftRects,
  upsertRect,
  upsertWorkspaceRect,
} from "./drag-controls.ts";
test("drop targets use row halves, cancel on own row and reject outside the sibling region", () => {
  const rects = [
    { id: "a", y: 10, height: 34 },
    { id: "b", y: 46, height: 34 },
    { id: "c", y: 82, height: 34 },
  ];
  assert.deepEqual(dropTarget(rects, "a", 49), { id: "b", edge: "before" });
  assert.deepEqual(dropTarget(rects, "a", 75), { id: "b", edge: "after" });
  assert.equal(dropTarget(rects, "a", 20), null);
  assert.equal(dropTarget(rects, "a", 150), null);
});
test("edge scrolling clamps at content boundaries and leaves the middle stationary", () => {
  assert.equal(scrollStep(15, 0, 200, 30, 500), 18);
  assert.equal(scrollStep(195, 0, 200, 295, 500), 300);
  assert.equal(scrollStep(100, 0, 200, 50, 500), 50);
  assert.equal(scrollStep(10, 0, 200, 0, 500), 0);
});
test("drag preview follows pointer from its grab point and remains inside the viewport", async () => {
  const { previewPosition } = await import("./drag-controls.ts");
  const viewport = { left: 100, top: 50, width: 320, height: 400 };
  assert.deepEqual(
    previewPosition(
      { x: 150, y: 200 },
      viewport,
      { width: 250, height: 34 },
      { x: 20, y: 10 },
    ),
    { x: 30, y: 134 },
  );
  assert.deepEqual(
    previewPosition(
      { x: 900, y: 900 },
      viewport,
      { width: 250, height: 34 },
      { x: 20, y: 10 },
    ),
    { x: 70, y: 366 },
  );
  assert.deepEqual(
    previewPosition(
      { x: 0, y: 0 },
      viewport,
      { width: 500, height: 500 },
      { x: 20, y: 10 },
    ),
    { x: 0, y: 0 },
  );
});

test("virtualized row mounts keep hit rectangles current without stale duplicates", () => {
  const initial = [
    { id: "a", y: 10, height: 34 },
    { id: "b", y: 46, height: 34 },
  ];
  const mounted = upsertRect(initial, { id: "c", y: 82, height: 34 });
  assert.deepEqual(mounted.map((row) => row.id), ["a", "b", "c"]);
  // Re-measuring the same row replaces its rectangle instead of duplicating it.
  const refreshed = upsertRect(mounted, { id: "b", y: 50, height: 34 });
  assert.equal(refreshed.filter((row) => row.id === "b").length, 1);
  assert.equal(refreshed.find((row) => row.id === "b").y, 50);
  // Unmounted rows are pruned so they can no longer act as drop targets.
  const pruned = pruneRects(refreshed, new Set(["a", "b"]));
  assert.deepEqual(pruned.map((row) => row.id), ["a", "b"]);
});

test("auto scroll shifts every rectangle by the travelled distance", () => {
  const shifted = shiftRects(
    [
      { id: "a", y: 10, height: 34 },
      { id: "b", y: 46, height: 34 },
    ],
    12,
  );
  assert.deepEqual(
    shifted.map((row) => row.y),
    [-2, 34],
  );
});

test("workspace drop rectangles support upsert and prune for virtualized headers", () => {
  const rect = {
    id: "target",
    serverId: "local",
    workspaceId: "b",
    x: 20,
    y: 90,
    width: 200,
    height: 44,
  };
  const upserted = upsertWorkspaceRect([], rect);
  assert.equal(upserted.length, 1);
  const moved = upsertWorkspaceRect(upserted, { ...rect, y: 110 });
  assert.equal(moved.length, 1);
  assert.equal(moved[0].y, 110);
  assert.deepEqual(pruneWorkspaceRects(moved, new Set(["other"])), []);
});

test('workspace destinations require an actual header hit, same host and another workspace', async () => {
  const { workspaceDropTarget } = await import('./drag-controls.ts');
  const rects=[{id:'target',serverId:'local',workspaceId:'b',x:20,y:90,width:200,height:44},{id:'remote',serverId:'remote',workspaceId:'c',x:20,y:150,width:200,height:44}];
  assert.equal(workspaceDropTarget(rects,{serverId:'local',workspaceId:'a'},30,110)?.id,'target');
  assert.equal(workspaceDropTarget(rects,{serverId:'local',workspaceId:'b'},30,110),null);
  assert.equal(workspaceDropTarget(rects,{serverId:'local',workspaceId:'a'},250,110),null);
  assert.equal(workspaceDropTarget(rects,{serverId:'local',workspaceId:'a'},30,160),null);
  assert.equal(workspaceDropTarget(rects,{serverId:'local',workspaceId:'a'},30,140),null);
  assert.equal(workspaceDropTarget([{...rects[0],cwd:'/other'}],{serverId:'local',workspaceId:'a',cwd:'/repo'},30,110),null);
});
