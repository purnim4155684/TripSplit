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
  consumePhoneProofToken,
  createOtpChallenge,
  createOtpSessionCookieValue,
  findAccountByPhone,
  findAccountByUid,
  maskEmail,
  readOtpSessionCookieValue,
  upsertAuthAccount,
  verifyFirebaseIdToken,
  verifyOtpChallenge,
  verifyPhonePasswordLogin,
  type OtpPurpose,
} from './src/server/authService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const SESSION_COOKIE_NAME = 'tripsplit_otp_session';

const phone10Schema = z.string().regex(/^\d{10}$/, 'Phone number must be exactly 10 digits.');
const otpCodeSchema = z.string().regex(/^\d{6}$/, 'OTP must be a 6-digit numeric code.');
const otpPurposeSchema = z.enum(['register', 'onboarding', 'login', 'update-phone']);
const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128, 'Password must be 128 characters or fewer.')
  .regex(/[A-Z]/, 'Password must include an uppercase letter.')
  .regex(/[a-z]/, 'Password must include a lowercase letter.')
  .regex(/\d/, 'Password must include a number.')
  .regex(/[^A-Za-z0-9]/, 'Password must include a special character.');

function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    result[key] = decodeURIComponent(val);
  }
  return result;
}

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

  // Iframe-safe security headers (frameguard disabled because preview runs inside AI Studio iframe)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      frameguard: false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );

  app.use(express.json({ limit: '100kb' }));

  // Reject cross-site POST requests to auth endpoints to prevent CSRF & SMS-flooding abuse
  app.use('/api/auth', (req: Request, res: Response, next) => {
    if (req.method === 'POST') {
      const origin = req.headers.origin;
      const host = req.headers.host;
      if (origin && host) {
        try {
          const originHost = new URL(origin).host;
          if (originHost !== host) {
            return res.status(403).json({ error: 'Cross-origin authentication requests are blocked.' });
          }
        } catch {
          return res.status(403).json({ error: 'Invalid request origin.' });
        }
      }
    }
    return next();
  });

  const otpSendLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 12,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many OTP requests. Please wait 15 minutes before trying again.' },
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

  // 1. Send 6-digit OTP to a strictly validated 10-digit mobile number
  app.post('/api/auth/otp/send', otpSendLimiter, async (req: Request, res: Response) => {
    const schema = z.object({
      phone: phone10Schema,
      purpose: otpPurposeSchema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid phone input.' });
    }

    try {
      const { phone, purpose } = parsed.data;
      const result = await createOtpChallenge(phone, purpose as OtpPurpose);
      return res.json({
        ok: true,
        challengeId: result.challengeId,
        expiresInSeconds: result.expiresInSeconds,
        deliveryChannel: result.deliveryChannel,
        ...(result.previewCode ? { previewCode: result.previewCode } : {}),
      });
    } catch (err) {
      const status = getStatusCode(err, 500);
      return res.status(status).json({
        error: err instanceof Error ? err.message : 'Unable to send OTP.',
      });
    }
  });

  // 2. Verify OTP for registration, post-Google onboarding, or My Account phone update
  app.post('/api/auth/otp/verify', authAttemptLimiter, (req: Request, res: Response) => {
    const schema = z.object({
      challengeId: z.string().min(8).max(128),
      phone: phone10Schema,
      purpose: z.enum(['register', 'onboarding', 'update-phone']),
      otp: otpCodeSchema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid OTP payload.' });
    }

    try {
      const { challengeId, phone, purpose, otp } = parsed.data;
      const result = verifyOtpChallenge(challengeId, phone, purpose, otp);
      return res.json({
        ok: true,
        phoneProofToken: result.phoneProofToken,
      });
    } catch (err) {
      const status = getStatusCode(err, 400);
      return res.status(status).json({
        error: err instanceof Error ? err.message : 'OTP verification failed.',
      });
    }
  });

  // 3. Register / bind verified phone + scrypt password hash to an authenticated Firebase user
  app.post('/api/auth/register-credentials', authAttemptLimiter, async (req: Request, res: Response) => {
    const idToken = getBearerToken(req);
    if (!idToken) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const schema = z.object({
      displayName: z.string().trim().min(1).max(80),
      phone: phone10Schema,
      phoneProofToken: z.string().min(20).max(512),
      password: strongPasswordSchema,
      authProviders: z.array(z.enum(['google.com', 'password', 'phone-otp'])).min(1).max(5),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration details.' });
    }

    const fbUser = await verifyFirebaseIdToken(idToken);
    if (!fbUser || !fbUser.email) {
      return res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }

    const proofValid = consumePhoneProofToken(
      parsed.data.phoneProofToken,
      parsed.data.phone,
      ['register', 'onboarding'],
    );
    if (!proofValid) {
      return res.status(400).json({
        error: 'Phone OTP proof is expired or invalid. Please verify your mobile number again.',
      });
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

  // 4. Update verified phone number from My Account (strictly owner-authenticated via Firebase ID token)
  app.post('/api/auth/update-phone', authAttemptLimiter, async (req: Request, res: Response) => {
    const idToken = getBearerToken(req);
    if (!idToken) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const schema = z.object({
      displayName: z.string().trim().min(1).max(80),
      phone: phone10Schema,
      phoneProofToken: z.string().min(20).max(512),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid phone update payload.' });
    }

    const fbUser = await verifyFirebaseIdToken(idToken);
    if (!fbUser || !fbUser.email) {
      return res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }

    const proofValid = consumePhoneProofToken(
      parsed.data.phoneProofToken,
      parsed.data.phone,
      ['update-phone'],
    );
    if (!proofValid) {
      return res.status(400).json({
        error: 'Phone OTP verification expired or invalid. Please re-verify your new 10-digit number.',
      });
    }

    try {
      const existing = findAccountByUid(fbUser.uid);
      const account = await upsertAuthAccount({
        uid: fbUser.uid,
        email: fbUser.email,
        phone: parsed.data.phone,
        displayName: parsed.data.displayName,
        authProviders: existing?.authProviders ?? ['phone-otp'],
      });
      return res.json({ ok: true, phone: account.phone });
    } catch (err) {
      const status = getStatusCode(err, 500);
      return res.status(status).json({
        error: err instanceof Error ? err.message : 'Unable to update verified phone number.',
      });
    }
  });

  // 5. Phone + Password login resolution (verifies scrypt hash BEFORE revealing linked email to prevent enumeration)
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

  // 6. Phone + OTP login (verifies 6-digit OTP server-side and issues signed HttpOnly session cookie)
  app.post('/api/auth/login-phone-otp', authAttemptLimiter, (req: Request, res: Response) => {
    const schema = z.object({
      challengeId: z.string().min(8).max(128),
      phone: phone10Schema,
      otp: otpCodeSchema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid OTP login input.' });
    }

    try {
      verifyOtpChallenge(parsed.data.challengeId, parsed.data.phone, 'login', parsed.data.otp);
      const account = findAccountByPhone(parsed.data.phone);
      if (!account) {
        return res.status(404).json({
          error: 'No registered account found for this mobile number. Please register first.',
        });
      }

      const cookieValue = createOtpSessionCookieValue(account);
      res.cookie(SESSION_COOKIE_NAME, cookieValue, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 7 * 24 * 60 * 60 * 1000,
        path: '/',
      });

      return res.json({
        ok: true,
        account: {
          uid: account.uid,
          displayName: account.displayName,
          email: account.email,
          maskedEmail: maskEmail(account.email),
          phone: account.phone,
          authProviders: account.authProviders,
        },
      });
    } catch (err) {
      const status = getStatusCode(err, 400);
      return res.status(status).json({
        error: err instanceof Error ? err.message : 'Mobile OTP sign-in failed.',
      });
    }
  });

  // 7. Read current verified OTP session cookie (HttpOnly)
  app.get('/api/auth/session', (req: Request, res: Response) => {
    const cookies = parseCookies(req.headers.cookie);
    const session = readOtpSessionCookieValue(cookies[SESSION_COOKIE_NAME]);
    if (!session) {
      return res.json({ authenticated: false, account: null });
    }
    return res.json({
      authenticated: true,
      account: {
        uid: session.uid,
        displayName: session.displayName,
        email: session.email,
        maskedEmail: maskEmail(session.email),
        phone: session.phone,
      },
    });
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
    });
    return res.json({ ok: true });
  });

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: hmrDisabled
        ? { middlewareMode: true, hmr: false, ws: false }
        : { middlewareMode: true, ws: { server: httpServer } },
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
