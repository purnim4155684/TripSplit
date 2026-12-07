export type TripSyncScope = 'expenses' | 'stops' | 'settlements' | 'members' | 'trip' | 'all';

const CLIENT_ID = `cli_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const BROADCAST_CHANNEL_NAME = 'tripsplit_live_sync_v1';

interface LiveSyncMessage {
  tripId: string;
  scope: TripSyncScope;
  clientId: string;
  ts: number;
}

export function getLiveSyncClientId(): string {
  return CLIENT_ID;
}

/**
 * Broadcasts a lightweight trip change ping to:
 * 1) Same-browser tabs via BroadcastChannel (instant cross-tab updates)
 * 2) Other users/devices viewing the same trip via the authenticated SSE hub
 */
export async function publishTripLiveUpdate(
  tripId: string,
  scope: TripSyncScope,
  firebaseIdToken?: string | null,
): Promise<void> {
  const payload: LiveSyncMessage = {
    tripId,
    scope,
    clientId: CLIENT_ID,
    ts: Date.now(),
  };

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    } catch {
      // ignore unsupported environments
    }
  }

  if (!firebaseIdToken) return;

  try {
    await fetch(`/api/trips/${encodeURIComponent(tripId)}/notify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firebaseIdToken}`,
      },
      body: JSON.stringify({ scope, clientId: CLIENT_ID }),
    });
  } catch {
    // Non-fatal: Firestore onSnapshot still delivers updates independently
  }
}

/**
 * Subscribes to real-time change notifications for a specific trip across both
 * Server-Sent Events (multi-user / multi-device) and BroadcastChannel (multi-tab).
 */
export function subscribeTripLiveEvents(
  tripId: string,
  onRemoteUpdate: (scope: TripSyncScope) => void,
): () => void {
  let closed = false;
  let eventSource: EventSource | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let retryDelayMs = 1500;

  let broadcastChannel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      broadcastChannel.onmessage = (event: MessageEvent<LiveSyncMessage>) => {
        const msg = event.data;
        if (!msg || msg.tripId !== tripId || msg.clientId === CLIENT_ID) return;
        onRemoteUpdate(msg.scope);
      };
    } catch {
      broadcastChannel = null;
    }
  }

  function connectSse() {
    if (closed || typeof EventSource === 'undefined') return;
    try {
      const url = `/api/trips/${encodeURIComponent(tripId)}/events?clientId=${encodeURIComponent(CLIENT_ID)}`;
      const es = new EventSource(url);
      eventSource = es;

      es.addEventListener('connected', () => {
        retryDelayMs = 1500;
      });

      es.addEventListener('trip_update', (evt) => {
        try {
          const parsed = JSON.parse((evt as MessageEvent<string>).data) as LiveSyncMessage;
          if (parsed.clientId === CLIENT_ID) return;
          onRemoteUpdate(parsed.scope);
        } catch {
          onRemoteUpdate('all');
        }
      });

      es.onerror = () => {
        es.close();
        if (closed) return;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => {
          retryDelayMs = Math.min(retryDelayMs * 2, 15000);
          connectSse();
        }, retryDelayMs);
      };
    } catch {
      // ignore if EventSource unavailable
    }
  }

  connectSse();

  return () => {
    closed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    if (broadcastChannel) {
      broadcastChannel.close();
      broadcastChannel = null;
    }
  };
}
