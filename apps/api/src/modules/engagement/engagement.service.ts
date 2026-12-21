import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AD_PLACEMENTS,
  AdPlacement,
  CurrencyCode,
  MissionType,
  MissionVerificationMethod,
  UserStatus,
  calculateMood,
} from '@glitch-pet/shared';
import crypto from 'node:crypto';
import { monetagZoneId } from '../../common/ads';
import { createSeededRng, verifyHmacSignature } from '../../common/crypto';
import { LedgerService } from '../../common/ledger.service';
import {
  AdEventRecord,
  BattleRecord,
  MissionRecord,
  StoreService,
  isoWeekKey,
  utcDayKey,
} from '../../common/store.service';
import { BATTLE_ENERGY_COST, GameService } from '../game/game.service';
import { INVITE_MESSAGE, inviteLink, toLang } from '../bot/invite';
import { TelegramGiftAdapter } from '../gifts/telegram-gift.adapter';

@Injectable()
export class EngagementService {
  private readonly logger = new Logger('Ads');

  constructor(
    private readonly store: StoreService,
    private readonly ledger: LedgerService,
    private readonly game: GameService,
    private readonly telegramAdapter: TelegramGiftAdapter,
  ) {}

  // ==========================================================================
  // MISSIONS ENGINE
  // ==========================================================================

  private missionPeriod(type: MissionType, nowMs = Date.now()): string {
    if (type === MissionType.DAILY) return utcDayKey(nowMs);
    if (type === MissionType.WEEKLY) return isoWeekKey(nowMs);
    return 'once';
  }

  /** Server-computed progress for automatic missions. Daily/weekly counters reset each period. */
  private evaluateMission(userId: string, m: MissionRecord) {
    const user = this.store.users.get(userId)!;
    this.store.rollActivityPeriods(user);
    const cfg = (m.verificationConfig ?? {}) as Record<string, any>;
    const pets = this.game.getUserPets(userId);
    const qualifiedRefs = () =>
      Array.from(this.store.referrals.values()).filter((r) => r.referrerId === userId && r.isQualified)
        .length;

    const metrics: [string, () => number][] = [
      ['minStreak', () => user.loginStreak],
      ['dailyTaps', () => user.daily.taps ?? 0],
      ['dailyUpgrades', () => user.daily.upgrades ?? 0],
      ['dailyBattles', () => user.daily.battles ?? 0],
      ['dailyCare', () => user.daily.careActions],
      ['dailyExpeditions', () => user.daily.expeditions],
      ['dailyEggsHatched', () => user.daily.eggsHatched],
      ['weeklyWins', () => user.weekly.battlesWon],
      ['weeklyExpeditions', () => user.weekly.expeditions],
      ['minReferrals', qualifiedRefs],
      ['minEvolutionStage', () => Math.max(1, ...pets.map((p) => p.evolutionStage))],
    ];

    const period = this.missionPeriod(m.type);
    const periodic = period !== 'once';
    const completionsThisPeriod = this.store.missionCompletions.filter(
      (c) =>
        c.missionId === m.id &&
        c.userId === userId &&
        (!periodic || c.conversionId.endsWith(`:` + period)),
    ).length;
    const completed = completionsThisPeriod >= m.maxCompletionsPerUser;

    let progress = completed ? 1 : 0;
    let target = 1;
    for (const [key, read] of metrics) {
      if (cfg[key]) {
        target = Number(cfg[key]);
        progress = Math.min(target, read());
        break;
      }
    }
    return { period, completed, completionsThisPeriod, progress, target };
  }

  public listMissions(userId: string) {
    return Array.from(this.store.missions.values())
      .filter((m) => m.status === 'ACTIVE')
      .map((m) => {
        const ev = this.evaluateMission(userId, m);
        return {
          ...m,
          completed: ev.completed,
          readyToClaim:
            !ev.completed &&
            m.verificationMethod === MissionVerificationMethod.AUTOMATIC_GAME_STATE &&
            ev.progress >= ev.target,
          userCompletions: ev.completionsThisPeriod,
          progress: ev.progress,
          target: ev.target,
          period: ev.period,
        };
      });
  }

  public async verifyAndClaimMission(userId: string, missionId: string) {
    const mission = this.store.missions.get(missionId);
    if (!mission || mission.status !== 'ACTIVE') {
      throw new NotFoundException('MISSION_NOT_FOUND');
    }
    if (mission.verificationMethod === MissionVerificationMethod.SIGNED_WEBHOOK_CONVERSION) {
      throw new BadRequestException('SPONSORED_MISSION_REQUIRES_SIGNED_PROVIDER_WEBHOOK');
    }

    return this.store.withLock(`mission:${userId}:${missionId}`, async () => {
      const ev = this.evaluateMission(userId, mission);
      if (ev.completed) throw new ConflictException('MISSION_ALREADY_COMPLETED');
      if (mission.globalMaxCompletions && mission.currentCompletions >= mission.globalMaxCompletions) {
        throw new ConflictException('MISSION_BUDGET_EXHAUSTED');
      }

      if (mission.verificationMethod === MissionVerificationMethod.AUTOMATIC_GAME_STATE) {
        if (ev.progress < ev.target) {
          throw new ConflictException(`REQUIREMENT_NOT_MET:${ev.progress}/${ev.target}`);
        }
      } else if (mission.verificationMethod === MissionVerificationMethod.TELEGRAM_CHANNEL_MEMBER) {
        const user = this.store.users.get(userId)!;
        const cfg = (mission.verificationConfig ?? {}) as Record<string, any>;
        const membership = await this.telegramAdapter.verifyChannelMembership(
          user.telegramId,
          String(cfg.chatId || '@GlitchPetOfficial'),
        );
        if (membership === 'unavailable') throw new ServiceUnavailableException('CHANNEL_CHECK_UNAVAILABLE');
        if (membership === 'not_member') throw new ConflictException('TELEGRAM_CHANNEL_MEMBERSHIP_NOT_VERIFIED');
      }

      return this.payoutMissionConversion({
        missionId,
        userId,
        conversionId: `auto:${missionId}:${userId}:${ev.completionsThisPeriod + 1}:${ev.period}`,
        verifiedBy: mission.verificationMethod,
      });
    });
  }

  /**
   * Server-to-server signed webhook conversion handler for Sponsor / Offerwall missions.
   * Rejects invalid signatures and strictly deduplicates by `conversionId`.
   */
  public async handleSignedSponsorWebhook(params: {
    sponsorId: string;
    missionId: string;
    userId: string;
    conversionId: string;
    signatureHex: string;
    rawPayload: string;
  }) {
    const sponsor = this.store.sponsors.get(params.sponsorId);
    if (!sponsor || !sponsor.isActive) {
      throw new NotFoundException('SPONSOR_NOT_FOUND');
    }
    if (!verifyHmacSignature(params.rawPayload, sponsor.webhookSecret, params.signatureHex)) {
      throw new UnauthorizedException('INVALID_WEBHOOK_SIGNATURE');
    }
    // A valid signature only covers this sponsor's own active webhook missions, for a real
    // player, within the mission's per-user and global caps.
    const conversionId = String(params.conversionId ?? '');
    if (!conversionId || conversionId.length > 128) throw new BadRequestException('INVALID_CONVERSION_ID');
    const user = this.store.users.get(String(params.userId ?? ''));
    if (!user || user.status === UserStatus.SUSPENDED) throw new NotFoundException('USER_NOT_FOUND');
    const mission = this.store.missions.get(String(params.missionId ?? ''));
    const missionSponsor = mission
      ? String((mission.verificationConfig as any)?.sponsorId ?? mission.sponsorCampaignId ?? '')
      : '';
    if (
      !mission ||
      mission.status !== 'ACTIVE' ||
      mission.verificationMethod !== MissionVerificationMethod.SIGNED_WEBHOOK_CONVERSION ||
      missionSponsor !== sponsor.id
    ) {
      throw new NotFoundException('MISSION_NOT_FOUND');
    }
    return this.store.withLock(`mission:${user.id}:${mission.id}`, async () => {
      if (this.store.missionConversionIds.has(`${sponsor.id}:${conversionId}`)) {
        return { idempotentReplay: true, conversionId };
      }
      const userCompletions = this.store.missionCompletions.filter(
        (c) => c.missionId === mission.id && c.userId === user.id,
      ).length;
      if (userCompletions >= Math.max(1, mission.maxCompletionsPerUser || 1)) {
        throw new ConflictException('MISSION_ALREADY_COMPLETED');
      }
      if (mission.globalMaxCompletions && mission.currentCompletions >= mission.globalMaxCompletions) {
        throw new ConflictException('MISSION_BUDGET_EXHAUSTED');
      }
      return this.payoutMissionConversion({
        missionId: mission.id,
        userId: user.id,
        conversionId: `${sponsor.id}:${conversionId}`,
        verifiedBy: `sponsor:${sponsor.id}`,
      });
    });
  }

  public async payoutMissionConversion(params: {
    missionId: string;
    userId: string;
    conversionId: string;
    verifiedBy: string;
  }) {
    return this.store.withLock(`mission:conv:${params.conversionId}`, async () => {
      if (this.store.missionConversionIds.has(params.conversionId)) {
        return { idempotentReplay: true, conversionId: params.conversionId };
      }

      const mission = this.store.missions.get(params.missionId);
      if (!mission) throw new NotFoundException('MISSION_NOT_FOUND');
      if (!this.store.users.has(params.userId)) throw new NotFoundException('USER_NOT_FOUND');

      // Checked again here: other players may have taken the last places while Telegram was answering.
      if (mission.globalMaxCompletions && mission.currentCompletions >= mission.globalMaxCompletions) {
        throw new ConflictException('MISSION_BUDGET_EXHAUSTED');
      }

      this.store.missionConversionIds.add(params.conversionId);
      mission.currentCompletions += 1;

      await this.ledger.credit({
        idempotencyKey: `mission_reward:${params.conversionId}`,
        userId: params.userId,
        currency: mission.rewardCurrency,
        type: 'MISSION_REWARD',
        amount: mission.rewardAmount,
        source: `mission:${mission.code}`,
        destination: `wallet:${params.userId}:${mission.rewardCurrency}`,
        referenceId: params.conversionId,
      });

      if (mission.bonusDna > 0) {
        await this.ledger.credit({
          idempotencyKey: `mission_dna:${params.conversionId}`,
          userId: params.userId,
          currency: CurrencyCode.DNA,
          type: 'MISSION_REWARD',
          amount: mission.bonusDna,
          source: `mission:${mission.code}`,
          destination: `wallet:${params.userId}:DNA`,
          referenceId: params.conversionId,
        });
      }

      const completion = {
        id: this.store.newId('mcp'),
        missionId: mission.id,
        userId: params.userId,
        conversionId: params.conversionId,
        verifiedBy: params.verifiedBy,
        rewardPaid: mission.rewardAmount,
        completedAt: new Date().toISOString(),
      };
      this.store.missionCompletions.unshift(completion);

      return { idempotentReplay: false, completion, wallets: this.ledger.getUserWallets(params.userId) };
    });
  }

  // ==========================================================================
  // ADVERTISING (MODULAR REWARDED VIDEO — ADSGRAM / TADS / SANDBOX)
  // ==========================================================================

  /** Validates the client's placement; an absent one is the Tasks bonus video. */
  private parseAdRequest(body?: { placement?: unknown; targetId?: unknown }): {
    placement: AdPlacement;
    targetId?: string;
  } {
    const placement = (body?.placement ?? 'bonus') as AdPlacement;
    if (!AD_PLACEMENTS.includes(placement)) throw new BadRequestException('INVALID_AD_PLACEMENT');
    const targetId = typeof body?.targetId === 'string' ? body.targetId.slice(0, 80) : undefined;
    return { placement, targetId };
  }

  /** Gives what one verified ad view earned: wallet reward for the bonus video, else the gameplay effect. */
  private async grantAd(evt: AdEventRecord) {
    const placement = evt.placement ?? 'bonus';
    if (placement === 'bonus') return this.creditAdReward(evt.userId, evt.providerId, evt.impressionId);
    const rewardSpark = await this.game.applyAdPlacement(evt.userId, placement, evt.targetId);
    return { rewardSpark, rewardGiftCoins: 0 };
  }

  /** Credits SPARK + Gift Coins for one verified ad view. Ledger keys make it idempotent per impression. */
  private async creditAdReward(userId: string, providerId: string, impressionId: string) {
    const rewardSpark = this.store.economy.adRewardSpark ?? 350;
    const rewardGiftCoins = this.store.economy.adRewardGiftCoins ?? 5;
    if (rewardSpark > 0) {
      await this.ledger.credit({
        idempotencyKey: `ad_reward_spark:${impressionId}`,
        userId,
        currency: CurrencyCode.SPARK,
        type: 'AD_REWARD',
        amount: rewardSpark,
        source: `ad:${providerId}`,
        destination: `wallet:${userId}:SPARK`,
        referenceId: impressionId,
      });
    }
    if (rewardGiftCoins > 0) {
      await this.ledger.credit({
        idempotencyKey: `ad_reward_gift:${impressionId}`,
        userId,
        currency: CurrencyCode.GIFT_CREDITS,
        type: 'AD_REWARD',
        amount: rewardGiftCoins,
        source: `ad:${providerId}`,
        destination: `wallet:${userId}:GIFT_CREDITS`,
        referenceId: impressionId,
      });
    }
    return { rewardSpark, rewardGiftCoins };
  }

  /**
   * Sandbox-only: rewards on the client's word. Production rewards come only from the
   * Monetag server postback (startRewardedAd + handleMonetagPostback).
   */
  public async recordRewardedAdWatch(
    userId: string,
    providerId: string,
    impressionId: string,
    request?: { placement?: unknown; targetId?: unknown },
  ) {
    const { placement, targetId } = this.parseAdRequest(request);
    return this.store.withLock(`ad:user:${userId}`, async () => {
      const existing = Array.from(this.store.adEvents.values()).find(
        (e) => e.impressionId === impressionId,
      );
      if (existing) {
        return { adEvent: existing, idempotentReplay: true };
      }

      const todayCount = this.store.countVerifiedAdsToday(userId, placement);
      if (todayCount >= this.store.adDailyLimit(placement)) {
        throw new ConflictException('DAILY_AD_LIMIT_REACHED');
      }
      this.game.assertAdPlacementUsable(userId, placement, targetId);

      const evt: AdEventRecord = {
        id: this.store.newId('adv'),
        providerId,
        userId,
        impressionId,
        campaignId: 'cmp_rewarded_default',
        format: 'rewarded_video' as const,
        rewardSpark: 0,
        rewardGiftCoins: 0,
        estimatedRevenueUsd: 0,
        confirmedRevenueUsd: 0,
        verificationStatus: 'VERIFIED' as const,
        createdAt: new Date().toISOString(),
        placement,
        targetId,
      };
      const { rewardSpark, rewardGiftCoins } = await this.grantAd(evt);
      evt.rewardSpark = rewardSpark;
      evt.rewardGiftCoins = rewardGiftCoins;
      this.store.adEvents.set(evt.id, evt);

      return {
        adEvent: evt,
        rewardSpark,
        rewardGiftCoins,
        dailyAdsUsed: todayCount + 1,
        dailyAdLimit: this.store.adDailyLimit(placement),
        idempotentReplay: false,
        wallets: this.ledger.getUserWallets(userId),
      };
    });
  }

  /** Monetag zone id when the provider is configured, else null. */
  public monetagZoneId(): string | null {
    return monetagZoneId();
  }

  /**
   * Opens one rewarded ad show: makes a single-use ymid that the Mini App passes to
   * Monetag's show_<zone>({ ymid }). The reward is granted only when Monetag's server
   * postback confirms a paid ("valued") impression for that ymid.
   */
  public async startRewardedAd(userId: string, request?: { placement?: unknown; targetId?: unknown }) {
    const { placement, targetId } = this.parseAdRequest(request);
    const zoneId = this.monetagZoneId();
    if (!zoneId) {
      if (process.env.SANDBOX_MODE === 'true') return { provider: 'sandbox' as const };
      throw new ServiceUnavailableException('AD_PROVIDER_NOT_CONFIGURED');
    }
    return this.store.withLock(`ad:user:${userId}`, async () => {
      const limit = this.store.adDailyLimit(placement);
      if (this.store.countVerifiedAdsToday(userId, placement) >= limit) {
        throw new ConflictException('DAILY_AD_LIMIT_REACHED');
      }
      this.game.assertAdPlacementUsable(userId, placement, targetId);
      const todayPrefix = new Date().toISOString().slice(0, 10);
      const startedToday = Array.from(this.store.adEvents.values()).filter(
        (e) =>
          e.userId === userId &&
          e.providerId === 'monetag' &&
          (e.placement ?? 'bonus') === placement &&
          e.createdAt.startsWith(todayPrefix),
      ).length;
      if (startedToday >= Math.max(10, limit * 4)) {
        throw new ConflictException('AD_START_LIMIT_REACHED');
      }

      const ymid = `gp${crypto.randomBytes(12).toString('hex')}`;
      const evt: AdEventRecord = {
        id: this.store.newId('adv'),
        providerId: 'monetag',
        userId,
        impressionId: ymid,
        campaignId: `monetag:${zoneId}`,
        format: 'rewarded_video' as const,
        rewardSpark: 0,
        rewardGiftCoins: 0,
        estimatedRevenueUsd: 0,
        confirmedRevenueUsd: 0,
        verificationStatus: 'PENDING' as const,
        createdAt: new Date().toISOString(),
        placement,
        targetId,
      };
      this.store.adEvents.set(evt.id, evt);
      this.logger.log(`Monetag ad started ymid=${ymid.slice(0, 10)}… user=${userId} placement=${placement}`);
      return { provider: 'monetag' as const, zoneId, ymid };
    });
  }

  /** Lets the Mini App see whether the postback for its ymid has arrived. */
  public getRewardedAdStatus(userId: string, ymid: string) {
    const evt = Array.from(this.store.adEvents.values()).find(
      (e) => e.impressionId === ymid && e.userId === userId,
    );
    if (!evt) throw new NotFoundException('AD_SHOW_NOT_FOUND');
    return {
      status: evt.verificationStatus,
      rewardSpark: evt.rewardSpark,
      rewardGiftCoins: evt.rewardGiftCoins,
      dailyAdsUsed: this.store.countVerifiedAdsToday(userId, evt.placement ?? 'bonus'),
      dailyAdLimit: this.store.adDailyLimit(evt.placement ?? 'bonus'),
      wallets: evt.verificationStatus === 'VERIFIED' ? this.ledger.getUserWallets(userId) : undefined,
    };
  }

  /**
   * Monetag server postback (GET, macros in the query). Monetag signs nothing, so the URL
   * carries our own secret, which stays in Monetag's dashboard and never reaches the app.
   * Rewards only a "valued" impression, once per ymid; answers 200 for anything it ignores
   * so Monetag does not keep retrying.
   */
  public async handleMonetagPostback(query: Record<string, string | undefined>) {
    const info = `ymid=${String(query.ymid ?? '').slice(0, 10)}… event=${query.event_type ?? '-'} reward=${query.reward_event_type ?? '-'} price=${query.estimated_price ?? '-'} tg=${query.telegram_id ? 'yes' : 'no'}`;
    try {
      const res = await this.processMonetagPostback(query);
      this.logger.log(`Monetag postback ${info} -> ${res.result}`);
      return res;
    } catch (err) {
      this.logger.warn(`Monetag postback ${info} -> ${(err as Error).message}`);
      throw err;
    }
  }

  private async processMonetagPostback(query: Record<string, string | undefined>) {
    const expected = process.env.MONETAG_POSTBACK_SECRET || '';
    // A '+' pasted unencoded into the postback URL arrives as a space; undo that.
    const given = String(query.secret ?? '').replace(/ /g, '+');
    const digest = (v: string) => crypto.createHash('sha256').update(v).digest();
    if (!expected || !crypto.timingSafeEqual(digest(given), digest(expected))) {
      throw new ForbiddenException('BAD_POSTBACK_SECRET');
    }

    const ymid = String(query.ymid ?? '');
    const eventType = String(query.event_type ?? '');
    const valued = String(query.reward_event_type ?? '') === 'valued';
    const price = Number.parseFloat(String(query.estimated_price ?? '0'));
    const priceUsd = Number.isFinite(price) && price > 0 && price < 10 ? price : 0;

    const evt = ymid
      ? Array.from(this.store.adEvents.values()).find(
          (e) => e.impressionId === ymid && e.providerId === 'monetag',
        )
      : undefined;
    if (!evt) return { ok: true, result: 'ignored_unknown_ymid' };

    return this.store.withLock(`ad:user:${evt.userId}`, async () => {
      if (valued && priceUsd > 0) {
        evt.confirmedRevenueUsd = Number((evt.confirmedRevenueUsd + priceUsd).toFixed(7));
        if (eventType === 'impression') evt.estimatedRevenueUsd = priceUsd;
      }
      if (eventType !== 'impression' || evt.verificationStatus !== 'PENDING') {
        this.store.adEvents.set(evt.id, evt);
        return { ok: true, result: 'noted' };
      }

      const user = this.store.users.get(evt.userId);
      const tgId = String(query.telegram_id ?? '');
      const reject = (result: string) => {
        evt.verificationStatus = 'REJECTED';
        this.store.adEvents.set(evt.id, evt);
        return { ok: true, result };
      };
      if (!user) return reject('rejected_unknown_user');
      if (tgId && tgId !== String(user.telegramId)) return reject('rejected_telegram_mismatch');
      if (!valued) return reject('rejected_non_valued');
      const placement = evt.placement ?? 'bonus';
      if (this.store.countVerifiedAdsToday(evt.userId, placement) >= this.store.adDailyLimit(placement)) {
        return reject('rejected_daily_limit');
      }

      const { rewardSpark, rewardGiftCoins } = await this.grantAd(evt);
      evt.rewardSpark = rewardSpark;
      evt.rewardGiftCoins = rewardGiftCoins;
      evt.verificationStatus = 'VERIFIED';
      evt.createdAt = new Date().toISOString();
      this.store.adEvents.set(evt.id, evt);
      return { ok: true, result: 'rewarded' };
    });
  }

  // ==========================================================================
  // REFERRAL CENTER
  // ==========================================================================

  /** A ready picture invite for WebApp.shareMessage; null when Telegram can't make one (the app then shares the link). */
  public async prepareReferralShare(userId: string): Promise<{ messageId: string | null }> {
    const user = this.store.users.get(userId)!;
    const lang = toLang(user.locale);
    const { text, button } = INVITE_MESSAGE[lang];
    const messageId = await this.telegramAdapter.prepareShareMessage(user.telegramId, `invite-${lang}`, text, {
      text: button,
      url: inviteLink(user),
    });
    return { messageId };
  }

  public getReferralOverview(userId: string) {
    const user = this.store.users.get(userId)!;
    const minActiveDaysForGift = 7;
    const refs = Array.from(this.store.referrals.values())
      .filter((r) => r.referrerId === userId)
      .map((r) => {
        const referee = this.store.users.get(r.refereeId);
        const activeDays = referee
          ? Math.max(referee.activeDays ?? 1, referee.loginStreak ?? 1)
          : (r.activeDays ?? minActiveDaysForGift);
        return {
          ...r,
          activeDays,
          expeditionsDone: referee?.totalExpeditions ?? 0,
          isGiftEligible: r.isQualified && activeDays >= minActiveDaysForGift,
        };
      });
    return {
      referralCode: user.referralCode,
      deepLink: inviteLink(user),
      totalInvited: refs.length,
      qualifiedCount: refs.filter((r) => r.isQualified).length,
      giftEligibleFriendsCount: refs.filter((r) => r.isGiftEligible).length,
      minActiveDaysForGift,
      totalSparkEarned: refs.reduce((sum, r) => sum + r.rewardSparkPaid, 0),
      totalDnaEarned: refs.reduce((sum, r) => sum + r.rewardDnaPaid, 0),
      qualifyingExpeditionsRequired: this.store.economy.referralQualifyingExpeditions,
      rewardSparkPerQualified: this.store.economy.referralRewardSpark,
      rewardDnaPerQualified: this.store.economy.referralRewardDna,
      referrals: refs,
    };
  }

  // ==========================================================================
  // DETERMINISTIC SERVER-AUTHORITATIVE PVP BATTLE ARENA
  // ==========================================================================

  public async fightPvP(
    userId: string,
    options?: {
      petId?: string;
      stance?: 'BLITZ' | 'TACTICAL' | 'FORTRESS';
      tier?: 'TRAINING' | 'RANKED' | 'BOSS';
    },
  ) {
    const eco = this.store.economy;
    const stance = options?.stance || 'TACTICAL';
    const tier = options?.tier || 'RANKED';
    // Anything else would turn the pet's energy into NaN.
    if (!['BLITZ', 'TACTICAL', 'FORTRESS'].includes(stance)) throw new BadRequestException('INVALID_STANCE');
    if (!['TRAINING', 'RANKED', 'BOSS'].includes(tier)) throw new BadRequestException('INVALID_TIER');

    const tierConfig = {
      TRAINING: { energyCost: BATTLE_ENERGY_COST.TRAINING, oppScale: 0.85, sparkMult: 0.7, dnaMult: 0.5, eggDropChance: 0.08 },
      RANKED: { energyCost: BATTLE_ENERGY_COST.RANKED, oppScale: 1.0, sparkMult: 1.0, dnaMult: 1.0, eggDropChance: 0.22 },
      BOSS: { energyCost: BATTLE_ENERGY_COST.BOSS, oppScale: 1.22, sparkMult: 1.85, dnaMult: 2.2, eggDropChance: 0.45 },
    }[tier];

    return this.store.withLock(`battle:${userId}`, async () => {
      const user = this.store.users.get(userId)!;
      const userPets = this.game.getUserPets(userId);
      const pet =
        (options?.petId ? userPets.find((p) => p.id === options.petId) : userPets.find((p) => p.isActive)) ??
        userPets[0];
      if (!pet) throw new NotFoundException('ACTIVE_PET_NOT_FOUND');

      const nowMs = Date.now();
      if (this.game.isAway(pet, nowMs)) throw new ConflictException('PET_ON_EXPEDITION');
      this.game.syncPet(pet, nowMs);
      if (pet.energy < tierConfig.energyCost) {
        throw new ConflictException('PET_TOO_TIRED');
      }
      pet.sleeping = false;
      pet.energy -= tierConfig.energyCost;
      // Happy pets fight better: 0.9x (miserable) … 1.1x (ecstatic)
      const moodPower = 0.9 + this.game.getMood(pet, nowMs) / 500;

      const candidates = Array.from(this.store.pets.values()).filter((p) => p.userId !== userId);
      candidates.sort((a, b) => Math.abs(a.power - pet.power) - Math.abs(b.power - pet.power));
      const oppPet = candidates[0] ?? pet;
      const oppUser = this.store.users.get(oppPet.userId);

      // Elemental Advantage Triangle: VOLT > VOID > PLASMA > VOLT; AETHER +15% vs all
      const beats: Record<string, string> = { VOLT: 'VOID', VOID: 'PLASMA', PLASMA: 'VOLT' };
      let elementalAdvantage: 'ADVANTAGE' | 'DISADVANTAGE' | 'NEUTRAL' = 'NEUTRAL';
      let elemMult = 1.0;
      if (pet.element === 'AETHER' || beats[pet.element] === oppPet.element) {
        elementalAdvantage = 'ADVANTAGE';
        elemMult = 1.15;
      } else if (beats[oppPet.element] === pet.element) {
        elementalAdvantage = 'DISADVANTAGE';
        elemMult = 0.9;
      }

      // Stance modifiers
      const stanceMod = {
        BLITZ: { atk: 1.22, def: 0.88, critBonus: 0.14 },
        TACTICAL: { atk: 1.08, def: 1.08, critBonus: 0.05 },
        FORTRESS: { atk: 0.92, def: 1.28, critBonus: 0.0 },
      }[stance];

      const skillNames: Record<string, string> = {
        'volt-kit': 'Volt Surge',
        'null-lynx': 'Phase Strike',
        'hex-drake': 'Hex Flame',
        'aether-seraph': 'Singularity Nova',
      };

      const seed = crypto.randomBytes(16).toString('hex');
      const rng = createSeededRng(seed);

      const playerMaxHp = Math.round((240 + pet.defense * 6 + pet.level * 15) * stanceMod.def);
      const opponentMaxHp = Math.round((220 + oppPet.defense * 5 + oppPet.level * 12) * tierConfig.oppScale);
      let playerHp = playerMaxHp;
      let opponentHp = opponentMaxHp;
      const rounds: BattleRecord['rounds'] = [];

      let turn: 'PLAYER' | 'OPPONENT' = pet.speed >= oppPet.speed ? 'PLAYER' : 'OPPONENT';
      for (let round = 1; round <= 14 && playerHp > 0 && opponentHp > 0; round++) {
        const isPlayer = turn === 'PLAYER';
        const baseAtk = isPlayer
          ? (pet.attack + pet.glitchAffinity * 0.48) * stanceMod.atk * elemMult * moodPower
          : (oppPet.attack + oppPet.glitchAffinity * 0.4) * tierConfig.oppScale;
        const baseDef = isPlayer
          ? oppPet.defense * 0.34 * tierConfig.oppScale
          : pet.defense * 0.36 * stanceMod.def;

        const critChance = isPlayer ? 0.2 + stanceMod.critBonus : 0.16;
        const crit = rng() < critChance;
        const skillProc = isPlayer && round % 3 === 0;
        const variance = 0.9 + rng() * 0.2;
        const damage = Math.max(
          14,
          Math.round((baseAtk * 1.45 - baseDef) * variance * (crit ? 1.55 : 1) * (skillProc ? 1.25 : 1)),
        );

        if (isPlayer) {
          opponentHp = Math.max(0, opponentHp - damage);
        } else {
          playerHp = Math.max(0, playerHp - damage);
        }

        rounds.push({
          round,
          actor: turn,
          damage,
          crit,
          skillTriggered: skillProc ? skillNames[pet.speciesSlug] || 'Glitch Burst' : undefined,
          playerHp,
          opponentHp,
        });

        turn = isPlayer ? 'OPPONENT' : 'PLAYER';
      }

      const isWinner = opponentHp <= 0 || playerHp >= opponentHp;
      const sparkReward = Math.round((isWinner ? eco.battleWinSpark : eco.battleLossSpark) * tierConfig.sparkMult);
      const dnaReward = isWinner ? Math.round(eco.battleWinDna * tierConfig.dnaMult) : 0;

      if (isWinner) user.battlesWon += 1;
      else user.battlesLost += 1;
      this.store.bumpActivity(user, 'battles', 1, nowMs);
      if (isWinner) this.store.bumpActivity(user, 'battlesWon', 1, nowMs);
      pet.joy = Math.min(100, Math.max(0, pet.joy + (isWinner ? 6 : -4)));

      const battleId = this.store.newId('btl');
      await this.ledger.credit({
        idempotencyKey: `battle_spark:${battleId}`,
        userId,
        currency: CurrencyCode.SPARK,
        type: 'BATTLE_REWARD',
        amount: sparkReward,
        source: `arena:${tier.toLowerCase()}`,
        destination: `wallet:${userId}:SPARK`,
        referenceId: battleId,
      });
      if (dnaReward > 0) {
        await this.ledger.credit({
          idempotencyKey: `battle_dna:${battleId}`,
          userId,
          currency: CurrencyCode.DNA,
          type: 'BATTLE_REWARD',
          amount: dnaReward,
          source: `arena:${tier.toLowerCase()}`,
          destination: `wallet:${userId}:DNA`,
          referenceId: battleId,
        });
      }

      // Chance to drop a Mystery Egg on Arena Victory!
      let eggDropped: BattleRecord['eggDropped'];
      if (isWinner && rng() < tierConfig.eggDropChance) {
        const dropTier: 'COMMON' | 'RARE' | 'MYTHIC' =
          tier === 'BOSS' ? (rng() < 0.25 ? 'MYTHIC' : 'RARE') : 'COMMON';
        const cat = this.store.eggCatalog.find((e) => e.tier === dropTier)!;
        const eggId = this.store.newId('egg');
        this.store.userEggs.set(eggId, {
          id: eggId,
          userId,
          tier: dropTier,
          name: cat.name,
          source: `${tier} Arena Victory Drop`,
          hatched: false,
          createdAt: new Date().toISOString(),
        });
        eggDropped = { id: eggId, tier: dropTier, name: cat.name };
      }

      const record: BattleRecord = {
        id: battleId,
        seed,
        userId,
        userPetName: pet.nickname,
        userPetPower: pet.power,
        userElement: pet.element,
        stance,
        tier,
        opponentName: tier === 'BOSS' ? `Boss ${oppUser?.displayName || 'Overlord'}` : oppUser?.displayName || 'Arena Rival',
        opponentPetName: oppPet.nickname,
        opponentPetPower: Math.round(oppPet.power * tierConfig.oppScale),
        opponentElement: oppPet.element,
        elementalAdvantage,
        isWinner,
        playerMaxHp,
        opponentMaxHp,
        rounds,
        sparkReward,
        dnaReward,
        eggDropped,
        createdAt: new Date().toISOString(),
      };
      this.store.battles.unshift(record);

      return {
        battle: record,
        pet: this.game.petView(pet, nowMs),
        wallets: this.ledger.getUserWallets(userId),
      };
    });
  }

  public getBattleHistory(userId: string) {
    return this.store.battles.filter((b) => b.userId === userId).slice(0, 30);
  }

  // ==========================================================================
  // LEADERBOARDS
  // ==========================================================================

  public getLeaderboard(category: 'power' | 'spark' | 'battles' | 'referrals' = 'power') {
    const players = Array.from(this.store.users.values()).filter((u) => u.status !== UserStatus.SUSPENDED);
    const rows = players.map((u) => {
      const pets = this.game.getUserPets(u.id);
      const maxPower = Math.max(0, ...pets.map((p) => p.power));
      const spark = this.store.getWallet(u.id, CurrencyCode.SPARK).available;
      const refs = Array.from(this.store.referrals.values()).filter(
        (r) => r.referrerId === u.id && r.isQualified,
      ).length;

      let score = maxPower;
      if (category === 'spark') score = spark;
      if (category === 'battles') score = u.battlesWon;
      if (category === 'referrals') score = refs;

      return {
        userId: u.id,
        displayName: u.displayName,
        username: u.username,
        score,
        petName: pets.find((p) => p.isActive)?.nickname ?? 'VoltKit',
        battlesWon: u.battlesWon,
      };
    });

    rows.sort((a, b) => b.score - a.score);
    return rows.slice(0, 50).map((r, idx) => ({ ...r, rank: idx + 1 }));
  }
}
