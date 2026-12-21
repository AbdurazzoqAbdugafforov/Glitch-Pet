import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { CurrencyCode } from '@glitch-pet/shared';
import { LedgerService } from './common/ledger.service';
import { StoreService } from './common/store.service';
import { AuthService } from './modules/auth/auth.service';
import { BotService } from './modules/bot/bot.service';
import { EngagementService } from './modules/engagement/engagement.service';
import { GameService } from './modules/game/game.service';
import { GiftsService } from './modules/gifts/gifts.service';
import { TelegramGiftAdapter } from './modules/gifts/telegram-gift.adapter';

describe('Bot pictures, invites and hardening', () => {
  let store: StoreService;
  let ledger: LedgerService;
  let auth: AuthService;
  let game: GameService;
  let engagement: EngagementService;
  let gifts: GiftsService;
  let bot: BotService;
  let calls: { method: string; body: any }[];
  let answer: (method: string, body: any) => any;

  beforeEach(() => {
    process.env.SANDBOX_MODE = 'true';
    process.env.GIFT_PROVIDER_MODE = 'telegram';
    process.env.TELEGRAM_BOT_TOKEN = '123456:FAKE_FOR_THIS_TEST';
    process.env.TELEGRAM_BOT_USERNAME = 'TestPetBot';
    process.env.TELEGRAM_MINI_APP_URL = 'https://game.test';
    store = new StoreService();
    ledger = new LedgerService(store);
    auth = new AuthService(store, ledger, new JwtService({}));
    game = new GameService(store, ledger);
    const adapter = new TelegramGiftAdapter();
    engagement = new EngagementService(store, ledger, game, adapter);
    gifts = new GiftsService(store, ledger, adapter);
    bot = new BotService(store, adapter);
    calls = [];
    answer = (method) => ({ ok: true, result: method === 'sendPhoto' ? { photo: [{ file_id: 'small' }, { file_id: 'big' }] } : { id: 'msg1' } });
    vi.stubGlobal('fetch', async (url: string, init: any) => {
      const method = url.split('/').pop()!;
      const body = JSON.parse(init.body);
      calls.push({ method, body });
      return { json: async () => answer(method, body) };
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    process.env.GIFT_PROVIDER_MODE = 'sandbox';
    delete process.env.TELEGRAM_MINI_APP_URL;
    delete process.env.TELEGRAM_BOT_USERNAME;
  });

  const login = async (telegramId: string, referralCode?: string) =>
    (await auth.authenticateSandbox({ telegramId, username: `p${telegramId}`, displayName: `P <${telegramId}>`, referralCode })).user;
  const say = (id: number, text: string, lang = 'uz') =>
    bot.handleUpdate({ message: { chat: { id, type: 'private' }, from: { id, first_name: 'Ali <b>', language_code: lang }, text } });

  it('welcomes with a picture in the player language and reuses the uploaded file', async () => {
    await say(1, '/start');
    await say(2, '/start');
    expect(calls.map((c) => c.method)).toEqual(['sendPhoto', 'sendPhoto']);
    expect(calls[0].body.photo).toBe('https://game.test/bot/welcome-uz.jpg');
    expect(calls[0].body.caption).toContain('Salom, Ali &lt;b&gt;!');
    expect(calls[1].body.photo).toBe('big');
  });

  it('still answers in text when Telegram refuses the picture, but not when the player blocked the bot', async () => {
    answer = (m) => (m === 'sendPhoto' ? { ok: false, error_code: 400, description: 'wrong file' } : { ok: true });
    await say(1, '/start');
    expect(calls.map((c) => c.method)).toEqual(['sendPhoto', 'sendMessage']);
    calls = [];
    answer = () => ({ ok: false, error_code: 403, description: 'blocked' });
    await say(1, '/start');
    expect(calls).toHaveLength(1);
  });

  it('keeps every caption within Telegram limits', async () => {
    for (const [i, lang] of ['uz', 'ru', 'en'].entries()) {
      await say(10 + i, '/start ref_GP-ABC123', lang);
      const user = await login(String(20 + i));
      user.locale = lang as any;
      await say(20 + i, '/start', lang);
      await say(20 + i, '/invite', lang);
    }
    const photos = calls.filter((c) => c.method === 'sendPhoto');
    expect(photos).toHaveLength(9);
    for (const p of photos) {
      expect(p.body.caption.length).toBeLessThan(1024);
      expect(p.body.caption).not.toMatch(/\{\w+\}|undefined|NaN/);
    }
    expect(photos.at(-1)!.body.caption).toContain('https://t.me/TestPetBot?start=ref_GP-');
  });

  it('prepares a picture invite that carries the player link', async () => {
    const user = await login('30');
    expect(await engagement.prepareReferralShare(user.id)).toEqual({ messageId: 'msg1' });
    expect(calls[0].method).toBe('savePreparedInlineMessage');
    expect(calls[0].body.result.reply_markup.inline_keyboard[0][0].url).toContain(user.referralCode);
    answer = () => ({ ok: false, error_code: 400, description: 'no' });
    expect(await engagement.prepareReferralShare(user.id)).toEqual({ messageId: null });
  });

  it('tells the inviter once when a friend joins and once when the friend is active, never about old friends', async () => {
    const inviter = await login('40');
    const friend = await login('41', `ref_${inviter.referralCode}`);
    const ref = [...store.referrals.values()].find((r) => r.refereeId === friend.id)!;
    expect((await bot.runReminderTick()).friends).toBe(1);
    expect((await bot.runReminderTick()).friends).toBe(0);
    expect(calls.at(-1)!.body.text).toContain('P &lt;41&gt;');
    Object.assign(ref, { isQualified: true, qualifiedAt: new Date().toISOString(), rewardSparkPaid: 500, rewardDnaPaid: 5 });
    expect((await bot.runReminderTick()).friends).toBe(1);
    expect((await bot.runReminderTick()).friends).toBe(0);
    Object.assign(ref, { activeNotified: false, qualifiedAt: '2020-01-01T00:00:00.000Z' });
    expect((await bot.runReminderTick()).friends).toBe(0);
  });

  it('counts a friend who opened the game before the bot saw the invite link', async () => {
    const inviter = await login('80');
    store.users.get(inviter.id)!.createdAt = '2026-01-01T00:00:00.000Z';
    const friend = await login('81');
    await say(81, `/start ref_${inviter.referralCode}`);
    await say(81, `/start ref_${inviter.referralCode}`);
    const overview = engagement.getReferralOverview(inviter.id);
    expect(overview.totalInvited).toBe(1);
    expect(overview.referrals[0]).toMatchObject({ refereeId: friend.id, isQualified: false, expeditionsDone: 0 });
    expect(calls[0].body.caption).toContain('A friend invited you');

    // The bonus still needs the first expedition.
    const pet = game.getUserPets(friend.id)[0];
    const t0 = Date.now();
    const { expedition } = await game.startExpedition(friend.id, { petId: pet.id, locationId: 'sunny-meadow' }, t0);
    await game.claimExpedition(friend.id, expedition.id, t0 + 31 * 60_000);
    expect(engagement.getReferralOverview(inviter.id).qualifiedCount).toBe(1);
  });

  it('does not let old players, inviters or the player themselves be counted as invited', async () => {
    const first = await login('90');
    const second = await login('91');
    store.users.get(first.id)!.createdAt = new Date(Date.now() - 3600_000).toISOString();
    await say(90, `/start ref_${first.referralCode}`);
    await say(90, `/start ref_${second.referralCode}`); // joined before the "inviter"
    store.users.get(first.id)!.createdAt = '2026-01-01T00:00:00.000Z';
    store.users.get(second.id)!.createdAt = '2026-02-01T00:00:00.000Z';
    await say(91, `/start ref_${first.referralCode}`); // long-time player
    expect(store.referrals.size).toBe(0);
  });

  it('counts players per advert link', async () => {
    const inviter = await login('100');
    await say(101, '/start src_instagram');
    await say(102, '/start src_Instagram');
    await say(103, '/start src_<b>');
    await say(104, `/start ref_${inviter.referralCode}`);
    await say(104, '/start src_instagram');
    for (const id of ['101', '103', '104']) await login(id);
    expect(store.sourceStats()).toEqual([{ source: 'instagram', notOpened: 1, joined: 1, played: 0, returned: 0 }]);
    expect(store.referrals.size).toBe(1);

    // Opened the game before the bot saw the link: counted. A long-time player: not.
    await login('105');
    await say(105, '/start src_instagram');
    inviter.createdAt = '2026-01-01T00:00:00.000Z';
    await say(100, '/start src_instagram');
    expect(store.sourceStats()[0].joined).toBe(2);
  });

  it('charges for every purchase, even several in the same millisecond', async () => {
    const user = await login('50');
    const wallet = store.getWallet(user.id, CurrencyCode.SPARK);
    const item = store.eggCatalog.find((e) => e.costCurrency === CurrencyCode.SPARK)!;
    wallet.available = item.costAmount * 2;
    vi.useFakeTimers({ toFake: ['Date'] });
    const results = await Promise.allSettled([1, 2, 3].map(() => game.buyEgg(user.id, item.tier)));
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    expect(wallet.available).toBe(0);
  });

  it('refuses unknown battle options and leaves the pet unharmed', async () => {
    const user = await login('60');
    for (const bad of [{ tier: 'constructor' }, { stance: 'constructor' }, { tier: 'X' }]) {
      await expect(engagement.fightPvP(user.id, bad as any)).rejects.toThrow('INVALID_');
    }
    expect(Number.isFinite(game.getUserPets(user.id)[0].energy)).toBe(true);
  });

  it('does not refund a gift when Telegram gave no answer', async () => {
    const gift = [...store.gifts.values()][0];
    Object.assign(gift, { telegramGiftId: 'g1', fulfillmentMode: 'TELEGRAM_GIFT_API' });
    const user = await login('70');
    const order: any = { id: 'o1', idempotencyKey: 'k', userId: user.id, giftId: gift.id, giftName: gift.name, status: 'COINS_RESERVED', paymentAmount: 5 };
    answer = () => {
      throw new Error('timeout');
    };
    await gifts.executeGiftDelivery(order);
    expect(order.status).toBe('PROCESSING');
    expect(calls.map((c) => c.method)).toEqual(['sendGift']);
  });

  it('drops demo staff accounts in production', () => {
    const env = { ...process.env };
    expect(store.adminUsers.size).toBeGreaterThan(1);
    process.env.NODE_ENV = 'production';
    process.env.SANDBOX_MODE = 'false';
    store.removeDemoAdmins();
    Object.assign(process.env, { NODE_ENV: env.NODE_ENV, SANDBOX_MODE: env.SANDBOX_MODE });
    expect([...store.adminUsers.keys()]).toEqual(['adm_super']);
  });
});
