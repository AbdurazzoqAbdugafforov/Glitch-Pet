import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AD_PLACEMENTS,
  AD_PLACEMENT_CONFIG,
  AdPlacement,
  BOOST_CONFIG,
  BoostKey,
  CurrencyCode,
  DailyBoosterKey,
  EXPEDITION_LOCATIONS,
  ExpeditionLocation,
  FraudSeverity,
  LEAGUES,
  RenamePetRequestSchema,
  StartExpeditionSchema,
  calculateMood,
  calculatePetPower,
  expeditionSuccessChance,
  getAutoTapPendingSpark,
  getAutoTapRatePerHour,
  getBoostUpgradeCost,
  getEnergyRegenBonusForLevel,
  getLeagueForLevel,
  getMaxEnergyForLevel,
  moodLabel,
  moodRewardMultiplier,
  projectPetNeeds,
  upgradeCostForLevel,
  xpRequiredForLevel,
} from '@glitch-pet/shared';
import crypto from 'node:crypto';
import { monetagZoneId } from '../../common/ads';
import { createSeededRng } from '../../common/crypto';
import { LedgerService } from '../../common/ledger.service';
import {
  ExpeditionRecord,
  PetRecord,
  StoreService,
  UserRecord,
} from '../../common/store.service';

export type PetAttribute = 'attack' | 'defense' | 'speed' | 'glitchAffinity';
const UPGRADABLE: PetAttribute[] = ['attack', 'defense', 'speed', 'glitchAffinity'];

export const BATTLE_ENERGY_COST = { TRAINING: 15, RANKED: 25, BOSS: 40 } as const;

@Injectable()
export class GameService {
  constructor(
    private readonly store: StoreService,
    private readonly ledger: LedgerService,
  ) {}

  // ==========================================================================
  // PET NEEDS
  // ==========================================================================

  private getPetEnergyParams(userId: string, nowMs = Date.now()) {
    const user = this.store.users.get(userId);
    if (!user) {
      return { maxEnergy: 100, energyRegenBonusPerHour: 0, boosts: null };
    }
    const boosts = this.store.ensureUserBoosts(user, nowMs);
    return {
      maxEnergy: getMaxEnergyForLevel(boosts.energyLimitLevel),
      energyRegenBonusPerHour: getEnergyRegenBonusForLevel(boosts.rechargeSpeedLevel),
      boosts,
    };
  }

  /** Projects needs to `nowMs` and persists the snapshot. Call before any change. */
  public syncPet(pet: PetRecord, nowMs = Date.now()): PetRecord {
    const ep = this.getPetEnergyParams(pet.userId, nowMs);
    const needs = projectPetNeeds(pet, this.store.economy, nowMs, ep);
    pet.hunger = needs.hunger;
    pet.joy = needs.joy;
    pet.energy = needs.energy;
    pet.needsUpdatedMs = nowMs;
    return pet;
  }

  public getMood(pet: PetRecord, nowMs = Date.now()): number {
    const ep = this.getPetEnergyParams(pet.userId, nowMs);
    return calculateMood(projectPetNeeds(pet, this.store.economy, nowMs, ep), ep.maxEnergy);
  }

  public isAway(pet: PetRecord, nowMs = Date.now()): boolean {
    return pet.awayUntilMs > nowMs;
  }

  public getActiveExpedition(petId: string): ExpeditionRecord | undefined {
    for (const exp of this.store.expeditions.values()) {
      if (exp.petId === petId && exp.status === 'ACTIVE') return exp;
    }
    return undefined;
  }

  /** Client-facing pet view with live needs, mood and cooldowns. */
  public petView(pet: PetRecord, nowMs = Date.now()) {
    const eco = this.store.economy;
    const ep = this.getPetEnergyParams(pet.userId, nowMs);
    const needs = projectPetNeeds(pet, eco, nowMs, ep);
    const mood = calculateMood(needs, ep.maxEnergy);
    const expedition = this.getActiveExpedition(pet.id);
    let status: 'HOME' | 'SLEEPING' | 'AWAY' | 'RETURNED' = pet.sleeping ? 'SLEEPING' : 'HOME';
    if (expedition) status = expedition.endsAtMs > nowMs ? 'AWAY' : 'RETURNED';
    const league = getLeagueForLevel(pet.level);
    const multitapBonus = Math.max(0, (ep.boosts?.multitapLevel ?? 1) - 1);
    const baseTapPower = league.tapPower + multitapBonus;
    return {
      ...pet,
      hunger: Math.round(needs.hunger),
      joy: Math.round(needs.joy),
      // Not rounded: rounding 0.6 up to 1 let the app offer a tap the server then
      // refused (it spends whole energy points), and every reply nudged the bar.
      energy: Math.floor(needs.energy * 100) / 100,
      maxEnergy: ep.maxEnergy,
      energyRegenPerHour: eco.energyRegenPerHour + ep.energyRegenBonusPerHour,
      sleepEnergyRegenPerHour: eco.sleepEnergyRegenPerHour + ep.energyRegenBonusPerHour * 1.5,
      needsUpdatedMs: nowMs,
      mood,
      moodLabel: moodLabel(mood),
      moodMultiplier: moodRewardMultiplier(mood),
      league,
      tapPower: baseTapPower,
      status,
      expedition: expedition ? this.expeditionView(expedition, nowMs) : null,
      xpRequired: xpRequiredForLevel(pet.level),
      playReadyInSec: Math.max(
        0,
        Math.ceil((pet.lastPlayedMs + eco.playCooldownSec * 1000 - nowMs) / 1000),
      ),
      cuddleReadyInSec: Math.max(
        0,
        Math.ceil((pet.lastCuddledMs + eco.cuddleCooldownSec * 1000 - nowMs) / 1000),
      ),
      upgradeCost: upgradeCostForLevel(pet.level, eco.upgradeBaseCostSpark, eco.upgradeCostMultiplier),
      evolveCostDna: Math.floor(eco.evolutionBaseCostDna * Math.pow(2.0, pet.evolutionStage - 1)),
      evolveRequiredLevel: pet.evolutionStage * 3,
    };
  }

  private applyXp(pet: PetRecord, xp: number): boolean {
    pet.xp += xp;
    let leveledUp = false;
    while (pet.xp >= xpRequiredForLevel(pet.level)) {
      pet.xp -= xpRequiredForLevel(pet.level);
      pet.level += 1;
      pet.attack += 3;
      pet.defense += 2;
      pet.speed += 2;
      pet.glitchAffinity += 3;
      leveledUp = true;
    }
    pet.power = calculatePetPower(pet);
    return leveledUp;
  }

  private requireUser(userId: string): UserRecord {
    const user = this.store.users.get(userId);
    if (!user) throw new NotFoundException('USER_NOT_FOUND');
    return user;
  }

  private requirePet(userId: string, petId: string): PetRecord {
    const pet = this.store.pets.get(petId);
    if (!pet || pet.userId !== userId) throw new NotFoundException('PET_NOT_FOUND');
    return pet;
  }

  private requireHome(pet: PetRecord, nowMs: number) {
    if (this.isAway(pet, nowMs)) throw new ConflictException('PET_ON_EXPEDITION');
  }

  private recordCare(user: UserRecord, nowMs: number) {
    user.totalCareActions += 1;
    this.store.bumpActivity(user, 'careActions', 1, nowMs);
  }

  public getUserPets(userId: string): PetRecord[] {
    return Array.from(this.store.pets.values()).filter((p) => p.userId === userId);
  }

  // ==========================================================================
  // PROFILE
  // ==========================================================================

  public getProfilePayload(userId: string) {
    const user = this.requireUser(userId);
    const nowMs = Date.now();
    this.store.rollActivityPeriods(user, nowMs);
    const eco = this.store.economy;
    const pets = this.getUserPets(userId)
      .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.createdAt.localeCompare(b.createdAt))
      .map((p) => this.petView(p, nowMs));
    const activePet = pets.find((p) => p.isActive) ?? pets[0];
    const wallets = this.ledger.getUserWallets(userId);
    const unreadNotifications = this.store.notifications.filter(
      (n) => n.userId === userId && !n.isRead,
    ).length;

    const dailyAdsUsed = this.store.countVerifiedAdsToday(userId, 'bonus', nowMs);
    const adsAvailable = process.env.SANDBOX_MODE === 'true' || monetagZoneId() !== null;
    const adsLeft = Object.fromEntries(
      AD_PLACEMENTS.map((p) => [
        p,
        adsAvailable
          ? Math.max(0, this.store.adDailyLimit(p) - this.store.countVerifiedAdsToday(userId, p, nowMs))
          : 0,
      ]),
    ) as Record<AdPlacement, number>;

    return {
      user,
      wallets: {
        SPARK: wallets.SPARK.available,
        SPARK_RESERVED: wallets.SPARK.reserved,
        DNA: wallets.DNA.available,
        GIFT_CREDITS: wallets.GIFT_CREDITS.available,
        GIFT_CREDITS_RESERVED: wallets.GIFT_CREDITS.reserved,
      },
      activePet,
      pets,
      boosts: this.getBoostsPayload(userId, nowMs),
      speciesCatalog: Array.from(this.store.species.values()),
      collectionStats: {
        totalOwned: pets.length,
        totalSpecies: this.store.species.size,
        totalPower: pets.reduce((s, p) => s + p.power, 0),
        petsAway: pets.filter((p) => p.status === 'AWAY').length,
        petsReturned: pets.filter((p) => p.status === 'RETURNED').length,
      },
      giftCoinStats: {
        balance: wallets.GIFT_CREDITS.available,
        reserved: wallets.GIFT_CREDITS.reserved,
        dailyEarned: user.daily.giftCoinsEarned,
        dailyCap: eco.dailyGiftCoinExpeditionCap,
        maxEggDrop: eco.maxGiftCoinEggDrop,
      },
      economy: {
        feedCostSpark: eco.feedCostSpark,
        feedHungerGain: eco.feedHungerGain,
        playJoyGain: eco.playJoyGain,
        playEnergyCost: eco.playEnergyCost,
        playCooldownSec: eco.playCooldownSec,
        cuddleCooldownSec: eco.cuddleCooldownSec,
        minMoodToEvolve: eco.minMoodToEvolve,
        upgradeBaseCostSpark: eco.upgradeBaseCostSpark,
        upgradeCostMultiplier: eco.upgradeCostMultiplier,
        evolutionBaseCostDna: eco.evolutionBaseCostDna,
        defaultStarsCommission: eco.defaultStarsCommission,
        dailyGiftCoinExpeditionCap: eco.dailyGiftCoinExpeditionCap,
        dailyAdWatchLimit: eco.dailyAdWatchLimit,
        dailyAdsUsed,
        adRewardSpark: eco.adRewardSpark,
        adRewardGiftCoins: eco.adRewardGiftCoins,
        battleEnergyCost: BATTLE_ENERGY_COST,
      },
      ads: {
        left: adsLeft,
        energyGain: AD_PLACEMENT_CONFIG.energyGain,
        speedupSec: AD_PLACEMENT_CONFIG.speedupSec,
      },
      expeditionLocations: EXPEDITION_LOCATIONS,
      leagues: LEAGUES,
      dailyCheckIn: this.getDailyCheckInState(userId),
      unreadNotifications,
      isSandbox: process.env.SANDBOX_MODE === 'true',
      serverTimeMs: nowMs,
      version: '3.0.0',
    };
  }

  // ==========================================================================
  // CARE ACTIONS
  // ==========================================================================

  public async feedPet(userId: string, petId: string) {
    const eco = this.store.economy;
    return this.store.withLock(`game:pet:${userId}`, async () => {
      const user = this.requireUser(userId);
      const pet = this.requirePet(userId, petId);
      const nowMs = Date.now();
      this.requireHome(pet, nowMs);
      this.syncPet(pet, nowMs);
      if (pet.hunger >= 95) throw new ConflictException('PET_NOT_HUNGRY');

      await this.ledger.debit({
        idempotencyKey: `feed:${userId}:${petId}:${this.store.newId('op')}`,
        userId,
        currency: CurrencyCode.SPARK,
        type: 'FEED_PET',
        amount: eco.feedCostSpark,
        source: `wallet:${userId}:SPARK`,
        destination: 'system:sink:feed',
        referenceId: petId,
      });

      pet.sleeping = false;
      pet.hunger = Math.min(100, pet.hunger + eco.feedHungerGain);
      pet.lastFedAt = new Date(nowMs).toISOString();
      const leveledUp = this.applyXp(pet, eco.feedXpGain);
      this.recordCare(user, nowMs);

      return { pet: this.petView(pet, nowMs), leveledUp, wallets: this.ledger.getUserWallets(userId) };
    });
  }

  /**
   * Server-authoritative batched coin tap: spends 1 energy per tap, awards
   * League-scaled SPARK via the immutable ledger, and grants +1 XP per tap.
   */
  public async tapPet(userId: string, petId: string, requestedTaps = 1) {
    const count = Math.floor(Number(requestedTaps));
    if (!Number.isFinite(count) || count < 1) {
      throw new BadRequestException('INVALID_TAP_COUNT');
    }
    const clampedRequest = Math.min(50, count);

    return this.store.withLock(`game:pet:${userId}`, async () => {
      const user = this.requireUser(userId);
      const pet = this.requirePet(userId, petId);
      const nowMs = Date.now();
      this.requireHome(pet, nowMs);
      this.syncPet(pet, nowMs);

      const boosts = this.store.ensureUserBoosts(user, nowMs);
      const turboActive = boosts.turboUntilMs > nowMs;
      const availableEnergy = Math.floor(pet.energy);
      if (!turboActive && availableEnergy < 1) {
        throw new ConflictException('PET_TOO_TIRED');
      }

      // Human-speed cap: a token bucket of TAP_RATE taps/second (burst TAP_BURST) per player,
      // so scripts cannot farm SPARK by spamming requests (turbo skips the energy limit).
      const TAP_RATE = 20;
      const TAP_BURST = 100;
      const lastRefill = user.tapRefillAtMs ?? nowMs;
      const budget = Math.min(
        TAP_BURST,
        (user.tapBudget ?? TAP_BURST) + (Math.max(0, nowMs - lastRefill) / 1000) * TAP_RATE,
      );
      if (budget < 1) throw new ConflictException('TAP_RATE_LIMITED');

      const tapsAccepted = Math.min(
        Math.floor(budget),
        turboActive ? clampedRequest : Math.min(clampedRequest, availableEnergy),
      );
      user.tapBudget = budget - tapsAccepted;
      user.tapRefillAtMs = nowMs;
      const league = getLeagueForLevel(pet.level);
      const baseTapPower = league.tapPower + Math.max(0, boosts.multitapLevel - 1);
      const effectiveTapPower = turboActive ? baseTapPower * BOOST_CONFIG.turboMultiplier : baseTapPower;
      const sparkEarned = tapsAccepted * effectiveTapPower;

      pet.sleeping = false;
      if (!turboActive) {
        pet.energy = Math.max(0, pet.energy - tapsAccepted);
      }
      const leveledUp = this.applyXp(pet, tapsAccepted);
      user.totalTaps = (user.totalTaps ?? 0) + tapsAccepted;
      this.store.bumpActivity(user, 'taps', tapsAccepted, nowMs);

      const tapId = this.store.newId('tap');
      await this.ledger.credit({
        idempotencyKey: `tap_spark:${tapId}`,
        userId,
        currency: CurrencyCode.SPARK,
        type: 'TAP_REWARD',
        amount: sparkEarned,
        source: turboActive ? `tap:turbo:${league.id}` : `tap:${league.id}`,
        destination: `wallet:${userId}:SPARK`,
        referenceId: pet.id,
        metadata: { tapsAccepted, tapPower: effectiveTapPower, turboActive },
      });

      return {
        pet: this.petView(pet, nowMs),
        tapsAccepted,
        sparkEarned,
        xpEarned: tapsAccepted,
        leveledUp,
        turboActive,
        league: getLeagueForLevel(pet.level),
        wallets: this.ledger.getUserWallets(userId),
      };
    });
  }

  // ==========================================================================
  // BOOSTS & TAP UPGRADES (Multitap, Energy Limit, Recharge Speed, Auto-Tap)
  // ==========================================================================

  public getBoostsPayload(userId: string, nowMs = Date.now()) {
    const user = this.requireUser(userId);
    const boosts = this.store.ensureUserBoosts(user, nowMs);
    const eco = this.store.economy;
    const maxEnergy = getMaxEnergyForLevel(boosts.energyLimitLevel);
    const regenPerHour = eco.energyRegenPerHour + getEnergyRegenBonusForLevel(boosts.rechargeSpeedLevel);
    const autoTapRatePerHour = getAutoTapRatePerHour(boosts.autoTapLevel);
    const autoTapPendingSpark = getAutoTapPendingSpark(
      boosts.autoTapLevel,
      boosts.lastAutoTapClaimMs,
      nowMs,
    );

    return {
      multitap: {
        level: boosts.multitapLevel,
        maxLevel: BOOST_CONFIG.multitap.maxLevel,
        bonusPerTap: Math.max(0, boosts.multitapLevel - 1),
        nextCost: getBoostUpgradeCost('multitap', boosts.multitapLevel),
      },
      energyLimit: {
        level: boosts.energyLimitLevel,
        maxLevel: BOOST_CONFIG.energyLimit.maxLevel,
        maxEnergy,
        perLevel: BOOST_CONFIG.energyLimit.perLevel,
        nextCost: getBoostUpgradeCost('energyLimit', boosts.energyLimitLevel),
      },
      rechargeSpeed: {
        level: boosts.rechargeSpeedLevel,
        maxLevel: BOOST_CONFIG.rechargeSpeed.maxLevel,
        regenPerHour,
        bonusPerLevelPerHour: BOOST_CONFIG.rechargeSpeed.bonusPerLevelPerHour,
        nextCost: getBoostUpgradeCost('rechargeSpeed', boosts.rechargeSpeedLevel),
      },
      autoTap: {
        level: boosts.autoTapLevel,
        maxLevel: BOOST_CONFIG.autoTap.maxLevel,
        ratePerHour: autoTapRatePerHour,
        sparkPerHourPerLevel: BOOST_CONFIG.autoTap.sparkPerHourPerLevel,
        maxAccrualHours: BOOST_CONFIG.autoTap.maxAccrualHours,
        pendingSpark: autoTapPendingSpark,
        nextCost: getBoostUpgradeCost('autoTap', boosts.autoTapLevel),
      },
      daily: {
        fullEnergyUsed: boosts.dailyFullEnergyUsed,
        fullEnergyLimit: BOOST_CONFIG.dailyFullEnergyLimit,
        fullEnergyRemaining: Math.max(0, BOOST_CONFIG.dailyFullEnergyLimit - boosts.dailyFullEnergyUsed),
        turboUsed: boosts.dailyTurboUsed,
        turboLimit: BOOST_CONFIG.dailyTurboLimit,
        turboRemaining: Math.max(0, BOOST_CONFIG.dailyTurboLimit - boosts.dailyTurboUsed),
        turboUntilMs: boosts.turboUntilMs,
        turboActive: boosts.turboUntilMs > nowMs,
        turboMultiplier: BOOST_CONFIG.turboMultiplier,
        turboDurationSec: BOOST_CONFIG.turboDurationSec,
      },
    };
  }

  public async upgradeBoost(userId: string, boost: string) {
    const valid: BoostKey[] = ['multitap', 'energyLimit', 'rechargeSpeed', 'autoTap'];
    if (!valid.includes(boost as BoostKey)) {
      throw new BadRequestException('INVALID_BOOST');
    }
    const key = boost as BoostKey;

    return this.store.withLock(`game:pet:${userId}`, async () => {
      const user = this.requireUser(userId);
      const nowMs = Date.now();
      const boosts = this.store.ensureUserBoosts(user, nowMs);
      const pets = this.getUserPets(userId);
      for (const p of pets) this.syncPet(p, nowMs);

      const levelField: Record<BoostKey, keyof typeof boosts> = {
        multitap: 'multitapLevel',
        energyLimit: 'energyLimitLevel',
        rechargeSpeed: 'rechargeSpeedLevel',
        autoTap: 'autoTapLevel',
      };
      const currentLevel = Number(boosts[levelField[key]]);
      const cost = getBoostUpgradeCost(key, currentLevel);
      if (cost === null) {
        throw new ConflictException('BOOST_MAX_LEVEL_REACHED');
      }

      await this.ledger.debit({
        idempotencyKey: `boost:${userId}:${key}:${currentLevel + 1}:${this.store.newId('op')}`,
        userId,
        currency: CurrencyCode.SPARK,
        type: 'PET_UPGRADE',
        amount: cost,
        source: `wallet:${userId}:SPARK`,
        destination: `system:sink:boost:${key}`,
        referenceId: `${key}:${currentLevel + 1}`,
        metadata: { boost: key, newLevel: currentLevel + 1 },
      });

      if (key === 'multitap') boosts.multitapLevel += 1;
      else if (key === 'energyLimit') {
        boosts.energyLimitLevel += 1;
        const newMax = getMaxEnergyForLevel(boosts.energyLimitLevel);
        for (const p of pets) {
          p.energy = Math.min(newMax, p.energy + BOOST_CONFIG.energyLimit.perLevel);
          p.needsUpdatedMs = nowMs;
        }
      } else if (key === 'rechargeSpeed') boosts.rechargeSpeedLevel += 1;
      else if (key === 'autoTap') {
        if (boosts.autoTapLevel > 0) {
          const pending = getAutoTapPendingSpark(
            boosts.autoTapLevel,
            boosts.lastAutoTapClaimMs,
            nowMs,
          );
          if (pending >= 1) {
            await this.ledger.credit({
              idempotencyKey: `autotap_preupgrade:${userId}:${this.store.newId('op')}`,
              userId,
              currency: CurrencyCode.SPARK,
              type: 'TAP_REWARD',
              amount: pending,
              source: 'boost:autotap',
              destination: `wallet:${userId}:SPARK`,
              referenceId: `lvl:${boosts.autoTapLevel}`,
            });
          }
        }
        boosts.lastAutoTapClaimMs = nowMs;
        boosts.autoTapLevel += 1;
      }

      user.totalBoostUpgrades = (user.totalBoostUpgrades ?? 0) + 1;
      this.store.bumpActivity(user, 'upgrades', 1, nowMs);

      const activePet = pets.find((p) => p.isActive) ?? pets[0];
      return {
        boost: key,
        newLevel: currentLevel + 1,
        sparkSpent: cost,
        boosts: this.getBoostsPayload(userId, nowMs),
        pet: activePet ? this.petView(activePet, nowMs) : null,
        wallets: this.ledger.getUserWallets(userId),
      };
    });
  }

  public async activateDailyBooster(userId: string, booster: string, petId?: string) {
    const valid: DailyBoosterKey[] = ['fullEnergy', 'turbo'];
    if (!valid.includes(booster as DailyBoosterKey)) {
      throw new BadRequestException('INVALID_BOOSTER');
    }
    const key = booster as DailyBoosterKey;

    return this.store.withLock(`game:pet:${userId}`, async () => {
      const user = this.requireUser(userId);
      const nowMs = Date.now();
      const boosts = this.store.ensureUserBoosts(user, nowMs);
      const pets = this.getUserPets(userId);
      const pet =
        (petId ? pets.find((p) => p.id === petId) : pets.find((p) => p.isActive)) ?? pets[0];
      if (!pet) throw new NotFoundException('PET_NOT_FOUND');

      this.syncPet(pet, nowMs);
      const maxEnergy = getMaxEnergyForLevel(boosts.energyLimitLevel);

      if (key === 'fullEnergy') {
        if (boosts.dailyFullEnergyUsed >= BOOST_CONFIG.dailyFullEnergyLimit) {
          throw new ConflictException('DAILY_BOOSTER_LIMIT_REACHED');
        }
        if (pet.energy >= maxEnergy) {
          throw new ConflictException('ENERGY_ALREADY_FULL');
        }
        pet.energy = maxEnergy;
        pet.sleeping = false;
        pet.needsUpdatedMs = nowMs;
        boosts.dailyFullEnergyUsed += 1;
      } else {
        if (boosts.dailyTurboUsed >= BOOST_CONFIG.dailyTurboLimit) {
          throw new ConflictException('DAILY_BOOSTER_LIMIT_REACHED');
        }
        if (boosts.turboUntilMs > nowMs) {
          throw new ConflictException('TURBO_ALREADY_ACTIVE');
        }
        boosts.turboUntilMs = nowMs + BOOST_CONFIG.turboDurationSec * 1000;
        boosts.dailyTurboUsed += 1;
      }

      return {
        booster: key,
        boosts: this.getBoostsPayload(userId, nowMs),
        pet: this.petView(pet, nowMs),
      };
    });
  }

  // ==========================================================================
  // REWARDED AD EFFECTS
  // ==========================================================================

  /** Refuses an ad whose effect would do nothing, before the player watches it. */
  public assertAdPlacementUsable(
    userId: string,
    placement: AdPlacement,
    targetId?: string,
    nowMs = Date.now(),
  ): void {
    if (placement === 'bonus') return;
    const user = this.requireUser(userId);
    const boosts = this.store.ensureUserBoosts(user, nowMs);

    if (placement === 'booster_turbo') {
      if (boosts.dailyTurboUsed < BOOST_CONFIG.dailyTurboLimit) throw new ConflictException('FREE_BOOSTER_AVAILABLE');
      if (boosts.turboUntilMs > nowMs) throw new ConflictException('TURBO_ALREADY_ACTIVE');
      return;
    }
    if (placement === 'energy' || placement === 'booster_full_energy') {
      const pet = this.requirePet(userId, targetId ?? '');
      if (placement === 'booster_full_energy' && boosts.dailyFullEnergyUsed < BOOST_CONFIG.dailyFullEnergyLimit) {
        throw new ConflictException('FREE_BOOSTER_AVAILABLE');
      }
      if (this.isAway(pet, nowMs)) throw new ConflictException('PET_ON_EXPEDITION');
      if (this.syncPet(pet, nowMs).energy >= getMaxEnergyForLevel(boosts.energyLimitLevel)) {
        throw new ConflictException('ENERGY_ALREADY_FULL');
      }
      return;
    }

    const exp = this.store.expeditions.get(targetId ?? '');
    if (!exp || exp.userId !== userId) throw new NotFoundException('EXPEDITION_NOT_FOUND');
    if (placement === 'expedition_speedup') {
      if (exp.status !== 'ACTIVE' || exp.endsAtMs <= nowMs) throw new ConflictException('EXPEDITION_ALREADY_FINISHED');
      return;
    }
    // expedition_double
    if (exp.status !== 'CLAIMED' || !exp.result || exp.result.spark <= 0) {
      throw new ConflictException('EXPEDITION_NOT_FINISHED');
    }
    if (exp.result.sparkDoubled) throw new ConflictException('REWARD_ALREADY_DOUBLED');
    if (nowMs - (exp.claimedAtMs ?? 0) > AD_PLACEMENT_CONFIG.doubleWindowSec * 1000) {
      throw new ConflictException('DOUBLE_WINDOW_EXPIRED');
    }
  }

  /**
   * Applies a paid ad view. The state may have moved on since the ad was opened (Monetag's
   * postback can be late), so this never throws for that: an effect that no longer fits is
   * skipped or capped. Returns the SPARK credited.
   */
  public async applyAdPlacement(
    userId: string,
    placement: Exclude<AdPlacement, 'bonus'>,
    targetId: string | undefined,
    nowMs = Date.now(),
  ): Promise<number> {
    return this.store.withLock(`game:pet:${userId}`, async () => {
      const user = this.requireUser(userId);
      const boosts = this.store.ensureUserBoosts(user, nowMs);

      switch (placement) {
        case 'booster_turbo':
          boosts.turboUntilMs = Math.max(boosts.turboUntilMs, nowMs) + BOOST_CONFIG.turboDurationSec * 1000;
          return 0;
        case 'energy':
        case 'booster_full_energy': {
          const pet = this.store.pets.get(targetId ?? '');
          if (!pet || pet.userId !== userId) return 0;
          this.syncPet(pet, nowMs);
          const max = getMaxEnergyForLevel(boosts.energyLimitLevel);
          pet.energy =
            placement === 'booster_full_energy' ? max : Math.min(max, pet.energy + AD_PLACEMENT_CONFIG.energyGain);
          return 0;
        }
        case 'expedition_speedup': {
          const exp = this.store.expeditions.get(targetId ?? '');
          if (!exp || exp.userId !== userId || exp.status !== 'ACTIVE' || exp.endsAtMs <= nowMs) return 0;
          const pet = this.store.pets.get(exp.petId);
          if (pet) this.syncPet(pet, nowMs);
          exp.endsAtMs = Math.max(nowMs, exp.endsAtMs - AD_PLACEMENT_CONFIG.speedupSec * 1000);
          if (pet) pet.awayUntilMs = exp.endsAtMs;
          return 0;
        }
        case 'expedition_double': {
          const exp = this.store.expeditions.get(targetId ?? '');
          if (!exp || exp.userId !== userId || !exp.result || exp.result.sparkDoubled) return 0;
          const spark = exp.result.spark;
          await this.ledger.credit({
            idempotencyKey: `ad_expedition_double:${exp.id}`,
            userId,
            currency: CurrencyCode.SPARK,
            type: 'AD_REWARD',
            amount: spark,
            source: 'ad:expedition_double',
            destination: `wallet:${userId}:SPARK`,
            referenceId: exp.id,
          });
          exp.result.sparkDoubled = true;
          return spark;
        }
      }
    });
  }

  public async claimAutoTap(userId: string) {
    return this.store.withLock(`game:pet:${userId}`, async () => {
      const user = this.requireUser(userId);
      const nowMs = Date.now();
      const boosts = this.store.ensureUserBoosts(user, nowMs);
      const pending = getAutoTapPendingSpark(
        boosts.autoTapLevel,
        boosts.lastAutoTapClaimMs,
        nowMs,
      );
      if (pending < 1) {
        throw new ConflictException('AUTOTAP_NOTHING_TO_CLAIM');
      }

      boosts.lastAutoTapClaimMs = nowMs;
      await this.ledger.credit({
        idempotencyKey: `autotap:${userId}:${this.store.newId('op')}`,
        userId,
        currency: CurrencyCode.SPARK,
        type: 'TAP_REWARD',
        amount: pending,
        source: 'boost:autotap',
        destination: `wallet:${userId}:SPARK`,
        referenceId: `lvl:${boosts.autoTapLevel}`,
      });

      return {
        sparkEarned: pending,
        boosts: this.getBoostsPayload(userId, nowMs),
        wallets: this.ledger.getUserWallets(userId),
      };
    });
  }

  public async playWithPet(userId: string, petId: string) {
    const eco = this.store.economy;
    return this.store.withLock(`game:pet:${userId}`, async () => {
      const user = this.requireUser(userId);
      const pet = this.requirePet(userId, petId);
      const nowMs = Date.now();
      this.requireHome(pet, nowMs);
      if (pet.lastPlayedMs + eco.playCooldownSec * 1000 > nowMs) {
        throw new ConflictException('PLAY_ON_COOLDOWN');
      }
      this.syncPet(pet, nowMs);
      if (pet.energy < eco.playEnergyCost) throw new ConflictException('PET_TOO_TIRED');

      pet.sleeping = false;
      pet.energy -= eco.playEnergyCost;
      pet.joy = Math.min(100, pet.joy + eco.playJoyGain);
      pet.lastPlayedMs = nowMs;
      const leveledUp = this.applyXp(pet, eco.playXpGain);
      this.recordCare(user, nowMs);

      return { pet: this.petView(pet, nowMs), leveledUp };
    });
  }

  public async cuddlePet(userId: string, petId: string) {
    const eco = this.store.economy;
    return this.store.withLock(`game:pet:${userId}`, async () => {
      const user = this.requireUser(userId);
      const pet = this.requirePet(userId, petId);
      const nowMs = Date.now();
      this.requireHome(pet, nowMs);
      if (pet.lastCuddledMs + eco.cuddleCooldownSec * 1000 > nowMs) {
        throw new ConflictException('CUDDLE_ON_COOLDOWN');
      }
      this.syncPet(pet, nowMs);
      pet.joy = Math.min(100, pet.joy + eco.cuddleJoyGain);
      pet.lastCuddledMs = nowMs;
      this.recordCare(user, nowMs);
      return { pet: this.petView(pet, nowMs) };
    });
  }

  public async setSleeping(userId: string, petId: string, sleeping: boolean) {
    return this.store.withLock(`game:pet:${userId}`, async () => {
      const pet = this.requirePet(userId, petId);
      const nowMs = Date.now();
      this.requireHome(pet, nowMs);
      this.syncPet(pet, nowMs);
      pet.sleeping = sleeping;
      return { pet: this.petView(pet, nowMs) };
    });
  }

  // ==========================================================================
  // PROGRESSION
  // ==========================================================================

  public async upgradePetAttribute(userId: string, petId: string, attribute: string) {
    if (!UPGRADABLE.includes(attribute as PetAttribute)) {
      throw new BadRequestException('INVALID_ATTRIBUTE');
    }
    const attr = attribute as PetAttribute;
    const eco = this.store.economy;
    return this.store.withLock(`game:pet:${userId}`, async () => {
      const pet = this.requirePet(userId, petId);
      const cost = upgradeCostForLevel(pet.level, eco.upgradeBaseCostSpark, eco.upgradeCostMultiplier);
      await this.ledger.debit({
        idempotencyKey: `upgrade:${userId}:${petId}:${attr}:${this.store.newId('op')}`,
        userId,
        currency: CurrencyCode.SPARK,
        type: 'PET_UPGRADE',
        amount: cost,
        source: `wallet:${userId}:SPARK`,
        destination: 'system:sink:upgrade',
        referenceId: petId,
        metadata: { attribute: attr },
      });
      pet[attr] += 5;
      pet.power = calculatePetPower(pet);
      const user = this.requireUser(userId);
      this.store.bumpActivity(user, 'upgrades', 1);
      return {
        attribute: attr,
        sparkSpent: cost,
        pet: this.petView(pet),
        wallets: this.ledger.getUserWallets(userId),
      };
    });
  }

  public renamePet(userId: string, petId: string, body: unknown) {
    const parsed = RenamePetRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const pet = this.requirePet(userId, petId);
    pet.nickname = parsed.data.nickname;
    return { pet: this.petView(pet) };
  }

  public async evolvePet(userId: string, petId: string) {
    const eco = this.store.economy;
    return this.store.withLock(`game:pet:${userId}`, async () => {
      const pet = this.requirePet(userId, petId);
      const nowMs = Date.now();
      this.requireHome(pet, nowMs);
      const species = this.store.species.get(pet.speciesId)!;
      if (pet.evolutionStage >= species.maxEvolutionStage) {
        throw new ConflictException('MAX_EVOLUTION_REACHED');
      }
      const requiredLevel = pet.evolutionStage * 3;
      if (pet.level < requiredLevel) throw new ConflictException(`REQUIRES_LEVEL_${requiredLevel}`);
      if (this.getMood(pet, nowMs) < eco.minMoodToEvolve) {
        throw new ConflictException('PET_NOT_HAPPY_ENOUGH');
      }

      const dnaCost = Math.floor(eco.evolutionBaseCostDna * Math.pow(2.0, pet.evolutionStage - 1));
      await this.ledger.debit({
        idempotencyKey: `evolve:${userId}:${petId}:stage${pet.evolutionStage + 1}`,
        userId,
        currency: CurrencyCode.DNA,
        type: 'PET_EVOLUTION',
        amount: dnaCost,
        source: `wallet:${userId}:DNA`,
        destination: 'system:sink:evolution',
        referenceId: petId,
      });

      pet.evolutionStage += 1;
      pet.attack = Math.round(pet.attack * 1.22);
      pet.defense = Math.round(pet.defense * 1.22);
      pet.speed = Math.round(pet.speed * 1.18);
      pet.glitchAffinity = Math.round(pet.glitchAffinity * 1.25);
      pet.power = calculatePetPower(pet);
      this.syncPet(pet, nowMs);
      pet.joy = 100; // evolving is exciting!

      this.store.pushNotification(
        userId,
        'EVOLUTION',
        `${pet.nickname} evolved!`,
        `Stage ${pet.evolutionStage} reached. Power is now ${pet.power}.`,
      );
      return { pet: this.petView(pet, nowMs), dnaSpent: dnaCost, wallets: this.ledger.getUserWallets(userId) };
    });
  }

  public async unlockSpecies(userId: string, speciesId: string) {
    return this.store.withLock(`game:pet:${userId}`, async () => {
      const sp = this.store.species.get(speciesId);
      if (!sp) throw new NotFoundException('SPECIES_NOT_FOUND');
      if (this.getUserPets(userId).some((p) => p.speciesId === speciesId)) {
        throw new ConflictException('SPECIES_ALREADY_OWNED');
      }
      if (sp.unlockDnaCost > 0) {
        await this.ledger.debit({
          idempotencyKey: `unlock_species:${userId}:${speciesId}`,
          userId,
          currency: CurrencyCode.DNA,
          type: 'PET_EVOLUTION',
          amount: sp.unlockDnaCost,
          source: `wallet:${userId}:DNA`,
          destination: 'system:sink:species',
          referenceId: speciesId,
        });
      }
      const pet = this.store.createPet(userId, sp);
      this.store.pets.set(pet.id, pet);
      return { pet: this.petView(pet), wallets: this.ledger.getUserWallets(userId) };
    });
  }

  public async equipOrUnlockSkin(userId: string, petId: string, skinId: string) {
    return this.store.withLock(`game:pet:${userId}`, async () => {
      const pet = this.requirePet(userId, petId);
      const sp = this.store.species.get(pet.speciesId)!;
      const skin = sp.skins.find((s) => s.id === skinId);
      if (!skin) throw new NotFoundException('SKIN_NOT_FOUND');
      if (!pet.unlockedSkins.includes(skinId)) {
        if (skin.sparkCost > 0) {
          await this.ledger.debit({
            idempotencyKey: `skin:${userId}:${petId}:${skinId}`,
            userId,
            currency: CurrencyCode.SPARK,
            type: 'PET_UPGRADE',
            amount: skin.sparkCost,
            source: `wallet:${userId}:SPARK`,
            destination: 'system:sink:skin',
            referenceId: `${petId}:${skinId}`,
          });
        }
        pet.unlockedSkins.push(skinId);
      }
      pet.activeSkin = skinId;
      return { pet: this.petView(pet), wallets: this.ledger.getUserWallets(userId) };
    });
  }

  public activatePet(userId: string, petId: string) {
    const pets = this.getUserPets(userId);
    const target = pets.find((p) => p.id === petId);
    if (!target) throw new NotFoundException('PET_NOT_FOUND');
    for (const p of pets) p.isActive = p.id === petId;
    return { pet: this.petView(target) };
  }

  // ==========================================================================
  // EXPEDITIONS
  // ==========================================================================

  public expeditionView(exp: ExpeditionRecord, nowMs = Date.now()) {
    const total = Math.max(1, exp.endsAtMs - exp.startedAtMs);
    return {
      ...exp,
      seed: undefined,
      remainingSec: Math.max(0, Math.ceil((exp.endsAtMs - nowMs) / 1000)),
      progress: Math.min(1, Math.max(0, (nowMs - exp.startedAtMs) / total)),
      isReady: exp.status === 'ACTIVE' && exp.endsAtMs <= nowMs,
    };
  }

  public listExpeditions(userId: string) {
    const nowMs = Date.now();
    const all = Array.from(this.store.expeditions.values())
      .filter((e) => e.userId === userId)
      .sort((a, b) => b.startedAtMs - a.startedAtMs);
    return {
      locations: EXPEDITION_LOCATIONS,
      active: all.filter((e) => e.status === 'ACTIVE').map((e) => this.expeditionView(e, nowMs)),
      history: all
        .filter((e) => e.status === 'CLAIMED')
        .slice(0, 20)
        .map((e) => this.expeditionView(e, nowMs)),
    };
  }

  private requireLocation(locationId: string): ExpeditionLocation {
    const loc = EXPEDITION_LOCATIONS.find((l) => l.id === locationId);
    if (!loc) throw new NotFoundException('LOCATION_NOT_FOUND');
    return loc;
  }

  public async startExpedition(userId: string, body: unknown, nowMs = Date.now()) {
    const parsed = StartExpeditionSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const loc = this.requireLocation(parsed.data.locationId);

    return this.store.withLock(`game:pet:${userId}`, async () => {
      this.requireUser(userId);
      const pet = this.requirePet(userId, parsed.data.petId);
      if (this.getActiveExpedition(pet.id)) throw new ConflictException('PET_ALREADY_ON_EXPEDITION');
      if (pet.level < loc.minLevel) throw new ConflictException(`REQUIRES_LEVEL_${loc.minLevel}`);
      this.syncPet(pet, nowMs);
      if (pet.energy < loc.energyCost) throw new ConflictException('PET_TOO_TIRED');

      const mood = this.getMood(pet, nowMs);
      pet.sleeping = false;
      pet.energy -= loc.energyCost;
      pet.awayUntilMs = nowMs + loc.durationSec * 1000;

      const exp: ExpeditionRecord = {
        id: this.store.newId('exp'),
        userId,
        petId: pet.id,
        petName: pet.nickname,
        locationId: loc.id,
        startedAtMs: nowMs,
        endsAtMs: pet.awayUntilMs,
        seed: crypto.randomBytes(16).toString('hex'),
        moodAtStart: mood,
        powerAtStart: pet.power,
        successChance: expeditionSuccessChance(pet.power, loc.difficulty, mood),
        status: 'ACTIVE',
        returnNotified: false,
      };
      this.store.expeditions.set(exp.id, exp);
      return { expedition: this.expeditionView(exp, nowMs), pet: this.petView(pet, nowMs) };
    });
  }

  public async claimExpedition(userId: string, expeditionId: string, nowMs = Date.now()) {
    return this.store.withLock(`game:pet:${userId}`, async () => {
      const user = this.requireUser(userId);
      const exp = this.store.expeditions.get(expeditionId);
      if (!exp || exp.userId !== userId) throw new NotFoundException('EXPEDITION_NOT_FOUND');
      if (exp.status !== 'ACTIVE') throw new ConflictException('EXPEDITION_ALREADY_CLAIMED');
      if (exp.endsAtMs > nowMs) throw new ConflictException('EXPEDITION_NOT_FINISHED');

      const loc = this.requireLocation(exp.locationId);
      const pet = this.requirePet(userId, exp.petId);
      const eco = this.store.economy;
      this.store.rollActivityPeriods(user, nowMs);

      // Outcome is fully determined by the server seed chosen at departure.
      const rng = createSeededRng(exp.seed);
      const roll = (min: number, max: number) => min + Math.floor(rng() * (max - min + 1));
      const success = rng() < exp.successChance;
      const mult = moodRewardMultiplier(exp.moodAtStart) * eco.expeditionRewardMultiplier;

      let spark: number;
      let dna = 0;
      let xp: number;
      let giftCoins = 0;
      let egg: NonNullable<ExpeditionRecord['result']>['egg'];

      if (success) {
        spark = Math.round(roll(loc.sparkRange[0], loc.sparkRange[1]) * mult);
        dna = Math.max(1, Math.round(roll(loc.dnaRange[0], loc.dnaRange[1]) * mult));
        xp = loc.xp;
        const capLeft = Math.max(0, eco.dailyGiftCoinExpeditionCap - user.daily.giftCoinsEarned);
        // Gift Coins only drop on high-mood (>=70) runs and strictly respect the daily cap
        if (capLeft > 0 && exp.moodAtStart >= 70 && loc.giftCoinMax > 0 && rng() < loc.giftCoinChance) {
          giftCoins = Math.min(capLeft, roll(1, loc.giftCoinMax));
        }
        if (rng() < loc.eggChance) {
          const tier = loc.id === 'neon-ruins' && rng() < 0.2 ? 'MYTHIC' : loc.eggTier;
          const cat = this.store.eggCatalog.find((c) => c.tier === tier)!;
          const eggId = this.store.newId('egg');
          this.store.userEggs.set(eggId, {
            id: eggId,
            userId,
            tier,
            name: cat.name,
            source: `Found in ${loc.name}`,
            hatched: false,
            createdAt: new Date(nowMs).toISOString(),
          });
          egg = { id: eggId, tier, name: cat.name };
        }
      } else {
        spark = Math.round(loc.sparkRange[0] * 0.3);
        xp = Math.round(loc.xp * 0.5);
      }

      if (spark > 0) {
        await this.ledger.credit({
          idempotencyKey: `expedition_spark:${exp.id}`,
          userId,
          currency: CurrencyCode.SPARK,
          type: 'EXPEDITION_REWARD',
          amount: spark,
          source: `expedition:${loc.id}`,
          destination: `wallet:${userId}:SPARK`,
          referenceId: exp.id,
        });
      }
      if (dna > 0) {
        await this.ledger.credit({
          idempotencyKey: `expedition_dna:${exp.id}`,
          userId,
          currency: CurrencyCode.DNA,
          type: 'EXPEDITION_REWARD',
          amount: dna,
          source: `expedition:${loc.id}`,
          destination: `wallet:${userId}:DNA`,
          referenceId: exp.id,
        });
      }
      if (giftCoins > 0) {
        await this.ledger.credit({
          idempotencyKey: `expedition_gift:${exp.id}`,
          userId,
          currency: CurrencyCode.GIFT_CREDITS,
          type: 'EXPEDITION_REWARD',
          amount: giftCoins,
          source: `expedition:${loc.id}`,
          destination: `wallet:${userId}:GIFT_CREDITS`,
          referenceId: exp.id,
        });
        this.store.bumpActivity(user, 'giftCoinsEarned', giftCoins, nowMs);
      }

      this.syncPet(pet, nowMs);
      pet.hunger = Math.max(0, pet.hunger - 10);
      pet.joy = Math.min(100, Math.max(0, pet.joy + (success ? 8 : -10)));
      pet.awayUntilMs = Math.min(pet.awayUntilMs, nowMs);
      const leveledUp = this.applyXp(pet, xp);

      exp.status = 'CLAIMED';
      exp.claimedAtMs = nowMs;
      exp.result = { success, spark, dna, xp, giftCoins, leveledUp, egg };

      user.totalExpeditions += 1;
      this.store.bumpActivity(user, 'expeditions', 1, nowMs);
      await this.checkReferralQualification(userId);

      return {
        expedition: this.expeditionView(exp, nowMs),
        pet: this.petView(pet, nowMs),
        wallets: this.ledger.getUserWallets(userId),
      };
    });
  }

  // ==========================================================================
  // ACHIEVEMENTS
  // ==========================================================================

  public getAchievements(userId: string) {
    const user = this.requireUser(userId);
    const pets = this.getUserPets(userId);
    const maxLevel = Math.max(1, ...pets.map((p) => p.level));
    const maxEvo = Math.max(1, ...pets.map((p) => p.evolutionStage));
    const qualifiedRefs = Array.from(this.store.referrals.values()).filter(
      (r) => r.referrerId === userId && r.isQualified,
    ).length;

    return Array.from(this.store.achievements.values()).map((ach) => {
      const progressByMetric: Record<string, number> = {
        expeditions: user.totalExpeditions,
        care: user.totalCareActions,
        battles_won: user.battlesWon,
        pet_level: maxLevel,
        evolution: maxEvo,
        referrals: qualifiedRefs,
        taps: user.totalTaps ?? 0,
        boosts: user.totalBoostUpgrades ?? 0,
      };
      const progress = progressByMetric[ach.metric] ?? 0;
      return {
        ...ach,
        progress: Math.min(ach.targetValue, progress),
        unlocked: progress >= ach.targetValue,
        claimed: this.store.claimedAchievements.has(`${userId}:${ach.id}`),
      };
    });
  }

  public async claimAchievement(userId: string, achievementId: string) {
    return this.store.withLock(`achievement:${userId}`, async () => {
      const ach = this.getAchievements(userId).find((a) => a.id === achievementId);
      if (!ach) throw new NotFoundException('ACHIEVEMENT_NOT_FOUND');
      if (!ach.unlocked) throw new ConflictException('ACHIEVEMENT_NOT_UNLOCKED');
      if (ach.claimed) throw new ConflictException('ACHIEVEMENT_ALREADY_CLAIMED');

      this.store.claimedAchievements.add(`${userId}:${achievementId}`);
      await this.ledger.credit({
        idempotencyKey: `ach_spark:${userId}:${achievementId}`,
        userId,
        currency: CurrencyCode.SPARK,
        type: 'ACHIEVEMENT_REWARD',
        amount: ach.rewardSpark,
        source: 'system:achievement',
        destination: `wallet:${userId}:SPARK`,
        referenceId: achievementId,
      });
      if (ach.rewardDna > 0) {
        await this.ledger.credit({
          idempotencyKey: `ach_dna:${userId}:${achievementId}`,
          userId,
          currency: CurrencyCode.DNA,
          type: 'ACHIEVEMENT_REWARD',
          amount: ach.rewardDna,
          source: 'system:achievement',
          destination: `wallet:${userId}:DNA`,
          referenceId: achievementId,
        });
      }
      return { achievementId, rewardSpark: ach.rewardSpark, rewardDna: ach.rewardDna };
    });
  }

  // ==========================================================================
  // EGG HATCHERY
  // ==========================================================================

  public getEggsState(userId: string) {
    const userEggs = Array.from(this.store.userEggs.values())
      .filter((e) => e.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { catalog: this.store.eggCatalog, inventory: userEggs };
  }

  public async buyEgg(userId: string, tier: 'COMMON' | 'RARE' | 'MYTHIC') {
    const item = this.store.eggCatalog.find((e) => e.tier === tier);
    if (!item) throw new NotFoundException('EGG_TIER_NOT_FOUND');

    return this.store.withLock(`egg:buy:${userId}`, async () => {
      await this.ledger.debit({
        idempotencyKey: `buy_egg:${userId}:${tier}:${this.store.newId('op')}`,
        userId,
        currency: item.costCurrency,
        type: 'PET_UPGRADE',
        amount: item.costAmount,
        source: `wallet:${userId}:${item.costCurrency}`,
        destination: `system:hatchery:${tier}`,
      });
      const egg = {
        id: this.store.newId('egg'),
        userId,
        tier: item.tier,
        name: item.name,
        source: `Egg Shop (${item.costAmount} ${item.costCurrency})`,
        hatched: false,
        createdAt: new Date().toISOString(),
      };
      this.store.userEggs.set(egg.id, egg);
      return { egg, wallets: this.ledger.getUserWallets(userId) };
    });
  }

  public async hatchEgg(userId: string, eggId: string) {
    return this.store.withLock(`egg:hatch:${userId}:${eggId}`, async () => {
      const user = this.requireUser(userId);
      const egg = this.store.userEggs.get(eggId);
      if (!egg || egg.userId !== userId) throw new NotFoundException('EGG_NOT_FOUND');
      if (egg.hatched) throw new ConflictException('EGG_ALREADY_HATCHED');

      const catalogItem = this.store.eggCatalog.find((c) => c.tier === egg.tier)!;
      const roll = Math.random() * 100;
      let acc = 0;
      let picked = catalogItem.dropTable[0];
      for (const drop of catalogItem.dropTable) {
        acc += drop.chancePct;
        if (roll <= acc) {
          picked = drop;
          break;
        }
      }

      egg.hatched = true;
      egg.hatchedAt = new Date().toISOString();
      this.store.bumpActivity(user, 'eggsHatched');

      const credit = (currency: CurrencyCode, amount: number, key: string, source: string) =>
        this.ledger.credit({
          idempotencyKey: `${key}:${egg.id}`,
          userId,
          currency,
          type: 'ACHIEVEMENT_REWARD',
          amount,
          source,
          destination: `wallet:${userId}:${currency}`,
          referenceId: egg.id,
        });

      if (picked.type === 'SPARK' && picked.amount) {
        await credit(CurrencyCode.SPARK, picked.amount, 'hatch_spark', `hatchery:${egg.tier}`);
        egg.hatchedReward = { type: 'SPARK', label: picked.label, rarity: picked.rarity, amount: picked.amount };
      } else if (picked.type === 'DNA' && picked.amount) {
        await credit(CurrencyCode.DNA, picked.amount, 'hatch_dna', `hatchery:${egg.tier}`);
        egg.hatchedReward = { type: 'DNA', label: picked.label, rarity: picked.rarity, amount: picked.amount };
      } else if (picked.type === 'GIFT_CREDITS' && picked.amount) {
        this.store.rollActivityPeriods(user);
        const capLeft = Math.max(0, this.store.economy.dailyGiftCoinExpeditionCap - user.daily.giftCoinsEarned);
        const capped = Math.min(this.store.economy.maxGiftCoinEggDrop, picked.amount, capLeft);
        if (capped > 0) {
          await credit(CurrencyCode.GIFT_CREDITS, capped, 'hatch_gift_coins', `hatchery:${egg.tier}`);
          this.store.bumpActivity(user, 'giftCoinsEarned', capped);
          egg.hatchedReward = {
            type: 'GIFT_CREDITS',
            label: `${capped} Gift Coins`,
            rarity: picked.rarity,
            amount: capped,
          };
        } else {
          // Daily Gift Coin cap already reached -> convert to DNA instead
          const fallbackDna = egg.tier === 'MYTHIC' ? 35 : 15;
          await credit(CurrencyCode.DNA, fallbackDna, 'hatch_gc_cap_dna', `hatchery:${egg.tier}`);
          egg.hatchedReward = {
            type: 'DNA',
            label: `${fallbackDna} DNA Helix`,
            rarity: picked.rarity,
            amount: fallbackDna,
          };
        }
      } else if (picked.type === 'PET' && picked.speciesId) {
        const sp = this.store.species.get(picked.speciesId)!;
        const alreadyOwned = this.getUserPets(userId).find((p) => p.speciesId === sp.id);
        if (alreadyOwned) {
          // Duplicates turn into DNA and give the owned pet some XP.
          const bonusDna = egg.tier === 'MYTHIC' ? 140 : egg.tier === 'RARE' ? 75 : 45;
          this.applyXp(alreadyOwned, 120);
          await credit(CurrencyCode.DNA, bonusDna, 'hatch_dup_dna', `hatchery:duplicate:${sp.slug}`);
          egg.hatchedReward = {
            type: 'PET',
            label: `${sp.name} (+${bonusDna} DNA)`,
            rarity: sp.rarity,
            speciesSlug: sp.slug,
            convertedToDna: bonusDna,
          };
        } else {
          const newPet = this.store.createPet(userId, sp);
          this.store.pets.set(newPet.id, newPet);
          egg.hatchedReward = { type: 'PET', label: sp.name, rarity: sp.rarity, speciesSlug: sp.slug };
        }
      }

      // No guaranteed free Gift Coins on every egg hatch — Gift Coins must stay rare & capped.
      if (egg.hatchedReward && egg.hatchedReward.type !== 'GIFT_CREDITS') {
        const [minBonus, maxBonus] = catalogItem.giftCoinBonusRange ?? [0, 0];
        if (maxBonus > 0) {
          this.store.rollActivityPeriods(user);
          const capLeft = Math.max(0, this.store.economy.dailyGiftCoinExpeditionCap - user.daily.giftCoinsEarned);
          const bonus = Math.min(
            capLeft,
            this.store.economy.maxGiftCoinEggDrop,
            minBonus + Math.floor(Math.random() * (maxBonus - minBonus + 1)),
          );
          if (bonus > 0) {
            await credit(CurrencyCode.GIFT_CREDITS, bonus, 'hatch_bonus_gift_coins', `hatchery:bonus:${egg.tier}`);
            this.store.bumpActivity(user, 'giftCoinsEarned', bonus);
            egg.hatchedReward.bonusGiftCoins = bonus;
          }
        }
      }

      this.store.pushNotification(
        userId,
        'EGG_HATCHED',
        `${egg.name} hatched!`,
        `You got: ${egg.hatchedReward?.label}${
          egg.hatchedReward?.bonusGiftCoins ? ` + ${egg.hatchedReward.bonusGiftCoins} Gift Coins` : ''
        }`,
      );
      return { egg, wallets: this.ledger.getUserWallets(userId) };
    });
  }

  // ==========================================================================
  // 7-DAY DAILY CHECK-IN
  // ==========================================================================

  private readonly dailyCheckInTable = [
    { day: 1, spark: 300, dna: 3, eggTier: null },
    { day: 2, spark: 450, dna: 5, eggTier: null },
    { day: 3, spark: 650, dna: 8, eggTier: null },
    { day: 4, spark: 900, dna: 12, eggTier: null },
    { day: 5, spark: 1200, dna: 18, eggTier: null },
    { day: 6, spark: 1600, dna: 25, eggTier: null },
    { day: 7, spark: 2500, dna: 45, eggTier: 'RARE' as const },
  ];

  public getDailyCheckInState(userId: string) {
    const user = this.requireUser(userId);
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const claimedToday = user.lastDailyCheckInDate === today;
    // Missing a day restarts the calendar.
    const streakAlive = claimedToday || user.lastDailyCheckInDate === yesterday;
    const currentDay = streakAlive ? user.dailyCheckInDay : 0;
    return {
      claimedToday,
      currentDay,
      nextDay: (currentDay % 7) + 1,
      rewards: this.dailyCheckInTable,
    };
  }

  public async claimDailyCheckIn(userId: string) {
    return this.store.withLock(`checkin:${userId}`, async () => {
      const user = this.requireUser(userId);
      const state = this.getDailyCheckInState(userId);
      if (state.claimedToday) throw new ConflictException('DAILY_CHECKIN_ALREADY_CLAIMED_TODAY');

      const today = new Date().toISOString().slice(0, 10);
      const reward = this.dailyCheckInTable[state.nextDay - 1];
      user.dailyCheckInDay = state.nextDay;
      user.lastDailyCheckInDate = today;

      await this.ledger.credit({
        idempotencyKey: `checkin_spark:${userId}:${today}`,
        userId,
        currency: CurrencyCode.SPARK,
        type: 'DAILY_STREAK_REWARD',
        amount: reward.spark,
        source: `checkin:day_${state.nextDay}`,
        destination: `wallet:${userId}:SPARK`,
      });
      await this.ledger.credit({
        idempotencyKey: `checkin_dna:${userId}:${today}`,
        userId,
        currency: CurrencyCode.DNA,
        type: 'DAILY_STREAK_REWARD',
        amount: reward.dna,
        source: `checkin:day_${state.nextDay}`,
        destination: `wallet:${userId}:DNA`,
      });

      let bonusEgg: any = null;
      if (reward.eggTier) {
        const cat = this.store.eggCatalog.find((e) => e.tier === reward.eggTier)!;
        bonusEgg = {
          id: this.store.newId('egg'),
          userId,
          tier: reward.eggTier,
          name: cat.name,
          source: 'Day 7 check-in',
          hatched: false,
          createdAt: new Date().toISOString(),
        };
        this.store.userEggs.set(bonusEgg.id, bonusEgg);
      }

      return {
        day: state.nextDay,
        reward,
        bonusEgg,
        dailyCheckIn: this.getDailyCheckInState(userId),
        wallets: this.ledger.getUserWallets(userId),
      };
    });
  }

  // ==========================================================================
  // REFERRALS & ANTI-ABUSE
  // ==========================================================================

  private async checkReferralQualification(refereeUserId: string) {
    const user = this.store.users.get(refereeUserId);
    if (!user?.referredByUserId) return;
    if (user.totalExpeditions < this.store.economy.referralQualifyingExpeditions) return;

    const ref = Array.from(this.store.referrals.values()).find(
      (r) => r.refereeId === refereeUserId && !r.isQualified,
    );
    if (!ref) return;

    ref.isQualified = true;
    ref.qualifiedAt = new Date().toISOString();
    ref.rewardSparkPaid = this.store.economy.referralRewardSpark;
    ref.rewardDnaPaid = this.store.economy.referralRewardDna;

    await this.ledger.credit({
      idempotencyKey: `ref_spark:${ref.id}`,
      userId: ref.referrerId,
      currency: CurrencyCode.SPARK,
      type: 'REFERRAL_REWARD',
      amount: ref.rewardSparkPaid,
      source: 'system:referral',
      destination: `wallet:${ref.referrerId}:SPARK`,
      referenceId: ref.id,
    });
    await this.ledger.credit({
      idempotencyKey: `ref_dna:${ref.id}`,
      userId: ref.referrerId,
      currency: CurrencyCode.DNA,
      type: 'REFERRAL_REWARD',
      amount: ref.rewardDnaPaid,
      source: 'system:referral',
      destination: `wallet:${ref.referrerId}:DNA`,
      referenceId: ref.id,
    });

    this.store.pushNotification(
      ref.referrerId,
      'REFERRAL',
      'Friend reward!',
      `${user.displayName} finished their first expedition. +${ref.rewardSparkPaid} SPARK & +${ref.rewardDnaPaid} DNA.`,
    );

    // Reward the invited friend as well so both players receive the promised bonus.
    const refereeSpark = Math.round(ref.rewardSparkPaid * 0.5);
    const refereeDna = Math.round(ref.rewardDnaPaid * 0.5);
    if (refereeSpark > 0) {
      await this.ledger.credit({
        idempotencyKey: `ref_referee_spark:${ref.id}`,
        userId: refereeUserId,
        currency: CurrencyCode.SPARK,
        type: 'REFERRAL_REWARD',
        amount: refereeSpark,
        source: 'system:referral:welcome',
        destination: `wallet:${refereeUserId}:SPARK`,
        referenceId: ref.id,
      });
    }
    if (refereeDna > 0) {
      await this.ledger.credit({
        idempotencyKey: `ref_referee_dna:${ref.id}`,
        userId: refereeUserId,
        currency: CurrencyCode.DNA,
        type: 'REFERRAL_REWARD',
        amount: refereeDna,
        source: 'system:referral:welcome',
        destination: `wallet:${refereeUserId}:DNA`,
        referenceId: ref.id,
      });
    }
    this.store.pushNotification(
      refereeUserId,
      'REFERRAL',
      'Welcome friend bonus!',
      `You finished your first expedition! +${refereeSpark} SPARK & +${refereeDna} DNA.`,
    );
  }

  public recordFraudSignal(
    userId: string,
    signal: string,
    severity: FraudSeverity,
    details: Record<string, unknown>,
  ) {
    const user = this.store.users.get(userId);
    if (!user) return;
    const scoreDelta: Record<FraudSeverity, number> = {
      [FraudSeverity.LOW]: 5,
      [FraudSeverity.MEDIUM]: 15,
      [FraudSeverity.HIGH]: 30,
      [FraudSeverity.CRITICAL]: 50,
    };
    user.riskScore = Math.min(100, user.riskScore + scoreDelta[severity]);
    const evt = {
      id: this.store.newId('frd'),
      userId,
      username: user.username,
      signal,
      severity,
      status: 'OPEN' as const,
      details,
      createdAt: new Date().toISOString(),
    };
    this.store.fraudEvents.set(evt.id, evt);
  }
}
