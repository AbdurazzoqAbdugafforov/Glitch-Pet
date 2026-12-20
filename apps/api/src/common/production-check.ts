/**
 * Refuses to start a production API with settings that would leave it open or broken:
 * sandbox login on, placeholder secrets, the default admin password, or memory-only storage.
 * Runs only when NODE_ENV=production. Set ALLOW_UNSAFE_PRODUCTION=true to skip (not recommended).
 */
export function assertSafeProductionConfig(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV !== 'production' || env.ALLOW_UNSAFE_PRODUCTION === 'true') return;

  const problems: string[] = [];
  const looksPlaceholder = (v?: string) => !v || /replace|change_?me|example|[<>]/i.test(v);

  if (env.SANDBOX_MODE === 'true') problems.push('SANDBOX_MODE must be false (sandbox login lets anyone act as any player).');
  if (env.GIFT_PROVIDER_MODE !== 'telegram') problems.push('GIFT_PROVIDER_MODE must be telegram.');
  if ((env.STORAGE_DRIVER || 'memory') !== 'postgres') problems.push('STORAGE_DRIVER must be postgres (memory loses all data on restart).');
  if (!env.TELEGRAM_BOT_TOKEN || env.TELEGRAM_BOT_TOKEN.includes('REPLACE_WITH_REAL_BOT_TOKEN')) problems.push('TELEGRAM_BOT_TOKEN is not set.');
  if (looksPlaceholder(env.TELEGRAM_WEBHOOK_SECRET) || (env.TELEGRAM_WEBHOOK_SECRET || '').length < 32)
    problems.push('TELEGRAM_WEBHOOK_SECRET must be 32+ random characters.');
  for (const key of ['JWT_SECRET', 'JWT_REFRESH_SECRET']) {
    const v = env[key];
    if (looksPlaceholder(v) || (v || '').length < 32) problems.push(`${key} must be a random string of 32+ characters.`);
  }
  if (env.JWT_SECRET && env.JWT_SECRET === env.JWT_REFRESH_SECRET) problems.push('JWT_SECRET and JWT_REFRESH_SECRET must differ.');
  const pw = env.SEED_SUPER_ADMIN_PASSWORD || '';
  if (looksPlaceholder(pw) || pw.length < 12) problems.push('SEED_SUPER_ADMIN_PASSWORD must be your own password of 12+ characters.');
  if (!(env.TELEGRAM_MINI_APP_URL || '').startsWith('https://') || looksPlaceholder(env.TELEGRAM_MINI_APP_URL))
    problems.push('TELEGRAM_MINI_APP_URL (or PUBLIC_URL) must be your real https:// address.');

  if (env.MONETAG_ZONE_ID) {
    if (!/^\d+$/.test(env.MONETAG_ZONE_ID.trim())) problems.push('MONETAG_ZONE_ID must be the numeric zone id from Monetag.');
    if (looksPlaceholder(env.MONETAG_POSTBACK_SECRET) || (env.MONETAG_POSTBACK_SECRET || '').length < 24)
      problems.push('MONETAG_POSTBACK_SECRET must be 24+ random characters when MONETAG_ZONE_ID is set.');
  }

  if (problems.length) {
    throw new Error(
      `Unsafe production config, API not started:\n - ${problems.join('\n - ')}\n` +
        'Fix .env (see .env.production.example), then restart.',
    );
  }
}
