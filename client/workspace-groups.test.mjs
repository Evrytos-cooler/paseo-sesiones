import assert from "node:assert/strict";
import test from "node:test";
import { groupWorkspaceSessions } from "./workspace-groups.ts";

const session = (id, overrides = {}) => ({
  id, serverId: "host-a", host: "Mac", workspaceId: "workspace-a",
  projectKey: "project-a", projectName: "Project", lugar: "Project / Work A", cwd: "/repo", updatedAt: "2026-11-06T01:00:00Z",
  ...overrides,
});

test("mixes statuses within one workspace instead of creating status groups", () => {
  const rows = [session("idle", { status: "idle" }), session("working", { status: "running" })];
  const groups = groupWorkspaceSessions(rows);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].title, "Project");
  assert.deepEqual(groups[0].sessions.map(s => s.id), ["idle", "working"]);
});

test("merges different task workspaces under their shared project directory", () => {
  const groups = groupWorkspaceSessions([
    session("review", { workspaceId: "workspace-review", lugar: "Project / Review API" }),
    session("build", { workspaceId: "workspace-build", lugar: "Project / Build UI" }),
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].title, "Project");
  assert.deepEqual(groups[0].sessions.map(s => s.id), ["review", "build"]);
});

test("keeps different project IDs separate even when their display names match", () => {
  const groups = groupWorkspaceSessions([session("a"), session("b", { projectKey: "project-b" })]);
  assert.equal(groups.length, 2);
  assert.notEqual(groups[0].key, groups[1].key);
});

test("keeps identical project IDs on different hosts separate", () => {
  const groups = groupWorkspaceSessions([session("a"), session("b", { serverId: "host-b", host: "Server" })]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map(g => g.host), ["Mac", "Server"]);
});

test("orders groups and their sessions by latest activity without mutating input", () => {
  const rows = [
    session("old", { updatedAt: "2026-11-01T00:00:00Z" }),
    session("other", { workspaceId: "workspace-b", projectKey: "project-b", updatedAt: "2026-11-04T00:00:00Z" }),
    session("new", { updatedAt: "2026-11-06T00:00:00Z" }),
  ];
  const original = structuredClone(rows);
  const groups = groupWorkspaceSessions(rows);
  assert.deepEqual(groups.map(g => g.sessions.map(s => s.id)), [["new", "old"], ["other"]]);
  assert.deepEqual(rows, original);
});

test("uses the working directory when workspace metadata is absent", () => {
  const groups = groupWorkspaceSessions([
    session("a", { workspaceId: null, projectKey: null, projectName: null, lugar: null, cwd: "/projects/one" }),
    session("b", { workspaceId: null, projectKey: null, projectName: null, lugar: null, cwd: "/projects/two" }),
    session("c", { workspaceId: null, projectKey: null, projectName: null, lugar: null, cwd: "/projects/one" }),
  ]);
  assert.deepEqual(groups.map(g => [g.title, g.sessions.length]), [["one", 2], ["two", 1]]);
});

test("prefers available workspace names and handles empty lists and invalid dates", () => {
  const groups = groupWorkspaceSessions([
    session("a", { projectName: null, lugar: null, updatedAt: "unknown" }),
    session("b", { updatedAt: "2026-11-06T00:00:00Z" }),
  ]);
  assert.equal(groups[0].title, "Project");
  assert.deepEqual(groups[0].sessions.map(s => s.id), ["b", "a"]);
  assert.deepEqual(groupWorkspaceSessions([]), []);
});

test("groups worktrees of the same project together even when cwd differs", () => {
  const groups = groupWorkspaceSessions([
    session("main", { cwd: "/repo" }),
    session("feature", { workspaceId: "feature", cwd: "/worktrees/feature", lugar: "Project / Feature" }),
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].title, "Project");
  assert.equal(groups[0].sessions.length, 2);
});
