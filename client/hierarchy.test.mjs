import assert from "node:assert/strict";
import test from "node:test";
import { buildHierarchy, listAllPages } from "./hierarchy.ts";
const projects = [
  {
    serverId: "h",
    projectId: "p",
    projectDisplayName: "Project",
    projectRootPath: "/repo",
  },
  {
    serverId: "h",
    projectId: "empty",
    projectDisplayName: "Empty",
    projectRootPath: "/empty",
  },
];
const workspaces = [
  {
    serverId: "h",
    id: "w",
    projectId: "p",
    name: "First",
    projectDisplayName: "Project",
    projectRootPath: "/repo",
  },
  {
    serverId: "h",
    id: "blank",
    projectId: "p",
    name: "Blank",
    projectDisplayName: "Project",
    projectRootPath: "/repo",
  },
];
const sessions = [
  {
    serverId: "h",
    id: "s",
    workspaceId: "w",
    title: "Review",
    archivedAt: null,
  },
  { serverId: "h", id: "a", workspaceId: "w", title: "Old", archivedAt: "now" },
];
test("real hierarchy retains empty projects/workspaces and does not treat archived sessions as active", () => {
  const tree = buildHierarchy(projects, workspaces, sessions);
  assert.equal(tree.length, 2);
  const p = tree.find((p) => p.projectId === "p");
  assert.equal(p.workspaces.length, 2);
  assert.deepEqual(
    p.workspaces.find((w) => w.id === "w").sessions.map((s) => s.id),
    ["s"],
  );
  assert.deepEqual(
    p.workspaces.find((w) => w.id === "w").archived.map((s) => s.id),
    ["a"],
  );
});
test("scope preserves ancestors and search includes descendants for matching parents", () => {
  const scoped = buildHierarchy(projects, workspaces, sessions, {
    serverId: "h",
    workspaceId: "w",
  });
  assert.equal(scoped.length, 1);
  assert.equal(scoped[0].workspaces.length, 1);
  assert.equal(
    buildHierarchy(projects, workspaces, sessions, undefined, "blank")[0]
      .workspaces[0].id,
    "blank",
  );
  assert.equal(
    buildHierarchy(projects, workspaces, sessions, undefined, "review")[0]
      .workspaces[0].sessions.length,
    1,
  );
  assert.equal(
    buildHierarchy(projects, workspaces, sessions, undefined, "Project")[0]
      .workspaces.length,
    2,
  );
  assert.equal(
    buildHierarchy(projects, workspaces, sessions, undefined, "nomatch").length,
    0,
  );
});
test("same IDs/names on different hosts remain distinct", () => {
  const tree = buildHierarchy(
    [...projects, { ...projects[0], serverId: "remote" }],
    [...workspaces, { ...workspaces[0], serverId: "remote" }],
    [...sessions, { ...sessions[0], serverId: "remote" }],
  );
  assert.equal(tree.filter((p) => p.projectId === "p").length, 2);
  assert.equal(
    tree.find((p) => p.serverId === "remote").workspaces[0].sessions.length,
    1,
  );
});
test("pagination loads beyond first page and refuses repeated cursors", async () => {
  const pages = [];
  assert.deepEqual(
    await listAllPages(async (cursor) => {
      pages.push(cursor);
      return cursor
        ? { entries: [2], pageInfo: { hasMore: false } }
        : { entries: [1], pageInfo: { hasMore: true, nextCursor: "next" } };
    }),
    [1, 2],
  );
  assert.deepEqual(pages, [undefined, "next"]);
  await assert.rejects(
    listAllPages(async () => ({
      entries: [],
      pageInfo: { hasMore: true, nextCursor: "same" },
    })),
    /cursor/i,
  );
});
test("archived worktree sessions resolve project keys without creating duplicate projects", () => {
  const projects = [
    {
      serverId: "h",
      projectId: "p",
      projectKey: "repo:one",
      projectDisplayName: "One",
      projectRootPath: "/repo",
    },
  ];
  const sessions = [
    {
      serverId: "h",
      id: "s",
      workspaceId: "old",
      projectKey: "repo:one",
      cwd: "/worktrees/old",
      title: "Old",
      archivedAt: "now",
    },
  ];
  const tree = buildHierarchy(projects, [], sessions);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].projectId, "p");
  assert.equal(tree[0].workspaces[0].archived.length, 1);
});
test("sessions without workspace IDs retain separate project ancestry", () => {
  const projects = [
    {
      serverId: "h",
      projectId: "p1",
      projectDisplayName: "One",
      projectRootPath: "/one",
    },
    {
      serverId: "h",
      projectId: "p2",
      projectDisplayName: "Two",
      projectRootPath: "/two",
    },
  ];
  const sessions = projects.map((p, i) => ({
    serverId: "h",
    id: `s${i}`,
    workspaceId: null,
    projectKey: p.projectId,
    cwd: p.projectRootPath,
    title: "Old",
    archivedAt: null,
  }));
  const tree = buildHierarchy(projects, [], sessions);
  assert.equal(tree[0].workspaces[0].sessions.length, 1);
  assert.equal(tree[1].workspaces[0].sessions.length, 1);
  assert.notEqual(tree[0].workspaces[0].key, tree[1].workspaces[0].key);
});
test("missing project metadata uses exact cwd instead of matching undefined project keys", () => {
  const projects = [
    {
      serverId: "h",
      projectId: "p1",
      projectDisplayName: "One",
      projectRootPath: "/one",
    },
    {
      serverId: "h",
      projectId: "p2",
      projectDisplayName: "Two",
      projectRootPath: "/two",
    },
  ];
  const tree = buildHierarchy(
    projects,
    [],
    [
      {
        serverId: "h",
        id: "s",
        workspaceId: null,
        cwd: "/two",
        title: "Review",
        archivedAt: null,
      },
    ],
  );
  assert.equal(tree.find((p) => p.projectId === "p1").workspaces.length, 0);
  assert.equal(
    tree.find((p) => p.projectId === "p2").workspaces[0].sessions[0].id,
    "s",
  );
});
test('project scope includes sibling workspaces and their sessions, excluding other projects and hosts', () => {
  const otherProject = { ...projects[0], projectId: 'other', projectDisplayName: 'Other', projectRootPath: '/other' };
  const remoteProject = { ...projects[0], serverId: 'remote' };
  const allProjects = [...projects, otherProject, remoteProject];
  const allWorkspaces = [...workspaces, { ...workspaces[0], id: 'other-w', projectId: 'other' }, { ...workspaces[0], serverId: 'remote' }];
  const allSessions = [...sessions, { ...sessions[0], id: 'sibling', workspaceId: 'blank' }, { ...sessions[0], id: 'outside', workspaceId: 'other-w' }, { ...sessions[0], serverId: 'remote' }];
  const tree = buildHierarchy(allProjects, allWorkspaces, allSessions, { serverId: 'h', projectId: 'p' });
  assert.equal(tree.length, 1);
  assert.equal(tree[0].serverId, 'h');
  assert.equal(tree[0].projectId, 'p');
  assert.deepEqual(tree[0].workspaces.map(w => w.id), ['w', 'blank']);
  assert.deepEqual(tree[0].workspaces.flatMap(w => w.sessions.map(s => s.id)), ['s', 'sibling']);
  assert.equal(tree[0].workspaces[0].archived.length, 1);
  assert.equal(buildHierarchy(allProjects, allWorkspaces, allSessions, { serverId: 'h', projectId: '' }).length, 0);
});
test('project scope retains empty projects and searches across sibling workspaces', () => {
  assert.equal(buildHierarchy(projects, workspaces, sessions, { serverId: 'h', projectId: 'empty' })[0].projectId, 'empty');
  const tree = buildHierarchy(projects, workspaces, sessions, { serverId: 'h', projectId: 'p' }, 'blank');
  assert.equal(tree.length, 1);
  assert.deepEqual(tree[0].workspaces.map(w => w.id), ['blank']);
});
