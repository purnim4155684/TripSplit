import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const TRIP_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const MAX_SSE_CLIENTS_PER_TRIP = 40;
const MAX_TOTAL_SSE_CLIENTS = 500;
const FIREBASE_CONFIG_PATH = path.resolve(__dirname, 'firebase-applet-config.json');

type TripSyncScope = 'expenses' | 'stops' | 'settlements' | 'members' | 'trip' | 'all';

interface SseClient {
  id: string;
  res: Response;
}

const tripSseRooms = new Map<string, Set<SseClient>>();
let totalSseClients = 0;
let cachedFirebaseApiKey: string | null = null;

function getFirebaseWebApiKey(): string | null {
  if (cachedFirebaseApiKey) return cachedFirebaseApiKey;
  try {
    const raw = fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw) as { apiKey?: unknown };
    if (typeof parsed.apiKey === 'string' && parsed.apiKey.length > 10) {
      cachedFirebaseApiKey = parsed.apiKey;
      return cachedFirebaseApiKey;
    }
  } catch {
    // ignore missing config
  }
  return null;
}

async function verifyFirebaseBearerToken(req: Request): Promise<{ uid: string } | null> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const idToken = header.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 4096) return null;

  const apiKey = getFirebaseWebApiKey();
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
}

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

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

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
    max: 120,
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
      totalSseClients >= MAX_TOTAL_SSE_CLIENTS ||
      (existingRoom && existingRoom.size >= MAX_SSE_CLIENTS_PER_TRIP)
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
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      room.delete(client);
      totalSseClients = Math.max(0, totalSseClients - 1);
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

    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const schema = z.object({
      scope: z.enum(['expenses', 'stops', 'settlements', 'members', 'trip', 'all']),
      clientId: z.string().min(1).max(64),
    });
    const parsed = schema.safeParse(req.body);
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

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: hmrDisabled
        ? { middlewareMode: true, hmr: false, ws: false, allowedHosts: true }
        : { middlewareMode: true, ws: { server: httpServer }, allowedHosts: true },
      appType: 'spa',
    });

    if (hmrDisabled) {
      app.get('/@vite/client', async (_req: Request, res: Response, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) {
            return next();
          }
          const patched = transformed.code.replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR disabled */',
          );
          res.type('application/javascript').send(patched);
        } catch (err) {
          next(err);
        }
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`TripSplit server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
