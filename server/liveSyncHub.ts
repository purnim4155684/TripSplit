import express, { type Express, type Request, type Response } from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';

export const TRIP_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
export const DEFAULT_MAX_SSE_CLIENTS_PER_TRIP = 40;
export const DEFAULT_MAX_TOTAL_SSE_CLIENTS = 500;
export const DEFAULT_KEEPALIVE_INTERVAL_MS = 25000;

export const TRIP_SYNC_SCOPES = [
  'expenses',
  'stops',
  'settlements',
  'members',
  'trip',
  'all',
] as const;

export type TripSyncScope = (typeof TRIP_SYNC_SCOPES)[number];

export const notifyPayloadSchema = z.object({
  scope: z.enum(TRIP_SYNC_SCOPES),
  clientId: z.string().min(1).max(64),
});

export type TokenVerifier = (req: Request) => Promise<{ uid: string } | null>;

interface SseClient {
  id: string;
  res: Response;
}

export interface LiveSyncHubStats {
  totalClients: number;
  roomCount: number;
  getRoomSize: (tripId: string) => number;
}

export interface CreateApiAppOptions {
  verifyBearerToken: TokenVerifier;
  maxClientsPerTrip?: number;
  maxTotalClients?: number;
  keepAliveIntervalMs?: number;
  notifyRateLimitMax?: number;
}

/**
 * Loads the public Firebase Web API key from firebase-applet-config.json so the
 * server can verify Firebase ID tokens via Identity Toolkit accounts:lookup.
 */
export function createFirebaseTokenVerifier(configPath: string): TokenVerifier {
  let cachedApiKey: string | null = null;

  function getApiKey(): string | null {
    if (cachedApiKey) return cachedApiKey;
    try {
      const raw = fs.readFileSync(path.resolve(configPath), 'utf8');
      const parsed = JSON.parse(raw) as { apiKey?: unknown };
      if (typeof parsed.apiKey === 'string' && parsed.apiKey.length > 10) {
        cachedApiKey = parsed.apiKey;
        return cachedApiKey;
      }
    } catch {
      // ignore missing config
    }
    return null;
  }

  return async function verifyFirebaseBearerToken(req: Request): Promise<{ uid: string } | null> {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) return null;
    const idToken = header.slice('Bearer '.length).trim();
    if (!idToken || idToken.length > 4096) return null;

    const apiKey = getApiKey();
    if (!apiKey) return null;

    try {
      const resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        },
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as { users?: Array<{ localId?: string }> };
      const uid = data.users?.[0]?.localId;
      return uid ? { uid } : null;
    } catch {
      return null;
    }
  };
}

/**
 * Builds the hardened Express API app with health check and room-scoped SSE
 * invalidation endpoints. Injectable dependencies allow isolated integration tests.
 */
export function createApiApp(options: CreateApiAppOptions): {
  app: Express;
  stats: LiveSyncHubStats;
  closeAllStreams: () => void;
} {
  const maxClientsPerTrip = options.maxClientsPerTrip ?? DEFAULT_MAX_SSE_CLIENTS_PER_TRIP;
  const maxTotalClients = options.maxTotalClients ?? DEFAULT_MAX_TOTAL_SSE_CLIENTS;
  const keepAliveIntervalMs = options.keepAliveIntervalMs ?? DEFAULT_KEEPALIVE_INTERVAL_MS;
  const notifyRateLimitMax = options.notifyRateLimitMax ?? 120;

  const tripSseRooms = new Map<string, Set<SseClient>>();
  const activeTimers = new Set<ReturnType<typeof setInterval>>();
  let totalSseClients = 0;

  function broadcastTripEvent(
    tripId: string,
    payload: { scope: TripSyncScope; clientId: string; ts: number },
  ): void {
    const room = tripSseRooms.get(tripId);
    if (!room || room.size === 0) return;

    const frame = `event: trip_update\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of room) {
      if (client.id === payload.clientId) continue;
      try {
        client.res.write(frame);
      } catch {
        // broken socket cleaned up by close handler
      }
    }
  }

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Iframe-safe security headers for preview and production hosting
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      crossOriginResourcePolicy: false,
      frameguard: false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );

  app.use(express.json({ limit: '50kb' }));

  const notifyLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: notifyRateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many sync notifications.' },
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Real-time Server-Sent Events stream for trip invalidation pings (never sends PII or document payloads)
  app.get('/api/trips/:tripId/events', (req: Request, res: Response) => {
    const tripId = String(req.params.tripId ?? '');
    if (!TRIP_ID_REGEX.test(tripId)) {
      return res.status(400).json({ error: 'Invalid trip identifier.' });
    }

    const clientId = String(req.query.clientId ?? '').slice(0, 64);
    const existingRoom = tripSseRooms.get(tripId);
    if (
      totalSseClients >= maxTotalClients ||
      (existingRoom && existingRoom.size >= maxClientsPerTrip)
    ) {
      return res.status(503).json({ error: 'Live sync channel is temporarily at capacity.' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const client: SseClient = { id: clientId, res };
    const room = existingRoom ?? new Set<SseClient>();
    room.add(client);
    tripSseRooms.set(tripId, room);
    totalSseClients += 1;

    res.write(`event: connected\ndata: ${JSON.stringify({ tripId, ts: Date.now() })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
        activeTimers.delete(keepAlive);
      }
    }, keepAliveIntervalMs);
    activeTimers.add(keepAlive);

    req.on('close', () => {
      clearInterval(keepAlive);
      activeTimers.delete(keepAlive);
      if (room.delete(client)) {
        totalSseClients = Math.max(0, totalSseClients - 1);
      }
      if (room.size === 0) {
        tripSseRooms.delete(tripId);
      }
    });
  });

  // Authenticated trip change broadcaster (prompts other viewers to immediately reconcile from Firestore)
  app.post('/api/trips/:tripId/notify', notifyLimiter, async (req: Request, res: Response) => {
    const tripId = String(req.params.tripId ?? '');
    if (!TRIP_ID_REGEX.test(tripId)) {
      return res.status(400).json({ error: 'Invalid trip identifier.' });
    }

    const verifiedUser = await options.verifyBearerToken(req);
    if (!verifiedUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const parsed = notifyPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid sync notification payload.' });
    }

    broadcastTripEvent(tripId, {
      scope: parsed.data.scope,
      clientId: parsed.data.clientId,
      ts: Date.now(),
    });
    return res.json({ ok: true });
  });

  const stats: LiveSyncHubStats = {
    get totalClients() {
      return totalSseClients;
    },
    get roomCount() {
      return tripSseRooms.size;
    },
    getRoomSize(tripId: string) {
      return tripSseRooms.get(tripId)?.size ?? 0;
    },
  };

  function closeAllStreams(): void {
    for (const timer of activeTimers) {
      clearInterval(timer);
    }
    activeTimers.clear();
    for (const room of tripSseRooms.values()) {
      for (const client of room) {
        try {
          client.res.end();
        } catch {
          // ignore already-closed sockets
        }
      }
    }
    tripSseRooms.clear();
    totalSseClients = 0;
  }

  return { app, stats, closeAllStreams };
}
