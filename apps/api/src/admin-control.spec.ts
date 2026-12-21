import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { AdminRoleCode, CurrencyCode, ROLE_PERMISSIONS, RedemptionStatus, UserStatus } from '@glitch-pet/shared';
import { PlayerAuthGuard } from './common/auth.guard';
import { LedgerService } from './common/ledger.service';
import { AdminUserRecord, StoreService } from './common/store.service';
import { AdminService } from './modules/admin/admin.service';
import { AuthService } from './modules/auth/auth.service';
import { EngagementService } from './modules/engagement/engagement.service';
import { GameService } from './modules/game/game.service';
import { GiftsService } from './modules/gifts/gifts.service';
import { TelegramGiftAdapter } from './modules/gifts/telegram-gift.adapter';

describe('Admin control: missions, players, gifts, sponsors', () => {
  let store: StoreService;
  let ledger: LedgerService;
  let jwt: JwtService;
  let auth: AuthService;
  let gifts: GiftsService;
  let engagement: EngagementService;
  let admin: AdminService;
  let boss: AdminUserRecord;

  beforeEach(() => {
    process.env.SANDBOX_MODE = 'true';
    process.env.GIFT_PROVIDER_MODE = 'sandbox';
    process.env.TELEGRAM_BOT_TOKEN = '123456:TEST_BOT_TOKEN_FOR_VITEST';
    store = new StoreService();
    ledger = new LedgerService(store);
    jwt = new JwtService({});
    auth = new AuthService(store, ledger, jwt);
    const adapter = new TelegramGiftAdapter();
    gifts = new GiftsService(store, ledger, adapter);
    engagement = new EngagementService(store, ledger, new GameService(store, ledger), adapter);
    admin = new AdminService(store, ledger, gifts, adapter);
    boss = store.adminUsers.get('adm_super')!;
  });

  const player = async (telegramId: string) =>
    (await auth.authenticateSandbox({ telegramId, username: `p${telegramId}` })).user;

  const tapMission = (over: Record<string, unknown> = {}) => ({
    type: 'DAILY',
    title: { uz: 'Tangani bosing', en: 'Tap it' },
    description: { uz: '10 marta' },
    rewardCurrency: 'SPARK',
    rewardAmount: 300,
    bonusDna: 0,
    verificationMethod: 'AUTOMATIC_GAME_STATE',
    metric: 'dailyTaps',
    target: 10,
    ...over,
  });

  /** A gift with no requirements, ordered and paid for, waiting for manual delivery. */
  const paidManualOrder = async (telegramId: string) => {
    const user = await player(telegramId);
    const gift = admin.createGift(boss, {
      name: 'Test Bear', description: '', category: 'RARE', imageKey: 'cyber-bear', giftCoinPrice: 40,
      starsCommission: 25, procurementCostStars: 15, fulfillmentMode: 'MANUAL_FULFILLMENT', telegramGiftId: null,
      remainingStock: 5, isEnabled: true,
      requirements: { minQualifiedReferrals: 0, minPetLevel: 0, minEvolutionStage: 0, minBattlesWon: 0, minLoginStreak: 0 },
    });
    await admin.adjustUserBalance(boss, {
      userId: user.id, currency: 'GIFT_CREDITS', amount: 100, reason: 'test balance', idempotencyKey: `seed_${user.id}`,
    });
    const { redemption } = await gifts.initiateRedemption(user.id, {
      giftId: gift.id, idempotencyKey: `order_${user.id}`, acceptStarsCommission: true,
    });
    await gifts.handleSuccessfulStarPayment({
      invoicePayload: redemption.invoicePayload, telegramPaymentChargeId: `ch_${user.id}`,
      totalAmountStars: redemption.starsCommission, currency: 'XTR',
    });
    expect(redemption.status).toBe(RedemptionStatus.PROCESSING);
    return { user, gift, order: redemption, wallet: store.getWallet(user.id, CurrencyCode.GIFT_CREDITS) };
  };

  it('a mission created by an admin can really be completed and pays once per period', async () => {
    const user = await player('5001');
    const m = admin.createMission(boss, tapMission());
    await expect(engagement.verifyAndClaimMission(user.id, m.id)).rejects.toThrow(/REQUIREMENT_NOT_MET:0\/10/);
    store.rollActivityPeriods(user);
    user.daily.taps = 10;
    const before = store.getWallet(user.id, CurrencyCode.SPARK).available;
    await engagement.verifyAndClaimMission(user.id, m.id);
    expect(store.getWallet(user.id, CurrencyCode.SPARK).available).toBe(before + 300);
    await expect(engagement.verifyAndClaimMission(user.id, m.id)).rejects.toThrow(/MISSION_ALREADY_COMPLETED/);
    expect(admin.listMissions().find((x) => x.id === m.id)!.realCompletions).toBe(1);
  });

  it('refuses mission forms that could not work or could be farmed', () => {
    const bad = (over: Record<string, unknown>, err: RegExp) =>
      expect(() => admin.createMission(boss, tapMission(over))).toThrow(err);
    bad({ title: {} }, /TITLE_REQUIRED/);
    bad({ metric: undefined }, /METRIC_REQUIRED/);
    bad({ metric: 'minReferrals' }, /METRIC_DOES_NOT_FIT_DAILY/);
    bad({ metric: 'weeklyWins' }, /METRIC_DOES_NOT_FIT_DAILY/);
    bad({ rewardAmount: -5 }, /rewardAmount/);
    bad({ verificationMethod: 'TELEGRAM_CHANNEL_MEMBER' }, /CHANNEL_REQUIRED/);
    bad({ verificationMethod: 'MANUAL_REVIEW', url: 'http://insecure.test' }, /url/);
  });

  it('edits a built-in mission without losing the other languages, and pauses it', async () => {
    const user = await player('5002');
    admin.updateMission(boss, 'mis_daily_taps', tapMission({ title: { uz: 'Yangi nom' }, description: {}, target: 70 }));
    const seen = engagement.listMissions(user.id).find((m) => m.id === 'mis_daily_taps')!;
    expect(seen.titleI18n).toEqual({ uz: 'Yangi nom' });
    expect(seen.titleKey).toBe('missions.daily_taps.title');
    expect(seen.target).toBe(70);
    admin.setMissionStatus(boss, 'mis_daily_taps', 'PAUSED');
    expect(engagement.listMissions(user.id).some((m) => m.id === 'mis_daily_taps')).toBe(false);
  });

  it('a deleted built-in mission stays deleted after a restart', () => {
    admin.deleteMission(boss, 'mis_daily_taps');
    expect(store.missions.has('mis_daily_taps')).toBe(false);
    const restarted = new StoreService();
    expect(restarted.missions.has('mis_daily_taps')).toBe(true); // the code seeds it again
    for (const id of store.deletedCatalogIds) restarted.deletedCatalogIds.add(id); // loaded from the database
    restarted.applyCatalogDeletions();
    expect(restarted.missions.has('mis_daily_taps')).toBe(false);
  });

  it('removes the invented TON Arcade partner from a database that still holds it', () => {
    expect(store.sponsors.size).toBe(0);
    store.sponsors.set('spon_ton_arcade', { id: 'spon_ton_arcade', spentUsd: 640 } as any);
    store.missions.set('mis_sponsor_offerwall', { id: 'mis_sponsor_offerwall' } as any);
    Object.assign(store.missions.get('mis_sponsor_channel')!, { sponsorName: 'TON Arcade Labs', sponsorCampaignId: 'spon_ton_arcade' });
    store.applyCatalogDeletions();
    expect(store.sponsors.size).toBe(0);
    expect(store.missions.has('mis_sponsor_offerwall')).toBe(false);
    expect(store.missions.get('mis_sponsor_channel')!.sponsorName).toBeUndefined();
    expect(admin.getOverview().finance.sponsorRevenueUsd).toBe(0);
    expect(store.auditLogs[0].after).toEqual({ conversionsReceived: 0 });
    store.applyCatalogDeletions();
    expect(store.auditLogs.filter((l) => l.action === 'DEMO_SPONSOR_REMOVED')).toHaveLength(1);
  });

  it('a blocked player is refused everywhere and hidden from the leaderboard until unblocked', async () => {
    const user = await player('5003');
    const token = auth.issuePlayerTokens(user, true).accessToken;
    const guard = new PlayerAuthGuard(jwt, store);
    const ctx = { switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: `Bearer ${token}` } }) }) } as any;
    const onBoard = () => engagement.getLeaderboard().some((r) => r.userId === user.id);
    expect(guard.canActivate(ctx)).toBe(true);
    expect(onBoard()).toBe(true);

    expect(() => admin.updateUserStatus(boss, user.id, UserStatus.SUSPENDED, 'x')).toThrow(/REASON_REQUIRED/);
    expect(() => admin.updateUserStatus(boss, user.id, 'NONSENSE' as any, 'cheating')).toThrow(/INVALID_USER_STATUS/);
    admin.updateUserStatus(boss, user.id, UserStatus.SUSPENDED, 'cheating');
    expect(() => guard.canActivate(ctx)).toThrow(/ACCOUNT_SUSPENDED/);
    await expect(player('5003')).rejects.toThrow(/ACCOUNT_SUSPENDED/);
    expect(onBoard()).toBe(false);

    admin.updateUserStatus(boss, user.id, UserStatus.ACTIVE, 'appeal accepted');
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('a restricted player can play but cannot redeem gifts', async () => {
    const user = await player('5004');
    admin.updateUserStatus(boss, user.id, UserStatus.RESTRICTED, 'under review');
    await expect(player('5004')).resolves.toBeTruthy();
    await expect(
      gifts.initiateRedemption(user.id, { giftId: 'gift_cyber_bear', idempotencyKey: 'restricted_1', acceptStarsCommission: true }),
    ).rejects.toThrow(/ACCOUNT_RESTRICTED/);
  });

  it('deleting a player removes their data, keeps the money history, and a return starts from zero', async () => {
    const friend = await player('5005');
    const { user } = await auth.authenticateSandbox({ telegramId: '5006', username: 'gone', referralCode: friend.referralCode });
    await admin.adjustUserBalance(boss, { userId: user.id, currency: 'SPARK', amount: 9000, reason: 'test balance', idempotencyKey: 'del_seed_1' });
    const ledgerRows = store.ledgerEntries.filter((e) => e.userId === user.id).length;

    await expect(admin.deleteUser(boss, user.id, '')).rejects.toThrow(/REASON_REQUIRED/);
    await admin.deleteUser(boss, user.id, 'asked to be removed');

    expect(store.users.has(user.id)).toBe(false);
    for (const c of ['wallets', 'pets', 'userEggs', 'expeditions'] as const) {
      expect(Array.from<{ userId: string }>(store[c].values()).some((r) => r.userId === user.id)).toBe(false);
    }
    expect(store.notifications.some((n) => n.userId === user.id)).toBe(false);
    expect(store.ledgerEntries.filter((e) => e.userId === user.id)).toHaveLength(ledgerRows);
    expect(Array.from(store.referrals.values()).filter((r) => r.referrerId === friend.id)).toHaveLength(1);
    expect(store.auditLogs[0]).toMatchObject({ action: 'USER_DELETED', reason: 'asked to be removed' });

    const back = await player('5006');
    expect(back.id).not.toBe(user.id);
    expect(store.getWallet(back.id, CurrencyCode.SPARK).available).toBe(1200);
  });

  it('manual delivery takes the reserved Gift Coins; an open order protects the player and the gift', async () => {
    const { user, gift, order, wallet } = await paidManualOrder('5007');
    expect([wallet.available, wallet.reserved]).toEqual([60, 40]);
    await expect(admin.deleteUser(boss, user.id, 'cleanup')).rejects.toThrow(/USER_HAS_OPEN_ORDERS/);
    expect(() => admin.deleteGift(boss, gift.id)).toThrow(/GIFT_HAS_OPEN_ORDERS/);

    await admin.fulfillManualOrder(boss, order.id, 'sent by hand');
    expect([wallet.available, wallet.reserved]).toEqual([60, 0]);
    expect(gift.reservedStock).toBe(0);
    await expect(admin.fulfillManualOrder(boss, order.id, '')).rejects.toThrow(/ORDER_NOT_IN_PROCESSING_STATE/);
    admin.deleteGift(boss, gift.id);
    await admin.deleteUser(boss, user.id, 'cleanup');
  });

  it('rejecting an order returns the coins, the stock and the Stars', async () => {
    const { gift, order, wallet } = await paidManualOrder('5008');
    await admin.rejectOrder(boss, order.id, 'gift not available');
    expect([wallet.available, wallet.reserved]).toEqual([100, 0]);
    expect([gift.remainingStock, gift.reservedStock]).toEqual([5, 0]);
    expect(order.status).toBe(RedemptionStatus.REFUNDED);
    expect(Array.from(store.starPayments.values()).find((p) => p.redemptionId === order.id)!.status).toBe('REFUNDED');
  });

  it('shows a sponsor secret only once and keeps a sponsor that still has missions', () => {
    const { sponsor, webhookSecret } = admin.createSponsor(boss, { name: 'Real Co', websiteUrl: 'https://real.test' });
    expect(webhookSecret).toHaveLength(64);
    expect(JSON.stringify(admin.listSponsors())).not.toContain(webhookSecret);
    expect(JSON.stringify(store.auditLogs)).not.toContain(webhookSecret);
    const m = admin.createMission(boss, tapMission({ type: 'SPONSORED', verificationMethod: 'SIGNED_WEBHOOK_CONVERSION', sponsorId: sponsor.id }));
    expect(() => admin.deleteSponsor(boss, sponsor.id)).toThrow(/SPONSOR_HAS_MISSIONS/);
    admin.deleteMission(boss, m.id);
    admin.deleteSponsor(boss, sponsor.id);
    expect(admin.listSponsors()).toEqual([]);
  });

  it('only owner-level roles may delete players', () => {
    const can = (r: AdminRoleCode) => ROLE_PERMISSIONS[r].includes('users:delete');
    expect([can(AdminRoleCode.SUPER_ADMIN), can(AdminRoleCode.ADMIN)]).toEqual([true, true]);
    expect([can(AdminRoleCode.MODERATOR), can(AdminRoleCode.FINANCE_MANAGER), can(AdminRoleCode.SUPPORT_AGENT)]).toEqual([false, false, false]);
  });
});

describe('Channel missions', () => {
  const BOT = 123456;
  let engagement: EngagementService;
  let admin: AdminService;
  let store: StoreService;
  let userId: string;
  /** Telegram's answers by user id. */
  let telegram: Record<number, object>;
  const failed = (description: string) => ({ ok: false, error_code: 400, description: `Bad Request: ${description}` });
  const as = (status: string, more = {}) => ({ ok: true, result: { status, ...more } });

  beforeEach(async () => {
    process.env.SANDBOX_MODE = 'true';
    store = new StoreService();
    const ledger = new LedgerService(store);
    const adapter = new TelegramGiftAdapter();
    engagement = new EngagementService(store, ledger, new GameService(store, ledger), adapter);
    admin = new AdminService(store, ledger, new GiftsService(store, ledger, adapter), adapter);
    userId = (await new AuthService(store, ledger, new JwtService({})).authenticateSandbox({ telegramId: '7001', username: 'p' })).user.id;
    process.env.GIFT_PROVIDER_MODE = 'telegram';
    process.env.TELEGRAM_BOT_TOKEN = `${BOT}:FAKE_FOR_THIS_TEST`;
    telegram = { [BOT]: as('administrator'), 7001: as('member') };
    vi.stubGlobal('fetch', async (_url: string, init: any) => ({ json: async () => telegram[JSON.parse(init.body).user_id] }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env.GIFT_PROVIDER_MODE = 'sandbox';
  });

  const claim = () => engagement.verifyAndClaimMission(userId, 'mis_sponsor_channel');
  const form = (chatId: string, url?: string) => ({
    type: 'SPONSORED', title: { uz: 'Kanal' }, description: {}, rewardCurrency: 'SPARK', rewardAmount: 10, bonusDna: 0,
    verificationMethod: 'TELEGRAM_CHANNEL_MEMBER', chatId, url,
  });

  it('pays a subscriber, also one with limited rights', async () => {
    telegram[7001] = as('restricted', { is_member: true });
    await expect(claim()).resolves.toBeTruthy();
  });

  it('asks a player who has not joined to join', async () => {
    for (const answer of [as('left'), failed('user not found')]) {
      telegram[7001] = answer;
      await expect(claim()).rejects.toThrow('TELEGRAM_CHANNEL_MEMBERSHIP_NOT_VERIFIED');
    }
  });

  it('does not blame the player when the bot cannot check the channel', async () => {
    telegram[7001] = failed('member list is inaccessible');
    telegram[BOT] = failed('member list is inaccessible');
    await expect(claim()).rejects.toThrow('CHANNEL_CHECK_UNAVAILABLE');
    expect(await admin.missionChannelStatus('mis_sponsor_channel')).toEqual({ problem: 'CHANNEL_BOT_NOT_ADMIN' });
    await expect(admin.requireWorkingChannel(form('@mychannel'))).rejects.toThrow('CHANNEL_BOT_NOT_ADMIN');
    telegram[BOT] = failed('chat not found');
    await expect(admin.requireWorkingChannel(form('@mychannel'))).rejects.toThrow('CHANNEL_NOT_FOUND');
  });

  it('keeps the link on the same channel the bot checks', async () => {
    const boss = store.adminUsers.get('adm_super')!;
    const m = admin.updateMission(boss, 'mis_sponsor_channel', form('https://t.me/mychannel', 'https://t.me/GlitchPetOfficial'));
    expect(m.verificationConfig).toEqual({ chatId: '@mychannel', url: 'https://t.me/mychannel' });
    (m.verificationConfig as any).url = 'https://t.me/another';
    expect(await admin.missionChannelStatus(m.id)).toEqual({ problem: 'CHANNEL_LINK_MISMATCH' });
  });
});
