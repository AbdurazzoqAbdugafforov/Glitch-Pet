import crypto from 'node:crypto';
import { argon2id } from '@noble/hashes/argon2';

export interface ValidatedTelegramInitData {
  authDate: number;
  queryId?: string;
  startParam?: string;
  user: {
    id: number;
    first_name: string;
    last_name?: string;
    username?: string;
    language_code?: string;
    is_premium?: boolean;
    photo_url?: string;
  };
  hash: string;
}

/**
 * Official Telegram Mini App initData HMAC-SHA256 validation.
 * Ref: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function validateTelegramInitData(
  rawInitData: string,
  botToken: string,
  maxAgeSeconds = 3600,
  nowSeconds = Math.floor(Date.now() / 1000),
): { ok: true; data: ValidatedTelegramInitData } | { ok: false; reason: string } {
  if (!rawInitData || typeof rawInitData !== 'string') {
    return { ok: false, reason: 'MISSING_INIT_DATA' };
  }
  if (!botToken) {
    return { ok: false, reason: 'BOT_TOKEN_NOT_CONFIGURED' };
  }

  const params = new URLSearchParams(rawInitData);
  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) {
    return { ok: false, reason: 'INVALID_HASH_FORMAT' };
  }

  const authDateRaw = params.get('auth_date');
  const authDate = Number(authDateRaw);
  if (!Number.isInteger(authDate) || authDate <= 0) {
    return { ok: false, reason: 'INVALID_AUTH_DATE' };
  }

  // Reject expired or future-skewed initData (> 60s ahead)
  if (nowSeconds - authDate > maxAgeSeconds) {
    return { ok: false, reason: 'INIT_DATA_EXPIRED' };
  }
  if (authDate - nowSeconds > 60) {
    return { ok: false, reason: 'INIT_DATA_CLOCK_SKEW' };
  }

  params.delete('hash');
  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computedHex = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  const computedBuf = Buffer.from(computedHex, 'hex');
  const providedBuf = Buffer.from(hash, 'hex');
  if (
    computedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(computedBuf, providedBuf)
  ) {
    return { ok: false, reason: 'INVALID_SIGNATURE' };
  }

  const userJson = params.get('user');
  if (!userJson) {
    return { ok: false, reason: 'MISSING_USER_PAYLOAD' };
  }

  let user: ValidatedTelegramInitData['user'];
  try {
    user = JSON.parse(userJson);
    if (!user || typeof user.id !== 'number' || !user.first_name) {
      return { ok: false, reason: 'INVALID_USER_PAYLOAD' };
    }
  } catch {
    return { ok: false, reason: 'MALFORMED_USER_JSON' };
  }

  return {
    ok: true,
    data: {
      authDate,
      queryId: params.get('query_id') ?? undefined,
      startParam: params.get('start_param') ?? undefined,
      user,
      hash,
    },
  };
}

/**
 * Helper to sign valid Telegram initData for automated tests.
 */
export function signTelegramInitData(
  payload: Record<string, string>,
  botToken: string,
): string {
  const entries = Object.entries(payload).sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  const params = new URLSearchParams(payload);
  params.set('hash', hash);
  return params.toString();
}

/**
 * RFC 9106 Argon2id password hashing (pure TS via @noble/hashes).
 */
export function hashPasswordArgon2id(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = argon2id(password, salt, { t: 2, m: 19456, p: 1, dkLen: 32 });
  return `argon2id$v=19$m=19456,t=2,p=1$${salt.toString('base64')}$${Buffer.from(hash).toString('base64')}`;
}

export function verifyPasswordArgon2id(password: string, encoded: string): boolean {
  const parts = encoded.split('$');
  if (parts.length !== 5 || parts[0] !== 'argon2id') return false;
  const salt = Buffer.from(parts[3], 'base64');
  const expected = Buffer.from(parts[4], 'base64');
  const computed = Buffer.from(argon2id(password, salt, { t: 2, m: 19456, p: 1, dkLen: 32 }));
  return computed.length === expected.length && crypto.timingSafeEqual(computed, expected);
}

/**
 * Timing-safe HMAC-SHA256 webhook signature validation for sponsors & ad providers.
 */
export function verifyHmacSignature(
  payload: string,
  secret: string,
  signatureHex: string,
): boolean {
  if (!payload || !secret || !signatureHex || !/^[a-f0-9]{64}$/i.test(signatureHex)) {
    return false;
  }
  const expected = crypto.createHmac('sha256', secret).update(payload).digest();
  const provided = Buffer.from(signatureHex, 'hex');
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

/**
 * Deterministic PRNG (Mulberry32) from SHA-256 seed for server-authoritative battles.
 */
export function createSeededRng(seed: string): () => number {
  const digest = crypto.createHash('sha256').update(seed).digest();
  let state = digest.readUInt32BE(0);
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Simple RFC 6238 TOTP generator/verifier for Admin MFA.
 */
export function generateTotpCode(secretHex: string, stepSeconds = 30, nowMs = Date.now()): string {
  const counter = Math.floor(nowMs / 1000 / stepSeconds);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', Buffer.from(secretHex, 'hex')).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1000000;
  return code.toString().padStart(6, '0');
}

export function verifyTotpCode(secretHex: string, code: string, nowMs = Date.now()): boolean {
  for (const drift of [-30000, 0, 30000]) {
    if (generateTotpCode(secretHex, 30, nowMs + drift) === code) {
      return true;
    }
  }
  return false;
}
