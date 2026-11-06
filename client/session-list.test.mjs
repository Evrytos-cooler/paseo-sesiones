import assert from "node:assert/strict";
import test from "node:test";
import { filterSessions, sortSessions, needsAttention, countAttention, sectionIsCollapsed } from "./session-list.ts";
const row = (overrides = {}) => ({ clave: "host:a", id: "a", title: "Review API", projectName: "evaluation", lugar: "evaluation / task", cwd: "/repo/evaluation", host: "Mac", model: "Codex", updatedAt: "2026-11-06T08:00:00Z", status: "idle", archivedAt: null, requiresAttention: false, attentionReason: null, permisos: 0, ...overrides });

test("searches titles, placement, paths, hosts, models and IDs without case sensitivity", () => {
  const a = row();
  for (const query of [" REVIEW ", "evaluation", "/repo", "mac", "CODEX", "a", "review codex"]) assert.deepEqual(filterSessions([a], query), [a]);
  assert.deepEqual(filterSessions([a], "review missing"), []);
  assert.deepEqual(filterSessions([a], "   "), [a]);
});

test("search handles Chinese and absent optional metadata, without mutating input", () => {
  const rows = [row({ title: "\u8bca\u65ad\u8bc4\u6d4b", model: null, lugar: null, projectName: null }), row({ title: null })];
  assert.deepEqual(filterSessions(rows, "\u8bc4\u6d4b"), [rows[0]]);
  assert.equal(rows.length, 2);
});

test("pins within the provided list, uses composite host keys and preserves activity order", () => {
  const rows = [row({ clave: "other:a", updatedAt: "2026-11-06T10:00:00Z" }), row(), row({ clave: "host:b", updatedAt: "invalid" })];
  assert.deepEqual(sortSessions(rows, ["host:a"]).map(s => s.clave), ["host:a", "other:a", "host:b"]);
  assert.equal(rows[0].clave, "other:a");
  assert.deepEqual(sortSessions(rows, []).map(s => s.clave), ["other:a", "host:a", "host:b"]);
});

test("attention counts sessions once, covers permission, failure and unread completion, excludes archives", () => {
  const rows = [row(), row({ clave: "host:b", permisos: 3, requiresAttention: true, attentionReason: "permission" }), row({ clave: "host:c", status: "error" }), row({ clave: "host:d", requiresAttention: true, attentionReason: "finished" }), row({ clave: "host:e", attentionReason: "error" }), row({ clave: "host:f", status: "running" }), row({ clave: "host:g", archivedAt: "2026-11-06", requiresAttention: true })];
  assert.equal(countAttention(rows), 4);
  assert.equal(needsAttention(rows[6]), false);
  assert.equal(needsAttention(row({ attentionReason: "permission" })), true);
  assert.equal(countAttention([rows[1], rows[1]]), 1);
});

test("search temporarily expands saved collapsed groups and restores them when cleared", () => {
  const collapsed = { archivadas: true, directory: true, expanded: false };
  assert.equal(sectionIsCollapsed(collapsed, "directory", ""), true);
  assert.equal(sectionIsCollapsed(collapsed, "directory", "api"), false);
  assert.equal(sectionIsCollapsed(collapsed, "archivadas", "api"), false);
  assert.equal(sectionIsCollapsed(collapsed, "new", ""), false);
  assert.equal(sectionIsCollapsed(collapsed, "directory", " "), true);
  assert.equal(collapsed.directory, true);
});
