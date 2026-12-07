export type ClientOtpPurpose = 'register' | 'onboarding' | 'login' | 'update-phone';

async function parseJsonResponse<T>(resp: Response): Promise<T> {
  const data = (await resp.json().catch(() => ({}))) as { error?: string } & T;
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status}).`);
  }
  return data;
}

export async function sendPhoneOtp(
  phone: string,
  purpose: ClientOtpPurpose,
): Promise<{
  challengeId: string;
  expiresInSeconds: number;
  deliveryChannel: 'sms' | 'preview';
  previewCode?: string;
}> {
  const resp = await fetch('/api/auth/otp/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, purpose }),
  });
  return parseJsonResponse(resp);
}

export async function verifyPhoneOtp(input: {
  challengeId: string;
  phone: string;
  purpose: 'register' | 'onboarding' | 'update-phone';
  otp: string;
}): Promise<{ phoneProofToken: string }> {
  const resp = await fetch('/api/auth/otp/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJsonResponse(resp);
}

export async function registerServerCredentials(
  firebaseIdToken: string,
  input: {
    displayName: string;
    phone: string;
    phoneProofToken: string;
    password: string;
    authProviders: Array<'google.com' | 'password' | 'phone-otp'>;
  },
): Promise<{ ok: boolean; uid: string; phone: string }> {
  const resp = await fetch('/api/auth/register-credentials', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify(input),
  });
  return parseJsonResponse(resp);
}

export async function updateServerVerifiedPhone(
  firebaseIdToken: string,
  input: {
    displayName: string;
    phone: string;
    phoneProofToken: string;
  },
): Promise<{ ok: boolean; phone: string }> {
  const resp = await fetch('/api/auth/update-phone', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify(input),
  });
  return parseJsonResponse(resp);
}

export async function resolvePhonePasswordLogin(
  phone: string,
  password: string,
): Promise<{ email: string }> {
  const resp = await fetch('/api/auth/resolve-phone-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, password }),
  });
  return parseJsonResponse(resp);
}

export interface VerifiedOtpAccountSummary {
  uid: string;
  displayName: string;
  email: string;
  maskedEmail: string;
  phone: string;
  authProviders?: string[];
}

export async function loginWithPhoneOtp(input: {
  challengeId: string;
  phone: string;
  otp: string;
}): Promise<{ account: VerifiedOtpAccountSummary }> {
  const resp = await fetch('/api/auth/login-phone-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(input),
  });
  return parseJsonResponse(resp);
}

export async function fetchOtpSession(): Promise<{
  authenticated: boolean;
  account: VerifiedOtpAccountSummary | null;
}> {
  const resp = await fetch('/api/auth/session', {
    method: 'GET',
    credentials: 'same-origin',
  });
  return parseJsonResponse(resp);
}

export async function clearOtpSession(): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
  }).catch(() => {});
}
