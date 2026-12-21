import { z } from 'zod';

// ============================================================================
// CORE ENUMS
// ============================================================================

export enum CurrencyCode {
  SPARK = 'SPARK',
  DNA = 'DNA',
  GIFT_CREDITS = 'GIFT_CREDITS',
}

export enum PetRarity {
  COMMON = 'COMMON',
  UNCOMMON = 'UNCOMMON',
  RARE = 'RARE',
  EPIC = 'EPIC',
  LEGENDARY = 'LEGENDARY',
  MYTHIC = 'MYTHIC',
}

export enum GiftCategory {
  COMMON = 'COMMON',
  RARE = 'RARE',
  EPIC = 'EPIC',
  LEGENDARY = 'LEGENDARY',
  LIMITED_EDITION = 'LIMITED_EDITION',
}

export enum GiftFulfillmentMode {
  TELEGRAM_API = 'TELEGRAM_API',
  MANUAL_FULFILLMENT = 'MANUAL_FULFILLMENT',
  UNAVAILABLE = 'UNAVAILABLE',
}

export enum RedemptionStatus {
  CREATED = 'CREATED',
  WAITING_FOR_STARS = 'WAITING_FOR_STARS',
  PAYMENT_CONFIRMED = 'PAYMENT_CONFIRMED',
  COINS_RESERVED = 'COINS_RESERVED',
  PROCESSING = 'PROCESSING',
  DELIVERED = 'DELIVERED',
  FAILED = 'FAILED',
  REFUND_PENDING = 'REFUND_PENDING',
  REFUNDED = 'REFUNDED',
  CANCELLED = 'CANCELLED',
}

export enum MissionType {
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  SPONSORED = 'SPONSORED',
  SPECIAL_EVENT = 'SPECIAL_EVENT',
}

export enum MissionVerificationMethod {
  AUTOMATIC_GAME_STATE = 'AUTOMATIC_GAME_STATE',
  TELEGRAM_CHANNEL_MEMBER = 'TELEGRAM_CHANNEL_MEMBER',
  SIGNED_WEBHOOK_CONVERSION = 'SIGNED_WEBHOOK_CONVERSION',
  MANUAL_REVIEW = 'MANUAL_REVIEW',
}

export enum AdminRoleCode {
  SUPER_ADMIN = 'SUPER_ADMIN',
  ADMIN = 'ADMIN',
  MODERATOR = 'MODERATOR',
  FINANCE_MANAGER = 'FINANCE_MANAGER',
  SUPPORT_AGENT = 'SUPPORT_AGENT',
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  RESTRICTED = 'RESTRICTED',
  SUSPENDED = 'SUSPENDED',
}

export enum LocaleCode {
  EN = 'en',
  UZ = 'uz',
  RU = 'ru',
}

export enum FraudSeverity {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL',
}

// ============================================================================
// REDEMPTION STATE MACHINE — STRICT TRANSITION TABLE
// ============================================================================

export const REDEMPTION_TRANSITIONS: Record<RedemptionStatus, RedemptionStatus[]> = {
  [RedemptionStatus.CREATED]: [
    RedemptionStatus.WAITING_FOR_STARS,
    RedemptionStatus.CANCELLED,
    RedemptionStatus.FAILED,
  ],
  [RedemptionStatus.WAITING_FOR_STARS]: [
    RedemptionStatus.PAYMENT_CONFIRMED,
    RedemptionStatus.CANCELLED,
    RedemptionStatus.FAILED,
  ],
  [RedemptionStatus.PAYMENT_CONFIRMED]: [
    RedemptionStatus.COINS_RESERVED,
    RedemptionStatus.REFUND_PENDING,
    RedemptionStatus.FAILED,
  ],
  [RedemptionStatus.COINS_RESERVED]: [
    RedemptionStatus.PROCESSING,
    RedemptionStatus.REFUND_PENDING,
    RedemptionStatus.FAILED,
  ],
  [RedemptionStatus.PROCESSING]: [
    RedemptionStatus.DELIVERED,
    RedemptionStatus.FAILED,
    RedemptionStatus.REFUND_PENDING,
  ],
  [RedemptionStatus.DELIVERED]: [],
  [RedemptionStatus.FAILED]: [
    RedemptionStatus.PROCESSING,
    RedemptionStatus.REFUND_PENDING,
  ],
  [RedemptionStatus.REFUND_PENDING]: [RedemptionStatus.REFUNDED, RedemptionStatus.FAILED],
  [RedemptionStatus.REFUNDED]: [],
  [RedemptionStatus.CANCELLED]: [],
};

export function canTransitionRedemption(
  from: RedemptionStatus,
  to: RedemptionStatus,
): boolean {
  return REDEMPTION_TRANSITIONS[from]?.includes(to) ?? false;
}

// ============================================================================
// RBAC PERMISSIONS
// ============================================================================

export type AdminPermissionCode =
  | 'dashboard:read'
  | 'users:read'
  | 'users:moderate'
  | 'users:delete'
  | 'economy:read'
  | 'economy:write'
  | 'ledger:read'
  | 'ledger:adjust'
  | 'missions:read'
  | 'missions:write'
  | 'sponsors:read'
  | 'sponsors:write'
  | 'gifts:read'
  | 'gifts:write'
  | 'gifts:fulfill'
  | 'payments:read'
  | 'payments:refund'
  | 'fraud:read'
  | 'fraud:resolve'
  | 'analytics:read'
  | 'roles:read'
  | 'roles:write'
  | 'audit:read'
  | 'settings:read'
  | 'settings:write';

export const ROLE_PERMISSIONS: Record<AdminRoleCode, AdminPermissionCode[]> = {
  [AdminRoleCode.SUPER_ADMIN]: [
    'dashboard:read', 'users:read', 'users:moderate', 'users:delete',
    'economy:read', 'economy:write', 'ledger:read', 'ledger:adjust',
    'missions:read', 'missions:write', 'sponsors:read', 'sponsors:write',
    'gifts:read', 'gifts:write', 'gifts:fulfill',
    'payments:read', 'payments:refund',
    'fraud:read', 'fraud:resolve', 'analytics:read',
    'roles:read', 'roles:write', 'audit:read', 'settings:read', 'settings:write',
  ],
  [AdminRoleCode.ADMIN]: [
    'dashboard:read', 'users:read', 'users:moderate', 'users:delete',
    'economy:read', 'economy:write', 'ledger:read',
    'missions:read', 'missions:write', 'sponsors:read', 'sponsors:write',
    'gifts:read', 'gifts:write', 'gifts:fulfill',
    'payments:read', 'fraud:read', 'fraud:resolve',
    'analytics:read', 'audit:read', 'settings:read',
  ],
  [AdminRoleCode.MODERATOR]: [
    'dashboard:read', 'users:read', 'users:moderate',
    'missions:read', 'fraud:read', 'fraud:resolve', 'audit:read',
  ],
  [AdminRoleCode.FINANCE_MANAGER]: [
    'dashboard:read', 'users:read', 'economy:read',
    'ledger:read', 'ledger:adjust', 'gifts:read', 'gifts:fulfill',
    'payments:read', 'payments:refund', 'analytics:read', 'audit:read',
  ],
  [AdminRoleCode.SUPPORT_AGENT]: [
    'dashboard:read', 'users:read', 'ledger:read',
    'gifts:read', 'payments:read', 'fraud:read',
  ],
};
// ============================================================================
// ECONOMY & GAMEPLAY CONFIGURATION (v3 — Care + Expedition loop)
// ============================================================================

export interface EconomyConfig {
  version: number;
  // --- Pet care (needs are 0..100, decay/regen per real hour) ---
  hungerDecayPerHour: number;
  joyDecayPerHour: number;
  energyRegenPerHour: number;
  sleepEnergyRegenPerHour: number;
  feedCostSpark: number;
  feedHungerGain: number;
  feedXpGain: number;
  playJoyGain: number;
  playEnergyCost: number;
  playXpGain: number;
  playCooldownSec: number;
  cuddleJoyGain: number;
  cuddleCooldownSec: number;
  minMoodToEvolve: number;
  // --- Progression ---
  upgradeBaseCostSpark: number;
  upgradeCostMultiplier: number;
  evolutionBaseCostDna: number;
  // --- Expeditions ---
  expeditionRewardMultiplier: number;
  dailyGiftCoinExpeditionCap: number;
  // --- Arena ---
  battleWinSpark: number;
  battleWinDna: number;
  battleLossSpark: number;
  // --- Referrals ---
  referralRewardSpark: number;
  referralRewardDna: number;
  referralQualifyingExpeditions: number;
  // --- Monetization ---
  defaultStarsCommission: number;
  adRewardSpark: number;
  adRewardGiftCoins: number;
  dailyAdWatchLimit: number;
  maxGiftCoinEggDrop: number;
  updatedAt: string;
  updatedBy: string;
}

export const DEFAULT_ECONOMY_CONFIG: EconomyConfig = {
  version: 3,
  hungerDecayPerHour: 6,
  joyDecayPerHour: 5,
  energyRegenPerHour: 6,
  sleepEnergyRegenPerHour: 18,
  feedCostSpark: 60,
  feedHungerGain: 35,
  feedXpGain: 25,
  playJoyGain: 25,
  playEnergyCost: 12,
  playXpGain: 20,
  playCooldownSec: 20 * 60,
  cuddleJoyGain: 6,
  cuddleCooldownSec: 3 * 60,
  minMoodToEvolve: 60,
  upgradeBaseCostSpark: 250,
  upgradeCostMultiplier: 1.48,
  evolutionBaseCostDna: 50,
  expeditionRewardMultiplier: 1,
  dailyGiftCoinExpeditionCap: 3,
  battleWinSpark: 320,
  battleWinDna: 8,
  battleLossSpark: 60,
  referralRewardSpark: 1500,
  referralRewardDna: 20,
  referralQualifyingExpeditions: 1,
  defaultStarsCommission: 25,
  adRewardSpark: 350,
  adRewardGiftCoins: 5,
  dailyAdWatchLimit: 5,
  maxGiftCoinEggDrop: 3,
  updatedAt: new Date().toISOString(),
  updatedBy: 'system',
};

// ============================================================================
// PET NEEDS — PURE, LOSSLESS, SERVER-AUTHORITATIVE
// ============================================================================

export interface PetNeedsState {
  hunger: number; // 100 = full belly
  joy: number; // 100 = ecstatic
  energy: number; // 100 = fully rested
  needsUpdatedMs: number;
  sleeping: boolean;
  /** Pet is away on an expedition until this time; no energy regen while away. */
  awayUntilMs: number;
}

export type MoodLabel = 'ecstatic' | 'happy' | 'okay' | 'sad' | 'miserable';

/** Below this hunger level the pet gets grumpy and joy drains twice as fast. */
export const HUNGRY_THRESHOLD = 25;

const clampNeed = (v: number) => Math.min(100, Math.max(0, v));

/**
 * Projects a pet's needs forward to `nowMs`. Linear decay is exact, so the
 * server only has to persist a snapshot whenever something changes.
 */
export function projectPetNeeds(
  state: PetNeedsState,
  eco: Pick<
    EconomyConfig,
    'hungerDecayPerHour' | 'joyDecayPerHour' | 'energyRegenPerHour' | 'sleepEnergyRegenPerHour'
  >,
  nowMs: number,
  opts?: { maxEnergy?: number; energyRegenBonusPerHour?: number },
): { hunger: number; joy: number; energy: number } {
  const elapsedH = Math.max(0, nowMs - state.needsUpdatedMs) / 3_600_000;

  const hungerRate = state.sleeping ? eco.hungerDecayPerHour * 0.5 : eco.hungerDecayPerHour;
  const hunger = clampNeed(state.hunger - hungerRate * elapsedH);

  // Joy drains normally until the pet becomes hungry, then twice as fast.
  const joyRate = state.sleeping ? 0 : eco.joyDecayPerHour;
  const hoursUntilHungry =
    hungerRate > 0 ? Math.max(0, (state.hunger - HUNGRY_THRESHOLD) / hungerRate) : Infinity;
  const calmH = Math.min(elapsedH, hoursUntilHungry);
  const grumpyH = elapsedH - calmH;
  const joy = clampNeed(state.joy - joyRate * calmH - joyRate * 2 * grumpyH);

  // Energy only regenerates while the pet is at home.
  const maxEnergy = Math.max(100, opts?.maxEnergy ?? 100);
  const regenBonus = Math.max(0, opts?.energyRegenBonusPerHour ?? 0);
  const regenFromMs = Math.max(state.needsUpdatedMs, state.awayUntilMs || 0);
  const regenH = Math.max(0, nowMs - regenFromMs) / 3_600_000;
  const regenRate = state.sleeping
    ? eco.sleepEnergyRegenPerHour + regenBonus * 1.5
    : eco.energyRegenPerHour + regenBonus;
  const energy = Math.min(maxEnergy, Math.max(0, state.energy + regenRate * regenH));

  return { hunger, joy, energy };
}

export function calculateMood(
  needs: { hunger: number; joy: number; energy: number },
  maxEnergy = 100,
): number {
  const energyPct = Math.min(100, Math.max(0, (needs.energy / Math.max(1, maxEnergy)) * 100));
  return Math.round(needs.hunger * 0.4 + needs.joy * 0.35 + energyPct * 0.25);
}

// ============================================================================
// BOOSTS & TAP UPGRADES (Multitap, Energy Limit, Recharge Speed, Auto-Tap, Daily)
// ============================================================================

export type BoostKey = 'multitap' | 'energyLimit' | 'rechargeSpeed' | 'autoTap';
export type DailyBoosterKey = 'fullEnergy' | 'turbo';

export interface UserBoostsState {
  multitapLevel: number;
  energyLimitLevel: number;
  rechargeSpeedLevel: number;
  autoTapLevel: number;
  lastAutoTapClaimMs: number;
  turboUntilMs: number;
  dailyFullEnergyUsed: number;
  dailyTurboUsed: number;
  dailyPeriod: string;
}

export const BOOST_CONFIG = {
  multitap: { maxLevel: 15, baseCost: 500, costMult: 1.9 },
  energyLimit: { maxLevel: 15, baseCost: 500, costMult: 1.85, perLevel: 50 },
  rechargeSpeed: { maxLevel: 10, baseCost: 800, costMult: 2.0, bonusPerLevelPerHour: 60 },
  autoTap: { maxLevel: 5, baseCost: 2500, costMult: 2.4, sparkPerHourPerLevel: 120, maxAccrualHours: 6 },
  dailyFullEnergyLimit: 3,
  dailyTurboLimit: 3,
  turboDurationSec: 30,
  turboMultiplier: 3,
} as const;

// ============================================================================
// REWARDED AD PLACEMENTS
// ============================================================================

/**
 * Where a rewarded ad was opened from. `bonus` is the Tasks video (SPARK + Gift Coins,
 * limit set by the admin); the others give gameplay help only, never Gift Coins.
 */
export const AD_PLACEMENTS = [
  'bonus',
  'expedition_double',
  'expedition_speedup',
  'energy',
  'booster_full_energy',
  'booster_turbo',
] as const;
export type AdPlacement = (typeof AD_PLACEMENTS)[number];

export const AD_PLACEMENT_CONFIG = {
  /** Paid views per player per UTC day, on top of the bonus video's own limit. */
  dailyLimit: {
    expedition_double: 3,
    expedition_speedup: 2,
    energy: 3,
    booster_full_energy: 1,
    booster_turbo: 1,
  } as Record<Exclude<AdPlacement, 'bonus'>, number>,
  energyGain: 50,
  speedupSec: 30 * 60,
  /** An expedition's SPARK can be doubled this long after it was collected. */
  doubleWindowSec: 30 * 60,
} as const;

export function getMaxEnergyForLevel(energyLimitLevel = 1): number {
  return 100 + Math.max(0, energyLimitLevel - 1) * BOOST_CONFIG.energyLimit.perLevel;
}

export function getEnergyRegenBonusForLevel(rechargeSpeedLevel = 1): number {
  return Math.max(0, rechargeSpeedLevel - 1) * BOOST_CONFIG.rechargeSpeed.bonusPerLevelPerHour;
}

export function getBoostUpgradeCost(boost: BoostKey, currentLevel: number): number | null {
  const cfg = BOOST_CONFIG[boost];
  if (currentLevel >= cfg.maxLevel) return null;
  const step = boost === 'autoTap' ? Math.max(0, currentLevel) : Math.max(0, currentLevel - 1);
  return Math.round((cfg.baseCost * Math.pow(cfg.costMult, step)) / 50) * 50;
}

export function getAutoTapRatePerHour(autoTapLevel = 0): number {
  return Math.max(0, autoTapLevel) * BOOST_CONFIG.autoTap.sparkPerHourPerLevel;
}

export function getAutoTapPendingSpark(
  autoTapLevel: number,
  lastClaimMs: number,
  nowMs: number,
): number {
  if (autoTapLevel <= 0 || !lastClaimMs) return 0;
  const elapsedHours = Math.min(
    BOOST_CONFIG.autoTap.maxAccrualHours,
    Math.max(0, nowMs - lastClaimMs) / 3_600_000,
  );
  return Math.floor(elapsedHours * getAutoTapRatePerHour(autoTapLevel));
}

// ============================================================================
// LEAGUES (Bronze -> Silver -> Gold -> Platinum -> Diamond -> Legend)
// ============================================================================

export interface LeagueTier {
  id: 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond' | 'legend';
  name: string;
  minLevel: number;
  tapPower: number;
  color: string;
}

export const LEAGUES: LeagueTier[] = [
  { id: 'bronze', name: 'Bronze', minLevel: 1, tapPower: 1, color: '#F59E0B' },
  { id: 'silver', name: 'Silver', minLevel: 4, tapPower: 2, color: '#CBD5E1' },
  { id: 'gold', name: 'Gold', minLevel: 8, tapPower: 3, color: '#FFD54F' },
  { id: 'platinum', name: 'Platinum', minLevel: 15, tapPower: 5, color: '#E2E8F0' },
  { id: 'diamond', name: 'Diamond', minLevel: 25, tapPower: 8, color: '#7DD3FC' },
  { id: 'legend', name: 'Legend', minLevel: 40, tapPower: 12, color: '#C084FC' },
];

export function getLeagueForLevel(level: number): LeagueTier {
  let current = LEAGUES[0];
  for (const tier of LEAGUES) {
    if (level >= tier.minLevel) current = tier;
  }
  return current;
}

export function getNextLeagueForLevel(level: number): LeagueTier | null {
  return LEAGUES.find((tier) => tier.minLevel > level) ?? null;
}

export function moodLabel(mood: number): MoodLabel {
  if (mood >= 85) return 'ecstatic';
  if (mood >= 65) return 'happy';
  if (mood >= 40) return 'okay';
  if (mood >= 20) return 'sad';
  return 'miserable';
}

/** Happy pets bring home more loot: 0.6x (miserable) … 1.2x (ecstatic). */
export function moodRewardMultiplier(mood: number): number {
  return Number((0.6 + 0.6 * (Math.min(100, Math.max(0, mood)) / 100)).toFixed(3));
}

// ============================================================================
// EXPEDITIONS
// ============================================================================

export type EggTier = 'COMMON' | 'RARE' | 'MYTHIC';

export interface ExpeditionLocation {
  id: string;
  name: string;
  durationSec: number;
  minLevel: number;
  energyCost: number;
  /** Pet power at which the base success chance is reached. */
  difficulty: number;
  sparkRange: [number, number];
  dnaRange: [number, number];
  xp: number;
  giftCoinChance: number;
  giftCoinMax: number;
  eggChance: number;
  eggTier: EggTier;
}

export const EXPEDITION_LOCATIONS: ExpeditionLocation[] = [
  {
    id: 'sunny-meadow',
    name: 'Sunny Meadow',
    durationSec: 30 * 60,
    minLevel: 1,
    energyCost: 20,
    difficulty: 150,
    sparkRange: [140, 220],
    dnaRange: [1, 2],
    xp: 45,
    giftCoinChance: 0,
    giftCoinMax: 0,
    eggChance: 0.03,
    eggTier: 'COMMON',
  },
  {
    id: 'whisper-woods',
    name: 'Whisper Woods',
    durationSec: 2 * 3600,
    minLevel: 3,
    energyCost: 35,
    difficulty: 230,
    sparkRange: [520, 780],
    dnaRange: [3, 6],
    xp: 150,
    giftCoinChance: 0.05,
    giftCoinMax: 1,
    eggChance: 0.07,
    eggTier: 'COMMON',
  },
  {
    id: 'crystal-caves',
    name: 'Crystal Caves',
    durationSec: 4 * 3600,
    minLevel: 6,
    energyCost: 50,
    difficulty: 330,
    sparkRange: [1100, 1600],
    dnaRange: [8, 13],
    xp: 320,
    giftCoinChance: 0.12,
    giftCoinMax: 1,
    eggChance: 0.1,
    eggTier: 'RARE',
  },
  {
    id: 'neon-ruins',
    name: 'Neon Ruins',
    durationSec: 8 * 3600,
    minLevel: 10,
    energyCost: 65,
    difficulty: 480,
    sparkRange: [2400, 3400],
    dnaRange: [18, 28],
    xp: 700,
    giftCoinChance: 0.22,
    giftCoinMax: 2,
    eggChance: 0.14,
    eggTier: 'RARE',
  },
];

export function expeditionSuccessChance(power: number, difficulty: number, mood: number): number {
  const raw = 0.6 + (power / Math.max(1, difficulty) - 1) * 0.7 + (mood - 50) / 400;
  return Number(Math.min(0.97, Math.max(0.25, raw)).toFixed(3));
}

export function xpRequiredForLevel(level: number): number {
  return Math.floor(100 * Math.pow(level, 1.55));
}

export function upgradeCostForLevel(
  level: number,
  baseCost: number,
  multiplier: number,
): number {
  return Math.floor(baseCost * Math.pow(multiplier, Math.max(0, level - 1)));
}

export function calculatePetPower(params: {
  level: number;
  evolutionStage: number;
  rarity: PetRarity;
  attack: number;
  defense: number;
  speed: number;
  glitchAffinity: number;
}): number {
  const rarityMult: Record<PetRarity, number> = {
    [PetRarity.COMMON]: 1.0,
    [PetRarity.UNCOMMON]: 1.15,
    [PetRarity.RARE]: 1.32,
    [PetRarity.EPIC]: 1.55,
    [PetRarity.LEGENDARY]: 1.85,
    [PetRarity.MYTHIC]: 2.25,
  };
  const raw =
    params.attack * 2.2 +
    params.defense * 1.8 +
    params.speed * 1.5 +
    params.glitchAffinity * 2.0 +
    params.level * 12 +
    params.evolutionStage * 45;
  return Math.round(raw * rarityMult[params.rarity]);
}

// ============================================================================
// ZOD VALIDATION SCHEMAS
// ============================================================================

export const StartExpeditionSchema = z.object({
  petId: z.string().min(1),
  locationId: z.string().min(1),
});

export const RedeemGiftRequestSchema = z.object({
  giftId: z.string().min(1),
  idempotencyKey: z.string().min(8).max(128),
  acceptStarsCommission: z.literal(true),
  paymentCurrency: z.literal('GIFT_CREDITS').optional().default('GIFT_CREDITS'),
});

export const RenamePetRequestSchema = z.object({
  nickname: z.string().trim().min(2).max(24),
});

/**
 * What an automatic mission can count. `resets` says when the counter starts over: a mission may
 * not repeat faster than its counter resets, or players could claim it again without playing.
 */
export const MISSION_METRICS = {
  dailyTaps: { resets: 'day' },
  dailyUpgrades: { resets: 'day' },
  dailyBattles: { resets: 'day' },
  dailyCare: { resets: 'day' },
  dailyExpeditions: { resets: 'day' },
  dailyEggsHatched: { resets: 'day' },
  weeklyWins: { resets: 'week' },
  weeklyExpeditions: { resets: 'week' },
  minStreak: { resets: 'day' },
  minReferrals: { resets: 'never' },
  minEvolutionStage: { resets: 'never' },
} as const;
export type MissionMetric = keyof typeof MISSION_METRICS;

const LocalizedTextSchema = (max: number) =>
  z.object({
    uz: z.string().trim().max(max).optional(),
    ru: z.string().trim().max(max).optional(),
    en: z.string().trim().max(max).optional(),
  });
const HttpsUrlSchema = z.string().trim().max(500).url().regex(/^https:\/\//, 'URL must start with https://');

/** Admin mission form (create and full edit). */
export const AdminMissionSchema = z
  .object({
    type: z.nativeEnum(MissionType),
    title: LocalizedTextSchema(80),
    description: LocalizedTextSchema(200),
    rewardCurrency: z.nativeEnum(CurrencyCode),
    rewardAmount: z.number().int().min(1).max(1_000_000),
    bonusDna: z.number().int().min(0).max(100_000).default(0),
    verificationMethod: z.nativeEnum(MissionVerificationMethod),
    metric: z.enum(Object.keys(MISSION_METRICS) as [MissionMetric, ...MissionMetric[]]).optional(),
    target: z.number().int().min(1).max(1_000_000).optional(),
    // Takes "@name", "name" or a public t.me link; private channels go by their -100… id.
    chatId: z
      .string()
      .trim()
      .transform((v) => v.replace(/^(https?:\/\/)?t\.me\//i, '').replace(/\/$/, ''))
      .transform((v) => (/^[A-Za-z]\w+$/.test(v) ? `@${v}` : v))
      .pipe(z.string().regex(/^(@[A-Za-z0-9_]{4,64}|-\d{5,20})$/, 'CHANNEL_REQUIRED'))
      .optional(),
    url: HttpsUrlSchema.optional(),
    sponsorId: z.string().max(80).optional(),
    globalMaxCompletions: z.number().int().min(1).max(10_000_000).nullish(),
  })
  .superRefine((m, ctx) => {
    const need = (path: string, message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    switch (m.verificationMethod) {
      case MissionVerificationMethod.AUTOMATIC_GAME_STATE: {
        if (!m.metric) return need('metric', 'METRIC_REQUIRED');
        if (!m.target) return need('target', 'TARGET_REQUIRED');
        const resets = MISSION_METRICS[m.metric].resets;
        if (m.type === MissionType.DAILY && resets !== 'day') need('metric', 'METRIC_DOES_NOT_FIT_DAILY');
        if (m.type === MissionType.WEEKLY && resets === 'never') need('metric', 'METRIC_DOES_NOT_FIT_WEEKLY');
        break;
      }
      case MissionVerificationMethod.TELEGRAM_CHANNEL_MEMBER:
        if (!m.chatId) need('chatId', 'CHANNEL_REQUIRED');
        break;
      case MissionVerificationMethod.SIGNED_WEBHOOK_CONVERSION:
        if (!m.sponsorId) need('sponsorId', 'SPONSOR_REQUIRED');
        break;
      case MissionVerificationMethod.MANUAL_REVIEW:
        if (!m.url) need('url', 'URL_REQUIRED');
        break;
    }
  });

/** Admin gift form. Create needs the whole object; edit takes any part of it. */
export const AdminGiftSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(400),
  category: z.nativeEnum(GiftCategory),
  imageKey: z.string().trim().min(1).max(60),
  giftCoinPrice: z.number().int().min(1).max(10_000_000),
  starsCommission: z.number().int().min(1).max(100_000),
  procurementCostStars: z.number().int().min(0).max(1_000_000),
  fulfillmentMode: z.nativeEnum(GiftFulfillmentMode),
  telegramGiftId: z.string().trim().max(100).nullable(),
  /** Gifts left to hand out; null = unlimited. */
  remainingStock: z.number().int().min(0).max(1_000_000).nullable(),
  isEnabled: z.boolean(),
  requirements: z.object({
    minQualifiedReferrals: z.number().int().min(0).max(10_000),
    minReferralActiveDays: z.number().int().min(0).max(365).optional(),
    minPetLevel: z.number().int().min(0).max(1000),
    minEvolutionStage: z.number().int().min(0).max(10),
    minBattlesWon: z.number().int().min(0).max(100_000),
    minLoginStreak: z.number().int().min(0).max(1000),
  }),
});

export const AdminSponsorSchema = z.object({
  name: z.string().trim().min(2).max(80),
  websiteUrl: HttpsUrlSchema,
  contactEmail: z.string().trim().max(120).default(''),
  budgetUsd: z.number().min(0).max(100_000_000).default(0),
  /** Money the sponsor has really paid so far, entered by the admin. */
  paidUsd: z.number().min(0).max(100_000_000).default(0),
  isActive: z.boolean().default(true),
});

export const AdminBalanceAdjustSchema = z.object({
  userId: z.string().min(1),
  currency: z.nativeEnum(CurrencyCode),
  amount: z.number().int().refine((v) => v !== 0, 'Amount cannot be zero'),
  reason: z.string().min(6).max(500),
  idempotencyKey: z.string().min(8).max(128),
});
