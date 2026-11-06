import assert from "node:assert/strict";
import test from "node:test";
import * as actions from "./session-actions.ts";
const { resolveProjectTarget, createEmptySession, sessionAgentChoices } = actions;
import { deleteOwnedSession } from "../shared/session-actions.ts";
import { capturesSwipe, swipeOffset, settlesOpen } from "./swipe-controls.ts";

test("horizontal swipes reveal controls while taps and vertical/diagonal scrolls stay with the list", () => {
  assert.equal(capturesSwipe(-35, 3), true);
  assert.equal(capturesSwipe(30, 2), true);
  for (const [dx, dy] of [[-4, 2], [3, 60], [-15, 30], [14, 13]]) assert.equal(capturesSwipe(dx, dy), false);
});

test("swipes clamp to controls and settle on drag distance or deliberate horizontal velocity", () => {
  assert.equal(swipeOffset(0, -300, 152), -152);
  assert.equal(swipeOffset(-152, 50, 152), -102);
  assert.equal(swipeOffset(0, 30, 152), 0);
  assert.equal(settlesOpen(-95, 0, 152), true);
  assert.equal(settlesOpen(-10, 0, 152), false);
  assert.equal(settlesOpen(-10, -0.7, 152), true);
  assert.equal(settlesOpen(-140, 0.7, 152), false);
});

const projects = [
  { projectId: "first", projectKey: "repo:a", projectRootPath: "/repo/main", projectDisplayName: "same" },
  { projectId: "second", projectKey: "repo:b", projectRootPath: "/repo/other", projectDisplayName: "same" },
];
test("directory creation resolves project identity, not display name or latest session's worktree", () => {
  assert.deepEqual(resolveProjectTarget(projects, { serverId: "remote", projectKey: "repo:b", cwd: "/worktree/task" }), { serverId: "remote", cwd: "/repo/other" });
  assert.deepEqual(resolveProjectTarget(projects, { serverId: "remote", projectKey: "first", cwd: "/worktree/task" }), { serverId: "remote", cwd: "/repo/main" });
});
test("missing project identity refuses to guess another directory but metadata-free rows retain their cwd", () => {
  assert.throws(() => resolveProjectTarget(projects, { serverId: "h", projectKey: "unknown", cwd: "/task" }), /project/i);
  assert.deepEqual(resolveProjectTarget(projects, { serverId: "h", projectKey: null, cwd: "/task" }), { serverId: "h", cwd: "/task" });
  assert.throws(() => resolveProjectTarget([], { serverId: "h", projectKey: null, cwd: "" }), /directory/i);
});

test("new directory session has no prompt or parent, while current-workspace creation remains in its container", async () => {
  const calls = [];
  const client = {
    agents: { create: async options => { calls.push(["directory", options]); return { id: "a" }; } },
    workspaces: { ref: id => ({ agents: { create: async options => { calls.push([id, options]); return { id: "b" }; } } }) },
  };
  assert.equal((await createEmptySession(client, { serverId: "h", cwd: "/repo" }, "codex/model-a")).id, "a");
  assert.equal((await createEmptySession(client, { serverId: "h", cwd: "/task", workspaceId: "w" }, "claude/model-b")).id, "b");
  assert.deepEqual(calls, [["directory", { config: { provider: "codex/model-a" }, cwd: "/repo" }], ["w", { config: { provider: "claude/model-b" } }]]);
});

test("creation reports provider errors without silently retrying or creating a different session", async () => {
  let attempts = 0;
  const client = { agents: { create: async () => { attempts++; throw new Error("Provider unavailable"); } } };
  await assert.rejects(createEmptySession(client, { serverId: "h", cwd: "/repo" }, "codex/model-a"), /Provider unavailable/);
  assert.equal(attempts, 1);
});

test("delete refuses a different host before touching the local daemon", async () => {
  let calls = 0;
  await assert.rejects(deleteOwnedSession({ serverId: "remote", agentId: "a" }, "local", async () => { calls++; }), /host/i);
  assert.equal(calls, 0);
  const ids = [];
  await deleteOwnedSession({ serverId: "local", agentId: "a" }, "local", async id => { ids.push(id); });
  assert.deepEqual(ids, ["a"]);
});

test("SDK creation refuses bare providers before calling the daemon", async () => {
  let called = false;
  const client = { agents: { create: async () => { called = true; } } };
  await assert.rejects(createEmptySession(client, { serverId: "h", cwd: "/repo" }, "codex"), /provider\/model/i);
  assert.equal(called, false);
});
test("available agent choices use actual selectable provider/model IDs and their declared default", () => {
  const entries = [
    { provider: "codex", status: "ready", label: "Codex", models: [ { id: "other", label: "Other" }, { id: "default", label: "Default", isDefault: true }, { id: "hidden", label: "Hidden", isSelectable: false } ] },
    { provider: "broken", status: "error", models: [{ id: "x", label: "X" }] },
    { provider: "empty", status: "ready", models: [] },
    { provider: "disabled", status: "ready", enabled: false, models: [{ id: "x", label: "X" }] },
  ];
  assert.deepEqual(sessionAgentChoices(entries), [{ value: "codex", label: "Codex", models: [{ value: "codex/other", label: "Other" }, { value: "codex/default", label: "Default" }], defaultModel: "codex/default" }]);
});
test("model IDs with slashes are preserved, and a creation retry keeps its idempotency key", async () => {
  const choices = sessionAgentChoices([{ provider: "acp", status: "ready", models: [{ id: "vendor/model", label: "Model" }] }]);
  assert.equal(choices[0].defaultModel, "acp/vendor/model");
  const requests = [];
  const client = { agents: { create: async request => { requests.push(request); return { id: "a" }; } } };
  await createEmptySession(client, { serverId: "h", cwd: "/repo" }, "acp/vendor/model", "same-request");
  assert.deepEqual(requests, [{ config: { provider: "acp/vendor/model" }, cwd: "/repo", idempotencyKey: "same-request" }]);
});
