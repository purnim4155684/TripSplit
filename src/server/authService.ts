import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../../.data');
const STORE_PATH = path.join(DATA_DIR, 'auth-accounts.json');
const FIREBASE_CONFIG_PATH = path.resolve(__dirname, '../../firebase-applet-config.json');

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

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const PASSWORD_LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const PASSWORD_MAX_FAILURES = 8;

// Pre-computed dummy scrypt hash for constant-time rejection when a phone is not registered
const DUMMY_PASSWORD_HASH =
  'scrypt$16384$8$1$00112233445566778899aabbccddeeff$' +
  crypto
    .scryptSync(
      'TripSplit-Dummy-Timing-Equalizer-2026!',
      Buffer.from('00112233445566778899aabbccddeeff', 'hex'),
      SCRYPT_KEYLEN,
      {
        N: SCRYPT_N,
        r: SCRYPT_R,
        p: SCRYPT_P,
      },
    )
    .toString('hex');

const passwordFailuresByPhone = new Map<string, { count: number; lockedUntil: number }>();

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
  if (
    !Number.isFinite(N) ||
    !Number.isFinite(r) ||
    !Number.isFinite(p) ||
    expected.length !== SCRYPT_KEYLEN
  ) {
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

export async function verifyFirebaseIdToken(
  idToken: string,
): Promise<{
  uid: string;
  email: string | null;
  displayName: string | null;
} | null> {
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
