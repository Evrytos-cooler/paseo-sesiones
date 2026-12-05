import test from "node:test";
import assert from "node:assert/strict";
import {
  createActiveDirectoryController,
  hasMissingWorkspaceSession,
} from "./active-directory.ts";

const makeController = () =>
  createActiveDirectoryController(
    (agent, _project, prev) => ({
      id: agent.id,
      title: agent.title ?? prev?.title ?? agent.id,
      workspaceId: agent.workspaceId ?? prev?.workspaceId ?? null,
    }),
  );

test("reconnect snapshot prunes scheduled sessions archived while disconnected", () => {
  const ctrl = makeController();
  const g1 = ctrl.beginSnapshot([
    { agent: { id: "active-1", workspaceId: "wks_main" } },
    { agent: { id: "sched-1", workspaceId: "wks_sched" } },
  ]).gen;
  ctrl.finishSnapshot(g1);
  assert.deepEqual([...ctrl.getMap().keys()].sort(), ["active-1", "sched-1"]);

  // After reconnect, daemon snapshot no longer contains the archived scheduled agent.
  const g2 = ctrl.beginSnapshot([
    { agent: { id: "active-1", workspaceId: "wks_main" } },
  ]).gen;
  const { prunedIds } = ctrl.finishSnapshot(g2);
  assert.deepEqual(prunedIds, ["sched-1"]);
  assert.deepEqual([...ctrl.getMap().keys()], ["active-1"]);
});

test("multi-page snapshot keeps page 2 sessions during pagination and prunes only after final page", () => {
  const ctrl = makeController();
  const g1 = ctrl.beginSnapshot([
    { agent: { id: "p1" } },
    { agent: { id: "p2" } },
    { agent: { id: "stale-sched" } },
  ]).gen;
  ctrl.finishSnapshot(g1);

  // Page 1 arrives without p2 or stale-sched: neither is dropped yet.
  const g2 = ctrl.beginSnapshot([{ agent: { id: "p1" } }]).gen;
  assert.equal(ctrl.getMap().has("p2"), true);
  assert.equal(ctrl.getMap().has("stale-sched"), true);

  // Page 2 restores p2; finishSnapshot prunes only stale-sched.
  ctrl.mergePage(g2, [{ agent: { id: "p2" } }]);
  const { prunedIds } = ctrl.finishSnapshot(g2);
  assert.deepEqual(prunedIds, ["stale-sched"]);
  assert.deepEqual([...ctrl.getMap().keys()].sort(), ["p1", "p2"]);
});

test("live upsert mid-pagination survives finishSnapshot, while live remove/archive blocks stale page resurrection", () => {
  const ctrl = makeController();
  const g1 = ctrl.beginSnapshot([{ agent: { id: "keep" } }]).gen;

  // Brand-new session arrives live before page 2 finishes.
  ctrl.applyUpdate({ kind: "upsert", agent: { id: "brand-new" } });
  // Scheduled agent archives live before stale page 2 arrives containing it.
  const archived = ctrl.applyUpdate({
    kind: "upsert",
    agent: { id: "sched-2", archivedAt: "2026-12-05T00:00:00Z" },
  });
  assert.equal(archived.removedId, "sched-2");

  ctrl.mergePage(g1, [{ agent: { id: "sched-2" } }]);
  const { prunedIds } = ctrl.finishSnapshot(g1);
  assert.deepEqual(prunedIds, []);
  assert.deepEqual([...ctrl.getMap().keys()].sort(), ["brand-new", "keep"]);
});

test("aborted multi-page snapshot never prunes existing sessions", () => {
  const ctrl = makeController();
  const g1 = ctrl.beginSnapshot([{ agent: { id: "a" } }, { agent: { id: "b" } }]).gen;
  ctrl.finishSnapshot(g1);

  const g2 = ctrl.beginSnapshot([{ agent: { id: "a" } }]).gen;
  ctrl.abortSnapshot(g2);
  const { prunedIds } = ctrl.finishSnapshot(g2);
  assert.deepEqual(prunedIds, []);
  assert.deepEqual([...ctrl.getMap().keys()].sort(), ["a", "b"]);
});

test("snapshot entries with archivedAt or internal are immediately excluded", () => {
  const ctrl = makeController();
  ctrl.applyUpdate({ kind: "upsert", agent: { id: "sched-3" } });
  const { gen, removedIds } = ctrl.beginSnapshot([
    { agent: { id: "active-1" } },
    { agent: { id: "sched-3", archivedAt: "2026-12-05T00:01:00Z" } },
    { agent: { id: "internal-1", internal: true } },
  ]);
  ctrl.finishSnapshot(gen);
  assert.deepEqual(removedIds, ["sched-3"]);
  assert.deepEqual([...ctrl.getMap().keys()], ["active-1"]);
});

test("hasMissingWorkspaceSession detects cached sessions whose temporary schedule workspace was archived", () => {
  const activeWorkspaces = new Set(["wks_main"]);
  assert.equal(
    hasMissingWorkspaceSession(
      [{ workspaceId: "wks_main" }, { workspaceId: null }],
      activeWorkspaces,
    ),
    false,
  );
  assert.equal(
    hasMissingWorkspaceSession(
      [{ workspaceId: "wks_main" }, { workspaceId: "wks_archived_sched" }],
      activeWorkspaces,
    ),
    true,
  );
});
