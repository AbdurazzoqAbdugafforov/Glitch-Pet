const API_BASE = import.meta.env.VITE_API_URL || '';

let accessToken: string | null = localStorage.getItem('gp_access_token');

export function setAccessToken(token: string | null) {
  accessToken = token;
  if (token) localStorage.setItem('gp_access_token', token);
  else localStorage.removeItem('gp_access_token');
}

export function getAccessToken(): string | null {
  return accessToken;
}

let reauthPromise: Promise<unknown> | null = null;

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {},
  isRetry = false,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  // Auto re-authenticate once if the server restarted (in-memory store) or token expired.
  if (res.status === 401 && !isRetry && !path.startsWith('/v1/auth/')) {
    try {
      if (!reauthPromise) {
        reauthPromise = authenticateClient().finally(() => {
          reauthPromise = null;
        });
      }
      await reauthPromise;
      return apiRequest<T>(path, options, true);
    } catch {
      // fall through to standard error handling
    }
  }

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      message = errBody.message || errBody.error || message;
    } catch {
      // ignore
    }
    throw new Error(Array.isArray(message) ? message.join(', ') : String(message));
  }
  return res.json();
}

export async function authenticateClient() {
  const tgWebApp = (window as any).Telegram?.WebApp;
  if (tgWebApp?.initData) {
    tgWebApp.ready?.();
    tgWebApp.expand?.();
    const res = await apiRequest<{ accessToken: string; isSandbox: boolean }>('/v1/auth/telegram', {
      method: 'POST',
      body: JSON.stringify({ initData: tgWebApp.initData }),
    });
    setAccessToken(res.accessToken);
    return res;
  }

  // Explicit local/sandbox authentication when opened outside Telegram client
  const res = await apiRequest<{ accessToken: string; isSandbox: boolean }>('/v1/auth/sandbox', {
    method: 'POST',
    body: JSON.stringify({
      telegramId: '777000111',
      username: 'neo_glitcher',
      displayName: 'Neo Glitcher',
    }),
  });
  setAccessToken(res.accessToken);
  return res;
}
