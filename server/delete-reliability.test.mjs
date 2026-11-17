import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteAgentReliably, isUncertainError } from './delete-reliability.ts';

const ID = '11111111-2222-3333-4444-555555555555';
const noSleep = () => Promise.resolve();

function fakeDirectory(initial, { removeError, fetchError, verifyError, cancelError } = {}) {
  const agents = new Map(initial.map((a) => [a.id, a]));
  const calls = { fetch: [], cancel: [], remove: [] };
  let fetchCount = 0;
  return {
    calls,
    directory: {
      async fetch(agentId) {
        calls.fetch.push(agentId);
        fetchCount += 1;
        if (fetchError && fetchCount === 1) throw fetchError;
        if (verifyError && fetchCount >= 2) throw verifyError;
        return agents.get(agentId) ?? null;
      },
      async cancel(agentId) {
        calls.cancel.push(agentId);
        if (cancelError) throw cancelError;
      },
      async remove(agentId) {
        calls.remove.push(agentId);
        if (removeError) throw removeError;
        agents.delete(agentId);
      },
    },
  };
}

test('idle agent: one fetch, one remove, verdict deleted', async () => {
  const { directory, calls } = fakeDirectory([{ id: ID, status: 'idle' }]);
  const verdict = await deleteAgentReliably(directory, ID, { sleep: noSleep });
  assert.deepEqual(verdict, { kind: 'deleted' });
  assert.deepEqual(calls.remove, [ID]);
  assert.deepEqual(calls.cancel, []);
  assert.equal(calls.fetch.length, 1);
});

test('already gone: reports already_gone and never sends a delete', async () => {
  const { directory, calls } = fakeDirectory([]);
  const verdict = await deleteAgentReliably(directory, ID, { sleep: noSleep });
  assert.deepEqual(verdict, { kind: 'already_gone' });
  assert.deepEqual(calls.remove, []);
  assert.deepEqual(calls.cancel, []);
});

test('running agent is cancelled best-effort before the single delete', async () => {
  const { directory, calls } = fakeDirectory([{ id: ID, status: 'running' }]);
  const verdict = await deleteAgentReliably(directory, ID, { sleep: noSleep });
  assert.deepEqual(verdict, { kind: 'deleted' });
  assert.deepEqual(calls.cancel, [ID]);
  assert.deepEqual(calls.remove, [ID]);
});

test('initializing agent is also cancelled best-effort (daemon answers not_running)', async () => {
  const { directory, calls } = fakeDirectory([{ id: ID, status: 'initializing' }]);
  const verdict = await deleteAgentReliably(directory, ID, { sleep: noSleep });
  assert.deepEqual(verdict, { kind: 'deleted' });
  assert.deepEqual(calls.cancel, [ID]);
  assert.deepEqual(calls.remove, [ID]);
});

test('idle and error agents are not cancelled', async () => {
  for (const status of ['idle', 'error', 'closed']) {
    const { directory, calls } = fakeDirectory([{ id: ID, status }]);
    const verdict = await deleteAgentReliably(directory, ID, { sleep: noSleep });
    assert.equal(verdict.kind, 'deleted', status);
    assert.deepEqual(calls.cancel, [], status);
  }
});

test('a failing cancel does not block deletion and still removes once', async () => {
  const { directory, calls } = fakeDirectory(
    [{ id: ID, status: 'running' }],
    { cancelError: new Error('cancel refused') },
  );
  const verdict = await deleteAgentReliably(directory, ID, { sleep: noSleep });
  assert.deepEqual(verdict, { kind: 'deleted' });
  assert.deepEqual(calls.remove, [ID]);
});

test('preflight failure is preflight_failed: safe to retry, presence never confirmed, no remove', async () => {
  const { directory, calls } = fakeDirectory(
    [{ id: ID, status: 'idle' }],
    { fetchError: new DaemonConnectionErrorShim('Transport not connected', 'DAEMON_CONNECTION_LOST') },
  );
  const verdict = await deleteAgentReliably(directory, ID, { sleep: noSleep });
  assert.deepEqual(verdict, {
    kind: 'preflight_failed',
    reason: 'Cannot confirm session before deletion: Transport not connected',
    safeToRetry: true,
    verifiedPresent: false,
  });
  assert.deepEqual(calls.remove, []);
  assert.deepEqual(calls.cancel, []);
});

test('uncertain delete error followed by verified absence is treated as deleted, no resend', async () => {
  // El daemon borra pero la respuesta se pierde: el remove lanza error y el fetch
  // posterior confirma que el agente ya no existe.
  const agents = new Map([[ID, { id: ID, status: 'idle' }]]);
  const calls = { fetch: [], cancel: [], remove: [] };
  const directory = {
    async fetch(agentId) {
      calls.fetch.push(agentId);
      return agents.get(agentId) ?? null;
    },
    async cancel(agentId) {
      calls.cancel.push(agentId);
    },
    async remove(agentId) {
      calls.remove.push(agentId);
      agents.delete(agentId); // el daemon sí completó el borrado
      throw new DaemonConnectionErrorShim('Timeout waiting for message (60000ms)', 'DAEMON_REQUEST_TIMEOUT');
    },
  };
  const verdict = await deleteAgentReliably(directory, ID, { sleep: noSleep });
  assert.deepEqual(verdict, { kind: 'deleted' });
  assert.deepEqual(calls.remove, [ID]); // exactamente uno, sin reenvío
  assert.equal(calls.fetch.length, 2); // preflight + verificación
});

test('uncertain delete error with the agent still present is uncertain, never resent', async () => {
  const { directory, calls } = fakeDirectory(
    [{ id: ID, status: 'idle' }],
    { removeError: new DaemonConnectionErrorShim('Transport not connected', 'DAEMON_CONNECTION_LOST') },
  );
  const verdict = await deleteAgentReliably(directory, ID, { sleep: noSleep });
  assert.equal(verdict.kind, 'uncertain');
  assert.match(verdict.reason, /still exists/);
  assert.deepEqual(calls.remove, [ID]); // no se reenvía
});

test('definite RPC error with agent still present is failed and verifiedPresent', async () => {
  const { directory, calls } = fakeDirectory(
    [{ id: ID, status: 'idle' }],
    { removeError: Object.assign(new Error('permission denied requestType=delete_agent_request code=forbidden'), { code: 'forbidden', name: 'DaemonRpcError' }) },
  );
  const verdict = await deleteAgentReliably(directory, ID, { sleep: noSleep });
  assert.equal(verdict.kind, 'failed');
  assert.equal(verdict.verifiedPresent, true);
  assert.match(verdict.reason, /permission denied/);
  assert.deepEqual(calls.remove, [ID]);
});

test('error during verification yields uncertain and never resends', async () => {
  const { directory, calls } = fakeDirectory(
    [{ id: ID, status: 'idle' }],
    {
      removeError: new DaemonConnectionErrorShim('Timeout waiting for message (60000ms)', 'DAEMON_REQUEST_TIMEOUT'),
      verifyError: new Error('socket closed'),
    },
  );
  const verdict = await deleteAgentReliably(directory, ID, { sleep: noSleep });
  assert.equal(verdict.kind, 'uncertain');
  assert.match(verdict.reason, /could not be checked/);
  assert.deepEqual(calls.remove, [ID]);
});

test('only the requested agent id is ever passed to the daemon', async () => {
  const other = '99999999-8888-7777-6666-555555555555';
  const { directory, calls } = fakeDirectory([
    { id: ID, status: 'idle' },
    { id: other, status: 'idle' },
  ]);
  await deleteAgentReliably(directory, ID, { sleep: noSleep });
  for (const list of [calls.fetch, calls.cancel, calls.remove]) {
    assert(list.every((id) => id === ID), `unexpected id in ${JSON.stringify(list)}`);
  }
});

test('isUncertainError classifies transport and timeout failures only', () => {
  assert.equal(isUncertainError({ code: 'DAEMON_REQUEST_TIMEOUT' }), true);
  assert.equal(isUncertainError({ name: 'DaemonConnectionError', message: 'Transport not connected' }), true);
  assert.equal(isUncertainError(new Error('Timed out waiting for response')), true);
  assert.equal(isUncertainError(Object.assign(new Error('nope'), { code: 'forbidden' })), false);
  assert.equal(isUncertainError(new Error('some deterministic failure')), false);
  assert.equal(isUncertainError(null), false);
});

// Mismo shape que DaemonConnectionError del SDK, sin importar el paquete real.
class DaemonConnectionErrorShim extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'DaemonConnectionError';
    this.code = code;
  }
}
