import crypto from 'node:crypto';

/**
 * The public https:// address of this API: PUBLIC_URL, or the one Render sets
 * on its own (RENDER_EXTERNAL_URL, e.g. https://glitchpet.onrender.com).
 */
export function publicUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const url = (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  return url || undefined;
}

/**
 * Fills in URLs that one-service hosting can work out by itself, so they need not be typed by hand.
 * Explicit values in the environment always win.
 */
export function applyPlatformDefaults(env: NodeJS.ProcessEnv = process.env): void {
  const url = publicUrl(env);
  if (!url) return;
  env.TELEGRAM_MINI_APP_URL ||= url;
  env.APP_URL ||= url;
  env.ADMIN_URL ||= `${url}/admin/`;
}

/**
 * The secret_token Telegram sends back in X-Telegram-Bot-Api-Secret-Token.
 * Telegram allows only A-Z a-z 0-9 _ - (1..256 chars); any other value (such as Render's
 * base64 generateValue) is turned into its SHA-256 hex, used the same way on both sides.
 */
export function telegramWebhookSecret(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = env.TELEGRAM_WEBHOOK_SECRET;
  if (!raw) return undefined;
  if (/^[A-Za-z0-9_-]{1,256}$/.test(raw)) return raw;
  return crypto.createHash('sha256').update(raw).digest('hex');
}
