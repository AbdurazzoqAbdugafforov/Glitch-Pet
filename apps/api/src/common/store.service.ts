import { Injectable, Logger } from '@nestjs/common';
import {
  AD_PLACEMENT_CONFIG,
  AdPlacement,
  AdminRoleCode,
  CurrencyCode,
  DEFAULT_ECONOMY_CONFIG,
  EconomyConfig,
  FraudSeverity,
  GiftCategory,
  GiftFulfillmentMode,
  LocaleCode,
  MissionType,
  MissionVerificationMethod,
  PetRarity,
  RedemptionStatus,
  UserBoostsState,
  UserStatus,
  calculatePetPower,
} from '@glitch-pet/shared';
import crypto from 'node:crypto';
import { hashPasswordArgon2id } from './crypto';

// ============================================================================
// DOMAIN ENTITIES (MIRRORING PRISMA POSTGRESQL SCHEMA)
// ============================================================================

/** Invented demo partner that used to be seeded here. It never existed and never paid anything. */
const RETIRED_SPONSOR_ID = 'spon_ton_arcade';
const RETIRED_MISSION_ID = 'mis_sponsor_offerwall';

/** Catalog collections whose code-seeded rows would come back on restart after a delete. */
export type DeletableCatalog = 'missions' | 'gifts' | 'sponsors';

/** The rival pets on the leaderboard are seeded bots, not players. */
export function isDemoUser(userId: string): boolean {
  return userId.startsWith('usr_rival_');
}

function isDemoEnv(): boolean {
  return !(process.env.NODE_ENV === 'production' && process.env.SANDBOX_MODE !== 'true');
}

/**
 * Production guard for sponsors loaded from the database: one with a short
 * secret is switched off and given a random secret. Returns how many were disabled.
 */
export function disableWeakSponsorSecrets(sponsors: Map<string, SponsorRecord>): number {
  if (isDemoEnv()) return 0;
  let n = 0;
  for (const sp of sponsors.values()) {
    if ((sp.webhookSecret || '').length < 32) {
      sp.webhookSecret = crypto.randomBytes(32).toString('hex');
      if (sp.isActive) n++;
      sp.isActive = false;
    }
  }
  return n;
}

export interface UserRecord {
  id: string;
  telegramId: string;
  username: string;
  displayName: string;
  locale: LocaleCode;
  status: UserStatus;
  referralCode: string;
  referredByUserId?: string;
  /** Advert the player came from: "instagram" for t.me/<bot>?start=src_instagram. */
  source?: string;
  onboardingCompleted: boolean;
  loginStreak: number;
  activeDays?: number;
  lastActiveDay?: string; // YYYY-MM-DD
  lastLoginAt: string;
  battlesWon: number;
  battlesLost: number;
  riskScore: number;
  // Retention
  lastDailyCheckInDate?: string; // YYYY-MM-DD
  dailyCheckInDay: number; // 0..7
  // v3 Care + Expedition progression
  totalExpeditions: number;
  totalCareActions: number;
  totalTaps?: number;
  /** Tap rate limiter state (token bucket). */
  tapBudget?: number;
  tapRefillAtMs?: number;
  totalBoostUpgrades?: number;
  boosts?: UserBoostsState;
  daily: ActivityCounters & { period: string }; // UTC YYYY-MM-DD
  weekly: ActivityCounters & { period: string }; // ISO week, e.g. 2026-W51
  // Bot reminders
  botNotifications: boolean;
  lastHungerReminderMs: number;
  createdAt: string;
}

export interface ActivityCounters {
  careActions: number;
  expeditions: number;
  battles: number;
  battlesWon: number;
  eggsHatched: number;
  giftCoinsEarned: number;
  taps: number;
  upgrades: number;
}

export function emptyCounters(): ActivityCounters {
  return {
    careActions: 0,
    expeditions: 0,
    battles: 0,
    battlesWon: 0,
    eggsHatched: 0,
    giftCoinsEarned: 0,
    taps: 0,
    upgrades: 0,
  };
}

export function utcDayKey(ms = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** ISO-8601 week key (weeks start on Monday, UTC). */
export function isoWeekKey(ms = Date.now()): string {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // Mon=0
  const thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3));
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((thursday.getTime() - yearStart.getTime()) / 86_400_000 - 3 + ((yearStart.getUTCDay() + 6) % 7)) / 7);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export interface WalletRecord {
  id: string;
  userId: string;
  currency: CurrencyCode;
  available: number;
  reserved: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
  version: number;
  updatedAt: string;
}

export interface LedgerTransactionRecord {
  id: string;
  idempotencyKey: string;
  type: string;
  status: 'COMMITTED' | 'REVERSED';
  currency: CurrencyCode;
  amount: number;
  source: string;
  destination: string;
  referenceId?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface LedgerEntryRecord {
  id: string;
  transactionId: string;
  walletId: string;
  userId: string;
  currency: CurrencyCode;
  deltaAvailable: number;
  deltaReserved: number;
  balanceAfter: number;
  createdAt: string;
}

export interface PetSpeciesRecord {
  id: string;
  slug: string;
  name: string;
  lore: string;
  rarity: PetRarity;
  element: 'VOLT' | 'VOID' | 'PLASMA' | 'AETHER';
  baseAttack: number;
  baseDefense: number;
  baseSpeed: number;
  baseGlitchAffinity: number;
  unlockDnaCost: number;
  maxEvolutionStage: number;
  skins: { id: string; name: string; sparkCost: number; accent: string }[];
}

export interface PetRecord {
  id: string;
  userId: string;
  speciesId: string;
  speciesSlug: string;
  nickname: string;
  rarity: PetRarity;
  element: 'VOLT' | 'VOID' | 'PLASMA' | 'AETHER';
  level: number;
  xp: number;
  evolutionStage: number;
  attack: number;
  defense: number;
  speed: number;
  glitchAffinity: number;
  power: number;
  activeSkin: string;
  unlockedSkins: string[];
  isActive: boolean;
  // v3 needs snapshot (see projectPetNeeds)
  hunger: number;
  joy: number;
  energy: number;
  needsUpdatedMs: number;
  sleeping: boolean;
  awayUntilMs: number;
  lastPlayedMs: number;
  lastCuddledMs: number;
  lastFedAt?: string;
  createdAt: string;
}

export interface ExpeditionRecord {
  id: string;
  userId: string;
  petId: string;
  petName: string;
  locationId: string;
  startedAtMs: number;
  endsAtMs: number;
  seed: string;
  moodAtStart: number;
  powerAtStart: number;
  successChance: number;
  status: "ACTIVE" | "CLAIMED";
  returnNotified: boolean;
  claimedAtMs?: number;
  result?: {
    success: boolean;
    spark: number;
    dna: number;
    xp: number;
    giftCoins: number;
    leveledUp: boolean;
    egg?: { id: string; tier: "COMMON" | "RARE" | "MYTHIC"; name: string };
    /** SPARK was doubled by a rewarded ad. */
    sparkDoubled?: boolean;
  };
}

export interface MissionRecord {
  id: string;
  code: string;
  type: MissionType;
  status: 'ACTIVE' | 'PAUSED' | 'ENDED';
  titleKey: string;
  descriptionKey: string;
  titleFallback: string;
  descriptionFallback: string;
  /** Texts written in the admin panel; they win over the app's built-in translations. */
  titleI18n?: Partial<Record<LocaleCode, string>>;
  descriptionI18n?: Partial<Record<LocaleCode, string>>;
  rewardCurrency: CurrencyCode;
  rewardAmount: number;
  bonusDna: number;
  verificationMethod: MissionVerificationMethod;
  verificationConfig?: Record<string, unknown>;
  maxCompletionsPerUser: number;
  globalMaxCompletions?: number;
  currentCompletions: number;
  sponsorName?: string;
  sponsorCampaignId?: string;
  startsAt?: string;
  endsAt?: string;
}

export interface MissionCompletionRecord {
  id: string;
  missionId: string;
  userId: string;
  conversionId: string;
  verifiedBy: string;
  rewardPaid: number;
  completedAt: string;
}

export interface SponsorRecord {
  id: string;
  name: string;
  websiteUrl: string;
  contactEmail: string;
  webhookSecret: string;
  budgetUsd: number;
  /** Money the sponsor has really paid us so far, entered by an admin. */
  spentUsd: number;
  isActive: boolean;
  createdAt: string;
}

export interface AdEventRecord {
  id: string;
  providerId: string;
  userId: string;
  impressionId: string;
  campaignId: string;
  format: 'rewarded_video' | 'offerwall' | 'banner';
  rewardSpark: number;
  rewardGiftCoins: number;
  estimatedRevenueUsd: number;
  confirmedRevenueUsd: number;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
  createdAt: string;
  /** Missing on records from before placements existed: those are 'bonus'. */
  placement?: AdPlacement;
  /** Expedition id or pet id the ad's effect applies to. */
  targetId?: string;
}

export interface ReferralRecord {
  id: string;
  referrerId: string;
  refereeId: string;
  refereeName: string;
  isQualified: boolean;
  qualifiedAt?: string;
  activeDays?: number;
  rewardSparkPaid: number;
  rewardDnaPaid: number;
  createdAt: string;
  /** The bot told the inviter that the friend joined / became active. */
  joinNotified?: boolean;
  activeNotified?: boolean;
}

export interface BattleRecord {
  id: string;
  seed: string;
  userId: string;
  userPetName: string;
  userPetPower: number;
  userElement: string;
  stance: 'BLITZ' | 'TACTICAL' | 'FORTRESS';
  tier: 'TRAINING' | 'RANKED' | 'BOSS';
  opponentName: string;
  opponentPetName: string;
  opponentPetPower: number;
  opponentElement: string;
  elementalAdvantage: 'ADVANTAGE' | 'DISADVANTAGE' | 'NEUTRAL';
  isWinner: boolean;
  playerMaxHp: number;
  opponentMaxHp: number;
  rounds: {
    round: number;
    actor: 'PLAYER' | 'OPPONENT';
    damage: number;
    crit: boolean;
    skillTriggered?: string;
    playerHp: number;
    opponentHp: number;
  }[];
  sparkReward: number;
  dnaReward: number;
  eggDropped?: { id: string; tier: 'COMMON' | 'RARE' | 'MYTHIC'; name: string };
  createdAt: string;
}

export interface EggCatalogItem {
  tier: 'COMMON' | 'RARE' | 'MYTHIC';
  name: string;
  costCurrency: CurrencyCode;
  costAmount: number;
  sources: string[];
  giftCoinBonusRange: [number, number];
  dropTable: {
    label: string;
    type: 'PET' | 'SPARK' | 'DNA' | 'GIFT_CREDITS';
    speciesId?: string;
    amount?: number;
    rarity: PetRarity;
    chancePct: number;
  }[];
}

export interface UserEggRecord {
  id: string;
  userId: string;
  tier: 'COMMON' | 'RARE' | 'MYTHIC';
  name: string;
  source: string;
  hatched: boolean;
  hatchedReward?: {
    type: 'PET' | 'SPARK' | 'DNA' | 'GIFT_CREDITS';
    label: string;
    rarity: PetRarity;
    speciesSlug?: string;
    amount?: number;
    convertedToDna?: number;
    bonusGiftCoins?: number;
  };
  createdAt: string;
  hatchedAt?: string;
}

export interface GiftUnlockRequirements {
  minQualifiedReferrals: number;
  minReferralActiveDays?: number;
  minPetLevel: number;
  minEvolutionStage: number;
  minBattlesWon: number;
  minLoginStreak: number;
}

export interface GiftRecord {
  id: string;
  slug: string;
  telegramGiftId: string | null;
  name: string;
  description: string;
  category: GiftCategory;
  imageKey: string;
  sparkPrice: number;
  giftCoinPrice: number;
  requirements: GiftUnlockRequirements;
  starsCommission: number;
  procurementCostStars: number;
  fulfillmentMode: GiftFulfillmentMode;
  totalStock: number | null;
  remainingStock: number | null;
  reservedStock: number;
  isEnabled: boolean;
}

export interface GiftRedemptionRecord {
  id: string;
  idempotencyKey: string;
  userId: string;
  giftId: string;
  giftName: string;
  status: RedemptionStatus;
  paymentCurrency: CurrencyCode;
  paymentAmount: number;
  sparkAmount: number;
  starsCommission: number;
  invoiceUrl?: string;
  invoicePayload: string;
  telegramPaymentChargeId?: string;
  telegramDeliveryRef?: string;
  failureReason?: string;
  supportTicketId?: string;
  isSandbox: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StarPaymentRecord {
  id: string;
  redemptionId: string;
  userId: string;
  telegramPaymentChargeId?: string;
  invoicePayload: string;
  starsAmount: number;
  currency: 'XTR';
  status: 'INVOICE_CREATED' | 'PAID' | 'REFUND_PENDING' | 'REFUNDED' | 'FAILED';
  paidAt?: string;
  refundedAt?: string;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export interface AchievementRecord {
  id: string;
  code: string;
  title: string;
  description: string;
  rewardSpark: number;
  rewardDna: number;
  targetValue: number;
  metric: 'expeditions' | 'care' | 'battles_won' | 'pet_level' | 'referrals' | 'evolution' | 'taps' | 'boosts';
}

export interface AdminUserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: AdminRoleCode;
  mfaEnabled: boolean;
  mfaSecret?: string;
  isActive: boolean;
  failedLoginCount: number;
  lockedUntilMs?: number;
  lastLoginAt?: string;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  adminUserId?: string;
  adminEmail?: string;
  actorType: 'admin' | 'system' | 'webhook';
  action: string;
  targetType: string;
  targetId?: string;
  reason?: string;
  before?: unknown;
  after?: unknown;
  ipAddress?: string;
  createdAt: string;
}

export interface FraudEventRecord {
  id: string;
  userId: string;
  username: string;
  signal: string;
  severity: FraudSeverity;
  status: 'OPEN' | 'REVIEWING' | 'DISMISSED' | 'CONFIRMED';
  details: Record<string, unknown>;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
}

/**
 * Authoritative Data Store with per-key async mutex locks (mirrors PostgreSQL
 * row-level SELECT ... FOR UPDATE transactions) and immutable ledger integrity.
 */
/** "src_instagram" -> "instagram"; anything else -> null. */
export function parseSource(startParam?: string): string | null {
  return /^src_([a-z0-9_]{2,20})$/.exec((startParam ?? '').toLowerCase())?.[1] ?? null;
}

/** How long after signing up a player can still open a friend's invite link. */
const REFERRAL_LINK_WINDOW_MS = 3 * 24 * 3600 * 1000;

@Injectable()
export class StoreService {
  private static readonly seedHashCache = new Map<string, string>();
  private readonly logger = new Logger(StoreService.name);
  private readonly locks = new Map<string, Promise<void>>();

  public users = new Map<string, UserRecord>();
  public usersByTelegramId = new Map<string, string>();
  public usersByReferralCode = new Map<string, string>();
  public wallets = new Map<string, WalletRecord>(); // key: `${userId}:${currency}`
  public ledgerTransactions = new Map<string, LedgerTransactionRecord>();
  public ledgerByIdempotency = new Map<string, string>();
  public ledgerEntries: LedgerEntryRecord[] = [];
  public species = new Map<string, PetSpeciesRecord>();
  public pets = new Map<string, PetRecord>();
  public expeditions = new Map<string, ExpeditionRecord>();
  /** telegramId -> referral code captured from the bot /start deep link. */
  public pendingBotReferrals = new Map<string, string>();
  public missions = new Map<string, MissionRecord>();
  public missionCompletions: MissionCompletionRecord[] = [];
  public missionConversionIds = new Set<string>();
  public sponsors = new Map<string, SponsorRecord>();
  public adEvents = new Map<string, AdEventRecord>();
  public referrals = new Map<string, ReferralRecord>();
  public battles: BattleRecord[] = [];
  public eggCatalog: EggCatalogItem[] = [];
  public userEggs = new Map<string, UserEggRecord>();
  public gifts = new Map<string, GiftRecord>();
  public redemptions = new Map<string, GiftRedemptionRecord>();
  public redemptionsByIdempotency = new Map<string, string>();
  public starPayments = new Map<string, StarPaymentRecord>();
  public starPaymentByChargeId = new Map<string, string>();
  public notifications: NotificationRecord[] = [];
  public achievements = new Map<string, AchievementRecord>();
  public claimedAchievements = new Set<string>(); // `${userId}:${achievementId}`
  public adminUsers = new Map<string, AdminUserRecord>();
  public auditLogs: AuditLogRecord[] = [];
  public fraudEvents = new Map<string, FraudEventRecord>();
  public economyVersions: EconomyConfig[] = [];
  public usedInitDataHashes = new Map<string, number>();
  /** `${catalog}:${id}` of deleted missions/gifts/sponsors, so seeded ones stay deleted. */
  public deletedCatalogIds = new Set<string>();

  constructor() {
    this.seedDefaults();
  }

  public get economy(): EconomyConfig {
    return this.economyVersions[this.economyVersions.length - 1];
  }

  /**
   * Serializes concurrent critical sections per lock key (prevents race conditions & double-spends).
   */
  /** Paid ad views today (UTC) from one placement. */
  public countVerifiedAdsToday(userId: string, placement: AdPlacement, nowMs = Date.now()): number {
    const today = new Date(nowMs).toISOString().slice(0, 10);
    let n = 0;
    for (const e of this.adEvents.values()) {
      if (
        e.userId === userId &&
        e.verificationStatus === 'VERIFIED' &&
        (e.placement ?? 'bonus') === placement &&
        e.createdAt.startsWith(today)
      ) n++;
    }
    return n;
  }

  public adDailyLimit(placement: AdPlacement): number {
    return placement === 'bonus' ? this.economy.dailyAdWatchLimit : AD_PLACEMENT_CONFIG.dailyLimit[placement];
  }

  public async withLock<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => next);
    this.locks.set(key, chained);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(key) === chained) {
        this.locks.delete(key);
      }
    }
  }

  public deleteFromCatalog(catalog: DeletableCatalog, id: string) {
    this[catalog].delete(id);
    this.deletedCatalogIds.add(`${catalog}:${id}`);
  }

  /** After loading the database: drops seeded rows an admin deleted, and the retired demo partner. */
  public applyCatalogDeletions() {
    for (const entry of this.deletedCatalogIds) {
      const [catalog, id] = entry.split(':') as [DeletableCatalog, string];
      this[catalog]?.delete(id);
    }

    const retired = this.sponsors.get(RETIRED_SPONSOR_ID);
    if (!retired && !this.missions.has(RETIRED_MISSION_ID)) return;
    this.sponsors.delete(RETIRED_SPONSOR_ID);
    this.missions.delete(RETIRED_MISSION_ID);
    for (const m of this.missions.values()) {
      if (m.sponsorCampaignId !== RETIRED_SPONSOR_ID) continue;
      delete m.sponsorCampaignId;
      delete m.sponsorName;
    }
    // Leaves the answer to "did this partner ever send anything?" in the audit log.
    this.createAuditLog({
      actorType: 'system',
      action: 'DEMO_SPONSOR_REMOVED',
      targetType: 'sponsor',
      targetId: RETIRED_SPONSOR_ID,
      reason: 'Invented demo partner; its $640 was a hard-coded number, not income',
      before: { spentUsd: retired?.spentUsd },
      after: {
        conversionsReceived: this.missionCompletions.filter(
          (c) => c.verifiedBy === `sponsor:${RETIRED_SPONSOR_ID}`,
        ).length,
      },
    });
  }

  /**
   * Removes a player and their game data. Money history (ledger, orders, Stars payments, paid ad
   * views) and the audit log stay.
   */
  public purgeUser(userId: string) {
    const user = this.users.get(userId);
    if (!user) return;
    this.users.delete(userId);
    this.usersByTelegramId.delete(user.telegramId);
    this.usersByReferralCode.delete(user.referralCode);
    this.pendingBotReferrals.delete(user.telegramId);

    const dropFrom = (map: Map<string, any>, owned: (r: any) => boolean) => {
      for (const [key, r] of map) if (owned(r)) map.delete(key);
    };
    const isOwn = (r: { userId: string }) => r.userId === userId;
    dropFrom(this.wallets, isOwn);
    dropFrom(this.pets, isOwn);
    dropFrom(this.expeditions, isOwn);
    dropFrom(this.userEggs, isOwn);
    dropFrom(this.fraudEvents, isOwn);
    dropFrom(this.adEvents, (r) => isOwn(r) && r.verificationStatus !== 'VERIFIED');
    dropFrom(this.referrals, (r) => r.referrerId === userId);
    // The friend who invited them keeps the credit, without the name.
    for (const r of this.referrals.values()) if (r.refereeId === userId) r.refereeName = '—';

    for (const c of this.missionCompletions) if (isOwn(c)) this.missionConversionIds.delete(c.conversionId);
    this.missionCompletions = this.missionCompletions.filter((r) => !isOwn(r));
    this.battles = this.battles.filter((r) => !isOwn(r));
    this.notifications = this.notifications.filter((r) => !isOwn(r));
    for (const k of this.claimedAchievements) if (k.startsWith(`${userId}:`)) this.claimedAchievements.delete(k);
  }

  /**
   * Records who invited a player, once. Also accepts a link opened shortly after signing up: the game
   * can load before the bot has handled the /start link (for example while the server wakes up).
   */
  public linkReferral(user: UserRecord, startParam?: string): boolean {
    if (!startParam || user.referredByUserId) return false;
    const code = startParam.replace(/^ref_/, '').toUpperCase();
    const referrer = this.users.get(this.usersByReferralCode.get(code) ?? '');
    if (!referrer || referrer.id === user.id) return false;
    if (Date.now() - Date.parse(user.createdAt) > REFERRAL_LINK_WINDOW_MS) return false;
    // Someone who was here first can't have been invited; this also rules out inviting each other.
    if (Date.parse(referrer.createdAt) > Date.parse(user.createdAt)) return false;

    user.referredByUserId = referrer.id;
    const id = this.newId('ref');
    // Paid out only after the friend's qualifying expedition.
    this.referrals.set(id, {
      id,
      referrerId: referrer.id,
      refereeId: user.id,
      refereeName: user.displayName,
      isQualified: false,
      rewardSparkPaid: 0,
      rewardDnaPaid: 0,
      createdAt: new Date().toISOString(),
    });
    return true;
  }

  /** Remembers the advert that brought a new player. The first one wins; older players don't count. */
  public setSource(user: UserRecord, startParam?: string): void {
    const source = parseSource(startParam);
    if (!source || user.source || user.referredByUserId) return;
    if (Date.now() - Date.parse(user.createdAt) > 3600_000) return;
    user.source = source;
  }

  /** Results per advert link, biggest first. */
  public sourceStats() {
    const rows = new Map<string, { source: string; notOpened: number; joined: number; played: number; returned: number }>();
    const row = (source: string) => {
      if (!rows.has(source)) rows.set(source, { source, notOpened: 0, joined: 0, played: 0, returned: 0 });
      return rows.get(source)!;
    };
    for (const param of this.pendingBotReferrals.values()) {
      const source = parseSource(param);
      if (source) row(source).notOpened += 1;
    }
    for (const u of this.users.values()) {
      if (!u.source) continue;
      const r = row(u.source);
      r.joined += 1;
      if (u.totalExpeditions > 0) r.played += 1;
      if ((u.activeDays ?? 1) > 1) r.returned += 1;
    }
    return Array.from(rows.values()).sort((a, b) => b.joined - a.joined || b.notOpened - a.notOpened);
  }

  /** Demo staff accounts have passwords written in this file: never keep them in production, even from an old database. */
  public removeDemoAdmins(): void {
    if (isDemoEnv()) return;
    for (const id of ['adm_finance', 'adm_mod', 'adm_support']) this.adminUsers.delete(id);
  }

  public newId(prefix: string): string {
    return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
  }

  public getWallet(userId: string, currency: CurrencyCode): WalletRecord {
    const key = `${userId}:${currency}`;
    let wallet = this.wallets.get(key);
    if (!wallet) {
      wallet = {
        id: this.newId('wal'),
        userId,
        currency,
        available: 0,
        reserved: 0,
        lifetimeEarned: 0,
        lifetimeSpent: 0,
        version: 1,
        updatedAt: new Date().toISOString(),
      };
      this.wallets.set(key, wallet);
    }
    return wallet;
  }

  public createAuditLog(entry: Omit<AuditLogRecord, 'id' | 'createdAt'>): AuditLogRecord {
    const record: AuditLogRecord = {
      ...entry,
      id: this.newId('aud'),
      createdAt: new Date().toISOString(),
    };
    this.auditLogs.unshift(record);
    return record;
  }

  public pushNotification(
    userId: string,
    type: string,
    title: string,
    body: string,
  ): NotificationRecord {
    const note: NotificationRecord = {
      id: this.newId('ntf'),
      userId,
      type,
      title,
      body,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    this.notifications.unshift(note);
    return note;
  }

  /** Builds a freshly hatched pet with full needs. Caller persists it. */
  public createPet(
    userId: string,
    sp: PetSpeciesRecord,
    opts: { level?: number; evolutionStage?: number; isActive?: boolean } = {},
  ): PetRecord {
    const level = opts.level ?? 1;
    const evolutionStage = opts.evolutionStage ?? 1;
    const base = {
      attack: sp.baseAttack,
      defense: sp.baseDefense,
      speed: sp.baseSpeed,
      glitchAffinity: sp.baseGlitchAffinity,
    };
    const now = Date.now();
    return {
      id: this.newId("pet"),
      userId,
      speciesId: sp.id,
      speciesSlug: sp.slug,
      nickname: sp.name,
      rarity: sp.rarity,
      element: sp.element,
      level,
      xp: 0,
      evolutionStage,
      ...base,
      power: calculatePetPower({ level, evolutionStage, rarity: sp.rarity, ...base }),
      activeSkin: "default",
      unlockedSkins: ["default"],
      isActive: opts.isActive ?? false,
      hunger: 80,
      joy: 85,
      energy: 100,
      needsUpdatedMs: now,
      sleeping: false,
      awayUntilMs: 0,
      lastPlayedMs: 0,
      lastCuddledMs: 0,
      createdAt: new Date(now).toISOString(),
    };
  }

  /** Rolls daily / weekly activity counters over when a new UTC period starts. */
  public rollActivityPeriods(user: UserRecord, nowMs = Date.now()): void {
    const day = utcDayKey(nowMs);
    if (user.lastActiveDay !== day) {
      user.activeDays = (user.activeDays ?? 0) + 1;
      user.lastActiveDay = day;
    }
    if (user.daily.period !== day) user.daily = { period: day, ...emptyCounters() };
    if (typeof user.daily.taps !== 'number') user.daily.taps = 0;
    if (typeof user.daily.upgrades !== 'number') user.daily.upgrades = 0;
    const week = isoWeekKey(nowMs);
    if (user.weekly.period !== week) user.weekly = { period: week, ...emptyCounters() };
    if (typeof user.weekly.taps !== 'number') user.weekly.taps = 0;
    if (typeof user.weekly.upgrades !== 'number') user.weekly.upgrades = 0;
  }

  public ensureUserBoosts(user: UserRecord, nowMs = Date.now()): UserBoostsState {
    const day = utcDayKey(nowMs);
    if (!user.boosts) {
      user.boosts = {
        multitapLevel: 1,
        energyLimitLevel: 1,
        rechargeSpeedLevel: 1,
        autoTapLevel: 0,
        lastAutoTapClaimMs: 0,
        turboUntilMs: 0,
        dailyFullEnergyUsed: 0,
        dailyTurboUsed: 0,
        dailyPeriod: day,
      };
    }
    if (user.boosts.dailyPeriod !== day) {
      user.boosts.dailyPeriod = day;
      user.boosts.dailyFullEnergyUsed = 0;
      user.boosts.dailyTurboUsed = 0;
    }
    return user.boosts;
  }

  public bumpActivity(user: UserRecord, key: keyof ActivityCounters, amount = 1, nowMs = Date.now()): void {
    this.rollActivityPeriods(user, nowMs);
    user.daily[key] = (user.daily[key] ?? 0) + amount;
    user.weekly[key] = (user.weekly[key] ?? 0) + amount;
  }

  public seedDefaults(): void {
    const defaultStars = Number(process.env.DEFAULT_STARS_COMMISSION ?? 25) || 25;
    this.economyVersions = [
      {
        ...DEFAULT_ECONOMY_CONFIG,
        defaultStarsCommission: defaultStars,
      },
    ];

    // Seed Pet Species
    const speciesList: PetSpeciesRecord[] = [
      {
        id: 'sp_volt_kit',
        slug: 'volt-kit',
        name: 'VoltKit',
        lore: 'A high-voltage cyber-fox compiled from stray Telegram packets. Fast, loyal, and dangerously overclockable.',
        rarity: PetRarity.COMMON,
        element: 'VOLT',
        baseAttack: 18,
        baseDefense: 14,
        baseSpeed: 22,
        baseGlitchAffinity: 16,
        unlockDnaCost: 0,
        maxEvolutionStage: 4,
        skins: [
          { id: 'default', name: 'Neon Core', sparkCost: 0, accent: '#00F5A0' },
          { id: 'violet-overclock', name: 'Violet Overclock', sparkCost: 4500, accent: '#9D6BFF' },
          { id: 'obsidian-zero', name: 'Obsidian Zero', sparkCost: 12000, accent: '#38BDF8' },
        ],
      },
      {
        id: 'sp_null_lynx',
        slug: 'null-lynx',
        name: 'NullLynx',
        lore: 'Phases between memory addresses to strike before opponents render their next frame.',
        rarity: PetRarity.RARE,
        element: 'VOID',
        baseAttack: 26,
        baseDefense: 19,
        baseSpeed: 29,
        baseGlitchAffinity: 24,
        unlockDnaCost: 150,
        maxEvolutionStage: 4,
        skins: [
          { id: 'default', name: 'Phantom Phase', sparkCost: 0, accent: '#A855F7' },
          { id: 'emerald-breach', name: 'Emerald Breach', sparkCost: 8500, accent: '#00F5A0' },
        ],
      },
      {
        id: 'sp_hex_drake',
        slug: 'hex-drake',
        name: 'HexDrake',
        lore: 'Armored in encrypted obsidian scales. Channels corrupted hex pulses across the arena.',
        rarity: PetRarity.EPIC,
        element: 'PLASMA',
        baseAttack: 34,
        baseDefense: 30,
        baseSpeed: 24,
        baseGlitchAffinity: 33,
        unlockDnaCost: 400,
        maxEvolutionStage: 4,
        skins: [
          { id: 'default', name: 'Plasma Scale', sparkCost: 0, accent: '#C084FC' },
          { id: 'toxic-surge', name: 'Toxic Surge', sparkCost: 16000, accent: '#10F58A' },
        ],
      },
      {
        id: 'sp_aether_seraph',
        slug: 'aether-seraph',
        name: 'AetherSeraph',
        lore: 'A mythic singularity construct forged from pure consensus entropy and neon telemetry.',
        rarity: PetRarity.MYTHIC,
        element: 'AETHER',
        baseAttack: 48,
        baseDefense: 42,
        baseSpeed: 40,
        baseGlitchAffinity: 50,
        unlockDnaCost: 1100,
        maxEvolutionStage: 4,
        skins: [
          { id: 'default', name: 'Singularity', sparkCost: 0, accent: '#00F5A0' },
          { id: 'eclipse-prime', name: 'Eclipse Prime', sparkCost: 35000, accent: '#F43F5E' },
        ],
      },
    ];
    for (const sp of speciesList) this.species.set(sp.id, sp);

    // Seed Transparent Egg Catalog (Gift Coins are rare, capped, and never guaranteed)
    this.eggCatalog = [
      {
        tier: 'COMMON',
        name: 'Volt Relic Capsule',
        costCurrency: CurrencyCode.SPARK,
        costAmount: 1500,
        sources: ['Capsule Vault (1,500 SPARK)', 'Ranked Arena Win', 'Daily Missions'],
        giftCoinBonusRange: [0, 0],
        dropTable: [
          { label: '1,200 SPARK Cache', type: 'SPARK', amount: 1200, rarity: PetRarity.COMMON, chancePct: 40 },
          { label: '18 DNA Helix', type: 'DNA', amount: 18, rarity: PetRarity.UNCOMMON, chancePct: 35 },
          { label: 'NullLynx Unit', type: 'PET', speciesId: 'sp_null_lynx', rarity: PetRarity.RARE, chancePct: 25 },
        ],
      },
      {
        tier: 'RARE',
        name: 'Void Prism Capsule',
        costCurrency: CurrencyCode.SPARK,
        costAmount: 4500,
        sources: ['Capsule Vault (4,500 SPARK)', 'Boss Arena Win', 'Weekly Streak'],
        giftCoinBonusRange: [0, 0],
        dropTable: [
          { label: '45 DNA Helix', type: 'DNA', amount: 45, rarity: PetRarity.RARE, chancePct: 35 },
          { label: '1 Gift Coin', type: 'GIFT_CREDITS', amount: 1, rarity: PetRarity.EPIC, chancePct: 5 },
          { label: 'NullLynx Unit', type: 'PET', speciesId: 'sp_null_lynx', rarity: PetRarity.RARE, chancePct: 35 },
          { label: 'HexDrake Unit', type: 'PET', speciesId: 'sp_hex_drake', rarity: PetRarity.EPIC, chancePct: 25 },
        ],
      },
      {
        tier: 'MYTHIC',
        name: 'Genesis Singularity Core',
        costCurrency: CurrencyCode.DNA,
        costAmount: 160,
        sources: ['DNA Synthesis (160 DNA)', 'Boss Arena Rare Drop', 'Seasonal Events'],
        giftCoinBonusRange: [0, 0],
        dropTable: [
          { label: '130 DNA Surge', type: 'DNA', amount: 130, rarity: PetRarity.EPIC, chancePct: 25 },
          { label: '2 Gift Coins', type: 'GIFT_CREDITS', amount: 2, rarity: PetRarity.LEGENDARY, chancePct: 10 },
          { label: 'HexDrake Unit', type: 'PET', speciesId: 'sp_hex_drake', rarity: PetRarity.EPIC, chancePct: 40 },
          { label: 'AetherSeraph Mythic', type: 'PET', speciesId: 'sp_aether_seraph', rarity: PetRarity.MYTHIC, chancePct: 25 },
        ],
      },
    ];

    // Seed Telegram Gifts (Redeemed exclusively with Gift Coins + viral/progression unlock requirements)
    const gifts: GiftRecord[] = [
      {
        id: 'gift_cyber_bear',
        slug: 'tg-cyber-bear',
        telegramGiftId: '5170233102089322756',
        name: 'Cyber Bear',
        description: 'Official Telegram collectible gift dispatched directly to your Telegram profile via Bot API.',
        category: GiftCategory.COMMON,
        imageKey: 'cyber-bear',
        sparkPrice: 25000,
        giftCoinPrice: 150,
        requirements: {
          minQualifiedReferrals: 5,
          minPetLevel: 5,
          minEvolutionStage: 1,
          minBattlesWon: 3,
          minLoginStreak: 3,
        },
        starsCommission: defaultStars,
        procurementCostStars: 15,
        fulfillmentMode: GiftFulfillmentMode.TELEGRAM_API,
        totalStock: 500,
        remainingStock: 482,
        reservedStock: 0,
        isEnabled: true,
      },
      {
        id: 'gift_neon_heart',
        slug: 'tg-neon-heart',
        telegramGiftId: '5170145012310081615',
        name: 'Neon Pulse Heart',
        description: 'Rare animated Telegram gift with violet pulse sheen. Verified API delivery.',
        category: GiftCategory.RARE,
        imageKey: 'neon-heart',
        sparkPrice: 65000,
        giftCoinPrice: 350,
        requirements: {
          minQualifiedReferrals: 5,
          minPetLevel: 10,
          minEvolutionStage: 2,
          minBattlesWon: 8,
          minLoginStreak: 5,
        },
        starsCommission: defaultStars,
        procurementCostStars: 25,
        fulfillmentMode: GiftFulfillmentMode.TELEGRAM_API,
        totalStock: 200,
        remainingStock: 164,
        reservedStock: 0,
        isEnabled: true,
      },
      {
        id: 'gift_glitch_trophy',
        slug: 'tg-glitch-trophy',
        telegramGiftId: '5168103777563050263',
        name: 'Glitch Arena Trophy',
        description: 'Epic arena champion Telegram gift. High prestige profile showcase.',
        category: GiftCategory.EPIC,
        imageKey: 'glitch-trophy',
        sparkPrice: 160000,
        giftCoinPrice: 750,
        requirements: {
          minQualifiedReferrals: 8,
          minPetLevel: 15,
          minEvolutionStage: 3,
          minBattlesWon: 20,
          minLoginStreak: 7,
        },
        starsCommission: defaultStars,
        procurementCostStars: 50,
        fulfillmentMode: GiftFulfillmentMode.TELEGRAM_API,
        totalStock: 75,
        remainingStock: 41,
        reservedStock: 0,
        isEnabled: true,
      },
      {
        id: 'gift_obsidian_diamond',
        slug: 'tg-obsidian-diamond',
        telegramGiftId: null,
        name: 'Obsidian Diamond',
        description: 'Legendary limited collectible. Marked for verified manual fulfillment when Bot API marketplace transfer is unavailable.',
        category: GiftCategory.LEGENDARY,
        imageKey: 'obsidian-diamond',
        sparkPrice: 420000,
        giftCoinPrice: 1500,
        requirements: {
          minQualifiedReferrals: 10,
          minPetLevel: 22,
          minEvolutionStage: 4,
          minBattlesWon: 40,
          minLoginStreak: 14,
        },
        starsCommission: defaultStars,
        procurementCostStars: 100,
        fulfillmentMode: GiftFulfillmentMode.MANUAL_FULFILLMENT,
        totalStock: 15,
        remainingStock: 9,
        reservedStock: 0,
        isEnabled: true,
      },
      {
        id: 'gift_genesis_crown',
        slug: 'tg-genesis-crown',
        telegramGiftId: null,
        name: 'Genesis Glitch Crown',
        description: 'Season 1 Limited Edition vault collectible. Manual operator verification required.',
        category: GiftCategory.LIMITED_EDITION,
        imageKey: 'genesis-crown',
        sparkPrice: 850000,
        giftCoinPrice: 3000,
        requirements: {
          minQualifiedReferrals: 10,
          minPetLevel: 30,
          minEvolutionStage: 4,
          minBattlesWon: 75,
          minLoginStreak: 21,
        },
        starsCommission: defaultStars,
        procurementCostStars: 250,
        fulfillmentMode: GiftFulfillmentMode.MANUAL_FULFILLMENT,
        totalStock: 5,
        remainingStock: 3,
        reservedStock: 0,
        isEnabled: true,
      },
    ];
    for (const g of gifts) this.gifts.set(g.id, g);

    // Seed Missions
    const missions: MissionRecord[] = [
      {
        id: 'mis_daily_login',
        code: 'daily_login',
        type: MissionType.DAILY,
        status: 'ACTIVE',
        titleKey: 'missions.daily_login.title',
        descriptionKey: 'missions.daily_login.desc',
        titleFallback: 'Say hello',
        descriptionFallback: 'Open the game today and say hi to your pets.',
        rewardCurrency: CurrencyCode.SPARK,
        rewardAmount: 500,
        bonusDna: 5,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { minStreak: 1 },
        maxCompletionsPerUser: 1,
        currentCompletions: 124,
      },
      {
        id: 'mis_daily_taps',
        code: 'daily_taps_50',
        type: MissionType.DAILY,
        status: 'ACTIVE',
        titleKey: 'missions.daily_taps.title',
        descriptionKey: 'missions.daily_taps.desc',
        titleFallback: 'Spark miner',
        descriptionFallback: 'Tap the coin 50 times today.',
        rewardCurrency: CurrencyCode.SPARK,
        rewardAmount: 650,
        bonusDna: 6,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { dailyTaps: 50 },
        maxCompletionsPerUser: 1,
        currentCompletions: 0,
      },
      {
        id: 'mis_daily_upgrade',
        code: 'daily_upgrade_1',
        type: MissionType.DAILY,
        status: 'ACTIVE',
        titleKey: 'missions.daily_upgrade.title',
        descriptionKey: 'missions.daily_upgrade.desc',
        titleFallback: 'Power up',
        descriptionFallback: 'Upgrade any boost or pet stat today.',
        rewardCurrency: CurrencyCode.SPARK,
        rewardAmount: 800,
        bonusDna: 8,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { dailyUpgrades: 1 },
        maxCompletionsPerUser: 1,
        currentCompletions: 0,
      },
      {
        id: 'mis_daily_battle',
        code: 'daily_battle_1',
        type: MissionType.DAILY,
        status: 'ACTIVE',
        titleKey: 'missions.daily_battle.title',
        descriptionKey: 'missions.daily_battle.desc',
        titleFallback: 'Arena fighter',
        descriptionFallback: 'Fight 1 battle in the arena today.',
        rewardCurrency: CurrencyCode.SPARK,
        rewardAmount: 750,
        bonusDna: 8,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { dailyBattles: 1 },
        maxCompletionsPerUser: 1,
        currentCompletions: 0,
      },
      {
        id: 'mis_daily_care',
        code: 'daily_care_3',
        type: MissionType.DAILY,
        status: 'ACTIVE',
        titleKey: 'missions.daily_care.title',
        descriptionKey: 'missions.daily_care.desc',
        titleFallback: 'Caring owner',
        descriptionFallback: 'Feed, play with or cuddle your pets 3 times today.',
        rewardCurrency: CurrencyCode.SPARK,
        rewardAmount: 850,
        bonusDna: 8,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { dailyCare: 3 },
        maxCompletionsPerUser: 1,
        currentCompletions: 89,
      },
      {
        id: 'mis_daily_expedition',
        code: 'daily_expedition_1',
        type: MissionType.DAILY,
        status: 'ACTIVE',
        titleKey: 'missions.daily_expedition.title',
        descriptionKey: 'missions.daily_expedition.desc',
        titleFallback: 'Little explorer',
        descriptionFallback: 'Bring a pet home from an expedition today.',
        rewardCurrency: CurrencyCode.SPARK,
        rewardAmount: 600,
        bonusDna: 6,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { dailyExpeditions: 1 },
        maxCompletionsPerUser: 1,
        currentCompletions: 0,
      },
      {
        id: 'mis_weekly_expeditions',
        code: 'weekly_expeditions_10',
        type: MissionType.WEEKLY,
        status: 'ACTIVE',
        titleKey: 'missions.weekly_expeditions.title',
        descriptionKey: 'missions.weekly_expeditions.desc',
        titleFallback: 'Seasoned traveller',
        descriptionFallback: 'Complete 10 expeditions this week.',
        rewardCurrency: CurrencyCode.GIFT_CREDITS,
        rewardAmount: 2,
        bonusDna: 25,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { weeklyExpeditions: 10 },
        maxCompletionsPerUser: 1,
        currentCompletions: 0,
      },
      {
        id: 'mis_weekly_battles',
        code: 'weekly_battles_2',
        type: MissionType.WEEKLY,
        status: 'ACTIVE',
        titleKey: 'missions.weekly_battles.title',
        descriptionKey: 'missions.weekly_battles.desc',
        titleFallback: 'Arena contender',
        descriptionFallback: 'Win 2 arena battles this week.',
        rewardCurrency: CurrencyCode.SPARK,
        rewardAmount: 3500,
        bonusDna: 30,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { weeklyWins: 2 },
        maxCompletionsPerUser: 1,
        currentCompletions: 42,
      },
      {
        id: 'mis_sponsor_channel',
        code: 'sponsor_tg_channel',
        type: MissionType.SPONSORED,
        status: 'ACTIVE',
        titleKey: 'missions.sponsor_channel.title',
        descriptionKey: 'missions.sponsor_channel.desc',
        titleFallback: 'Join Official Channel',
        descriptionFallback: 'Subscribe to our Telegram channel, then check.',
        rewardCurrency: CurrencyCode.SPARK,
        rewardAmount: 2200,
        bonusDna: 15,
        verificationMethod: MissionVerificationMethod.TELEGRAM_CHANNEL_MEMBER,
        verificationConfig: { chatId: '@GlitchPetOfficial', url: 'https://t.me/GlitchPetOfficial' },
        maxCompletionsPerUser: 1,
        globalMaxCompletions: 5000,
        currentCompletions: 318,
      },
      {
        id: 'mis_daily_hatch_egg',
        code: 'daily_hatch_egg',
        type: MissionType.DAILY,
        status: 'ACTIVE',
        titleKey: 'missions.hatch_egg.title',
        descriptionKey: 'missions.hatch_egg.desc',
        titleFallback: 'Open a capsule',
        descriptionFallback: 'Open any capsule today.',
        rewardCurrency: CurrencyCode.SPARK,
        rewardAmount: 1200,
        bonusDna: 12,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { dailyEggsHatched: 1 },
        maxCompletionsPerUser: 1,
        currentCompletions: 71,
      },
      {
        id: 'mis_weekly_invite_3',
        code: 'event_invite_3',
        type: MissionType.SPECIAL_EVENT,
        status: 'ACTIVE',
        titleKey: 'missions.invite_3.title',
        descriptionKey: 'missions.invite_3.desc',
        titleFallback: 'Invite 3 Active Friends',
        descriptionFallback: 'Invite 3 friends who finish their first expedition.',
        rewardCurrency: CurrencyCode.GIFT_CREDITS,
        rewardAmount: 5,
        bonusDna: 20,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { minReferrals: 3 },
        maxCompletionsPerUser: 1,
        currentCompletions: 28,
      },
      {
        id: 'mis_event_invite_5',
        code: 'event_invite_5',
        type: MissionType.SPECIAL_EVENT,
        status: 'ACTIVE',
        titleKey: 'missions.invite_5.title',
        descriptionKey: 'missions.invite_5.desc',
        titleFallback: 'Viral Squad (5 Friends)',
        descriptionFallback: 'Invite 5 friends who finish their first expedition.',
        rewardCurrency: CurrencyCode.GIFT_CREDITS,
        rewardAmount: 10,
        bonusDna: 40,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { minReferrals: 5 },
        maxCompletionsPerUser: 1,
        currentCompletions: 15,
      },
      {
        id: 'mis_event_invite_10',
        code: 'event_invite_10',
        type: MissionType.SPECIAL_EVENT,
        status: 'ACTIVE',
        titleKey: 'missions.invite_10.title',
        descriptionKey: 'missions.invite_10.desc',
        titleFallback: 'Community Leader (10 Friends)',
        descriptionFallback: 'Invite 10 friends who finish their first expedition.',
        rewardCurrency: CurrencyCode.GIFT_CREDITS,
        rewardAmount: 25,
        bonusDna: 80,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { minReferrals: 10 },
        maxCompletionsPerUser: 1,
        currentCompletions: 7,
      },
      {
        id: 'mis_event_invite_20',
        code: 'event_invite_20',
        type: MissionType.SPECIAL_EVENT,
        status: 'ACTIVE',
        titleKey: 'missions.invite_20.title',
        descriptionKey: 'missions.invite_20.desc',
        titleFallback: 'Glitch Ambassador (20 Friends)',
        descriptionFallback: 'Invite 20 friends who finish their first expedition.',
        rewardCurrency: CurrencyCode.GIFT_CREDITS,
        rewardAmount: 55,
        bonusDna: 150,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { minReferrals: 20 },
        maxCompletionsPerUser: 1,
        currentCompletions: 3,
      },
      {
        id: 'mis_event_invite_35',
        code: 'event_invite_35',
        type: MissionType.SPECIAL_EVENT,
        status: 'ACTIVE',
        titleKey: 'missions.invite_35.title',
        descriptionKey: 'missions.invite_35.desc',
        titleFallback: 'Network Architect (35 Friends)',
        descriptionFallback: 'Invite 35 friends who finish their first expedition.',
        rewardCurrency: CurrencyCode.GIFT_CREDITS,
        rewardAmount: 100,
        bonusDna: 250,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { minReferrals: 35 },
        maxCompletionsPerUser: 1,
        currentCompletions: 1,
      },
      {
        id: 'mis_event_invite_50',
        code: 'event_invite_50',
        type: MissionType.SPECIAL_EVENT,
        status: 'ACTIVE',
        titleKey: 'missions.invite_50.title',
        descriptionKey: 'missions.invite_50.desc',
        titleFallback: 'Genesis Legend (50 Friends)',
        descriptionFallback: 'Invite 50 friends who finish their first expedition.',
        rewardCurrency: CurrencyCode.GIFT_CREDITS,
        rewardAmount: 160,
        bonusDna: 400,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { minReferrals: 50 },
        maxCompletionsPerUser: 1,
        currentCompletions: 0,
      },
      {
        id: 'mis_event_genesis',
        code: 'event_genesis_evolve',
        type: MissionType.SPECIAL_EVENT,
        status: 'ACTIVE',
        titleKey: 'missions.event_genesis.title',
        descriptionKey: 'missions.event_genesis.desc',
        titleFallback: 'First evolution',
        descriptionFallback: 'Evolve any pet to stage 2.',
        rewardCurrency: CurrencyCode.SPARK,
        rewardAmount: 5000,
        bonusDna: 50,
        verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
        verificationConfig: { minEvolutionStage: 2 },
        maxCompletionsPerUser: 1,
        currentCompletions: 19,
      },
    ];
    for (const m of missions) this.missions.set(m.id, m);

    // Seed Achievements
    const achievements: AchievementRecord[] = [
      { id: 'ach_taps_500', code: 'taps_500', title: 'Tap Master', description: 'Tap the coin 500 times.', rewardSpark: 1500, rewardDna: 15, targetValue: 500, metric: 'taps' },
      { id: 'ach_boosts_5', code: 'boosts_5', title: 'Overclock Pro', description: 'Upgrade boosts 5 times.', rewardSpark: 2500, rewardDna: 20, targetValue: 5, metric: 'boosts' },
      { id: 'ach_exp_10', code: 'expeditions_10', title: 'Explorer', description: 'Complete 10 expeditions.', rewardSpark: 1500, rewardDna: 15, targetValue: 10, metric: 'expeditions' },
      { id: 'ach_care_50', code: 'care_50', title: 'Best friend', description: 'Care for your pets 50 times.', rewardSpark: 1200, rewardDna: 10, targetValue: 50, metric: 'care' },
      { id: 'ach_win_3', code: 'win_3', title: 'Glitch Gladiator', description: 'Win 3 PvP arena battles.', rewardSpark: 2500, rewardDna: 20, targetValue: 3, metric: 'battles_won' },
      { id: 'ach_lvl_5', code: 'lvl_5', title: 'Overclocker', description: 'Upgrade a creature to Level 5.', rewardSpark: 3000, rewardDna: 25, targetValue: 5, metric: 'pet_level' },
      { id: 'ach_evo_2', code: 'evo_2', title: 'DNA Mutation', description: 'Evolve a creature to Stage 2.', rewardSpark: 4500, rewardDna: 40, targetValue: 2, metric: 'evolution' },
      { id: 'ach_ref_3', code: 'ref_3', title: 'Network Node', description: 'Invite 3 qualified friends.', rewardSpark: 6000, rewardDna: 60, targetValue: 3, metric: 'referrals' },
    ];
    for (const a of achievements) this.achievements.set(a.id, a);

    // Seed Admin Users (Argon2id hashed — cached per process for fast cold-start & tests)
    const adminPassword = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMe!GlitchPet2026';
    const hashCached = (key: string, plain: string) => {
      let cached = StoreService.seedHashCache.get(key);
      if (!cached) {
        cached = hashPasswordArgon2id(plain);
        StoreService.seedHashCache.set(key, cached);
      }
      return cached;
    };
    const seededAdmins: AdminUserRecord[] = [
      {
        id: 'adm_super',
        email: process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@glitchpet.game',
        name: 'Principal Architect',
        passwordHash: hashCached(`super:${adminPassword}`, adminPassword),
        role: AdminRoleCode.SUPER_ADMIN,
        mfaEnabled: false,
        isActive: true,
        failedLoginCount: 0,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'adm_finance',
        email: 'finance@glitchpet.game',
        name: 'Treasury Lead',
        passwordHash: hashCached('finance', 'Finance!GlitchPet2026'),
        role: AdminRoleCode.FINANCE_MANAGER,
        mfaEnabled: false,
        isActive: true,
        failedLoginCount: 0,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'adm_mod',
        email: 'mod@glitchpet.game',
        name: 'Trust & Safety Mod',
        passwordHash: hashCached('mod', 'Mod!GlitchPet2026'),
        role: AdminRoleCode.MODERATOR,
        mfaEnabled: false,
        isActive: true,
        failedLoginCount: 0,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'adm_support',
        email: 'support@glitchpet.game',
        name: 'Player Support Agent',
        passwordHash: hashCached('support', 'Support!GlitchPet2026'),
        role: AdminRoleCode.SUPPORT_AGENT,
        mfaEnabled: false,
        isActive: true,
        failedLoginCount: 0,
        createdAt: new Date().toISOString(),
      },
    ];
    // The finance/mod/support demo accounts have passwords written in this file:
    // they exist only outside production. In production only the super admin is seeded
    // (password from SEED_SUPER_ADMIN_PASSWORD).
    const isProduction = process.env.NODE_ENV === 'production' && process.env.SANDBOX_MODE !== 'true';
    for (const adm of seededAdmins) {
      if (isProduction && adm.id !== 'adm_super') continue;
      this.adminUsers.set(adm.id, adm);
    }

    // Seed Leaderboard Rival Players so PvP & Leaderboards are live immediately
    const rivals = [
      { id: 'usr_rival_1', tg: '9001001', username: 'kairo_volt', name: 'Kairo', spark: 48200, dna: 185, lvl: 8, evo: 2, wins: 14, sp: 'sp_hex_drake' },
      { id: 'usr_rival_2', tg: '9001002', username: 'nyx_cipher', name: 'Nyx', spark: 36500, dna: 140, lvl: 6, evo: 2, wins: 11, sp: 'sp_null_lynx' },
      { id: 'usr_rival_3', tg: '9001003', username: 'azamat_dev', name: 'Azamat', spark: 29400, dna: 95, lvl: 5, evo: 1, wins: 8, sp: 'sp_volt_kit' },
      { id: 'usr_rival_4', tg: '9001004', username: 'sasha_glitch', name: 'Sasha', spark: 19800, dna: 60, lvl: 4, evo: 1, wins: 5, sp: 'sp_volt_kit' },
    ];
    for (const r of rivals) {
      const sp = this.species.get(r.sp)!;
      const u: UserRecord = {
        id: r.id,
        telegramId: r.tg,
        username: r.username,
        displayName: r.name,
        locale: LocaleCode.EN,
        status: UserStatus.ACTIVE,
        referralCode: `GP-${r.username.slice(0, 6).toUpperCase()}`,
        onboardingCompleted: true,
        loginStreak: 5,
        lastLoginAt: new Date().toISOString(),
        battlesWon: r.wins,
        battlesLost: 3,
        riskScore: 0,
        dailyCheckInDay: 2,
        totalExpeditions: r.lvl * 4,
        totalCareActions: r.lvl * 12,
        daily: { period: utcDayKey(), ...emptyCounters() },
        weekly: { period: isoWeekKey(), ...emptyCounters() },
        botNotifications: false,
        lastHungerReminderMs: 0,
        createdAt: new Date(Date.now() - 86400_000 * 10).toISOString(),
      };
      this.users.set(u.id, u);
      this.usersByTelegramId.set(u.telegramId, u.id);
      this.usersByReferralCode.set(u.referralCode, u.id);

      const sparkWal = this.getWallet(u.id, CurrencyCode.SPARK);
      sparkWal.available = r.spark;
      sparkWal.lifetimeEarned = r.spark;
      const dnaWal = this.getWallet(u.id, CurrencyCode.DNA);
      dnaWal.available = r.dna;
      dnaWal.lifetimeEarned = r.dna;
      this.getWallet(u.id, CurrencyCode.GIFT_CREDITS);

      const pet = this.createPet(u.id, sp, { level: r.lvl, evolutionStage: r.evo, isActive: true });
      pet.id = `pet_${r.id}`;
      pet.xp = r.lvl * 40;
      pet.attack += r.lvl * 4;
      pet.defense += r.lvl * 3;
      pet.speed += r.lvl * 3;
      pet.glitchAffinity += r.lvl * 4;
      pet.power = calculatePetPower(pet);
      pet.createdAt = u.createdAt;
      this.pets.set(pet.id, pet);
    }

    this.logger.log('GLITCH PET authoritative store initialized.');
  }
}
