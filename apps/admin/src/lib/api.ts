const API_BASE = import.meta.env.VITE_API_URL || '';

let adminToken: string | null = localStorage.getItem('gp_admin_token');

export function setAdminToken(token: string | null) {
  adminToken = token;
  if (token) localStorage.setItem('gp_admin_token', token);
  else localStorage.removeItem('gp_admin_token');
}

export function getAdminToken() {
  return adminToken;
}

export async function adminApi<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (adminToken) headers['Authorization'] = `Bearer ${adminToken}`;

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      msg = body.message || body.error || msg;
    } catch {
      // ignore
    }
    throw new Error(Array.isArray(msg) ? msg.join(', ') : String(msg));
  }
  return res.json();
}
