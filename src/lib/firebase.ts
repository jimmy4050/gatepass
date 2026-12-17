let inMemorySessionToken: string | null = null;
const sessionClearedListeners = new Set<() => void>();

export function setSessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

export function onSessionCleared(listener: () => void): () => void {
  sessionClearedListeners.add(listener);
  return () => {
    sessionClearedListeners.delete(listener);
  };
}

export async function logOut(): Promise<void> {
  inMemorySessionToken = null;
  for (const listener of sessionClearedListeners) {
    listener();
  }
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = inMemorySessionToken;
  if (!token) {
    throw new Error('User must be signed in.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(input, { ...init, headers });
  if (response.status === 401) {
    inMemorySessionToken = null;
    for (const listener of sessionClearedListeners) {
      listener();
    }
  }
  return response;
}
