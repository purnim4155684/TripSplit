async function parseJsonResponse<T>(resp: Response): Promise<T> {
  const data = (await resp.json().catch(() => ({}))) as { error?: string } & T;
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status}).`);
  }
  return data;
}

const AUTH_BASE_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'TripSplit',
};

export async function registerServerCredentials(
  firebaseIdToken: string,
  input: {
    displayName: string;
    phone: string;
    password: string;
    authProviders: Array<'google.com' | 'password'>;
  },
): Promise<{ ok: boolean; uid: string; phone: string }> {
  const resp = await fetch('/api/auth/register-credentials', {
    method: 'POST',
    headers: {
      ...AUTH_BASE_HEADERS,
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    credentials: 'include',
    body: JSON.stringify(input),
  });
  return parseJsonResponse(resp);
}

export async function updateServerVerifiedPhone(
  firebaseIdToken: string,
  input: {
    displayName: string;
    phone: string;
  },
): Promise<{ ok: boolean; phone: string }> {
  const resp = await fetch('/api/auth/update-phone', {
    method: 'POST',
    headers: {
      ...AUTH_BASE_HEADERS,
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    credentials: 'include',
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
    headers: AUTH_BASE_HEADERS,
    credentials: 'include',
    body: JSON.stringify({ phone, password }),
  });
  return parseJsonResponse(resp);
}
