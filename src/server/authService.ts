import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../../.data');
const STORE_PATH = path.join(DATA_DIR, 'auth-accounts.json');
const FIREBASE_CONFIG_PATH = path.resolve(__dirname, '../../firebase-applet-config.json');

export type OtpPurpose = 'register' | 'onboarding' | 'login' | 'update-phone';

export interface StoredAuthAccount {
  uid: string;
  email: string;
  phone: string;
  displayName: string;
  passwordHash: string; // scrypt$N$r$p$saltHex$derivedHex
  authProviders: string[];
  createdAt: string;
  updatedAt: string;
}

interface OtpChallengeRecord {
  challengeId: string;
  phone: string;
  purpose: OtpPurpose;
  otpDigest: string;
  salt: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: number;
  createdAt: number;
}

interface PhoneProofPayload {
  jti: string;
  phone: string;
  purpose: OtpPurpose;
  exp: number;
}

export interface OtpSessionPayload {
  uid: string;
  phone: string;
  email: string;
  displayName: string;
  exp: number;
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 25 * 1000;
const OTP_PHONE_WINDOW_MS = 15 * 60 * 1000;
const OTP_PHONE_MAX_PER_WINDOW = 5;
const OTP_MAX_ATTEMPTS = 5;
const PASSWORD_LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const PASSWORD_MAX_FAILURES = 8;
const PROOF_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Ephemeral fallback secret if AUTH_TOKEN_SECRET is not set in .env (persisted only in memory)
const SERVER_HMAC_SECRET =
  process.env.AUTH_TOKEN_SECRET && process.env.AUTH_TOKEN_SECRET.length >= 32
    ? process.env.AUTH_TOKEN_SECRET
    : crypto.randomBytes(32).toString('hex');

// Pre-computed dummy scrypt hash for constant-time rejection when a phone is not registered
const DUMMY_PASSWORD_HASH =
  'scrypt$16384$8$1$00112233445566778899aabbccddeeff$' +
  crypto
    .scryptSync('TripSplit-Dummy-Timing-Equalizer-2026!', Buffer.from('00112233445566778899aabbccddeeff', 'hex'), SCRYPT_KEYLEN, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
    })
    .toString('hex');

const otpChallenges = new Map<string, OtpChallengeRecord>();
const lastOtpSentByKey = new Map<string, number>();
const otpSendTimestampsByPhone = new Map<string, number[]>();
const passwordFailuresByPhone = new Map<string, { count: number; lockedUntil: number }>();
const consumedProofJtis = new Map<string, number>();

let firebaseApiKeyCache: string | null = null;

function getFirebaseWebApiKey(): string | null {
  if (firebaseApiKeyCache) return firebaseApiKeyCache;
  try {
    const raw = fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw) as { apiKey?: unknown };
    if (typeof parsed.apiKey === 'string' && parsed.apiKey.length > 10) {
      firebaseApiKeyCache = parsed.apiKey;
      return firebaseApiKeyCache;
    }
  } catch {
    // ignore missing config
  }
  return null;
}

function ensureStoreLoaded(): Map<string, StoredAuthAccount> {
  const accounts = new Map<string, StoredAuthAccount>();
  try {
    if (!fs.existsSync(STORE_PATH)) return accounts;
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as { accounts?: StoredAuthAccount[] };
    if (Array.isArray(parsed.accounts)) {
      for (const acc of parsed.accounts) {
        if (acc && typeof acc.uid === 'string' && typeof acc.phone === 'string') {
          accounts.set(acc.uid, acc);
        }
      }
    }
  } catch {
    // start clean if corrupted
  }
  return accounts;
}

const accountStore = ensureStoreLoaded();

function persistStore(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    const payload = JSON.stringify({ accounts: Array.from(accountStore.values()) }, null, 2);
    const tmpPath = `${STORE_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.error('Unable to persist auth account store:', err instanceof Error ? err.message : err);
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      },
    );
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4], 'hex');
  const expected = Buffer.from(parts[5], 'hex');
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p) || expected.length !== SCRYPT_KEYLEN) {
    return false;
  }
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, { N, r, p }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return crypto.timingSafeEqual(derived, expected);
}

function hmacSign(data: string): string {
  return crypto.createHmac('sha256', SERVER_HMAC_SECRET).update(data).digest('base64url');
}

function signTokenPayload<T extends object>(payload: T): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacSign(encoded);
  return `${encoded}.${sig}`;
}

function verifySignedToken<T>(token: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = hmacSign(encoded);
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

function digestOtp(challengeId: string, phone: string, purpose: OtpPurpose, otp: string, salt: string): string {
  return crypto
    .createHmac('sha256', SERVER_HMAC_SECRET)
    .update(`${salt}:${challengeId}:${phone}:${purpose}:${otp}`)
    .digest('hex');
}

function pruneExpiredState(now: number): void {
  for (const [id, rec] of otpChallenges.entries()) {
    if (rec.expiresAt <= now) otpChallenges.delete(id);
  }
  for (const [jti, exp] of consumedProofJtis.entries()) {
    if (exp <= now) consumedProofJtis.delete(jti);
  }
}

export function isTwilioConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_FROM_NUMBER,
  );
}

async function sendTwilioSms(phone10: string, otp: string): Promise<void> {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const token = process.env.TWILIO_AUTH_TOKEN!;
  const from = process.env.TWILIO_FROM_NUMBER!;
  const countryCode = process.env.SMS_DEFAULT_COUNTRY_CODE || '+91';
  const to = `${countryCode}${phone10}`;

  const body = new URLSearchParams({
    To: to,
    From: from,
    Body: `Your TripSplit verification code is ${otp}. It expires in 5 minutes. Never share this code.`,
  });

  const authHeader = Buffer.from(`${sid}:${token}`).toString('base64');
  const resp = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    },
  );

  if (!resp.ok) {
    throw new Error('SMS provider rejected the verification message.');
  }
}

export async function createOtpChallenge(
  phone10: string,
  purpose: OtpPurpose,
): Promise<{
  challengeId: string;
  expiresInSeconds: number;
  deliveryChannel: 'sms' | 'preview';
  previewCode?: string;
}> {
  const now = Date.now();
  pruneExpiredState(now);

  const cooldownKey = `${purpose}:${phone10}`;
  const lastSent = lastOtpSentByKey.get(cooldownKey);
  if (lastSent && now - lastSent < OTP_RESEND_COOLDOWN_MS) {
    const waitSeconds = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - lastSent)) / 1000);
    throw Object.assign(new Error(`Please wait ${waitSeconds}s before requesting another OTP.`), {
      statusCode: 429,
    });
  }

  // Enforce per-phone 15-minute OTP cap independent of IP to prevent distributed SMS pumping
  const recentPhoneSends = (otpSendTimestampsByPhone.get(phone10) ?? []).filter(
    (ts) => now - ts < OTP_PHONE_WINDOW_MS,
  );
  if (recentPhoneSends.length >= OTP_PHONE_MAX_PER_WINDOW) {
    otpSendTimestampsByPhone.set(phone10, recentPhoneSends);
    throw Object.assign(
      new Error('Too many OTP requests for this mobile number. Please wait 15 minutes.'),
      { statusCode: 429 },
    );
  }

  const twilioReady = isTwilioConfigured();
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd && !twilioReady) {
    throw Object.assign(
      new Error('SMS delivery provider is not configured on this server.'),
      { statusCode: 503 },
    );
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const challengeId = `otp_${crypto.randomBytes(16).toString('hex')}`;
  const salt = crypto.randomBytes(16).toString('hex');
  const otpDigest = digestOtp(challengeId, phone10, purpose, otp, salt);

  otpChallenges.set(challengeId, {
    challengeId,
    phone: phone10,
    purpose,
    otpDigest,
    salt,
    attempts: 0,
    maxAttempts: OTP_MAX_ATTEMPTS,
    expiresAt: now + OTP_TTL_MS,
    createdAt: now,
  });
  lastOtpSentByKey.set(cooldownKey, now);
  otpSendTimestampsByPhone.set(phone10, [...recentPhoneSends, now]);

  if (twilioReady) {
    await sendTwilioSms(phone10, otp);
    return {
      challengeId,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      deliveryChannel: 'sms',
    };
  }

  // Non-production preview fallback only (strictly blocked when NODE_ENV === 'production')
  return {
    challengeId,
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    deliveryChannel: 'preview',
    previewCode: otp,
  };
}

export function verifyOtpChallenge(
  challengeId: string,
  phone10: string,
  purpose: OtpPurpose,
  otp: string,
): { verified: true; phoneProofToken: string } {
  const now = Date.now();
  pruneExpiredState(now);

  const rec = otpChallenges.get(challengeId);
  if (!rec || rec.expiresAt <= now) {
    otpChallenges.delete(challengeId);
    throw Object.assign(new Error('Verification code expired or invalid. Request a new OTP.'), {
      statusCode: 400,
    });
  }

  if (rec.phone !== phone10 || rec.purpose !== purpose) {
    throw Object.assign(new Error('Verification code does not match this phone number.'), {
      statusCode: 400,
    });
  }

  if (rec.attempts >= rec.maxAttempts) {
    otpChallenges.delete(challengeId);
    throw Object.assign(
      new Error('Too many incorrect OTP attempts. Please request a fresh verification code.'),
      { statusCode: 429 },
    );
  }

  const candidateDigest = digestOtp(challengeId, phone10, purpose, otp, rec.salt);
  const a = Buffer.from(candidateDigest, 'hex');
  const b = Buffer.from(rec.otpDigest, 'hex');
  const matched = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!matched) {
    rec.attempts += 1;
    const remaining = rec.maxAttempts - rec.attempts;
    if (remaining <= 0) {
      otpChallenges.delete(challengeId);
      throw Object.assign(
        new Error('Maximum verification attempts exceeded. Please request a new OTP.'),
        { statusCode: 429 },
      );
    }
    throw Object.assign(
      new Error(`Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`),
      { statusCode: 400 },
    );
  }

  // Consume single-use challenge immediately to prevent replay
  otpChallenges.delete(challengeId);

  const proofPayload: PhoneProofPayload = {
    jti: crypto.randomBytes(16).toString('hex'),
    phone: phone10,
    purpose,
    exp: now + PROOF_TTL_MS,
  };
  return {
    verified: true,
    phoneProofToken: signTokenPayload(proofPayload),
  };
}

export function consumePhoneProofToken(
  token: string,
  expectedPhone: string,
  allowedPurposes: OtpPurpose[],
): boolean {
  const now = Date.now();
  pruneExpiredState(now);

  const payload = verifySignedToken<PhoneProofPayload>(token);
  if (!payload) return false;
  if (payload.exp <= now) return false;
  if (payload.phone !== expectedPhone) return false;
  if (!allowedPurposes.includes(payload.purpose)) return false;
  if (consumedProofJtis.has(payload.jti)) return false;

  consumedProofJtis.set(payload.jti, payload.exp);
  return true;
}

export async function verifyFirebaseIdToken(
  idToken: string,
): Promise<{ uid: string; email: string | null; displayName: string | null } | null> {
  const apiKey = getFirebaseWebApiKey();
  if (!apiKey || !idToken || idToken.length > 4096) return null;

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
    const data = (await resp.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        displayName?: string;
      }>;
    };
    const fbUser = data.users?.[0];
    if (!fbUser?.localId) return null;
    return {
      uid: fbUser.localId,
      email: fbUser.email ? fbUser.email.toLowerCase() : null,
      displayName: fbUser.displayName ?? null,
    };
  } catch {
    return null;
  }
}

export function findAccountByPhone(phone10: string): StoredAuthAccount | null {
  for (const acc of accountStore.values()) {
    if (acc.phone === phone10) return acc;
  }
  return null;
}

export function findAccountByUid(uid: string): StoredAuthAccount | null {
  return accountStore.get(uid) ?? null;
}

export async function upsertAuthAccount(input: {
  uid: string;
  email: string;
  phone: string;
  displayName: string;
  password?: string;
  authProviders: string[];
}): Promise<StoredAuthAccount> {
  const existingPhoneOwner = findAccountByPhone(input.phone);
  if (existingPhoneOwner && existingPhoneOwner.uid !== input.uid) {
    throw Object.assign(
      new Error('This 10-digit mobile number is already linked to another account.'),
      { statusCode: 409 },
    );
  }

  const existing = accountStore.get(input.uid);
  const nowIso = new Date().toISOString();
  const passwordHash = input.password
    ? await hashPassword(input.password)
    : existing?.passwordHash ?? DUMMY_PASSWORD_HASH;

  const mergedProviders = Array.from(
    new Set([...(existing?.authProviders ?? []), ...input.authProviders]),
  );

  const record: StoredAuthAccount = {
    uid: input.uid,
    email: input.email.toLowerCase(),
    phone: input.phone,
    displayName: input.displayName.trim().slice(0, 80),
    passwordHash,
    authProviders: mergedProviders,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  accountStore.set(input.uid, record);
  persistStore();
  return record;
}

export async function verifyPhonePasswordLogin(
  phone10: string,
  password: string,
): Promise<{ email: string; uid: string; displayName: string } | null> {
  const now = Date.now();
  const failState = passwordFailuresByPhone.get(phone10);
  if (failState && failState.lockedUntil > now) {
    throw Object.assign(
      new Error('Too many failed sign-in attempts for this mobile number. Please wait 15 minutes.'),
      { statusCode: 429 },
    );
  }

  const acc = findAccountByPhone(phone10);
  // Always run scrypt even when account is absent to equalize timing & prevent phone enumeration
  const hashToCheck = acc ? acc.passwordHash : DUMMY_PASSWORD_HASH;
  const matched = await verifyPassword(password, hashToCheck);
  if (!acc || !matched) {
    const nextCount = (failState?.count ?? 0) + 1;
    passwordFailuresByPhone.set(phone10, {
      count: nextCount,
      lockedUntil: nextCount >= PASSWORD_MAX_FAILURES ? now + PASSWORD_LOCKOUT_WINDOW_MS : 0,
    });
    return null;
  }

  passwordFailuresByPhone.delete(phone10);
  return {
    email: acc.email,
    uid: acc.uid,
    displayName: acc.displayName,
  };
}

export function createOtpSessionCookieValue(account: StoredAuthAccount): string {
  const payload: OtpSessionPayload = {
    uid: account.uid,
    phone: account.phone,
    email: account.email,
    displayName: account.displayName,
    exp: Date.now() + SESSION_TTL_MS,
  };
  return signTokenPayload(payload);
}

export function readOtpSessionCookieValue(rawCookie: string | undefined): OtpSessionPayload | null {
  if (!rawCookie) return null;
  const parsed = verifySignedToken<OtpSessionPayload>(rawCookie);
  if (!parsed || parsed.exp <= Date.now()) return null;
  return parsed;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'*'.repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}
