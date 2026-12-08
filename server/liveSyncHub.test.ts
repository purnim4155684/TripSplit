import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApiApp, type CreateApiAppOptions } from './liveSyncHub';

async function startTestServer(options: CreateApiAppOptions) {
  const { app, stats, closeAllStreams } = createApiApp(options);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  async function stop() {
    closeAllStreams();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  return { baseUrl, stats, stop };
}

function openSseStream(
  url: string,
): Promise<{
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  chunks: string[];
  waitForText: (needle: string, timeoutMs?: number) => Promise<void>;
  close: () => void;
}> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      const chunks: string[] = [];
      const waiters: Array<{ needle: string; done: () => void }> = [];

      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        chunks.push(chunk);
        const joined = chunks.join('');
        for (let i = waiters.length - 1; i >= 0; i -= 1) {
          if (joined.includes(waiters[i].needle)) {
            const w = waiters.splice(i, 1)[0];
            w.done();
          }
        }
      });

      resolve({
        statusCode: res.statusCode ?? 0,
        headers: res.headers,
        chunks,
        waitForText(needle: string, timeoutMs = 1500) {
          if (chunks.join('').includes(needle)) return Promise.resolve();
          return new Promise<void>((resWait, rejWait) => {
            const timer = setTimeout(() => {
              rejWait(new Error(`Timed out waiting for "${needle}" in SSE stream`));
            }, timeoutMs);
            waiters.push({
              needle,
              done: () => {
                clearTimeout(timer);
                resWait();
              },
            });
          });
        },
        close() {
          req.destroy();
        },
      });
    });
    req.on('error', reject);
  });
}

test('GET /api/health responds ok and omits x-powered-by', async () => {
  const ctx = await startTestServer({
    verifyBearerToken: async () => null,
  });
  try {
    const resp = await fetch(`${ctx.baseUrl}/api/health`);
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get('x-powered-by'), null);
    assert.deepEqual(await resp.json(), { ok: true });
  } finally {
    await ctx.stop();
  }
});

test('POST /api/trips/:tripId/notify enforces tripId validation, auth, and payload schema', async () => {
  const ctx = await startTestServer({
    verifyBearerToken: async (req) =>
      req.headers.authorization === 'Bearer valid-token' ? { uid: 'u1' } : null,
  });
  try {
    // Invalid tripId rejected with 400
    const badTrip = await fetch(`${ctx.baseUrl}/api/trips/bad$trip/notify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token',
      },
      body: JSON.stringify({ scope: 'expenses', clientId: 'c1' }),
    });
    assert.equal(badTrip.status, 400);

    // Missing auth rejected with 401
    const unauth = await fetch(`${ctx.baseUrl}/api/trips/trip_1/notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'expenses', clientId: 'c1' }),
    });
    assert.equal(unauth.status, 401);

    // Invalid scope rejected with 400
    const badBody = await fetch(`${ctx.baseUrl}/api/trips/trip_1/notify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token',
      },
      body: JSON.stringify({ scope: 'unknown_scope', clientId: 'c1' }),
    });
    assert.equal(badBody.status, 400);

    // Valid authenticated payload succeeds
    const ok = await fetch(`${ctx.baseUrl}/api/trips/trip_1/notify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token',
      },
      body: JSON.stringify({ scope: 'expenses', clientId: 'c1' }),
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true });
  } finally {
    await ctx.stop();
  }
});

test('SSE live sync broadcasts to peers in same room, skips sender, isolates other rooms, and cleans up on close', async () => {
  const ctx = await startTestServer({
    verifyBearerToken: async (req) =>
      req.headers.authorization === 'Bearer valid-token' ? { uid: 'u1' } : null,
    keepAliveIntervalMs: 60000,
  });

  const sender = await openSseStream(`${ctx.baseUrl}/api/trips/trip_A/events?clientId=cli_sender`);
  const peer = await openSseStream(`${ctx.baseUrl}/api/trips/trip_A/events?clientId=cli_peer`);
  const otherTrip = await openSseStream(`${ctx.baseUrl}/api/trips/trip_B/events?clientId=cli_other`);

  try {
    assert.equal(peer.statusCode, 200);
    assert.match(String(peer.headers['content-type']), /text\/event-stream/);
    await Promise.all([
      sender.waitForText('event: connected'),
      peer.waitForText('event: connected'),
      otherTrip.waitForText('event: connected'),
    ]);
    assert.equal(ctx.stats.totalClients, 3);
    assert.equal(ctx.stats.getRoomSize('trip_A'), 2);
    assert.equal(ctx.stats.getRoomSize('trip_B'), 1);

    const notifyResp = await fetch(`${ctx.baseUrl}/api/trips/trip_A/notify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token',
      },
      body: JSON.stringify({ scope: 'stops', clientId: 'cli_sender' }),
    });
    assert.equal(notifyResp.status, 200);

    await peer.waitForText('event: trip_update');
    const peerData = peer.chunks.join('');
    assert.match(peerData, /"scope":"stops"/);

    // Give sockets a brief tick to verify sender and otherTrip did NOT receive trip_update
    await new Promise((r) => setTimeout(r, 80));
    assert.doesNotMatch(sender.chunks.join(''), /event: trip_update/);
    assert.doesNotMatch(otherTrip.chunks.join(''), /event: trip_update/);

    // Close peer and verify room count drops
    peer.close();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(ctx.stats.getRoomSize('trip_A'), 1);
  } finally {
    sender.close();
    peer.close();
    otherTrip.close();
    await ctx.stop();
  }
});

test('SSE endpoint rejects invalid tripId and enforces room capacity limit', async () => {
  const ctx = await startTestServer({
    verifyBearerToken: async () => null,
    maxClientsPerTrip: 1,
    keepAliveIntervalMs: 60000,
  });

  let first: Awaited<ReturnType<typeof openSseStream>> | null = null;
  try {
    const badResp = await fetch(`${ctx.baseUrl}/api/trips/invalid!id/events`);
    assert.equal(badResp.status, 400);

    first = await openSseStream(`${ctx.baseUrl}/api/trips/trip_cap/events?clientId=c1`);
    await first.waitForText('event: connected');

    const overflowResp = await fetch(`${ctx.baseUrl}/api/trips/trip_cap/events?clientId=c2`);
    assert.equal(overflowResp.status, 503);
  } finally {
    first?.close();
    await ctx.stop();
  }
});
