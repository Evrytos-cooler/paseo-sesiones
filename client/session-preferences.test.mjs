import assert from "node:assert/strict";
import test from "node:test";
import { sessionPreferences, setPinned, setCollapsed } from "../shared/session-preferences.ts";

test("defaults keep directories open and archives closed", () => {
  assert.deepEqual(sessionPreferences.schema.parse({}), { pinned: [], collapsed: { archivadas: true } });
});

test("pin and collapse changes round trip through persisted JSON without overwriting other preferences", () => {
  const initial = sessionPreferences.schema.parse({});
  const pinned = setPinned(initial, "host:agent", true);
  assert.deepEqual(setPinned(pinned, "host:agent", true), pinned);
  const collapsed = setCollapsed(pinned, "workspace:host:project", true);
  const restored = sessionPreferences.schema.parse(JSON.parse(JSON.stringify(collapsed)));
  assert.deepEqual(restored.pinned, ["host:agent"]);
  assert.equal(restored.collapsed["workspace:host:project"], true);
  assert.equal(restored.collapsed.archivadas, true);
  assert.deepEqual(initial, { pinned: [], collapsed: { archivadas: true } });
  assert.deepEqual(setPinned(restored, "host:agent", false).pinned, []);
  assert.equal(setCollapsed(restored, "workspace:host:project", false).collapsed["workspace:host:project"], false);
});

test("pinned IDs from different hosts remain independent and invalid documents are rejected", () => {
  const state = setPinned(setPinned(sessionPreferences.schema.parse({}), "host:a", true), "other:a", true);
  assert.deepEqual(setPinned(state, "host:a", false).pinned, ["other:a"]);
  assert.equal(sessionPreferences.schema.safeParse({ pinned: [123] }).success, false);
  assert.equal(sessionPreferences.schema.safeParse({ collapsed: { x: "yes" } }).success, false);
});
