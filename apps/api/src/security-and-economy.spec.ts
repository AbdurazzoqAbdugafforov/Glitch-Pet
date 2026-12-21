import { describe, expect, it, beforeEach } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import crypto from 'node:crypto';
import {
  AdminRoleCode,
  CurrencyCode,
  EXPEDITION_LOCATIONS,
  RedemptionStatus,
  ROLE_PERMISSIONS,
  calculateMood,
  projectPetNeeds,
} from '@glitch-pet/shared';
import {
  signTelegramInitData,
  validateTelegramInitData,
} from './common/crypto';
import { StoreService, disableWeakSponsorSecrets } from './common/store.service';
import { LedgerService } from './common/ledger.service';
import { AuthService } from './modules/auth/auth.service';
import { GameService } from './modules/game/game.service';
import { TelegramGiftAdapter } from './modules/gifts/telegram-gift.adapter';
import { GiftsService } from './modules/gifts/gifts.service';
import { EngagementService } from './modules/engagement/engagement.service';
import { AdminService } from './modules/admin/admin.service';
import { BotService } from './modules/bot/bot.service';

describe('GLITCH PET — Critical Security, Economy & Concurrency Suite', () => {
  const TEST_BOT_TOKEN = '123456:TEST_BOT_TOKEN_FOR_VITEST';
  let store: StoreService;
  let ledger: LedgerService;
  let jwt: JwtService;
  let auth: AuthService;
  let game: GameService;
  let adapter: TelegramGiftAdapter;
  let gifts: GiftsService;
  let engagement: EngagementService;
  let admin: AdminService;

  beforeEach(() => {
    process.env.SANDBOX_MODE = 'true';
    process.env.GIFT_PROVIDER_MODE = 'sandbox';
    process.env.TELEGRAM_BOT_TOKEN = TEST_BOT_TOKEN;
    store = new StoreService();
    ledger = new LedgerService(store);
    jwt = new JwtService({ secret: 'test-jwt-secret' });
    auth = new AuthService(store, ledger, jwt);
    game = new GameService(store, ledger);
    adapter = new TelegramGiftAdapter();
    gifts = new GiftsService(store, ledger, adapter);
    engagement = new EngagementService(store, ledger, game, adapter);
    admin = new AdminService(store, ledger, gifts, adapter);
  });

  /** A partner with one webhook mission, set up the way an admin does it. */
  const addTestSponsor = () => {
    const by = store.adminUsers.get('adm_super')!;
    const { sponsor } = admin.createSponsor(by, { name: 'Test Partner', websiteUrl: 'https://partner.test' });
    const mission = admin.createMission(by, {
      type: 'SPONSORED',
      title: { en: 'Partner quest' },
      description: {},
      rewardCurrency: 'GIFT_CREDITS',
      rewardAmount: 25,
      verificationMethod: 'SIGNED_WEBHOOK_CONVERSION',
      sponsorId: sponsor.id,
    });
    return { sponsor: store.sponsors.get(sponsor.id)!, missionId: mission.id };
  };

  it('1. User cannot spend more SPARK than available (and negative balance is impossible)', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '1001', username: 'alice' });
    const wal = store.getWallet(user.id, CurrencyCode.SPARK);
    expect(wal.available).toBe(1200);

    await expect(
      ledger.debit({
        idempotencyKey: 'overspend_1',
        userId: user.id,
        currency: CurrencyCode.SPARK,
        type: 'PET_UPGRADE',
        amount: 5000,
        source: `wallet:${user.id}:SPARK`,
        destination: 'sink',
      }),
    ).rejects.toThrow(/INSUFFICIENT_SPARK/);

    expect(store.getWallet(user.id, CurrencyCode.SPARK).available).toBe(1200);
  });

  // Helper to satisfy Cyber Bear viral & progression requirements in tests
  const unlockCyberBearRequirements = (userId: string) => {
    const user = store.users.get(userId)!;
    user.battlesWon = 5;
    user.loginStreak = 5;
    const pet = game.getUserPets(userId)[0];
    if (pet) pet.level = 6;
    for (let i = 1; i <= 5; i++) {
      const refId = `ref_test_${userId}_${i}`;
      store.referrals.set(refId, {
        id: refId,
        referrerId: userId,
        refereeId: `fake_friend_${i}`,
        refereeName: `Friend ${i}`,
        isQualified: true,
        qualifiedAt: new Date().toISOString(),
        rewardSparkPaid: 1500,
        rewardDnaPaid: 25,
        createdAt: new Date().toISOString(),
      });
    }
  };

  it('2. Two simultaneous gift redemptions cannot double-spend Gift Coins', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '1002', username: 'bob' });
    unlockCyberBearRequirements(user.id);
    // Credit exactly enough Gift Coins for ONE Cyber Bear (150 GIFT_CREDITS)
    await ledger.credit({
      idempotencyKey: 'seed_bob_gc',
      userId: user.id,
      currency: CurrencyCode.GIFT_CREDITS,
      type: 'ADMIN_ADJUSTMENT',
      amount: 150,
      source: 'test',
      destination: `wallet:${user.id}:GIFT_CREDITS`,
    });
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).available).toBe(150);

    const results = await Promise.allSettled([
      gifts.initiateRedemption(user.id, {
        giftId: 'gift_cyber_bear',
        idempotencyKey: 'concurrent_key_A',
        acceptStarsCommission: true,
      }),
      gifts.initiateRedemption(user.id, {
        giftId: 'gift_cyber_bear',
        idempotencyKey: 'concurrent_key_B',
        acceptStarsCommission: true,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).available).toBe(0);
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).reserved).toBe(150);
  });

  it('3. Duplicate Telegram payment callback cannot double-deliver or double-deduct', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '1003', username: 'carol' });
    unlockCyberBearRequirements(user.id);
    await ledger.credit({
      idempotencyKey: 'seed_carol',
      userId: user.id,
      currency: CurrencyCode.GIFT_CREDITS,
      type: 'ADMIN_ADJUSTMENT',
      amount: 200,
      source: 'test',
      destination: `wallet:${user.id}:GIFT_CREDITS`,
    });

    const { redemption } = await gifts.initiateRedemption(user.id, {
      giftId: 'gift_cyber_bear',
      idempotencyKey: 'carol_order_1',
      acceptStarsCommission: true,
    });

    const first = await gifts.handleSuccessfulStarPayment({
      invoicePayload: redemption.invoicePayload,
      telegramPaymentChargeId: 'tg_charge_unique_777',
      totalAmountStars: 25,
      currency: 'XTR',
    });
    const second = await gifts.handleSuccessfulStarPayment({
      invoicePayload: redemption.invoicePayload,
      telegramPaymentChargeId: 'tg_charge_unique_777',
      totalAmountStars: 25,
      currency: 'XTR',
    });

    expect(first.idempotentReplay).toBe(false);
    expect(first.redemption.status).toBe(RedemptionStatus.DELIVERED);
    expect(second.idempotentReplay).toBe(true);
    // Balance: 200 - 150 = 50 Gift Coins (deducted ONCE)
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).available).toBe(50);
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).reserved).toBe(0);
  });

  it('4. Invalid Telegram initData HMAC signature is rejected', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const valid = signTelegramInitData(
      {
        auth_date: String(nowSec),
        user: JSON.stringify({ id: 555001, first_name: 'ValidUser' }),
      },
      TEST_BOT_TOKEN,
    );
    expect(validateTelegramInitData(valid, TEST_BOT_TOKEN, 3600, nowSec).ok).toBe(true);

    // Tamper with user ID
    const tampered = valid.replace('555001', '999999');
    const res = validateTelegramInitData(tampered, TEST_BOT_TOKEN, 3600, nowSec);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('INVALID_SIGNATURE');
  });

  it('5. Expired Telegram initData (auth_date too old) is rejected', () => {
    const oldSec = Math.floor(Date.now() / 1000) - 7200; // 2 hours old
    const expired = signTelegramInitData(
      {
        auth_date: String(oldSec),
        user: JSON.stringify({ id: 555002, first_name: 'OldSession' }),
      },
      TEST_BOT_TOKEN,
    );
    const res = validateTelegramInitData(expired, TEST_BOT_TOKEN, 3600);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('INIT_DATA_EXPIRED');
  });

  it('6. Expedition rewards are server-authoritative, time-gated and claimable once', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '1006', username: 'dave' });
    const pet = game.getUserPets(user.id)[0];
    const t0 = Date.now();

    // Bogus client fields are stripped by Zod; the server decides everything.
    const started = await game.startExpedition(
      user.id,
      { petId: pet.id, locationId: 'sunny-meadow', sparkReward: 999999 },
      t0,
    );
    expect(started.pet.status).toBe('AWAY');
    expect(started.pet.energy).toBe(80);
    await expect(
      game.startExpedition(user.id, { petId: pet.id, locationId: 'sunny-meadow' }, t0),
    ).rejects.toThrow(/PET_ALREADY_ON_EXPEDITION/);
    await expect(game.feedPet(user.id, pet.id)).rejects.toThrow(/PET_ON_EXPEDITION/);
    await expect(engagement.fightPvP(user.id, { tier: 'TRAINING' })).rejects.toThrow(/PET_ON_EXPEDITION/);

    const expId = started.expedition.id;
    await expect(game.claimExpedition(user.id, expId, t0 + 60_000)).rejects.toThrow(
      /EXPEDITION_NOT_FINISHED/,
    );

    const sparkBefore = store.getWallet(user.id, CurrencyCode.SPARK).available;
    const done = await game.claimExpedition(user.id, expId, t0 + 30 * 60_000);
    const r = done.expedition.result!;
    expect(store.getWallet(user.id, CurrencyCode.SPARK).available - sparkBefore).toBe(r.spark);
    expect(r.spark).toBeLessThanOrEqual(Math.round(220 * 1.2));
    expect(r.spark).toBeGreaterThan(0);
    expect(store.users.get(user.id)!.totalExpeditions).toBe(1);

    await expect(game.claimExpedition(user.id, expId, t0 + 31 * 60_000)).rejects.toThrow(
      /EXPEDITION_ALREADY_CLAIMED/,
    );
    await expect(
      game.startExpedition(user.id, { petId: pet.id, locationId: 'neon-ruins' }, t0 + 31 * 60_000),
    ).rejects.toThrow(/REQUIRES_LEVEL_10/);
  });

  it('7. Gift delivery failure automatically releases reserved Gift Coins & refunds Stars', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '1007', username: 'eve' });
    unlockCyberBearRequirements(user.id);
    await ledger.credit({
      idempotencyKey: 'seed_eve',
      userId: user.id,
      currency: CurrencyCode.GIFT_CREDITS,
      type: 'ADMIN_ADJUSTMENT',
      amount: 200,
      source: 'test',
      destination: `wallet:${user.id}:GIFT_CREDITS`,
    });

    // Force simulated Telegram delivery failure
    const gift = store.gifts.get('gift_cyber_bear')!;
    const stockBefore = gift.remainingStock!;
    gift.telegramGiftId = 'SIMULATE_DELIVERY_FAILURE';

    const { redemption } = await gifts.initiateRedemption(user.id, {
      giftId: gift.id,
      idempotencyKey: 'eve_fail_order_1',
      acceptStarsCommission: true,
    });

    const payRes = await gifts.handleSuccessfulStarPayment({
      invoicePayload: redemption.invoicePayload,
      telegramPaymentChargeId: 'tg_charge_fail_888',
      totalAmountStars: 25,
      currency: 'XTR',
    });

    expect(payRes.redemption.status).toBe(RedemptionStatus.REFUNDED);
    expect(payRes.redemption.supportTicketId).toBeTruthy();
    // Gift Coins were NOT lost — returned to available!
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).available).toBe(200);
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).reserved).toBe(0);
    // Stock restored!
    expect(gift.remainingStock).toBe(stockBefore);
  });

  it('8. Unauthorized admin roles cannot modify economy settings (RBAC enforcement)', () => {
    expect(ROLE_PERMISSIONS[AdminRoleCode.SUPPORT_AGENT]).not.toContain('economy:write');
    expect(ROLE_PERMISSIONS[AdminRoleCode.MODERATOR]).not.toContain('economy:write');
    expect(ROLE_PERMISSIONS[AdminRoleCode.SUPER_ADMIN]).toContain('economy:write');
    expect(ROLE_PERMISSIONS[AdminRoleCode.FINANCE_MANAGER]).toContain('ledger:adjust');
    expect(ROLE_PERMISSIONS[AdminRoleCode.MODERATOR]).not.toContain('ledger:adjust');
    expect(new Reflector()).toBeTruthy();
  });

  it('9. Duplicate mission conversion cannot pay twice & forged webhook signature is rejected', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '1009', username: 'frank' });
    const { sponsor, missionId } = addTestSponsor();
    const payloadObj = {
      missionId,
      userId: user.id,
      conversionId: 'conv_unique_999',
    };
    const rawPayload = JSON.stringify(payloadObj);
    const validSig = crypto
      .createHmac('sha256', sponsor.webhookSecret)
      .update(rawPayload)
      .digest('hex');

    // Forged signature rejected
    await expect(
      engagement.handleSignedSponsorWebhook({
        sponsorId: sponsor.id,
        ...payloadObj,
        signatureHex: '0'.repeat(64),
        rawPayload,
      }),
    ).rejects.toThrow(/INVALID_WEBHOOK_SIGNATURE/);

    // Valid signature pays ONCE
    const first = await engagement.handleSignedSponsorWebhook({
      sponsorId: sponsor.id,
      ...payloadObj,
      signatureHex: validSig,
      rawPayload,
    });
    const second = await engagement.handleSignedSponsorWebhook({
      sponsorId: sponsor.id,
      ...payloadObj,
      signatureHex: validSig,
      rawPayload,
    });

    expect(first.idempotentReplay).toBe(false);
    expect(second.idempotentReplay).toBe(true);
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).available).toBe(25);
  });

  it('10. Referral rewards only trigger after the friend finishes an expedition', async () => {
    const referrer = await auth.authenticateSandbox({ telegramId: '2001', username: 'ref_master' });
    const referee = await auth.authenticateSandbox({
      telegramId: '2002',
      username: 'ref_newbie',
      referralCode: referrer.user.referralCode,
    });
    expect(store.getWallet(referrer.user.id, CurrencyCode.SPARK).available).toBe(1200);

    const pet = game.getUserPets(referee.user.id)[0];
    const t0 = Date.now();
    const { expedition } = await game.startExpedition(
      referee.user.id,
      { petId: pet.id, locationId: 'sunny-meadow' },
      t0,
    );
    // Merely starting does not qualify.
    expect(store.getWallet(referrer.user.id, CurrencyCode.SPARK).available).toBe(1200);

    await game.claimExpedition(referee.user.id, expedition.id, t0 + 30 * 60_000);
    expect(store.getWallet(referrer.user.id, CurrencyCode.SPARK).available).toBe(2700);
  });

  it('11. Daily 7-day check-in awards SPARK + DNA once per UTC day and blocks duplicate claim', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '3001', username: 'checkin_user' });
    const res = await game.claimDailyCheckIn(user.id);
    expect(res.day).toBe(1);
    expect(res.reward.spark).toBe(300);
    expect(store.getWallet(user.id, CurrencyCode.SPARK).available).toBe(1500);
    expect(store.getWallet(user.id, CurrencyCode.DNA).available).toBe(38);
    await expect(game.claimDailyCheckIn(user.id)).rejects.toThrow(
      /DAILY_CHECKIN_ALREADY_CLAIMED_TODAY/,
    );

    // Missing a day restarts the calendar from day 1.
    const u = store.users.get(user.id)!;
    u.lastDailyCheckInDate = '2000-01-01';
    u.dailyCheckInDay = 5;
    expect(game.getDailyCheckInState(user.id).nextDay).toBe(1);
  });

  it('12. Pet needs decay exactly over time (lossless snapshots, sleep and hunger effects)', () => {
    const eco = store.economy;
    const t0 = 1_000_000_000_000;
    const base = { hunger: 80, joy: 85, energy: 50, needsUpdatedMs: t0, sleeping: false, awayUntilMs: 0 };
    const after10h = projectPetNeeds(base, eco, t0 + 10 * 3600_000);
    expect(after10h.hunger).toBeCloseTo(20, 5);
    // Joy drains 5/h until hunger hits 25 (after 9.1667h), then 10/h.
    expect(after10h.joy).toBeCloseTo(85 - 5 * (55 / 6) - 10 * (10 - 55 / 6), 5);
    expect(after10h.energy).toBe(100);

    // Snapshotting midway gives the same answer (no rounding loss).
    const mid = { ...base, ...projectPetNeeds(base, eco, t0 + 3 * 3600_000), needsUpdatedMs: t0 + 3 * 3600_000 };
    const viaMid = projectPetNeeds(mid, eco, t0 + 10 * 3600_000);
    expect(viaMid.hunger).toBeCloseTo(after10h.hunger, 5);
    expect(viaMid.joy).toBeCloseTo(after10h.joy, 5);

    // Sleeping: half hunger decay, no joy decay, 3x energy regen (18/h).
    const asleep = projectPetNeeds({ ...base, sleeping: true }, eco, t0 + 1 * 3600_000);
    expect(asleep.hunger).toBeCloseTo(77, 5);
    expect(asleep.joy).toBeCloseTo(85, 5);
    expect(asleep.energy).toBeCloseTo(68, 5);

    // No energy regen while away on an expedition.
    const away = projectPetNeeds({ ...base, awayUntilMs: t0 + 2 * 3600_000 }, eco, t0 + 2 * 3600_000);
    expect(away.energy).toBe(50);
    expect(calculateMood({ hunger: 100, joy: 100, energy: 100 })).toBe(100);
  });

  it('13. Care actions: feeding costs SPARK, full pets refuse food, play and cuddle have cooldowns', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '3003', username: 'care_user' });
    const pet = game.getUserPets(user.id)[0];

    const fed = await game.feedPet(user.id, pet.id);
    expect(fed.pet.hunger).toBe(100);
    expect(store.getWallet(user.id, CurrencyCode.SPARK).available).toBe(1200 - 60);
    await expect(game.feedPet(user.id, pet.id)).rejects.toThrow(/PET_NOT_HUNGRY/);

    const played = await game.playWithPet(user.id, pet.id);
    expect(played.pet.joy).toBe(100);
    expect(played.pet.energy).toBe(88);
    await expect(game.playWithPet(user.id, pet.id)).rejects.toThrow(/PLAY_ON_COOLDOWN/);

    await game.cuddlePet(user.id, pet.id);
    await expect(game.cuddlePet(user.id, pet.id)).rejects.toThrow(/CUDDLE_ON_COOLDOWN/);

    const slept = await game.setSleeping(user.id, pet.id, true);
    expect(slept.pet.status).toBe('SLEEPING');
    expect(store.users.get(user.id)!.daily.careActions).toBe(3);
  });

  it('14. Egg hatchery grants starter egg, hatches once, and rejects double-hatch', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '3004', username: 'egg_user' });
    const state = game.getEggsState(user.id);
    expect(state.inventory.length).toBe(1);

    const hatched = await game.hatchEgg(user.id, state.inventory[0].id);
    expect(hatched.egg.hatched).toBe(true);
    expect(hatched.egg.hatchedReward).toBeTruthy();
    expect(store.users.get(user.id)!.daily.eggsHatched).toBe(1);

    await expect(game.hatchEgg(user.id, state.inventory[0].id)).rejects.toThrow(
      /EGG_ALREADY_HATCHED/,
    );
  });

  it('15. Arena battles spend the pet\'s own energy and apply stance modifiers', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '3005', username: 'arena_user' });
    const b1 = await engagement.fightPvP(user.id, { stance: 'FORTRESS', tier: 'TRAINING' });
    const b2 = await engagement.fightPvP(user.id, { stance: 'BLITZ', tier: 'BOSS' });

    expect(b1.battle.stance).toBe('FORTRESS');
    expect(b2.battle.stance).toBe('BLITZ');
    expect(b1.battle.playerMaxHp).toBeGreaterThan(b2.battle.playerMaxHp);
    // 100 - 15 (TRAINING) - 40 (BOSS) = 45
    expect(b2.pet.energy).toBe(45);
    expect(store.users.get(user.id)!.daily.battles).toBe(2);

    const pet = game.getUserPets(user.id)[0];
    pet.energy = 5;
    await expect(engagement.fightPvP(user.id, { tier: 'RANKED' })).rejects.toThrow(/PET_TOO_TIRED/);
  });

  it('16. Daily missions track today\'s care and reset on a new day', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '3006', username: 'mission_user' });
    const pet = game.getUserPets(user.id)[0];
    await game.feedPet(user.id, pet.id);
    await game.playWithPet(user.id, pet.id);

    let care = engagement.listMissions(user.id).find((m) => m.code === 'daily_care_3')!;
    expect(care.progress).toBe(2);
    expect(care.target).toBe(3);
    expect(care.readyToClaim).toBe(false);

    await game.cuddlePet(user.id, pet.id);
    care = engagement.listMissions(user.id).find((m) => m.code === 'daily_care_3')!;
    expect(care.readyToClaim).toBe(true);
    await engagement.verifyAndClaimMission(user.id, care.id);
    await expect(engagement.verifyAndClaimMission(user.id, care.id)).rejects.toThrow(
      /MISSION_ALREADY_COMPLETED/,
    );

    // Pretend the claim and the counters are from yesterday: the mission is open again.
    const u = store.users.get(user.id)!;
    u.daily.period = '2000-01-01';
    for (const c of store.missionCompletions) {
      if (c.missionId === care.id) c.conversionId = c.conversionId.replace(/:[^:]+$/, ':2000-01-01');
    }
    care = engagement.listMissions(user.id).find((m) => m.code === 'daily_care_3')!;
    expect(care.completed).toBe(false);
    expect(care.progress).toBe(0);
  });

  it('17. Evolution requires level, DNA and a happy pet', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '3007', username: 'evo_user' });
    const pet = game.getUserPets(user.id)[0];
    await expect(game.evolvePet(user.id, pet.id)).rejects.toThrow(/REQUIRES_LEVEL_3/);

    pet.level = 3;
    pet.hunger = 5;
    pet.joy = 5;
    pet.energy = 5;
    await expect(game.evolvePet(user.id, pet.id)).rejects.toThrow(/PET_NOT_HAPPY_ENOUGH/);

    pet.hunger = 90;
    pet.joy = 90;
    pet.energy = 90;
    pet.needsUpdatedMs = Date.now();
    await ledger.credit({
      idempotencyKey: 'evo_dna',
      userId: user.id,
      currency: CurrencyCode.DNA,
      type: 'ADMIN_ADJUSTMENT',
      amount: 100,
      source: 'test',
      destination: `wallet:${user.id}:DNA`,
    });
    const evolved = await game.evolvePet(user.id, pet.id);
    expect(evolved.pet.evolutionStage).toBe(2);
    expect(evolved.dnaSpent).toBe(50);
  });

  it('18. Gift Coins from expeditions are capped per day, egg drops capped per egg', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '3008', username: 'giftcoin_user' });
    const pet = game.getUserPets(user.id)[0];
    const meadow = EXPEDITION_LOCATIONS[0];
    const original = { chance: meadow.giftCoinChance, max: meadow.giftCoinMax };
    meadow.giftCoinChance = 1;
    meadow.giftCoinMax = 3;
    try {
      store.users.get(user.id)!.daily.giftCoinsEarned = 2; // only 1 left today (daily cap = 3)
      let t = Date.now();
      for (let i = 0; i < 2; i++) {
        const { expedition } = await game.startExpedition(user.id, { petId: pet.id, locationId: meadow.id }, t);
        store.expeditions.get(expedition.id)!.successChance = 1;
        t += meadow.durationSec * 1000;
        const res = await game.claimExpedition(user.id, expedition.id, t);
        expect(res.expedition.result!.giftCoins).toBe(i === 0 ? 1 : 0);
      }
    } finally {
      meadow.giftCoinChance = original.chance;
      meadow.giftCoinMax = original.max;
    }
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).available).toBe(1);

    // Common starter egg grants 0 free Gift Coins (Gift Coins are rare & strictly capped)
    const eggs = game.getEggsState(user.id);
    await game.hatchEgg(user.id, eggs.inventory.find((e) => !e.hatched)!.id);
    const gained = store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).available - 1;
    expect(gained).toBe(0);
  });

  it('20. Bot answers /start with a game button, keeps the referral, and sends each reminder once', async () => {
    const sent: { chatId: string; text: string }[] = [];
    adapter.sendMessage = async (chatId: string, text: string) => {
      sent.push({ chatId, text });
      return { ok: true, sandbox: true };
    };
    const bot = new BotService(store, adapter);
    const referrer = await auth.authenticateSandbox({ telegramId: '5001', username: 'inviter' });

    await bot.handleUpdate({
      message: {
        chat: { id: 5002, type: 'private' },
        from: { id: 5002, first_name: 'Ali', language_code: 'uz' },
        text: `/start ref_${referrer.user.referralCode}`,
      },
    });
    expect(sent[0].text).toContain('Salom, Ali');
    expect(store.pendingBotReferrals.get('5002')).toBe(`ref_${referrer.user.referralCode}`);

    // Opening the Mini App without start_param still links the referral.
    const friend = await auth.authenticateSandbox({ telegramId: '5002', username: 'ali' });
    expect(friend.user.referredByUserId).toBe(referrer.user.id);

    const pet = game.getUserPets(friend.user.id)[0];
    const t0 = Date.now();
    await game.startExpedition(friend.user.id, { petId: pet.id, locationId: 'sunny-meadow' }, t0);
    const before = sent.length;
    const first = await bot.runReminderTick(t0 + 31 * 60_000);
    const second = await bot.runReminderTick(t0 + 32 * 60_000);
    expect(first.returned).toBe(1);
    expect(second.returned).toBe(0);
    expect(sent.length).toBeGreaterThan(before);

    await bot.handleUpdate({
      message: { chat: { id: 5002, type: 'private' }, from: { id: 5002 }, text: '/stop' },
    });
    expect(store.users.get(friend.user.id)!.botNotifications).toBe(false);
  });

  it('19. Gift Shop blocks redemption without 5+ qualified friends/requirements, then allows with GIFT_CREDITS', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '3009', username: 'sanctuary_user' });
    const pet = game.getUserPets(user.id)[0];

    // Rename pet
    const renamed = game.renamePet(user.id, pet.id, { nickname: 'CyberFox' });
    expect(renamed.pet.nickname).toBe('CyberFox');

    // Credit 150 GIFT_CREDITS — WITHOUT meeting 5-friend viral requirements, must be REJECTED!
    await ledger.credit({
      idempotencyKey: 'seed_gift_coins_150',
      userId: user.id,
      currency: CurrencyCode.GIFT_CREDITS,
      type: 'ADMIN_ADJUSTMENT',
      amount: 150,
      source: 'test',
      destination: `wallet:${user.id}:GIFT_CREDITS`,
    });

    await expect(
      gifts.initiateRedemption(user.id, {
        giftId: 'gift_cyber_bear',
        idempotencyKey: 'blocked_order_no_friends',
        acceptStarsCommission: true,
        paymentCurrency: 'GIFT_CREDITS',
      }),
    ).rejects.toThrow(/GIFT_REQUIREMENTS_NOT_MET.*NEED_5_FRIENDS/);

    // Now satisfy all viral & progression requirements -> succeeds!
    unlockCyberBearRequirements(user.id);
    const { redemption } = await gifts.initiateRedemption(user.id, {
      giftId: 'gift_cyber_bear',
      idempotencyKey: 'gift_coin_order_1',
      acceptStarsCommission: true,
      paymentCurrency: 'GIFT_CREDITS',
    });
    expect(redemption.paymentCurrency).toBe(CurrencyCode.GIFT_CREDITS);
    expect(redemption.paymentAmount).toBe(150);
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).available).toBe(0);
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).reserved).toBe(150);

    const paid = await gifts.handleSuccessfulStarPayment({
      invoicePayload: redemption.invoicePayload,
      telegramPaymentChargeId: 'tg_charge_gc_101',
      totalAmountStars: 25,
      currency: 'XTR',
    });
    expect(paid.redemption.status).toBe(RedemptionStatus.DELIVERED);
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).reserved).toBe(0);
  });

  it('21. Referral milestone missions (3, 5, 10, 20, 35, 50) award Gift Coins & both friends earn bonus', async () => {
    const referrer = await auth.authenticateSandbox({ telegramId: '6001', username: 'ref_milestones' });

    // Confirm all 6 referral milestones exist and pay GIFT_CREDITS
    const expectedTiers: [string, number, number][] = [
      ['event_invite_3', 3, 5],
      ['event_invite_5', 5, 10],
      ['event_invite_10', 10, 25],
      ['event_invite_20', 20, 55],
      ['event_invite_35', 35, 100],
      ['event_invite_50', 50, 160],
    ];
    const initialMissions = engagement.listMissions(referrer.user.id);
    for (const [code, target, reward] of expectedTiers) {
      const m = initialMissions.find((x) => x.code === code);
      expect(m).toBeDefined();
      expect(m!.rewardCurrency).toBe(CurrencyCode.GIFT_CREDITS);
      expect(m!.rewardAmount).toBe(reward);
      expect(m!.target).toBe(target);
      expect(m!.readyToClaim).toBe(false);
    }

    // Invite 1 friend and have them complete their first expedition -> both get SPARK/DNA bonus
    const friend1 = await auth.authenticateSandbox({
      telegramId: '6002',
      username: 'ref_friend_1',
      referralCode: referrer.user.referralCode,
    });
    const friendSparkBefore = store.getWallet(friend1.user.id, CurrencyCode.SPARK).available;
    const f1Pet = game.getUserPets(friend1.user.id)[0];
    const t0 = Date.now();
    const { expedition } = await game.startExpedition(friend1.user.id, { petId: f1Pet.id, locationId: 'sunny-meadow' }, t0);
    const claimRes = await game.claimExpedition(friend1.user.id, expedition.id, t0 + 30 * 60_000);
    expect(store.getWallet(friend1.user.id, CurrencyCode.SPARK).available).toBe(
      friendSparkBefore + claimRes.expedition.result!.spark + 750,
    );

    // Seed 9 more qualified referrals (total = 10 qualified)
    for (let i = 2; i <= 10; i++) {
      const refId = `ref_mile_${referrer.user.id}_${i}`;
      store.referrals.set(refId, {
        id: refId,
        referrerId: referrer.user.id,
        refereeId: `usr_mile_friend_${i}`,
        refereeName: `Friend ${i}`,
        isQualified: true,
        qualifiedAt: new Date().toISOString(),
        rewardSparkPaid: 1500,
        rewardDnaPaid: 20,
        createdAt: new Date().toISOString(),
      });
    }

    const updated = engagement.listMissions(referrer.user.id);
    const m3 = updated.find((x) => x.code === 'event_invite_3')!;
    const m5 = updated.find((x) => x.code === 'event_invite_5')!;
    const m10 = updated.find((x) => x.code === 'event_invite_10')!;
    const m20 = updated.find((x) => x.code === 'event_invite_20')!;

    expect(m3.readyToClaim).toBe(true);
    expect(m5.readyToClaim).toBe(true);
    expect(m10.readyToClaim).toBe(true);
    expect(m20.readyToClaim).toBe(false);
    expect(m20.progress).toBe(10);

    await engagement.verifyAndClaimMission(referrer.user.id, m3.id);
    await engagement.verifyAndClaimMission(referrer.user.id, m5.id);
    await engagement.verifyAndClaimMission(referrer.user.id, m10.id);
    await expect(engagement.verifyAndClaimMission(referrer.user.id, m20.id)).rejects.toThrow(
      /REQUIREMENT_NOT_MET:10\/20/,
    );

    // Total Gift Coins credited: 5 + 10 + 25 = 40
    expect(store.getWallet(referrer.user.id, CurrencyCode.GIFT_CREDITS).available).toBe(40);
  });

  it('22. Coin tap drains energy, awards league-scaled SPARK & XP, and blocks at 0 energy', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '6010', username: 'tap_tester' });
    const pet = game.getUserPets(user.id)[0];
    const startSpark = store.getWallet(user.id, CurrencyCode.SPARK).available;

    // Bronze (Lv. 1): tapPower = 1 SPARK/tap
    const r1 = await game.tapPet(user.id, pet.id, 10);
    expect(r1.tapsAccepted).toBe(10);
    expect(r1.sparkEarned).toBe(10);
    expect(r1.pet.energy).toBe(90);
    expect(r1.league.id).toBe('bronze');
    expect(store.getWallet(user.id, CurrencyCode.SPARK).available).toBe(startSpark + 10);

    // Promote to Gold (Lv. 8): tapPower = 3 SPARK/tap
    pet.level = 8;
    const r2 = await game.tapPet(user.id, pet.id, 5);
    expect(r2.tapsAccepted).toBe(5);
    expect(r2.sparkEarned).toBe(15);
    expect(r2.pet.energy).toBe(85);
    expect(r2.league.id).toBe('gold');

    // Clamp to remaining energy and reject at 0 energy
    pet.energy = 3;
    pet.needsUpdatedMs = Date.now();
    const r3 = await game.tapPet(user.id, pet.id, 20);
    expect(r3.tapsAccepted).toBe(3);
    expect(r3.pet.energy).toBe(0);
    await expect(game.tapPet(user.id, pet.id, 1)).rejects.toThrow(/PET_TOO_TIRED/);

    // Partial energy is reported as is, never rounded up to a whole tap the server would refuse.
    pet.energy = 0.6;
    pet.needsUpdatedMs = Date.now();
    const view = game.petView(pet);
    expect(view.energy).toBeGreaterThanOrEqual(0.6);
    expect(view.energy).toBeLessThan(1);
    await expect(game.tapPet(user.id, pet.id, 1)).rejects.toThrow(/PET_TOO_TIRED/);
  });

  it('23. Boost upgrades (multitap, energyLimit, daily fullEnergy & turbo) and new daily missions work end-to-end', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '6011', username: 'boost_tester' });
    const pet = game.getUserPets(user.id)[0];

    // Upgrade multitap (cost 500) -> Lv 2 (+1 SPARK/tap -> Bronze tapPower becomes 2)
    const upTap = await game.upgradeBoost(user.id, 'multitap');
    expect(upTap.newLevel).toBe(2);
    expect(upTap.pet!.tapPower).toBe(2);

    // Upgrade energyLimit (cost 500) -> Lv 2 (maxEnergy 150, immediately topped up to 150)
    const upLim = await game.upgradeBoost(user.id, 'energyLimit');
    expect(upLim.newLevel).toBe(2);
    expect(upLim.pet!.maxEnergy).toBe(150);
    expect(upLim.pet!.energy).toBe(150);

    // Tapping 50 times spends 50 energy (100 left) and earns 50 * 2 = 100 SPARK
    const tapped = await game.tapPet(user.id, pet.id, 50);
    expect(tapped.sparkEarned).toBe(100);
    expect(tapped.pet.energy).toBe(100);

    // Daily Full Energy refills back to 150
    const refilled = await game.activateDailyBooster(user.id, 'fullEnergy', pet.id);
    expect(refilled.pet.energy).toBe(150);
    expect(refilled.boosts.daily.fullEnergyRemaining).toBe(2);

    // Daily Turbo 3x gives 3x SPARK with 0 energy cost
    const turbo = await game.activateDailyBooster(user.id, 'turbo', pet.id);
    expect(turbo.boosts.daily.turboActive).toBe(true);
    const turboTap = await game.tapPet(user.id, pet.id, 10);
    expect(turboTap.sparkEarned).toBe(10 * 2 * 3);
    expect(turboTap.pet.energy).toBe(150);

    // Verify daily_taps_50 and daily_upgrade_1 missions are now ready to claim!
    const missions = engagement.listMissions(user.id);
    const mTaps = missions.find((m) => m.code === 'daily_taps_50')!;
    const mUp = missions.find((m) => m.code === 'daily_upgrade_1')!;
    expect(mTaps.readyToClaim).toBe(true);
    expect(mUp.readyToClaim).toBe(true);
  });

  it('24. Rewarded video grants 5 Gift Coins + 350 SPARK per watch and enforces daily limit under concurrency', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '6012', username: 'ad_tester' });

    const r1 = await engagement.recordRewardedAdWatch(user.id, 'adsgram', 'imp_unique_1');
    expect(r1.idempotentReplay).toBe(false);
    expect(r1.rewardGiftCoins).toBe(5);
    expect(r1.rewardSpark).toBe(350);
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).available).toBe(5);

    // Duplicate impressionId is idempotent
    const replay = await engagement.recordRewardedAdWatch(user.id, 'adsgram', 'imp_unique_1');
    expect(replay.idempotentReplay).toBe(true);
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).available).toBe(5);

    // Launch 6 concurrent watches -> only 4 more should succeed (daily limit = 5 total = 25 Gift Coins)
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) =>
        engagement.recordRewardedAdWatch(user.id, 'adsgram', `imp_burst_${i}`),
      ),
    );
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');
    expect(ok.length).toBe(4);
    expect(failed.length).toBe(2);
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).available).toBe(25);
  });

  it('24b. Monetag rewards only via a valued server postback, once per ymid, with secret and Telegram id checks', async () => {
    const prev = { zone: process.env.MONETAG_ZONE_ID, secret: process.env.MONETAG_POSTBACK_SECRET };
    process.env.MONETAG_ZONE_ID = '1234567';
    process.env.MONETAG_POSTBACK_SECRET = 'test-monetag-secret-0123456789';
    try {
      const { user } = await auth.authenticateSandbox({ telegramId: '6020', username: 'monetag_user' });
      const gift = () => store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).available;
      const secret = process.env.MONETAG_POSTBACK_SECRET;

      const s1 = await engagement.startRewardedAd(user.id);
      expect(s1.provider).toBe('monetag');
      const ymid = (s1 as any).ymid as string;
      expect(engagement.getRewardedAdStatus(user.id, ymid).status).toBe('PENDING');

      // Wrong secret is refused
      await expect(
        engagement.handleMonetagPostback({ secret: 'nope', ymid, event_type: 'impression', reward_event_type: 'valued' }),
      ).rejects.toThrow();
      // Unpaid impression on another show is rejected, no reward
      const s2 = (await engagement.startRewardedAd(user.id)) as any;
      const r2 = await engagement.handleMonetagPostback({ secret, ymid: s2.ymid, event_type: 'impression', reward_event_type: 'non_valued' });
      expect(r2.result).toBe('rejected_non_valued');
      // Postback for someone else's Telegram id is rejected
      const s3 = (await engagement.startRewardedAd(user.id)) as any;
      const r3 = await engagement.handleMonetagPostback({ secret, ymid: s3.ymid, event_type: 'impression', reward_event_type: 'valued', telegram_id: '999' });
      expect(r3.result).toBe('rejected_telegram_mismatch');
      expect(gift()).toBe(0);

      // Valued impression rewards once, even when Monetag retries
      const ok = { secret, ymid, event_type: 'impression', reward_event_type: 'valued', estimated_price: '0.0021000', telegram_id: '6020' };
      const results = await Promise.all([engagement.handleMonetagPostback(ok), engagement.handleMonetagPostback(ok)]);
      expect(results.filter((r) => r.result === 'rewarded').length).toBe(1);
      expect(gift()).toBe(5);
      expect(store.getWallet(user.id, CurrencyCode.SPARK).available).toBeGreaterThanOrEqual(350);
      expect(engagement.getRewardedAdStatus(user.id, ymid).status).toBe('VERIFIED');

      // Unknown ymid is acknowledged without effect; another player cannot read this show
      expect((await engagement.handleMonetagPostback({ ...ok, ymid: 'gp_unknown' })).result).toBe('ignored_unknown_ymid');
      const { user: other } = await auth.authenticateSandbox({ telegramId: '6021', username: 'other_user' });
      expect(() => engagement.getRewardedAdStatus(other.id, ymid)).toThrow();
    } finally {
      process.env.MONETAG_ZONE_ID = prev.zone;
      process.env.MONETAG_POSTBACK_SECRET = prev.secret;
      if (prev.zone === undefined) delete process.env.MONETAG_ZONE_ID;
      if (prev.secret === undefined) delete process.env.MONETAG_POSTBACK_SECRET;
    }
  });

  describe('24c. Ad placements', () => {
    const watch = (userId: string, placement: string, targetId?: string) =>
      engagement.recordRewardedAdWatch(userId, 'test', `imp_${Math.random()}`, { placement, targetId });
    const spark = (id: string) => store.getWallet(id, CurrencyCode.SPARK).available;
    const gift = (id: string) => store.getWallet(id, CurrencyCode.GIFT_CREDITS).available;
    const setup = async (telegramId: string) => {
      const { user } = await auth.authenticateSandbox({ telegramId, username: `ads_${telegramId}` });
      const pet = game.getUserPets(user.id)[0] ?? Array.from(store.pets.values()).find((p) => p.userId === user.id)!;
      return { user, pet };
    };

    it('doubles an expedition\'s SPARK once, only after it was collected, with no Gift Coins', async () => {
      const { user, pet } = await setup('6101');
      const t0 = Date.now() - 31 * 60_000;
      const { expedition } = await game.startExpedition(user.id, { petId: pet.id, locationId: 'sunny-meadow' }, t0);
      await expect(watch(user.id, 'expedition_double', expedition.id)).rejects.toThrow(/EXPEDITION_NOT_FINISHED/);
      const claimed = await game.claimExpedition(user.id, expedition.id);
      const won = claimed.expedition.result!.spark;
      const before = spark(user.id);
      const giftBefore = gift(user.id);
      const res = await watch(user.id, 'expedition_double', expedition.id);
      expect((res as any).rewardSpark).toBe(won);
      expect(spark(user.id)).toBe(before + won);
      expect(gift(user.id)).toBe(giftBefore);
      await expect(watch(user.id, 'expedition_double', expedition.id)).rejects.toThrow(/REWARD_ALREADY_DOUBLED/);
      // Another player cannot use this expedition
      const { user: other } = await setup('6102');
      await expect(watch(other.id, 'expedition_double', expedition.id)).rejects.toThrow(/EXPEDITION_NOT_FOUND/);
    });

    it('shortens an active expedition by 30 minutes and brings the pet home with it', async () => {
      const { user, pet } = await setup('6103');
      pet.level = 50;
      pet.energy = 100;
      const { expedition } = await game.startExpedition(user.id, { petId: pet.id, locationId: 'whisper-woods' });
      await watch(user.id, 'expedition_speedup', expedition.id);
      const exp = store.expeditions.get(expedition.id)!;
      expect(exp.endsAtMs).toBe(expedition.endsAtMs - 30 * 60_000);
      expect(pet.awayUntilMs).toBe(exp.endsAtMs);
      // Energy cannot be bought for a pet that is away
      await expect(watch(user.id, 'energy', pet.id)).rejects.toThrow(/PET_ON_EXPEDITION/);
    });

    it('adds 50 energy up to the maximum, at most 3 times a day, apart from the bonus video limit', async () => {
      const { user, pet } = await setup('6104');
      const drain = (energy: number) => Object.assign(pet, { energy, needsUpdatedMs: Date.now() });
      drain(10);
      await watch(user.id, 'energy', pet.id);
      expect(pet.energy).toBeCloseTo(60, 0);
      drain(80);
      await watch(user.id, 'energy', pet.id);
      expect(pet.energy).toBe(100);
      await expect(watch(user.id, 'energy', pet.id)).rejects.toThrow(/ENERGY_ALREADY_FULL/);
      drain(0);
      await watch(user.id, 'energy', pet.id);
      drain(0);
      await expect(watch(user.id, 'energy', pet.id)).rejects.toThrow(/DAILY_AD_LIMIT_REACHED/);
      const p = game.getProfilePayload(user.id);
      expect(p.ads.left.energy).toBe(0);
      expect(p.economy.dailyAdsUsed).toBe(0);
      expect(gift(user.id)).toBe(0);
    });

    it('gives one extra turbo and one extra full energy only after the free ones are used', async () => {
      const { user, pet } = await setup('6105');
      await expect(watch(user.id, 'booster_turbo')).rejects.toThrow(/FREE_BOOSTER_AVAILABLE/);
      const boosts = store.ensureUserBoosts(user, Date.now());
      boosts.dailyTurboUsed = 3;
      boosts.dailyFullEnergyUsed = 3;
      await watch(user.id, 'booster_turbo');
      expect(boosts.turboUntilMs).toBeGreaterThan(Date.now());
      boosts.turboUntilMs = 0;
      await expect(watch(user.id, 'booster_turbo')).rejects.toThrow(/DAILY_AD_LIMIT_REACHED/);
      Object.assign(pet, { energy: 0, needsUpdatedMs: Date.now() });
      await watch(user.id, 'booster_full_energy', pet.id);
      expect(pet.energy).toBe(100);
      await expect(watch(user.id, 'nonsense')).rejects.toThrow(/INVALID_AD_PLACEMENT/);
    });

    it('applies the effect once through the Monetag postback, and not for unpaid views', async () => {
      const prev = { zone: process.env.MONETAG_ZONE_ID, secret: process.env.MONETAG_POSTBACK_SECRET };
      process.env.MONETAG_ZONE_ID = '1234567';
      process.env.MONETAG_POSTBACK_SECRET = 'test-monetag-secret-0123456789';
      try {
        const { user, pet } = await setup('6106');
        Object.assign(pet, { energy: 0, needsUpdatedMs: Date.now() });
        const start = async () =>
          ((await engagement.startRewardedAd(user.id, { placement: 'energy', targetId: pet.id })) as any).ymid;
        const post = (ymid: string, kind: string) =>
          engagement.handleMonetagPostback({
            secret: process.env.MONETAG_POSTBACK_SECRET,
            ymid,
            event_type: 'impression',
            reward_event_type: kind,
            telegram_id: '6106',
          });
        await post(await start(), 'non_valued');
        expect(pet.energy).toBeLessThan(1);
        const ymid = await start();
        await Promise.all([post(ymid, 'valued'), post(ymid, 'valued')]);
        expect(pet.energy).toBeCloseTo(50, 0);
        expect(engagement.getRewardedAdStatus(user.id, ymid).status).toBe('VERIFIED');
        expect(gift(user.id)).toBe(0);
      } finally {
        if (prev.zone === undefined) delete process.env.MONETAG_ZONE_ID;
        else process.env.MONETAG_ZONE_ID = prev.zone;
        if (prev.secret === undefined) delete process.env.MONETAG_POSTBACK_SECRET;
        else process.env.MONETAG_POSTBACK_SECRET = prev.secret;
      }
    });
  });

  it('S1. Sponsor webhook pays only that sponsor\'s own active webhook mission, for a real player, within caps', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '7101', username: 'sec_sponsor' });
    const { sponsor, missionId } = addTestSponsor();
    const sign = (o: Record<string, string>) => {
      const raw = JSON.stringify(o);
      return { raw, sig: crypto.createHmac('sha256', sponsor.webhookSecret).update(raw).digest('hex') };
    };
    const call = (o: Record<string, string>) => {
      const { raw, sig } = sign(o);
      return engagement.handleSignedSponsorWebhook({ sponsorId: sponsor.id, missionId: o.missionId, userId: o.userId, conversionId: o.conversionId, signatureHex: sig, rawPayload: raw });
    };
    // A non-webhook mission cannot be paid by a sponsor signature
    const other = Array.from(store.missions.values()).find((m) => m.verificationMethod !== 'SIGNED_WEBHOOK_CONVERSION')!;
    await expect(call({ missionId: other.id, userId: user.id, conversionId: 'c_other' })).rejects.toThrow(/MISSION_NOT_FOUND/);
    // Unknown player is refused
    await expect(call({ missionId, userId: 'usr_ghost', conversionId: 'c_ghost' })).rejects.toThrow(/USER_NOT_FOUND/);
    // New conversion ids cannot pay the same player twice (maxCompletionsPerUser = 1)
    const first = await call({ missionId, userId: user.id, conversionId: 'c_a' });
    expect(first.idempotentReplay).toBe(false);
    await expect(call({ missionId, userId: user.id, conversionId: 'c_b' })).rejects.toThrow(/MISSION_ALREADY_COMPLETED/);
  });

  it('S2. Production switches off a sponsor with a weak webhook secret', async () => {
    const prev = { env: process.env.NODE_ENV, sb: process.env.SANDBOX_MODE };
    try {
      process.env.NODE_ENV = 'production';
      process.env.SANDBOX_MODE = 'false';
      const fresh = new StoreService();
      expect(fresh.sponsors.size).toBe(0);
      const sp = {
        id: 'spon_weak', name: 'Weak', websiteUrl: 'https://weak.test', contactEmail: '',
        webhookSecret: 'short_secret', budgetUsd: 0, spentUsd: 0, isActive: true, createdAt: new Date().toISOString(),
      };
      fresh.sponsors.set(sp.id, sp);
      expect(disableWeakSponsorSecrets(fresh.sponsors)).toBe(1);
      expect(sp.isActive).toBe(false);
      expect(sp.webhookSecret.length).toBeGreaterThanOrEqual(32);
    } finally {
      process.env.NODE_ENV = prev.env;
      process.env.SANDBOX_MODE = prev.sb;
    }
  });

  it('S3. Pre-checkout accepts only the waiting order\'s owner and exact amount; late payments are refunded', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '7103', username: 'sec_pay' });
    unlockCyberBearRequirements(user.id);
    await ledger.credit({ idempotencyKey: 'seed_sec_pay', userId: user.id, currency: CurrencyCode.GIFT_CREDITS, type: 'ADMIN_ADJUSTMENT', amount: 200, source: 'test', destination: `wallet:${user.id}:GIFT_CREDITS` });
    const { redemption } = await gifts.initiateRedemption(user.id, { giftId: 'gift_cyber_bear', idempotencyKey: 'sec_pay_1', acceptStarsCommission: true });
    const base = { invoicePayload: redemption.invoicePayload, currency: 'XTR', totalAmount: redemption.starsCommission, fromTelegramId: '7103' };
    expect(gifts.checkPreCheckout(base).ok).toBe(true);
    expect(gifts.checkPreCheckout({ ...base, fromTelegramId: '9999' }).ok).toBe(false);
    expect(gifts.checkPreCheckout({ ...base, totalAmount: 1 }).ok).toBe(false);
    expect(gifts.checkPreCheckout({ ...base, invoicePayload: 'nope' }).ok).toBe(false);

    await gifts.cancelWaitingRedemption(user.id, redemption.id);
    expect(gifts.checkPreCheckout(base).ok).toBe(false);
    // Paid anyway after cancel: refunded, no gift, no double coin movement
    const late = await gifts.handleSuccessfulStarPayment({ invoicePayload: redemption.invoicePayload, telegramPaymentChargeId: 'late_charge_1', totalAmountStars: redemption.starsCommission, currency: 'XTR' });
    expect((late as any).refunded).toBe(true);
    expect(store.redemptions.get(redemption.id)!.status).toBe('CANCELLED');
    expect(store.getWallet(user.id, CurrencyCode.GIFT_CREDITS).available).toBe(200);
  });

  it('S4. A failed invoice creation releases the reserved Gift Coins and stock', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '7104', username: 'sec_inv' });
    unlockCyberBearRequirements(user.id);
    await ledger.credit({ idempotencyKey: 'seed_sec_inv', userId: user.id, currency: CurrencyCode.GIFT_CREDITS, type: 'ADMIN_ADJUSTMENT', amount: 200, source: 'test', destination: `wallet:${user.id}:GIFT_CREDITS` });
    const gift = store.gifts.get('gift_cyber_bear')!;
    const stockBefore = gift.remainingStock;
    const orig = adapter.createStarsInvoiceLink.bind(adapter);
    (adapter as any).createStarsInvoiceLink = async () => { throw new Error('TELEGRAM_DOWN'); };
    try {
      await expect(gifts.initiateRedemption(user.id, { giftId: 'gift_cyber_bear', idempotencyKey: 'sec_inv_1', acceptStarsCommission: true })).rejects.toThrow(/TELEGRAM_DOWN/);
    } finally {
      (adapter as any).createStarsInvoiceLink = orig;
    }
    const w = store.getWallet(user.id, CurrencyCode.GIFT_CREDITS);
    expect(w.available).toBe(200);
    expect(w.reserved).toBe(0);
    expect(gift.remainingStock).toBe(stockBefore);
  });

  it('S5. Taps are capped at human speed even during turbo', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '7105', username: 'sec_tap' });
    const pet = game.getUserPets(user.id)[0];
    store.ensureUserBoosts(store.users.get(user.id)!, Date.now()).turboUntilMs = Date.now() + 60_000;
    let accepted = 0;
    for (let i = 0; i < 10; i++) {
      try {
        accepted += (await game.tapPet(user.id, pet.id, 50)).tapsAccepted;
      } catch (e) {
        expect(String(e)).toMatch(/TAP_RATE_LIMITED/);
      }
    }
    expect(accepted).toBeLessThanOrEqual(105);
    expect(accepted).toBeGreaterThanOrEqual(100);
  });

  it('S6. Sandbox login is refused unless SANDBOX_MODE is true, whatever NODE_ENV says', async () => {
    const prev = { env: process.env.NODE_ENV, sb: process.env.SANDBOX_MODE };
    try {
      process.env.NODE_ENV = 'development';
      process.env.SANDBOX_MODE = 'false';
      await expect(auth.authenticateSandbox({ telegramId: '7106' })).rejects.toThrow(/SANDBOX_AUTH_DISABLED/);
    } finally {
      process.env.NODE_ENV = prev.env;
      process.env.SANDBOX_MODE = prev.sb;
    }
  });

  it('25. Gifts catalog integrates Telegram getAvailableGifts sticker metadata while keeping game prices separate', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '6013', username: 'tg_gifts_user' });

    // Mock getAvailableGifts returning TGS, WEBM, and WEBP stickers
    adapter.getAvailableGifts = async () => ({
      ok: true,
      gifts: [
        {
          id: '5170233102089322756',
          star_count: 15,
          sticker: {
            file_id: 'CAACAgIAA_bear_tgs',
            file_unique_id: 'u_bear',
            width: 512,
            height: 512,
            is_animated: true,
            is_video: false,
          },
        },
        {
          id: '5170145012310081615',
          star_count: 25,
          sticker: {
            file_id: 'CAACAgIAA_heart_webm',
            file_unique_id: 'u_heart',
            width: 512,
            height: 512,
            is_animated: false,
            is_video: true,
          },
        },
      ],
    });

    const catalog = await gifts.listCatalog(user.id);
    const bear = catalog.find((g) => g.id === 'gift_cyber_bear')!;
    const heart = catalog.find((g) => g.id === 'gift_neon_heart')!;

    // Game coin prices remain separate from Telegram star_count
    expect(bear.giftCoinPrice).toBe(150);
    expect(bear.telegramSticker).toMatchObject({
      giftId: '5170233102089322756',
      fileId: 'CAACAgIAA_bear_tgs',
      format: 'tgs',
      url: '/v1/gifts/sticker/CAACAgIAA_bear_tgs',
      starCount: 15,
    });
    expect(heart.giftCoinPrice).toBe(350);
    expect(heart.telegramSticker?.format).toBe('webm');

    // Graceful fallback when Telegram API is unavailable
    adapter.getAvailableGifts = async () => ({ ok: false, gifts: [] });
    const fallbackCatalog = await gifts.listCatalog(user.id);
    expect(fallbackCatalog.length).toBeGreaterThanOrEqual(5);
    expect(fallbackCatalog[0].telegramSticker).toBeNull();

    // Sticker proxy rejects non-allowlisted file_ids
    expect(await adapter.downloadGiftStickerFile('arbitrary_unlisted_file_id')).toBeNull();
  });

  it('26. Gift unlock requires referred friends to be active for at least 7 days', async () => {
    const { user } = await auth.authenticateSandbox({ telegramId: '6020', username: 'active_ref_owner' });
    user.battlesWon = 5;
    user.loginStreak = 5;
    game.getUserPets(user.id)[0].level = 6;

    // Create 5 real invited friends who finished their expedition (isQualified = true) but only 3 active days
    const friendUsers = [];
    for (let i = 1; i <= 5; i++) {
      const f = await auth.authenticateSandbox({
        telegramId: `6020${i}`,
        username: `friend_days_${i}`,
        referralCode: user.referralCode,
      });
      const fu = store.users.get(f.user.id)!;
      fu.activeDays = 3;
      fu.loginStreak = 3;
      const ref = Array.from(store.referrals.values()).find((r) => r.refereeId === fu.id)!;
      ref.isQualified = true;
      friendUsers.push(fu);
    }

    const bear = store.gifts.get('gift_cyber_bear')!;
    const evalBefore = gifts.evaluateGiftRequirements(user.id, bear);
    expect(evalBefore.checks.qualifiedReferrals.current).toBe(0);
    expect(evalBefore.allRequirementsMet).toBe(false);

    // Once all 5 friends reach 7 active days, requirement is satisfied!
    for (const fu of friendUsers) {
      fu.activeDays = 7;
    }
    const evalAfter = gifts.evaluateGiftRequirements(user.id, bear);
    expect(evalAfter.checks.qualifiedReferrals.current).toBe(5);
    expect(evalAfter.allRequirementsMet).toBe(true);
  });
});
