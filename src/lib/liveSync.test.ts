import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getLiveSyncClientId,
  publishTripLiveUpdate,
  subscribeTripLiveEvents,
  type TripSyncScope,
} from './liveSync';

class FakeBroadcastChannel {
  static channels = new Map<string, Set<FakeBroadcastChannel>>();
  readonly name: string;
  onmessage: ((event: MessageEvent) => void) | null = null;
  closed = false;

  constructor(name: string) {
    this.name = name;
    const set = FakeBroadcastChannel.channels.get(name) ?? new Set();
    set.add(this);
    FakeBroadcastChannel.channels.set(name, set);
  }

  postMessage(data: unknown) {
    const set = FakeBroadcastChannel.channels.get(this.name);
    if (!set) return;
    for (const peer of set) {
      if (peer === this || peer.closed) continue;
      peer.onmessage?.({ data } as MessageEvent);
    }
  }

  close() {
    this.closed = true;
    FakeBroadcastChannel.channels.get(this.name)?.delete(this);
  }
}

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  readonly listeners = new Map<string, Array<(evt: Event) => void>>();
  onerror: (() => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, cb: (evt: Event) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(cb);
    this.listeners.set(type, list);
  }

  emit(type: string, data: string) {
    for (const cb of this.listeners.get(type) ?? []) {
      cb({ data } as unknown as Event);
    }
  }

  close() {
    this.closed = true;
  }
}

test('publishTripLiveUpdate broadcasts via BroadcastChannel and POSTs with Bearer token when provided', async () => {
  const origBC = globalThis.BroadcastChannel;
  const origFetch = globalThis.fetch;
  FakeBroadcastChannel.channels.clear();

  const received: unknown[] = [];
  const fetchCalls: Array<{ url: string; init?: RequestInit }> = [];

  (globalThis as unknown as { BroadcastChannel: typeof FakeBroadcastChannel }).BroadcastChannel =
    FakeBroadcastChannel;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    fetchCalls.push({ url: String(input), init });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  const observer = new FakeBroadcastChannel('tripsplit_live_sync_v1');
  observer.onmessage = (evt) => received.push(evt.data);

  try {
    // Without token: BroadcastChannel fires, fetch does not
    await publishTripLiveUpdate('trip_1', 'expenses', null);
    assert.equal(received.length, 1);
    assert.equal(fetchCalls.length, 0);

    // With token: both BroadcastChannel and authenticated fetch fire
    await publishTripLiveUpdate('trip_1', 'stops', 'token-abc');
    assert.equal(received.length, 2);
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, '/api/trips/trip_1/notify');
    assert.equal(fetchCalls[0].init?.method, 'POST');
    assert.deepEqual(fetchCalls[0].init?.headers, {
      'Content-Type': 'application/json',
      Authorization: 'Bearer token-abc',
    });
    assert.deepEqual(JSON.parse(String(fetchCalls[0].init?.body)), {
      scope: 'stops',
      clientId: getLiveSyncClientId(),
    });
  } finally {
    observer.close();
    globalThis.BroadcastChannel = origBC;
    globalThis.fetch = origFetch;
  }
});

test('subscribeTripLiveEvents filters self-echoes and foreign trips, handles SSE + malformed JSON, and cleans up', () => {
  const origBC = globalThis.BroadcastChannel;
  const origES = globalThis.EventSource;
  FakeBroadcastChannel.channels.clear();
  FakeEventSource.instances = [];

  (globalThis as unknown as { BroadcastChannel: typeof FakeBroadcastChannel }).BroadcastChannel =
    FakeBroadcastChannel;
  (globalThis as unknown as { EventSource: typeof FakeEventSource }).EventSource = FakeEventSource;

  const receivedScopes: TripSyncScope[] = [];
  const unsub = subscribeTripLiveEvents('trip_live', (scope) => receivedScopes.push(scope));
  const externalPeer = new FakeBroadcastChannel('tripsplit_live_sync_v1');

  try {
    assert.equal(FakeEventSource.instances.length, 1);
    const es = FakeEventSource.instances[0];
    assert.match(es.url, /\/api\/trips\/trip_live\/events\?clientId=/);

    // Self-echo via BroadcastChannel is ignored
    externalPeer.postMessage({
      tripId: 'trip_live',
      scope: 'expenses',
      clientId: getLiveSyncClientId(),
      ts: Date.now(),
    });
    // Different trip via BroadcastChannel is ignored
    externalPeer.postMessage({
      tripId: 'other_trip',
      scope: 'expenses',
      clientId: 'remote_peer',
      ts: Date.now(),
    });
    // Remote peer for matching trip triggers callback
    externalPeer.postMessage({
      tripId: 'trip_live',
      scope: 'expenses',
      clientId: 'remote_peer',
      ts: Date.now(),
    });
    assert.deepEqual(receivedScopes, ['expenses']);

    // SSE self-echo ignored
    es.emit(
      'trip_update',
      JSON.stringify({ tripId: 'trip_live', scope: 'stops', clientId: getLiveSyncClientId(), ts: 1 }),
    );
    // SSE remote event delivered
    es.emit(
      'trip_update',
      JSON.stringify({ tripId: 'trip_live', scope: 'stops', clientId: 'other_device', ts: 2 }),
    );
    // Malformed SSE payload falls back to 'all'
    es.emit('trip_update', '{not-json');
    assert.deepEqual(receivedScopes, ['expenses', 'stops', 'all']);

    // Unsubscribe closes EventSource and BroadcastChannel
    unsub();
    assert.equal(es.closed, true);
    externalPeer.postMessage({
      tripId: 'trip_live',
      scope: 'settlements',
      clientId: 'remote_peer',
      ts: Date.now(),
    });
    assert.deepEqual(receivedScopes, ['expenses', 'stops', 'all']);
  } finally {
    externalPeer.close();
    unsub();
    globalThis.BroadcastChannel = origBC;
    globalThis.EventSource = origES;
  }
});
