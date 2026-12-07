import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  findAccountByUid,
  upsertAuthAccount,
  verifyFirebaseIdToken,
  verifyPhonePasswordLogin,
} from './src/server/authService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

const phone10Schema = z.string().regex(/^\d{10}$/, 'Phone number must be exactly 10 digits.');
const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128, 'Password must be 128 characters or fewer.')
  .regex(/[A-Z]/, 'Password must include an uppercase letter.')
  .regex(/[a-z]/, 'Password must include a lowercase letter.')
  .regex(/\d/, 'Password must include a number.')
  .regex(/[^A-Za-z0-9]/, 'Password must include a special character.');

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

function getStatusCode(err: unknown, fallback = 500): number {
  if (typeof err === 'object' && err !== null && 'statusCode' in err) {
    const code = Number((err as { statusCode?: unknown }).statusCode);
    if (code >= 400 && code < 600) return code;
  }
  return fallback;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Iframe- and popup-safe security headers (preview runs inside AI Studio iframe and uses Google Sign-In popups)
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

  app.use(express.json({ limit: '100kb' }));

  const normalizeHost = (value: string | undefined): string => {
    if (!value) return '';
    return value
      .split(',')[0]
      .trim()
      .toLowerCase()
      .replace(/:(80|443)$/, '');
  };

  let configuredAppHost = '';
  if (process.env.APP_URL) {
    try {
      configuredAppHost = normalizeHost(new URL(process.env.APP_URL).host);
    } catch {
      configuredAppHost = '';
    }
  }

  // Reject cross-site POST requests to auth endpoints to prevent CSRF abuse
  app.use('/api/auth', (req: Request, res: Response, next) => {
    if (req.method === 'POST') {
      const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
      if (secFetchSite === 'cross-site') {
        return res.status(403).json({ error: 'Cross-site authentication requests are blocked.' });
      }

      const origin = req.headers.origin;
      if (origin) {
        try {
          const originHost = normalizeHost(new URL(origin).host);
          const trustedHosts = new Set(
            [
              normalizeHost(req.headers['x-forwarded-host'] as string | undefined),
              normalizeHost(req.headers.host),
              configuredAppHost,
            ].filter(Boolean),
          );
          const hasCustomHeader = req.headers['x-requested-with'] === 'TripSplit';
          if (!trustedHosts.has(originHost) && !hasCustomHeader) {
            return res.status(403).json({ error: 'Cross-origin authentication requests are blocked.' });
          }
        } catch {
          return res.status(403).json({ error: 'Invalid request origin.' });
        }
      }
    }
    return next();
  });

  const authAttemptLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again later.' },
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // 1. Register / bind 10-digit mobile number + scrypt password hash to an authenticated Firebase user
  app.post('/api/auth/register-credentials', authAttemptLimiter, async (req: Request, res: Response) => {
    const idToken = getBearerToken(req);
    if (!idToken) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const schema = z.object({
      displayName: z.string().trim().min(1).max(80),
      phone: phone10Schema,
      password: strongPasswordSchema,
      authProviders: z.array(z.enum(['google.com', 'password'])).min(1).max(5),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration details.' });
    }

    const fbUser = await verifyFirebaseIdToken(idToken);
    if (!fbUser || !fbUser.email) {
      return res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }

    try {
      const account = await upsertAuthAccount({
        uid: fbUser.uid,
        email: fbUser.email,
        phone: parsed.data.phone,
        displayName: parsed.data.displayName,
        password: parsed.data.password,
        authProviders: parsed.data.authProviders,
      });
      return res.json({
        ok: true,
        uid: account.uid,
        phone: account.phone,
        authProviders: account.authProviders,
      });
    } catch (err) {
      const status = getStatusCode(err, 500);
      return res.status(status).json({
        error: err instanceof Error ? err.message : 'Unable to save account credentials.',
      });
    }
  });

  // 2. Update 10-digit phone number from My Account (strictly owner-authenticated via Firebase ID token)
  app.post('/api/auth/update-phone', authAttemptLimiter, async (req: Request, res: Response) => {
    const idToken = getBearerToken(req);
    if (!idToken) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const schema = z.object({
      displayName: z.string().trim().min(1).max(80),
      phone: phone10Schema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid phone update payload.' });
    }

    const fbUser = await verifyFirebaseIdToken(idToken);
    if (!fbUser || !fbUser.email) {
      return res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }

    try {
      const existing = findAccountByUid(fbUser.uid);
      const account = await upsertAuthAccount({
        uid: fbUser.uid,
        email: fbUser.email,
        phone: parsed.data.phone,
        displayName: parsed.data.displayName,
        authProviders: existing?.authProviders ?? ['password'],
      });
      return res.json({ ok: true, phone: account.phone });
    } catch (err) {
      const status = getStatusCode(err, 500);
      return res.status(status).json({
        error: err instanceof Error ? err.message : 'Unable to update mobile number.',
      });
    }
  });

  // 3. Phone + Password login resolution (verifies scrypt hash BEFORE revealing linked email to prevent enumeration)
  app.post('/api/auth/resolve-phone-password', authAttemptLimiter, async (req: Request, res: Response) => {
    const schema = z.object({
      phone: phone10Schema,
      password: z.string().min(1).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Enter a valid 10-digit mobile number and password.' });
    }

    try {
      const verified = await verifyPhonePasswordLogin(parsed.data.phone, parsed.data.password);
      if (!verified) {
        return res.status(401).json({ error: 'Invalid mobile number or password.' });
      }
      return res.json({
        ok: true,
        email: verified.email,
      });
    } catch (err) {
      const status = getStatusCode(err, 500);
      return res.status(status).json({
        error:
          status === 429 && err instanceof Error
            ? err.message
            : 'Unable to verify credentials right now.',
      });
    }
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
