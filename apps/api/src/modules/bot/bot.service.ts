import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  EXPEDITION_LOCATIONS,
  HUNGRY_THRESHOLD,
  UserStatus,
  calculateMood,
  projectPetNeeds,
} from '@glitch-pet/shared';
import { StoreService, UserRecord, parseSource } from '../../common/store.service';
import { TelegramGiftAdapter } from '../gifts/telegram-gift.adapter';
import { Lang, inviteLink, inviteShareUrl, toLang } from './invite';

const TEXT: Record<Lang, Record<string, string>> = {
  uz: {
    welcome:
      "<b>Salom, {name}!</b>\nKiber-petingiz sizni kutyapti.\n\n🍖 Uni boqing va u bilan o'ynang\n🎒 Ekspeditsiyaga yuboring, o'lja olib keladi\n⚔️ Arenada boshqa petlar bilan jang qiling\n🎁 Gift Coin yig'ib, Telegram sovg'asiga almashtiring\n\nBoshlash uchun pastdagi tugmani bosing 👇",
    welcome_back: '<b>Xush kelibsiz, {name}!</b>',
    invite_btn: "🎁 Do'stni taklif qilish",
    send_btn: "📨 Do'stga yuborish",
    copy_btn: '🔗 Havolani nusxalash',
    invite:
      "<b>Do'stlaringizni chaqiring!</b>\n\nDo'stingiz {n} ta ekspeditsiyani tugatganda:\n🧑 Sizga: +{spark} SPARK va +{dna} DNA\n🤝 Unga: +{fspark} SPARK va +{fdna} DNA\n\nTaklif qilingan: <b>{total}</b>, faol: <b>{active}</b>\n\nSizning havolangiz:\n<code>{link}</code>",
    friend_joined: "🎉 <b>{friend}</b> havolangiz orqali o'yinga qo'shildi! Birinchi ekspeditsiyasini tugatsa, ikkalangiz ham bonus olasiz.",
    friend_active: "🎁 <b>{friend}</b> ekspeditsiyani tugatdi. Sizga +{spark} SPARK va +{dna} DNA qo'shildi!",
    welcome_ref: "\n\n🎁 Do'stingiz sizni taklif qildi — birinchi ekspeditsiyadan keyin ikkalangiz ham bonus olasiz.",
    open: '🐾 O‘yinni ochish',
    help:
      "<b>Buyruqlar</b>\n/start — o'yinni ochish\n/pet — petlaringiz holati\n/invite — do'stni taklif qilish\n/stop — eslatmalarni o'chirish\n/notify — eslatmalarni yoqish",
    no_account: "Siz hali o'ynamagansiz. /start ni bosing va o'yinni oching.",
    pet_line: '{icon} <b>{name}</b> — {state}\n   🍖 {hunger}  😊 {joy}  ⚡ {energy}',
    state_home: 'uyda',
    state_sleep: 'uxlayapti',
    state_away: 'sayohatda ({min} daq.)',
    state_back: 'qaytdi, sovg‘ani oling!',
    stop: "Eslatmalar o'chirildi. Qayta yoqish uchun /notify.",
    notify: 'Eslatmalar yoqildi 🔔',
    back: "🎒 <b>{pet}</b> {place} sayohatidan qaytdi! Nima olib kelganini ko'ring.",
    hungry: "🍖 <b>{pet}</b> qorni ochdi va sizni sog'indi. Uni ovqatlantiring!",
    unknown: 'Tushunmadim 🙈 /help ni bosing.',
  },
  ru: {
    welcome:
      '<b>Привет, {name}!</b>\nВаш кибер-питомец уже ждёт.\n\n🍖 Кормите его и играйте с ним\n🎒 Отправляйте в экспедиции за добычей\n⚔️ Сражайтесь с другими питомцами на арене\n🎁 Копите Gift Coin и меняйте на подарки Telegram\n\nНажмите кнопку ниже, чтобы начать 👇',
    welcome_back: '<b>С возвращением, {name}!</b>',
    invite_btn: '🎁 Пригласить друга',
    send_btn: '📨 Отправить другу',
    copy_btn: '🔗 Скопировать ссылку',
    invite:
      '<b>Зовите друзей!</b>\n\nКогда друг завершит экспедиций: {n}\n🧑 Вам: +{spark} SPARK и +{dna} DNA\n🤝 Ему: +{fspark} SPARK и +{fdna} DNA\n\nПриглашено: <b>{total}</b>, активных: <b>{active}</b>\n\nВаша ссылка:\n<code>{link}</code>',
    friend_joined: '🎉 <b>{friend}</b> теперь в игре по вашей ссылке! После первой экспедиции друга вы оба получите бонус.',
    friend_active: '🎁 <b>{friend}</b>: экспедиция завершена. Вам начислено +{spark} SPARK и +{dna} DNA!',
    welcome_ref: '\n\n🎁 Вас пригласил друг — после первой экспедиции вы оба получите бонус.',
    open: '🐾 Открыть игру',
    help:
      '<b>Команды</b>\n/start — открыть игру\n/pet — состояние питомцев\n/invite — пригласить друга\n/stop — выключить напоминания\n/notify — включить напоминания',
    no_account: 'Вы ещё не играли. Нажмите /start и откройте игру.',
    pet_line: '{icon} <b>{name}</b> — {state}\n   🍖 {hunger}  😊 {joy}  ⚡ {energy}',
    state_home: 'дома',
    state_sleep: 'спит',
    state_away: 'в экспедиции ({min} мин.)',
    state_back: 'вернулся, заберите награду!',
    stop: 'Напоминания выключены. Включить снова: /notify.',
    notify: 'Напоминания включены 🔔',
    back: '🎒 <b>{pet}</b> вернулся из экспедиции «{place}»! Посмотрите, что он принёс.',
    hungry: '🍖 <b>{pet}</b> проголодался и скучает. Покормите его!',
    unknown: 'Не понял 🙈 Нажмите /help.',
  },
  en: {
    welcome:
      '<b>Hi, {name}!</b>\nYour cyber pet is waiting.\n\n🍖 Feed it and play with it\n🎒 Send it on expeditions for loot\n⚔️ Fight other pets in the arena\n🎁 Collect Gift Coins and swap them for Telegram gifts\n\nTap the button below to start 👇',
    welcome_back: '<b>Welcome back, {name}!</b>',
    invite_btn: '🎁 Invite a friend',
    send_btn: '📨 Send to a friend',
    copy_btn: '🔗 Copy link',
    invite:
      '<b>Bring your friends!</b>\n\nWhen a friend finishes {n} expedition(s):\n🧑 You get +{spark} SPARK and +{dna} DNA\n🤝 They get +{fspark} SPARK and +{fdna} DNA\n\nInvited: <b>{total}</b>, active: <b>{active}</b>\n\nYour link:\n<code>{link}</code>',
    friend_joined: '🎉 <b>{friend}</b> joined with your link! You both get a bonus after their first expedition.',
    friend_active: '🎁 <b>{friend}</b> finished an expedition. You got +{spark} SPARK and +{dna} DNA!',
    welcome_ref: '\n\n🎁 A friend invited you — you both get a bonus after your first expedition.',
    open: '🐾 Open game',
    help:
      '<b>Commands</b>\n/start — open the game\n/pet — how your pets are doing\n/invite — invite a friend\n/stop — turn reminders off\n/notify — turn reminders on',
    no_account: "You haven't played yet. Tap /start and open the game.",
    pet_line: '{icon} <b>{name}</b> — {state}\n   🍖 {hunger}  😊 {joy}  ⚡ {energy}',
    state_home: 'at home',
    state_sleep: 'sleeping',
    state_away: 'exploring ({min} min)',
    state_back: 'is back, collect the loot!',
    stop: 'Reminders are off. Turn them back on with /notify.',
    notify: 'Reminders are on 🔔',
    back: '🎒 <b>{pet}</b> is back from {place}! See what it found.',
    hungry: '🍖 <b>{pet}</b> is hungry and misses you. Time for a snack!',
    unknown: "I didn't get that 🙈 Try /help.",
  },
};

const PLACE_NAMES: Record<Lang, Record<string, string>> = {
  uz: {
    'sunny-meadow': "Quyoshli o'tloq",
    'whisper-woods': "Shivirlovchi o'rmon",
    'crystal-caves': "Billur g'orlar",
    'neon-ruins': 'Neon xarobalar',
  },
  ru: {
    'sunny-meadow': 'Солнечный луг',
    'whisper-woods': 'Шепчущий лес',
    'crystal-caves': 'Хрустальные пещеры',
    'neon-ruins': 'Неоновые руины',
  },
  en: {},
};

const HUNGER_REMINDER_INTERVAL_MS = 6 * 3600 * 1000;
/** Friend news older than this is not worth a message (and is never sent for old records). */
const FRIEND_NEWS_MAX_AGE_MS = 3600 * 1000;

function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Telegram bot: answers commands and sends care / expedition reminders.
 * Payments are still handled by GiftsController; everything else lands here.
 */
@Injectable()
export class BotService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BotService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly store: StoreService,
    private readonly telegram: TelegramGiftAdapter,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.BOT_REMINDERS === 'false') return;
    this.timer = setInterval(() => {
      this.runReminderTick().catch((err) => this.logger.error(`Reminder tick failed: ${err}`));
    }, 60_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private langFor(user?: UserRecord, telegramLang?: string): Lang {
    return toLang(user?.locale || telegramLang);
  }

  /** The game button and, for players, an invite button under it. */
  private openButton(lang: Lang, inviter?: UserRecord) {
    const url = process.env.TELEGRAM_MINI_APP_URL || 'https://app.glitchpet.game';
    const rows: Record<string, unknown>[][] = [[{ text: TEXT[lang].open, web_app: { url } }]];
    if (inviter) rows.push([{ text: TEXT[lang].invite_btn, url: inviteShareUrl(inviter, lang) }]);
    return { inline_keyboard: rows };
  }

  private async sendInvite(chatId: string, user: UserRecord, lang: Lang) {
    const t = TEXT[lang];
    const eco = this.store.economy;
    const refs = Array.from(this.store.referrals.values()).filter((r) => r.referrerId === user.id);
    const link = inviteLink(user);
    const caption = fill(t.invite, {
      n: eco.referralQualifyingExpeditions,
      spark: eco.referralRewardSpark,
      dna: eco.referralRewardDna,
      fspark: Math.round(eco.referralRewardSpark * 0.5),
      fdna: Math.round(eco.referralRewardDna * 0.5),
      total: refs.length,
      active: refs.filter((r) => r.isQualified).length,
      link,
    });
    await this.telegram.sendPhoto(chatId, `invite-${lang}`, caption, {
      inline_keyboard: [
        [{ text: t.send_btn, url: inviteShareUrl(user, lang) }],
        [{ text: t.copy_btn, copy_text: { text: link } }],
        ...this.openButton(lang).inline_keyboard,
      ],
    });
  }

  private placeName(lang: Lang, locationId: string): string {
    return (
      PLACE_NAMES[lang][locationId] ||
      EXPEDITION_LOCATIONS.find((l) => l.id === locationId)?.name ||
      locationId
    );
  }

  private findUser(telegramId: string): UserRecord | undefined {
    const id = this.store.usersByTelegramId.get(telegramId);
    return id ? this.store.users.get(id) : undefined;
  }

  // ==========================================================================
  // COMMANDS
  // ==========================================================================

  public async handleUpdate(update: any): Promise<{ handled: string }> {
    const message = update?.message;
    const text: string | undefined = message?.text;
    if (!message || typeof text !== 'string' || !message.chat?.id) return { handled: 'ignored' };
    // Only answer in private chats to avoid spamming groups.
    if (message.chat.type && message.chat.type !== 'private') return { handled: 'ignored' };

    const chatId = String(message.chat.id);
    const telegramId = String(message.from?.id ?? chatId);
    const user = this.findUser(telegramId);
    const lang = this.langFor(user, message.from?.language_code);
    const t = TEXT[lang];
    const [command, arg] = text.trim().split(/\s+/, 2);
    const cmd = command.split('@')[0].toLowerCase();

    switch (cmd) {
      case '/start': {
        const isRef = !!arg && /^ref_[A-Za-z0-9-]{3,32}$/.test(arg);
        // A new player is linked when the game opens; one who opened it first is linked here.
        const linked = isRef && !!user && this.store.linkReferral(user, arg);
        if (isRef && !user) this.store.pendingBotReferrals.set(telegramId, arg);
        if (parseSource(arg)) {
          if (user) this.store.setSource(user, arg);
          // A friend's invite is worth more to the player than an advert mark: keep it.
          else if (!this.store.pendingBotReferrals.has(telegramId)) this.store.pendingBotReferrals.set(telegramId, arg);
        }
        const name = escapeHtml(message.from?.first_name || 'friend');
        const body = user
          ? `${fill(t.welcome_back, { name })}\n\n${this.petStatusText(user, lang)}${linked ? t.welcome_ref : ''}`
          : fill(t.welcome, { name }) + (isRef ? t.welcome_ref : '');
        await this.telegram.sendPhoto(chatId, `welcome-${lang}`, body, this.openButton(lang, user));
        return { handled: 'start' };
      }
      case '/invite': {
        if (!user) await this.telegram.sendMessage(chatId, t.no_account, this.openButton(lang));
        else await this.sendInvite(chatId, user, lang);
        return { handled: 'invite' };
      }
      case '/help':
        await this.telegram.sendMessage(chatId, t.help, this.openButton(lang));
        return { handled: 'help' };
      case '/pet':
      case '/pets': {
        if (!user) {
          await this.telegram.sendMessage(chatId, t.no_account, this.openButton(lang));
          return { handled: 'pet' };
        }
        await this.telegram.sendMessage(chatId, this.petStatusText(user, lang), this.openButton(lang, user));
        return { handled: 'pet' };
      }
      case '/stop':
        if (user) user.botNotifications = false;
        await this.telegram.sendMessage(chatId, t.stop);
        return { handled: 'stop' };
      case '/notify':
        if (user) user.botNotifications = true;
        await this.telegram.sendMessage(chatId, t.notify);
        return { handled: 'notify' };
      default:
        await this.telegram.sendMessage(chatId, t.unknown);
        return { handled: 'unknown' };
    }
  }

  public petStatusText(user: UserRecord, lang: Lang, nowMs = Date.now()): string {
    const t = TEXT[lang];
    const pets = Array.from(this.store.pets.values()).filter((p) => p.userId === user.id);
    const lines = pets.map((pet) => {
      const needs = projectPetNeeds(pet, this.store.economy, nowMs);
      const mood = calculateMood(needs);
      const exp = Array.from(this.store.expeditions.values()).find(
        (e) => e.petId === pet.id && e.status === 'ACTIVE',
      );
      let state = pet.sleeping ? t.state_sleep : t.state_home;
      if (exp) {
        state =
          exp.endsAtMs > nowMs
            ? fill(t.state_away, { min: Math.ceil((exp.endsAtMs - nowMs) / 60_000) })
            : t.state_back;
      }
      const icon = mood >= 65 ? '😺' : mood >= 40 ? '🙂' : '😿';
      return fill(t.pet_line, {
        icon,
        name: escapeHtml(pet.nickname),
        state,
        hunger: Math.round(needs.hunger),
        joy: Math.round(needs.joy),
        energy: Math.round(needs.energy),
      });
    });
    return lines.join('\n\n');
  }

  // ==========================================================================
  // REMINDERS
  // ==========================================================================

  /** One reminder pass. Safe to call often: every reminder is sent at most once. */
  public async runReminderTick(nowMs = Date.now()): Promise<{ returned: number; hungry: number; friends: number }> {
    let returned = 0;
    let hungry = 0;

    for (const exp of this.store.expeditions.values()) {
      if (exp.status !== 'ACTIVE' || exp.returnNotified || exp.endsAtMs > nowMs) continue;
      exp.returnNotified = true;
      const user = this.store.users.get(exp.userId);
      if (!user || user.status === UserStatus.SUSPENDED) continue;
      const lang = this.langFor(user);
      const place = this.placeName(lang, exp.locationId);
      this.store.pushNotification(user.id, 'EXPEDITION_RETURNED', `${exp.petName} is back!`, `Back from ${place}.`);
      if (user.botNotifications) {
        await this.telegram.sendPhoto(
          user.telegramId,
          'back',
          fill(TEXT[lang].back, { pet: escapeHtml(exp.petName), place }),
          this.openButton(lang),
        );
      }
      returned += 1;
    }

    for (const user of this.store.users.values()) {
      if (!user.botNotifications || user.status === UserStatus.SUSPENDED) continue;
      if (nowMs - user.lastHungerReminderMs < HUNGER_REMINDER_INTERVAL_MS) continue;
      const hungryPet = Array.from(this.store.pets.values()).find(
        (p) =>
          p.userId === user.id &&
          p.awayUntilMs <= nowMs &&
          projectPetNeeds(p, this.store.economy, nowMs).hunger < HUNGRY_THRESHOLD,
      );
      if (!hungryPet) continue;
      user.lastHungerReminderMs = nowMs;
      const lang = this.langFor(user);
      await this.telegram.sendPhoto(
        user.telegramId,
        'hungry',
        fill(TEXT[lang].hungry, { pet: escapeHtml(hungryPet.nickname) }),
        this.openButton(lang),
      );
      hungry += 1;
    }

    const friends = await this.sendFriendNews(nowMs);
    return { returned, hungry, friends };
  }

  /** Tells players when an invited friend joins and when that friend earns them the bonus. */
  private async sendFriendNews(nowMs: number): Promise<number> {
    const fresh = (iso?: string) => !!iso && nowMs - Date.parse(iso) < FRIEND_NEWS_MAX_AGE_MS;
    let sent = 0;
    for (const ref of this.store.referrals.values()) {
      const active = ref.isQualified && !ref.activeNotified && fresh(ref.qualifiedAt);
      const joined = !ref.isQualified && !ref.joinNotified && fresh(ref.createdAt);
      if (!active && !joined) continue;
      if (active) ref.activeNotified = true;
      else ref.joinNotified = true;
      const user = this.store.users.get(ref.referrerId);
      if (!user || !user.botNotifications || user.status === UserStatus.SUSPENDED) continue;
      const lang = this.langFor(user);
      const text = fill(active ? TEXT[lang].friend_active : TEXT[lang].friend_joined, {
        friend: escapeHtml(ref.refereeName),
        spark: ref.rewardSparkPaid,
        dna: ref.rewardDnaPaid,
      });
      await this.telegram.sendMessage(user.telegramId, text, this.openButton(lang, user));
      sent += 1;
    }
    return sent;
  }
}
