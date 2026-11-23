import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArchiveJobQueue } from './archive-jobs.ts';

const UUID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OWNER = 'srv_owner_test';
const REMOTE = 'srv_remote_test';

function row(id, parent = null, archivedAt = null) {
  return { id, archivedAt, labels: parent ? { 'paseo.parent-agent-id': parent } : {} };
}

// Deterministic backoff: resolve retries immediately but keep a loop guard so a
// permanently broken fixture cannot spin forever.
function immediateSleep() {
  let waits = 0;
  return async () => {
    if (++waits > 50) throw new Error('backoff loop guard');
    await new Promise((resolve) => setImmediate(resolve));
  };
}

function makeHome() {
  const home = mkdtempSync(join(tmpdir(), 'sesiones-archive-'));
  writeFileSync(join(home, 'server-id'), OWNER);
  return home;
}

function fakeApi(rows, { fail = new Set(), gate } = {}) {
  const calls = [];
  let active = 0;
  let maxActive = 0;
  const api = {
    agents: {
      list: async () => ({
        entries: rows.map((agent) => ({ agent })),
        pageInfo: { hasMore: false, nextCursor: null },
      }),
      ref: (id) => ({
        archive: async () => {
          calls.push(id);
          active += 1;
          maxActive = Math.max(maxActive, active);
          try {
            if (gate) await gate(id);
            if (fail.has(id)) throw new Error('simulated failure');
            const target = rows.find((r) => r.id === id);
            target.archivedAt = 'done';
            return { archivedAt: 'done' };
          } finally {
            active -= 1;
          }
        },
      }),
    },
  };
  return { api, calls, get maxActive() { return maxActive; } };
}

const waitFor = async (predicate, timeoutMs = 2000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error('condition not reached before timeout');
};

test('enqueue persists the queue durably before the job starts and reaches completed', async () => {
  const home = makeHome();
  const f = fakeApi([row(UUID(1)), row(UUID(2), UUID(1))]);
  const queue = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  queue.start(f.api);

  const result = await queue.enqueue({ serverId: OWNER, agentId: UUID(1) });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const queueFile = join(home, 'sesiones', 'archive-jobs.json');
  assert.ok(existsSync(queueFile), 'queue file exists before work finishes');
  const onDisk = JSON.parse(readFileSync(queueFile, 'utf8'));
  assert.equal(onDisk.version, 1);
  assert.ok(onDisk.jobs.some((j) => j.id === result.job.id));

  await waitFor(() => queue.status({}).jobs[0]?.status === 'completed');
  const persisted = JSON.parse(readFileSync(queueFile, 'utf8'));
  assert.equal(persisted.jobs[0].status, 'completed');
  assert.deepEqual(f.calls, [UUID(2), UUID(1)]);
  rmSync(home, { recursive: true, force: true });
});

test('a persistence failure rejects enqueue and no archive request is sent', async () => {
  // Valid home (so owner checks pass), but the queue path is a directory: the
  // atomic rename onto it fails with EISDIR on every write.
  const home = makeHome();
  mkdirSync(join(home, 'sesiones', 'archive-jobs.json'), { recursive: true });
  const f = fakeApi([row(UUID(1))]);
  const queue = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  queue.start(f.api);
  await assert.rejects(queue.enqueue({ serverId: OWNER, agentId: UUID(1) }));
  assert.deepEqual(f.calls, []);
  assert.deepEqual(queue.status({}).jobs, []);
  rmSync(home, { recursive: true, force: true });
});

test('jobs survive a process restart and resume automatically on start', async () => {
  const home = makeHome();
  const rows = [row(UUID(1)), row(UUID(2), UUID(1))];

  // First process: job fails permanently so it stays in the queue file.
  const failSet = new Set([UUID(2)]);
  const first = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  first.start(fakeApi(rows, { fail: failSet }).api);
  const enqueued = await first.enqueue({ serverId: OWNER, agentId: UUID(1) });
  assert.equal(enqueued.ok, true);
  await first.stop();

  // Second process with the same PASEO_HOME recovers and finishes.
  failSet.clear();
  const f2 = fakeApi(rows);
  const second = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  second.start(f2.api);
  await waitFor(() => {
    const jobs = second.status({}).jobs;
    return jobs.length === 1 && jobs[0].status === 'completed';
  });
  assert.deepEqual(f2.calls, [UUID(2), UUID(1)]);
  rmSync(home, { recursive: true, force: true });
});

test('remote hosts are refused by the server queue and foreign persisted jobs are dropped', async () => {
  const home = makeHome();
  const f = fakeApi([row(UUID(1))]);
  const queue = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  queue.start(f.api);
  const refused = await queue.enqueue({ serverId: REMOTE, agentId: UUID(1) });
  assert.deepEqual(refused, { ok: false, error: 'REMOTE_HOST_UNSUPPORTED' });
  assert.deepEqual(f.calls, []);

  // Simulate a queue file copied from another installation.
  mkdirSync(join(home, 'sesiones'), { recursive: true });
  writeFileSync(join(home, 'sesiones', 'archive-jobs.json'), JSON.stringify({
    version: 1,
    jobs: [{
      id: 'job_foreign', serverId: REMOTE, rootId: UUID(1), memberIds: [UUID(1)],
      status: 'running', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    }],
  }));
  const recovered = new ArchiveJobQueue({ homeDir: home });
  recovered.start(f.api);
  assert.deepEqual(recovered.status({}).jobs, []);
  rmSync(home, { recursive: true, force: true });
});

test('malformed queue files and bad job rows never start work', async () => {
  const home = makeHome();
  mkdirSync(join(home, 'sesiones'), { recursive: true });
  writeFileSync(join(home, 'sesiones', 'archive-jobs.json'), JSON.stringify({
    version: 1,
    jobs: [{ id: 'bad', serverId: OWNER, rootId: 'not-a-uuid' }],
  }));
  const f = fakeApi([row(UUID(1))]);
  const queue = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  queue.start(f.api);
  assert.deepEqual(queue.status({}).jobs, []);
  assert.deepEqual(f.calls, []);
  rmSync(home, { recursive: true, force: true });
});

test('at most four concurrent archives per host across many siblings and multiple roots', async () => {
  const home = makeHome();
  const childrenA = Array.from({ length: 12 }, (_, i) => row(UUID(100 + i), UUID(1)));
  const childrenB = Array.from({ length: 8 }, (_, i) => row(UUID(200 + i), UUID(2)));
  const rows = [row(UUID(1)), row(UUID(2)), ...childrenA, ...childrenB];
  const f = fakeApi(rows);
  const queue = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  queue.start(f.api);

  // Park every child on externally-released gates so the slot pool fills;
  // track concurrency in the wrapper (the inner fake only counts after release).
  const gates = [];
  let parked = 0;
  let maxParked = 0;
  const original = f.api.agents.ref;
  f.api.agents.ref = (id) => ({
    archive: async () => {
      if (id !== UUID(1) && id !== UUID(2)) {
        parked += 1;
        maxParked = Math.max(maxParked, parked);
        await new Promise((resolve) => gates.push(resolve));
        parked -= 1;
      }
      return original(id).archive();
    },
  });

  await queue.enqueue({ serverId: OWNER, agentId: UUID(1) });
  await queue.enqueue({ serverId: OWNER, agentId: UUID(2) });
  await waitFor(() => maxParked === 4);
  assert.equal(maxParked, 4);
  let draining = false;
  const drainer = (async () => {
    draining = true;
    while (draining) {
      while (gates.length) gates.shift()();
      await new Promise((resolve) => setImmediate(resolve));
    }
  })();
  await waitFor(() => queue.status({}).jobs.every((j) => j.status === 'completed'));
  draining = false;
  await drainer;
  const jobs = queue.status({}).jobs;
  assert.equal(jobs.length, 2);
  assert.ok(jobs.every((j) => j.status === 'completed'));
  rmSync(home, { recursive: true, force: true });
});

test('one failing sibling does not abandon the rest; the layer retries and completes', async () => {
  const home = makeHome();
  const rows = [row(UUID(1)), row(UUID(2), UUID(1)), row(UUID(3), UUID(1)), row(UUID(4), UUID(1))];
  const fail = new Set([UUID(2)]);
  const f = fakeApi(rows, { fail });
  const queue = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  queue.start(f.api);
  const result = await queue.enqueue({ serverId: OWNER, agentId: UUID(1) });
  assert.equal(result.ok, true);

  // While the bad child retries, its siblings must still finish in the same pass.
  await waitFor(() => rows.find((r) => r.id === UUID(3)).archivedAt !== null);
  await waitFor(() => rows.find((r) => r.id === UUID(4)).archivedAt !== null);
  assert.equal(rows.find((r) => r.id === UUID(1)).archivedAt, null);
  fail.delete(UUID(2));
  await waitFor(() => queue.status({}).jobs[0]?.status === 'completed');
  assert.equal(f.calls.at(-1), UUID(1));
  rmSync(home, { recursive: true, force: true });
});

test('status filters by job id and re-enqueueing an active root coalesces', async () => {
  const home = makeHome();
  const f = fakeApi([row(UUID(1)), row(UUID(2), UUID(1))]);
  const queue = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  queue.start(f.api);
  const first = await queue.enqueue({ serverId: OWNER, agentId: UUID(1) });
  const again = await queue.enqueue({ serverId: OWNER, agentId: UUID(1) });
  assert.equal(first.ok, true);
  assert.equal(again.ok, true);
  if (first.ok && again.ok) assert.equal(first.job.id, again.job.id);
  await waitFor(() => queue.status({}).jobs[0]?.status === 'completed');
  assert.deepEqual(queue.status({ ids: ['does-not-exist'] }).jobs, []);
  assert.equal(queue.status({ ids: [first.job.id] }).jobs.length, 1);
  rmSync(home, { recursive: true, force: true });
});

test('a failed write does not poison later persistence attempts', async () => {
  const home = makeHome();
  mkdirSync(join(home, 'sesiones', 'archive-jobs.json'), { recursive: true });
  const f = fakeApi([row(UUID(1))]);
  const queue = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  queue.start(f.api);
  await assert.rejects(queue.enqueue({ serverId: OWNER, agentId: UUID(1) }));

  // Remove the obstruction: the next enqueue must persist successfully even
  // though the previous write rejected the shared chain.
  rmSync(join(home, 'sesiones', 'archive-jobs.json'), { recursive: true, force: true });
  const retry = await queue.enqueue({ serverId: OWNER, agentId: UUID(1) });
  assert.equal(retry.ok, true);
  assert.ok(existsSync(join(home, 'sesiones', 'archive-jobs.json')));
  await waitFor(() => queue.status({}).jobs.some((j) => j.status === 'completed'));
  rmSync(home, { recursive: true, force: true });
});

test('concurrent enqueues for one root share a single durable ACK and job', async () => {
  const home = makeHome();
  const f = fakeApi([row(UUID(1)), row(UUID(2), UUID(1))]);
  const queue = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  queue.start(f.api);
  const [a, b] = await Promise.all([
    queue.enqueue({ serverId: OWNER, agentId: UUID(1) }),
    queue.enqueue({ serverId: OWNER, agentId: UUID(1) }),
  ]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  if (a.ok && b.ok) assert.equal(a.job.id, b.job.id);
  assert.equal(queue.status({}).jobs.length, 1);
  await waitFor(() => queue.status({}).jobs[0]?.status === 'completed');
  rmSync(home, { recursive: true, force: true });
});

test('stop parks active jobs as queued without marking them failed', async () => {
  const home = makeHome();
  const rows = [row(UUID(1)), row(UUID(2), UUID(1))];
  const fail = new Set([UUID(2)]);
  const queue = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  queue.start(fakeApi(rows, { fail }).api);
  await queue.enqueue({ serverId: OWNER, agentId: UUID(1) });
  await queue.stop();
  const [job] = queue.status({}).jobs;
  assert.equal(job.status, 'queued');
  assert.equal(job.error, undefined);
  rmSync(home, { recursive: true, force: true });
});
test('cancel aborts a running job and does not resume it on reload', async () => {
  const home = makeHome();
  const rows = [row(UUID(1)), row(UUID(2), UUID(1))];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const queue = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  queue.start(fakeApi(rows, { gate: () => gate }).api);
  const enqueued = await queue.enqueue({ serverId: OWNER, agentId: UUID(1) });
  assert.equal(enqueued.ok, true);
  const result = await queue.cancel({ serverId: OWNER, agentId: UUID(1) });
  assert.equal(result.ok, true);
  assert.equal(result.job.status, 'cancelled');
  release();
  await waitFor(() => queue.status({}).jobs[0].status === 'cancelled');
  // A fresh queue reading the same persisted file must not resume a cancelled job.
  const queue2 = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  queue2.start(fakeApi(rows).api);
  assert.equal(queue2.status({}).jobs[0].status, 'cancelled');
  rmSync(home, { recursive: true, force: true });
});
test('cancel refuses remote hosts and unknown jobs without touching the queue', async () => {
  const home = makeHome();
  const rows = [row(UUID(1))];
  const queue = new ArchiveJobQueue({ homeDir: home, sleep: immediateSleep() });
  queue.start(fakeApi(rows).api);
  assert.equal((await queue.cancel({ serverId: REMOTE, agentId: UUID(1) })).ok, false);
  assert.equal((await queue.cancel({ serverId: OWNER, agentId: UUID(2) })).ok, false);
  rmSync(home, { recursive: true, force: true });
});
