const API_BASE = import.meta.env.VITE_API_URL || '';

let adminToken: string | null = localStorage.getItem('gp_admin_token');
let onSessionEnd: () => void = () => {};

export function setAdminToken(token: string | null) {
  adminToken = token;
  if (token) localStorage.setItem('gp_admin_token', token);
  else localStorage.removeItem('gp_admin_token');
}

export function getAdminToken() {
  return adminToken;
}

/** Called when the server no longer accepts the token (it lasts 4 hours). */
export function setSessionEndHandler(fn: () => void) {
  onSessionEnd = fn;
}

export const ERRORS: Record<string, string> = {
  INVALID_ADMIN_CREDENTIALS: 'Email yoki parol noto‘g‘ri',
  ADMIN_ACCOUNT_TEMPORARILY_LOCKED: 'Ko‘p xato urinish: 15 daqiqadan keyin qayta kiring',
  MFA_CODE_REQUIRED_OR_INVALID: 'MFA kodi kerak yoki noto‘g‘ri',
  REASON_REQUIRED: 'Sabab yozing (kamida 4 ta harf)',
  USER_NOT_FOUND: 'Foydalanuvchi topilmadi',
  USER_HAS_OPEN_ORDERS: 'Bu foydalanuvchining tugallanmagan sovg‘a buyurtmasi bor. Avval buyurtmani yakunlang yoki rad eting',
  GIFT_HAS_OPEN_ORDERS: 'Bu sovg‘aga ochiq buyurtma bor. Avval buyurtmani yakunlang yoki rad eting',
  SPONSOR_HAS_MISSIONS: 'Bu homiyning vazifalari bor. Avval vazifalarni o‘chiring',
  ORDER_NOT_IN_PROCESSING_STATE: 'Buyurtma allaqachon yopilgan',
  TITLE_REQUIRED: 'Vazifa nomini yozing',
  METRIC_REQUIRED: 'Shartni tanlang',
  TARGET_REQUIRED: 'Nechta bo‘lishi kerakligini yozing',
  METRIC_DOES_NOT_FIT_DAILY: 'Bu shart kunlik vazifaga mos emas: hisobi har kuni yangilanmaydi',
  METRIC_DOES_NOT_FIT_WEEKLY: 'Bu shart haftalik vazifaga mos emas: hisobi hech qachon yangilanmaydi',
  CHANNEL_REQUIRED: 'Kanal nomini yozing, masalan @kanal',
  TELEGRAM_NO_ANSWER_CHECK_DELIVERY: 'Telegram javob bermadi. Sovg‘a yetib borganini tekshiring, keyin yakunlang yoki rad eting',
  CHANNEL_NOT_FOUND: 'Telegram bunday kanalni topmadi. Kanal nomini tekshiring',
  CHANNEL_BOT_NOT_ADMIN: 'Bot bu kanalda admin emas, obunani tekshira olmaydi. Uni kanalga admin qilib qo‘shing',
  CHANNEL_LINK_MISMATCH: 'Havola boshqa kanalga olib boradi. “Tahrirlash”ni ochib, qayta saqlang',
  CHANNEL_CHECK_FAILED: 'Telegram javob bermadi, holat noma’lum',
  URL_REQUIRED: 'Havolani yozing',
  SPONSOR_REQUIRED: 'Homiyni tanlang',
  MISSING_PERMISSION: 'Sizning rolingizda bunga ruxsat yo‘q',
};

function errorText(raw: string): string {
  if (raw.startsWith('INSUFFICIENT_')) return 'Balansda buncha mablag‘ yo‘q';
  const known = Object.keys(ERRORS).find((k) => raw === k || raw.startsWith(`${k}:`) || raw.endsWith(`:${k}`));
  if (known) return ERRORS[known];
  if (raw.startsWith('INVALID_FIELD:')) {
    const [, field, ...msg] = raw.split(':');
    return `“${field}” maydoni noto‘g‘ri: ${msg.join(':')}`;
  }
  return raw;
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
      const m = body.message ?? body.error ?? msg;
      msg = Array.isArray(m) ? m.join(', ') : typeof m === 'string' ? m : JSON.stringify(m);
    } catch {
      // not JSON: keep the status
    }
    if (res.status === 401 && adminToken && !path.startsWith('/v1/auth/')) onSessionEnd();
    throw new Error(errorText(msg));
  }
  return res.json();
}

export const send = <T = any>(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown) =>
  adminApi<T>(path, { method, body: JSON.stringify(body ?? {}) });
