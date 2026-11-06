import assert from "node:assert/strict";
import test from "node:test";
import * as actions from "./session-actions.ts";
const { resolveProjectTarget, createEmptySession } = actions;
import { deleteOwnedSession } from "../shared/session-actions.ts";
import { capturesSwipe, swipeOffset, settlesOpen } from "./swipe-controls.ts";

test("horizontal swipes reveal controls while taps and vertical/diagonal scrolls stay with the list", () => {
  assert.equal(capturesSwipe(-35, 3), true);
  assert.equal(capturesSwipe(30, 2), true);
  for (const [dx, dy] of [
    [-4, 2],
    [3, 60],
    [-15, 30],
    [14, 13],
  ])
    assert.equal(capturesSwipe(dx, dy), false);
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
  {
    projectId: "first",
    projectKey: "repo:a",
    projectRootPath: "/repo/main",
    projectDisplayName: "same",
  },
  {
    projectId: "second",
    projectKey: "repo:b",
    projectRootPath: "/repo/other",
    projectDisplayName: "same",
  },
];
test("directory creation resolves project identity, not display name or latest session's worktree", () => {
  assert.deepEqual(
    resolveProjectTarget(projects, {
      serverId: "remote",
      projectKey: "repo:b",
      cwd: "/worktree/task",
    }),
    { serverId: "remote", cwd: "/repo/other" },
  );
  assert.deepEqual(
    resolveProjectTarget(projects, {
      serverId: "remote",
      projectKey: "first",
      cwd: "/worktree/task",
    }),
    { serverId: "remote", cwd: "/repo/main" },
  );
});
test("missing project identity refuses to guess another directory but metadata-free rows retain their cwd", () => {
  assert.throws(
    () =>
      resolveProjectTarget(projects, {
        serverId: "h",
        projectKey: "unknown",
        cwd: "/task",
      }),
    /project/i,
  );
  assert.deepEqual(
    resolveProjectTarget(projects, {
      serverId: "h",
      projectKey: null,
      cwd: "/task",
    }),
    { serverId: "h", cwd: "/task" },
  );
  assert.throws(
    () =>
      resolveProjectTarget([], { serverId: "h", projectKey: null, cwd: "" }),
    /directory/i,
  );
});

test("session creation stays in exact workspace and uses selected provider's default model", async () => {
  const calls = [];
  const client = {
    workspaces: {
      ref: (id) => ({
        agents: {
          create: async (options) => {
            calls.push([id, options]);
            return { id: "a" };
          },
        },
      }),
    },
  };
  await createEmptySession(
    client,
    { serverId: "h", cwd: "/repo", workspaceId: "w" },
    "  Review  ",
    "same-key",
    "traecli/Seed-Evolving",
  );
  assert.deepEqual(calls, [
    [
      "w",
      {
        config: { provider: "traecli/Seed-Evolving" },
        title: "Review",
        idempotencyKey: "same-key",
      },
    ],
  ]);
  await assert.rejects(
    createEmptySession(client, { serverId: "h", cwd: "/repo" }, "Review"),
    /workspace/i,
  );
});
test("empty workspace uses project's directory, explicit title, and no initial agent", async () => {
  const calls = [];
  const client = {
    workspaces: {
      create: async (options) => {
        calls.push(options);
        return { id: "w" };
      },
    },
  };
  await actions.createEmptyWorkspace(
    client,
    { projectId: "p", projectRootPath: "/repo" },
    "  My workspace  ",
    "key",
  );
  assert.deepEqual(calls, [
    {
      source: { kind: "directory", path: "/repo", projectId: "p" },
      title: "My workspace",
      idempotencyKey: "key",
    },
  ]);
});
test("provider choice resolves Codex sol and other providers' selectable defaults", () => {
  const providers = [
    {
      provider: "codex",
      label: "Codex",
      enabled: true,
      status: "ready",
      models: [{ id: "other", isDefault: true }, { id: "gpt-6.1-sol" }],
    },
    {
      provider: "traecli",
      label: "TRAE CLI",
      enabled: true,
      status: "ready",
      models: [
        { id: "hidden", isDefault: true, isSelectable: false },
        { id: "Seed-Evolving", isDefault: true },
      ],
    },
    { provider: "missing", enabled: false, status: "unavailable" },
  ];
  assert.equal(actions.providerModel(providers, "codex"), "codex/gpt-6.1-sol");
  assert.equal(
    actions.providerModel(providers, "traecli"),
    "traecli/Seed-Evolving",
  );
  assert.throws(
    () => actions.providerModel(providers, "missing"),
    /available/i,
  );
});

test("delete refuses a different host before touching the local daemon", async () => {
  let calls = 0;
  await assert.rejects(
    deleteOwnedSession(
      { serverId: "remote", agentId: "a" },
      "local",
      async () => {
        calls++;
      },
    ),
    /host/i,
  );
  assert.equal(calls, 0);
  const ids = [];
  await deleteOwnedSession(
    { serverId: "local", agentId: "a" },
    "local",
    async (id) => {
      ids.push(id);
    },
  );
  assert.deepEqual(ids, ["a"]);
});

test("blank session names are rejected before contacting the daemon", async () => {
  let called = false;
  const client = {
    agents: {
      create: async () => {
        called = true;
      },
    },
  };
  await assert.rejects(
    createEmptySession(client, { serverId: "h", cwd: "/repo" }, "   "),
    /name/i,
  );
  assert.equal(called, false);
});
