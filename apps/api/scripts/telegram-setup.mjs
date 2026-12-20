#!/usr/bin/env node
/**
 * Points the Telegram bot at this server and sets up its menu.
 *   docker compose exec api node apps/api/scripts/telegram-setup.mjs          # set everything
 *   docker compose exec api node apps/api/scripts/telegram-setup.mjs --info   # just show webhook status
 *
 * Reads TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, APP_DOMAIN, TELEGRAM_MINI_APP_URL from the environment.
 * Never prints the token.
 */
const env = process.env;
const token = env.TELEGRAM_BOT_TOKEN || '';
if (!token || token.includes('REPLACE_WITH_REAL_BOT_TOKEN')) fail('TELEGRAM_BOT_TOKEN is not set.');

async function tg(method, body = {}) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.ok) fail(`${method} failed: ${json.description || res.status}`);
  return json.result;
}

function fail(msg) {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

async function showInfo() {
  const me = await tg('getMe');
  const info = await tg('getWebhookInfo');
  console.log(`Bot: @${me.username}`);
  console.log(`Webhook: ${info.url || '(none)'}`);
  console.log(`Pending updates: ${info.pending_update_count}`);
  if (info.last_error_message) {
    console.log(`Last error: ${info.last_error_message} (${new Date(info.last_error_date * 1000).toISOString()})`);
  } else {
    console.log('Last error: none');
  }
}

if (process.argv.includes('--info')) {
  await showInfo();
  process.exit(0);
}

const base = (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || (env.APP_DOMAIN ? `https://${env.APP_DOMAIN.trim()}` : '')).replace(/\/+$/, '');
if (!base || base.includes('<') || base.includes('example.com')) fail('Set APP_DOMAIN (or PUBLIC_URL) in .env.');
const domain = base.replace(/^https:\/\//, '');
const rawSecret = env.TELEGRAM_WEBHOOK_SECRET || '';
if (rawSecret.length < 32) fail('TELEGRAM_WEBHOOK_SECRET must be 32+ random characters.');
// Same rule as the server (src/common/platform-env.ts): Telegram allows only A-Z a-z 0-9 _ -.
const { createHash } = await import('node:crypto');
const secret = /^[A-Za-z0-9_-]{1,256}$/.test(rawSecret) ? rawSecret : createHash('sha256').update(rawSecret).digest('hex');
const appUrl = env.TELEGRAM_MINI_APP_URL || base;
if (!appUrl.startsWith('https://')) fail('TELEGRAM_MINI_APP_URL must start with https://');

const webhookUrl = `https://${domain}/v1/telegram/webhook`;

// 1. The server must answer over HTTPS before Telegram will deliver to it.
try {
  const health = await fetch(`https://${domain}/health`);
  if (!health.ok) fail(`https://${domain}/health answered ${health.status}. Is the stack up and DNS pointing here?`);
  console.log(`✔ https://${domain}/health is reachable`);
} catch (err) {
  fail(`Cannot reach https://${domain}/health (${err.cause?.code || err.message}). Check DNS and that Caddy got a certificate: docker compose logs caddy`);
}

// 2. Webhook
await tg('setWebhook', {
  url: webhookUrl,
  secret_token: secret,
  allowed_updates: ['message', 'pre_checkout_query'],
  max_connections: 40,
});
console.log(`✔ Webhook set: ${webhookUrl}`);

// 3. Menu button that opens the Mini App
await tg('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Play', web_app: { url: appUrl } } });
console.log(`✔ Menu button opens ${appUrl}`);

// 4. Command list, per language
const commands = {
  en: [['start', 'Open the game'], ['pet', 'How your pets are doing'], ['help', 'Commands'], ['stop', 'Turn reminders off'], ['notify', 'Turn reminders on']],
  uz: [['start', "O'yinni ochish"], ['pet', 'Petlaringiz holati'], ['help', 'Buyruqlar'], ['stop', "Eslatmalarni o'chirish"], ['notify', 'Eslatmalarni yoqish']],
  ru: [['start', 'Открыть игру'], ['pet', 'Состояние питомцев'], ['help', 'Команды'], ['stop', 'Выключить напоминания'], ['notify', 'Включить напоминания']],
};
for (const [lang, list] of Object.entries(commands)) {
  const body = { commands: list.map(([command, description]) => ({ command, description })) };
  if (lang !== 'en') body.language_code = lang;
  await tg('setMyCommands', body);
}
console.log('✔ Commands set (en, uz, ru)');

await showInfo();
