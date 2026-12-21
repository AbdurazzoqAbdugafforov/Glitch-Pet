import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { publicUrl, telegramWebhookSecret } from '../../common/platform-env';

const COMMANDS: Record<string, [string, string][]> = {
  en: [['start', 'Open the game'], ['pet', 'How your pets are doing'], ['invite', 'Invite a friend'], ['help', 'Commands'], ['stop', 'Turn reminders off'], ['notify', 'Turn reminders on']],
  uz: [['start', "O'yinni ochish"], ['pet', 'Petlaringiz holati'], ['invite', "Do'stni taklif qilish"], ['help', 'Buyruqlar'], ['stop', "Eslatmalarni o'chirish"], ['notify', 'Eslatmalarni yoqish']],
  ru: [['start', 'Открыть игру'], ['pet', 'Состояние питомцев'], ['invite', 'Пригласить друга'], ['help', 'Команды'], ['stop', 'Выключить напоминания'], ['notify', 'Включить напоминания']],
};

/** Shown in an empty chat before the player presses Start, and on the bot's profile. */
const ABOUT: Record<string, { description: string; short: string }> = {
  en: {
    description: 'Raise a cyber pet, send it on expeditions, fight in the arena and collect Gift Coins.\n\nPress Start 👇',
    short: 'Raise a cyber pet, explore, fight and collect gifts.',
  },
  uz: {
    description: "Kiber-pet boqing, uni ekspeditsiyaga yuboring, arenada jang qiling va Gift Coin yig'ing.\n\nStart tugmasini bosing 👇",
    short: "Kiber-pet boqing, sayohat qiling, jang qiling va sovg'a yig'ing.",
  },
  ru: {
    description: 'Растите кибер-питомца, отправляйте его в экспедиции, сражайтесь на арене и копите Gift Coin.\n\nНажмите Start 👇',
    short: 'Растите кибер-питомца, исследуйте, сражайтесь и собирайте подарки.',
  },
};

/**
 * On boot in production, points the bot at this server: webhook (with secret),
 * the "Play" menu button that opens the Mini App, and the command list.
 * Needs no shell, so it works on hosts without one (Render free plan).
 * Turn off with TELEGRAM_AUTO_SETUP=false. Failures are logged, never fatal.
 */
@Injectable()
export class TelegramSetupService implements OnApplicationBootstrap {
  private readonly logger = new Logger(TelegramSetupService.name);

  onApplicationBootstrap() {
    const env = process.env;
    if (env.NODE_ENV !== 'production' || env.TELEGRAM_AUTO_SETUP === 'false') return;
    const token = env.TELEGRAM_BOT_TOKEN || '';
    if (token && !token.includes('REPLACE_WITH_REAL_BOT_TOKEN')) {
      // Referral links are t.me/<bot>?start=ref_...: take the bot's real username
      // from Telegram, so a missing or wrong TELEGRAM_BOT_USERNAME cannot break them.
      void this.syncBotUsername(token).catch((err) => this.logger.error(`getMe failed: ${err?.message ?? err}`));
    }
    const base = publicUrl() || (env.APP_DOMAIN ? `https://${env.APP_DOMAIN}` : undefined);
    if (!token || token.includes('REPLACE_WITH_REAL_BOT_TOKEN') || !base?.startsWith('https://')) {
      this.logger.warn('Telegram auto-setup skipped: needs TELEGRAM_BOT_TOKEN and an https PUBLIC_URL / RENDER_EXTERNAL_URL / APP_DOMAIN.');
      return;
    }
    // Do not hold up startup.
    void this.run(token, base).catch((err) => this.logger.error(`Telegram auto-setup failed: ${err?.message ?? err}`));
  }

  private async call(token: string, method: string, body: Record<string, unknown>) {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json: any = await res.json();
    if (!json.ok) throw new Error(`${method}: ${json.description || res.status}`);
    return json.result;
  }

  private async syncBotUsername(token: string) {
    const me = await this.call(token, 'getMe', {});
    if (!me?.username) return;
    const configured = (process.env.TELEGRAM_BOT_USERNAME || '').replace(/^@/, '');
    if (configured.toLowerCase() !== String(me.username).toLowerCase()) {
      this.logger.warn(`TELEGRAM_BOT_USERNAME was "${configured || '(unset)'}"; using the bot's real username "${me.username}" for invite links.`);
    }
    process.env.TELEGRAM_BOT_USERNAME = me.username;
  }

  private async run(token: string, base: string) {
    const webhookUrl = `${base}/v1/telegram/webhook`;
    const appUrl = process.env.TELEGRAM_MINI_APP_URL || base;
    const secret = telegramWebhookSecret();

    const info = await this.call(token, 'getWebhookInfo', {});
    await this.call(token, 'setWebhook', {
      url: webhookUrl,
      ...(secret ? { secret_token: secret } : {}),
      allowed_updates: ['message', 'pre_checkout_query'],
      max_connections: 40,
    });
    this.logger.log(`Webhook ${info.url === webhookUrl ? 'refreshed' : 'set'}: ${webhookUrl}`);

    await this.call(token, 'setChatMenuButton', {
      menu_button: { type: 'web_app', text: 'Play', web_app: { url: appUrl } },
    });
    for (const [lang, list] of Object.entries(COMMANDS)) {
      await this.call(token, 'setMyCommands', {
        commands: list.map(([command, description]) => ({ command, description })),
        ...(lang === 'en' ? {} : { language_code: lang }),
      });
    }
    // Only fills in what is empty: texts written in @BotFather stay.
    for (const [lang, about] of Object.entries(ABOUT)) {
      const language_code = lang === 'en' ? '' : lang;
      const now = await this.call(token, 'getMyDescription', { language_code });
      if (!now.description) await this.call(token, 'setMyDescription', { description: about.description, language_code });
      const nowShort = await this.call(token, 'getMyShortDescription', { language_code });
      if (!nowShort.short_description) {
        await this.call(token, 'setMyShortDescription', { short_description: about.short, language_code });
      }
    }
    this.logger.log(`Menu button opens ${appUrl}; commands set (en, uz, ru).`);
    if (info.last_error_message) this.logger.warn(`Telegram's last webhook error before this boot: ${info.last_error_message}`);
  }
}
