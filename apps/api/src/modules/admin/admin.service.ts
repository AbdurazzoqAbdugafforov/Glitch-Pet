import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AdminBalanceAdjustSchema,
  AdminGiftSchema,
  AdminMissionSchema,
  AdminRoleCode,
  AdminSponsorSchema,
  CurrencyCode,
  EconomyConfig,
  LocaleCode,
  MissionVerificationMethod,
  ROLE_PERMISSIONS,
  RedemptionStatus,
  UserStatus,
} from '@glitch-pet/shared';
import crypto from 'node:crypto';
import { z } from 'zod';
import { LedgerService } from '../../common/ledger.service';
import { AdminUserRecord, GiftRecord, MissionRecord, SponsorRecord, StoreService, isDemoUser } from '../../common/store.service';
import { GiftsService } from '../gifts/gifts.service';
import { TelegramGiftAdapter } from '../gifts/telegram-gift.adapter';

/** Orders whose Stars or coins are still in motion: the player and the gift must stay until they close. */
const OPEN_PAID_STATUSES = [
  RedemptionStatus.PAYMENT_CONFIRMED,
  RedemptionStatus.COINS_RESERVED,
  RedemptionStatus.PROCESSING,
  RedemptionStatus.FAILED,
  RedemptionStatus.REFUND_PENDING,
];

/** First problem as `field:message`, short enough to show in the console. */
function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.output<T> {
  const res = schema.safeParse(body);
  if (res.success) return res.data;
  const issue = res.error.issues[0];
  throw new BadRequestException(`INVALID_FIELD:${issue.path.join('.') || 'body'}:${issue.message}`);
}

function requireReason(reason: unknown): string {
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (text.length < 4) throw new BadRequestException('REASON_REQUIRED');
  return text.slice(0, 500);
}

@Injectable()
export class AdminService {
  constructor(
    private readonly store: StoreService,
    private readonly ledger: LedgerService,
    private readonly gifts: GiftsService,
    private readonly telegramAdapter: TelegramGiftAdapter,
  ) {}

  private audit(
    admin: AdminUserRecord,
    action: string,
    targetType: string,
    targetId: string,
    ip?: string,
    extra: { reason?: string; before?: unknown; after?: unknown } = {},
  ) {
    this.store.createAuditLog({
      adminUserId: admin.id,
      adminEmail: admin.email,
      actorType: 'admin',
      action,
      targetType,
      targetId,
      ipAddress: ip,
      ...(extra as any),
    });
  }

  public getOverview() {
    const users = Array.from(this.store.users.values()).filter((u) => !isDemoUser(u.id));
    const now = Date.now();
    const dau = users.filter((u) => now - new Date(u.lastLoginAt).getTime() <= 86400_000).length;
    const wau = users.filter((u) => now - new Date(u.lastLoginAt).getTime() <= 7 * 86400_000).length;
    const mau = users.filter((u) => now - new Date(u.lastLoginAt).getTime() <= 30 * 86400_000).length;

    let totalSparkIssued = 0;
    let totalSparkSpent = 0;
    for (const w of this.store.wallets.values()) {
      if (w.currency === CurrencyCode.SPARK && !isDemoUser(w.userId)) {
        totalSparkIssued += w.lifetimeEarned;
        totalSparkSpent += w.lifetimeSpent;
      }
    }

    const orders = Array.from(this.store.redemptions.values());
    const deliveredOrders = orders.filter((o) => o.status === RedemptionStatus.DELIVERED);
    const paidStars = Array.from(this.store.starPayments.values())
      .filter((p) => p.status === 'PAID')
      .reduce((s, p) => s + p.starsAmount, 0);
    const refundedStars = Array.from(this.store.starPayments.values())
      .filter((p) => p.status === 'REFUNDED')
      .reduce((s, p) => s + p.starsAmount, 0);

    // Revenue accounting: never confuse estimated vs confirmed!
    const adEvents = Array.from(this.store.adEvents.values());
    const estimatedAdRevenueUsd = Number(
      adEvents.reduce((s, e) => s + e.estimatedRevenueUsd, 0).toFixed(4),
    );
    const confirmedAdRevenueUsd = Number(
      adEvents.reduce((s, e) => s + e.confirmedRevenueUsd, 0).toFixed(4),
    );
    const sponsorRevenueUsd = Number(
      Array.from(this.store.sponsors.values())
        .reduce((s, sp) => s + sp.spentUsd, 0)
        .toFixed(2),
    );
    const starsRevenueUsd = Number(((paidStars - refundedStars) * 0.013).toFixed(2));
    const giftProcurementCostUsd = Number(
      deliveredOrders
        .reduce((s, o) => {
          const g = this.store.gifts.get(o.giftId);
          return s + (g?.procurementCostStars ?? 15) * 0.013;
        }, 0)
        .toFixed(2),
    );
    const netConfirmedRevenueUsd = Number(
      (confirmedAdRevenueUsd + sponsorRevenueUsd + starsRevenueUsd - giftProcurementCostUsd).toFixed(4),
    );

    const openFraudAlerts = Array.from(this.store.fraudEvents.values()).filter(
      (f) => f.status === 'OPEN',
    ).length;

    return {
      sources: this.store.sourceStats(),
      botUsername: (process.env.TELEGRAM_BOT_USERNAME || '').replace(/^@/, ''),
      users: {
        total: users.length,
        dau,
        wau,
        mau,
        blocked: users.filter((u) => u.status === UserStatus.SUSPENDED).length,
      },
      economy: {
        totalSparkIssued,
        totalSparkRedeemed: deliveredOrders.reduce((s, o) => s + o.sparkAmount, 0),
        totalSparkSpent,
        configVersion: this.store.economy.version,
      },
      gifts: {
        totalOrders: orders.length,
        deliveredOrders: deliveredOrders.length,
        pendingManualOrders: orders.filter((o) => o.status === RedemptionStatus.PROCESSING).length,
        starsCollected: paidStars,
        starsRefunded: refundedStars,
      },
      finance: {
        estimatedAdRevenueUsd,
        confirmedAdRevenueUsd,
        sponsorRevenueUsd,
        starsRevenueUsd,
        giftProcurementCostUsd,
        netConfirmedRevenueUsd,
      },
      fraud: { openAlerts: openFraudAlerts },
      providerMode: this.telegramAdapter.mode,
    };
  }

  public listUsers(search?: string) {
    const q = (search || '').trim().toLowerCase();
    return Array.from(this.store.users.values())
      .filter(
        (u) =>
          !q ||
          u.username.toLowerCase().includes(q) ||
          u.displayName.toLowerCase().includes(q) ||
          u.telegramId.includes(q) ||
          u.id.toLowerCase().includes(q),
      )
      .sort((a, b) => b.lastLoginAt.localeCompare(a.lastLoginAt))
      .map((u) => ({
        ...u,
        isDemo: isDemoUser(u.id),
        spark: this.store.getWallet(u.id, CurrencyCode.SPARK).available,
        dna: this.store.getWallet(u.id, CurrencyCode.DNA).available,
        giftCredits: this.store.getWallet(u.id, CurrencyCode.GIFT_CREDITS).available,
      }));
  }

  public getUserDetails(userId: string) {
    const user = this.store.users.get(userId);
    if (!user) throw new NotFoundException('USER_NOT_FOUND');
    return {
      user,
      wallets: this.ledger.getUserWallets(userId),
      pets: Array.from(this.store.pets.values()).filter((p) => p.userId === userId),
      transactions: this.ledger.getUserHistory(userId, 100),
      orders: this.gifts.getUserOrders(userId),
      referrals: Array.from(this.store.referrals.values()).filter(
        (r) => r.referrerId === userId,
      ),
      fraudEvents: Array.from(this.store.fraudEvents.values()).filter(
        (f) => f.userId === userId,
      ),
    };
  }

  public updateUserStatus(
    admin: AdminUserRecord,
    userId: string,
    status: UserStatus,
    reason: string,
    ip?: string,
  ) {
    const user = this.store.users.get(userId);
    if (!user) throw new NotFoundException('USER_NOT_FOUND');
    if (!Object.values(UserStatus).includes(status)) throw new BadRequestException('INVALID_USER_STATUS');
    reason = requireReason(reason);
    const before = user.status;
    user.status = status;
    this.store.createAuditLog({
      adminUserId: admin.id,
      adminEmail: admin.email,
      actorType: 'admin',
      action: 'USER_STATUS_CHANGED',
      targetType: 'user',
      targetId: userId,
      reason,
      before: { status: before },
      after: { status },
      ipAddress: ip,
    });
    return user;
  }

  /**
   * Deletes a player for good. Someone who opens the bot again starts as a brand-new player,
   * so keeping a person out is what blocking is for.
   */
  public async deleteUser(admin: AdminUserRecord, userId: string, reason: string, ip?: string) {
    reason = requireReason(reason);
    const found = this.store.users.get(userId);
    if (!found) throw new NotFoundException('USER_NOT_FOUND');
    return this.store.withLock(`auth:tg:${found.telegramId}`, () =>
      this.store.withLock(`redeem:user:${userId}`, async () => {
        const user = this.store.users.get(userId);
        if (!user) throw new NotFoundException('USER_NOT_FOUND');
        const orders = this.gifts.getUserOrders(userId);
        for (const o of orders) {
          if (o.status === RedemptionStatus.WAITING_FOR_STARS) await this.gifts.cancelWaitingRedemption(userId, o.id);
        }
        if (orders.some((o) => OPEN_PAID_STATUSES.includes(o.status))) {
          throw new ConflictException('USER_HAS_OPEN_ORDERS');
        }
        const before = {
          username: user.username,
          telegramId: user.telegramId,
          spark: this.store.getWallet(userId, CurrencyCode.SPARK).available,
          giftCredits: this.store.getWallet(userId, CurrencyCode.GIFT_CREDITS).available,
        };
        this.store.purgeUser(userId);
        this.audit(admin, 'USER_DELETED', 'user', userId, ip, { reason, before });
        return { deleted: true, userId };
      }),
    );
  }

  public updateEconomyConfig(
    admin: AdminUserRecord,
    patch: Partial<EconomyConfig>,
    reason: string,
    ip?: string,
  ) {
    const current = this.store.economy;
    // Only accept known numeric tuning keys with sane values.
    const safePatch: Partial<EconomyConfig> = {};
    for (const [key, value] of Object.entries(patch ?? {})) {
      if (key === 'version' || key === 'updatedAt' || key === 'updatedBy') continue;
      if (!(key in current) || typeof (current as any)[key] !== 'number') continue;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw new BadRequestException(`INVALID_ECONOMY_VALUE:${key}`);
      }
      (safePatch as any)[key] = value;
    }
    patch = safePatch;
    const next: EconomyConfig = {
      ...current,
      ...patch,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
      updatedBy: admin.email,
    };
    this.store.economyVersions.push(next);

    // Sync default stars commission to gifts if updated
    if (
      typeof patch.defaultStarsCommission === 'number' &&
      patch.defaultStarsCommission !== current.defaultStarsCommission
    ) {
      for (const g of this.store.gifts.values()) {
        g.starsCommission = patch.defaultStarsCommission;
      }
    }

    this.store.createAuditLog({
      adminUserId: admin.id,
      adminEmail: admin.email,
      actorType: 'admin',
      action: 'ECONOMY_CONFIG_UPDATED',
      targetType: 'economy_config',
      targetId: `v${next.version}`,
      reason: reason || 'Economy tuning',
      before: current,
      after: next,
      ipAddress: ip,
    });
    return next;
  }

  public async adjustUserBalance(admin: AdminUserRecord, body: unknown, ip?: string) {
    const parsed = AdminBalanceAdjustSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    const { userId, currency, amount, reason, idempotencyKey } = parsed.data;
    if (!this.store.users.has(userId)) {
      throw new NotFoundException('USER_NOT_FOUND');
    }

    const res =
      amount > 0
        ? await this.ledger.credit({
            idempotencyKey,
            userId,
            currency,
            type: 'ADMIN_ADJUSTMENT',
            amount,
            source: `admin:${admin.email}`,
            destination: `wallet:${userId}:${currency}`,
            metadata: { reason },
          })
        : await this.ledger.debit({
            idempotencyKey,
            userId,
            currency,
            type: 'ADMIN_ADJUSTMENT',
            amount: Math.abs(amount),
            source: `wallet:${userId}:${currency}`,
            destination: `admin:${admin.email}`,
            metadata: { reason },
          });

    this.store.createAuditLog({
      adminUserId: admin.id,
      adminEmail: admin.email,
      actorType: 'admin',
      action: 'ADMIN_BALANCE_ADJUSTED',
      targetType: 'wallet',
      targetId: `${userId}:${currency}`,
      reason,
      after: { amount, balanceAfter: res.wallet.available, txId: res.transaction.id },
      ipAddress: ip,
    });
    return res;
  }

  // ==========================================================================
  // GIFTS & ORDERS
  // ==========================================================================

  public createGift(admin: AdminUserRecord, body: unknown, ip?: string) {
    const data = parse(AdminGiftSchema, body);
    const id = this.store.newId('gift');
    const gift: GiftRecord = {
      ...data,
      id,
      slug: `${data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${id.slice(-4)}`,
      telegramGiftId: data.telegramGiftId || null,
      sparkPrice: 0, // gifts are bought with Gift Coins only
      totalStock: data.remainingStock,
      reservedStock: 0,
    };
    this.store.gifts.set(gift.id, gift);
    this.audit(admin, 'GIFT_CREATED', 'gift', gift.id, ip, { after: gift });
    return gift;
  }

  public updateGift(admin: AdminUserRecord, giftId: string, body: unknown, ip?: string) {
    const gift = this.store.gifts.get(giftId);
    if (!gift) throw new NotFoundException('GIFT_NOT_FOUND');
    const patch = parse(AdminGiftSchema.partial(), body);
    const before = { ...gift };
    Object.assign(gift, patch);
    if (patch.telegramGiftId !== undefined) gift.telegramGiftId = patch.telegramGiftId || null;
    if (patch.remainingStock !== undefined) {
      gift.totalStock =
        patch.remainingStock === null ? null : Math.max(gift.totalStock ?? 0, patch.remainingStock);
    }
    this.audit(admin, 'GIFT_UPDATED', 'gift', giftId, ip, { before, after: { ...gift } });
    return gift;
  }

  public deleteGift(admin: AdminUserRecord, giftId: string, ip?: string) {
    const gift = this.store.gifts.get(giftId);
    if (!gift) throw new NotFoundException('GIFT_NOT_FOUND');
    const open = [RedemptionStatus.CREATED, RedemptionStatus.WAITING_FOR_STARS, ...OPEN_PAID_STATUSES];
    if (Array.from(this.store.redemptions.values()).some((o) => o.giftId === giftId && open.includes(o.status))) {
      throw new ConflictException('GIFT_HAS_OPEN_ORDERS');
    }
    this.store.deleteFromCatalog('gifts', giftId);
    this.audit(admin, 'GIFT_DELETED', 'gift', giftId, ip, { before: gift });
    return { deleted: true, id: giftId };
  }

  public async fulfillManualOrder(admin: AdminUserRecord, orderId: string, deliveryRef: string, ip?: string) {
    const order = await this.gifts.completeManualOrder(orderId, String(deliveryRef ?? '').slice(0, 200));
    this.audit(admin, 'GIFT_ORDER_MANUAL_FULFILLED', 'gift_redemption', orderId, ip, {
      after: { status: order.status, deliveryRef: order.telegramDeliveryRef },
    });
    return order;
  }

  public async rejectOrder(admin: AdminUserRecord, orderId: string, reason: string, ip?: string) {
    reason = requireReason(reason);
    const order = await this.gifts.rejectOrder(orderId, reason);
    this.audit(admin, 'GIFT_ORDER_REJECTED', 'gift_redemption', orderId, ip, {
      reason,
      after: { status: order.status },
    });
    return order;
  }

  // ==========================================================================
  // MISSIONS
  // ==========================================================================

  /** `currentCompletions` on the seeded missions started from invented numbers, so count the real ones. */
  public listMissions() {
    const done = new Map<string, number>();
    for (const c of this.store.missionCompletions) done.set(c.missionId, (done.get(c.missionId) ?? 0) + 1);
    return Array.from(this.store.missions.values()).map((m) => ({ ...m, realCompletions: done.get(m.id) ?? 0 }));
  }

  /** Mission fields that come straight from the admin form. */
  private missionFields(body: unknown) {
    const f = parse(AdminMissionSchema, body);
    if (f.verificationMethod === MissionVerificationMethod.SIGNED_WEBHOOK_CONVERSION && !this.store.sponsors.has(f.sponsorId!)) {
      throw new BadRequestException('SPONSOR_NOT_FOUND');
    }
    const verificationConfig: Record<string, unknown> = {};
    if (f.url) verificationConfig.url = f.url;
    if (f.verificationMethod === MissionVerificationMethod.AUTOMATIC_GAME_STATE) {
      delete verificationConfig.url;
      verificationConfig[f.metric!] = f.target;
    } else if (f.verificationMethod === MissionVerificationMethod.TELEGRAM_CHANNEL_MEMBER) {
      verificationConfig.chatId = f.chatId;
      // A public channel's link always follows its name, so players join the channel the bot checks.
      if (f.chatId!.startsWith('@')) verificationConfig.url = `https://t.me/${f.chatId!.slice(1)}`;
    } else if (f.verificationMethod === MissionVerificationMethod.SIGNED_WEBHOOK_CONVERSION) {
      verificationConfig.sponsorId = f.sponsorId;
    }
    const filled = (t: Partial<Record<LocaleCode, string>>) =>
      Object.fromEntries(Object.entries(t).filter(([, v]) => v)) as Partial<Record<LocaleCode, string>>;
    const sponsor =
      f.verificationMethod === MissionVerificationMethod.SIGNED_WEBHOOK_CONVERSION
        ? this.store.sponsors.get(f.sponsorId!)
        : undefined;
    return {
      type: f.type,
      titleI18n: filled(f.title),
      descriptionI18n: filled(f.description),
      rewardCurrency: f.rewardCurrency,
      rewardAmount: f.rewardAmount,
      bonusDna: f.bonusDna,
      verificationMethod: f.verificationMethod,
      verificationConfig,
      globalMaxCompletions: f.globalMaxCompletions ?? undefined,
      sponsorName: sponsor?.name,
      sponsorCampaignId: sponsor?.id,
    };
  }

  /** Refuses a channel mission that nobody could complete. A Telegram outage doesn't block saving. */
  public async requireWorkingChannel(body: unknown) {
    const f = parse(AdminMissionSchema, body);
    if (f.verificationMethod !== MissionVerificationMethod.TELEGRAM_CHANNEL_MEMBER) return;
    const problem = await this.telegramAdapter.checkChannelAccess(f.chatId!);
    if (problem && problem !== 'CHANNEL_CHECK_FAILED') throw new ConflictException(problem);
  }

  /** Whether players can really complete this channel mission right now. */
  public async missionChannelStatus(id: string) {
    const cfg = (this.store.missions.get(id)?.verificationConfig ?? {}) as Record<string, any>;
    if (!cfg.chatId) throw new NotFoundException('MISSION_NOT_FOUND');
    const chatId = String(cfg.chatId);
    const linked = String(cfg.url ?? '').match(/^https:\/\/t\.me\/(\w+)\/?$/)?.[1];
    if (chatId.startsWith('@') && linked && linked.toLowerCase() !== chatId.slice(1).toLowerCase()) {
      return { problem: 'CHANNEL_LINK_MISMATCH' };
    }
    return { problem: await this.telegramAdapter.checkChannelAccess(chatId) };
  }

  private static anyText(t: Partial<Record<LocaleCode, string>>): string {
    return t.en || t.ru || t.uz || '';
  }

  public createMission(admin: AdminUserRecord, body: unknown, ip?: string) {
    const fields = this.missionFields(body);
    const titleFallback = AdminService.anyText(fields.titleI18n);
    if (!titleFallback) throw new BadRequestException('INVALID_FIELD:title:TITLE_REQUIRED');
    const id = this.store.newId('mis');
    const mission: MissionRecord = {
      ...fields,
      id,
      code: `custom_${id.slice(-8)}`,
      status: 'ACTIVE',
      titleKey: `missions.${id}.title`,
      descriptionKey: `missions.${id}.desc`,
      titleFallback,
      descriptionFallback: AdminService.anyText(fields.descriptionI18n),
      maxCompletionsPerUser: 1,
      currentCompletions: 0,
    };
    this.store.missions.set(mission.id, mission);
    this.audit(admin, 'MISSION_CREATED', 'mission', mission.id, ip, { after: { ...mission } });
    return mission;
  }

  public updateMission(admin: AdminUserRecord, id: string, body: unknown, ip?: string) {
    const mission = this.store.missions.get(id);
    if (!mission) throw new NotFoundException('MISSION_NOT_FOUND');
    const fields = this.missionFields(body);
    const before = { ...mission };
    Object.assign(mission, fields);
    // Built-in missions keep their translated text for the languages left empty.
    if (mission.code.startsWith('custom_')) {
      const title = AdminService.anyText(fields.titleI18n);
      if (!title) {
        Object.assign(mission, before);
        throw new BadRequestException('INVALID_FIELD:title:TITLE_REQUIRED');
      }
      mission.titleFallback = title;
      mission.descriptionFallback = AdminService.anyText(fields.descriptionI18n);
    }
    this.audit(admin, 'MISSION_UPDATED', 'mission', id, ip, { before, after: { ...mission } });
    return mission;
  }

  public setMissionStatus(admin: AdminUserRecord, id: string, status: MissionRecord['status'], ip?: string) {
    if (!['ACTIVE', 'PAUSED', 'ENDED'].includes(status)) throw new BadRequestException('INVALID_MISSION_STATUS');
    const mission = this.store.missions.get(id);
    if (!mission) throw new NotFoundException('MISSION_NOT_FOUND');
    const before = mission.status;
    mission.status = status;
    this.audit(admin, 'MISSION_STATUS_CHANGED', 'mission', id, ip, { before: { status: before }, after: { status } });
    return mission;
  }

  public deleteMission(admin: AdminUserRecord, id: string, ip?: string) {
    const mission = this.store.missions.get(id);
    if (!mission) throw new NotFoundException('MISSION_NOT_FOUND');
    this.store.deleteFromCatalog('missions', id);
    this.audit(admin, 'MISSION_DELETED', 'mission', id, ip, { before: mission });
    return { deleted: true, id };
  }

  // ==========================================================================
  // SPONSORS
  // ==========================================================================

  /** The webhook secret is shown once, when the sponsor is created. */
  private sponsorView(s: SponsorRecord) {
    const { webhookSecret: _secret, spentUsd, ...rest } = s;
    const conversions = this.store.missionCompletions.filter((c) => c.verifiedBy === `sponsor:${s.id}`).length;
    return { ...rest, paidUsd: spentUsd, conversions };
  }

  public listSponsors() {
    return Array.from(this.store.sponsors.values()).map((s) => this.sponsorView(s));
  }

  public createSponsor(admin: AdminUserRecord, body: unknown, ip?: string) {
    const { paidUsd, ...data } = parse(AdminSponsorSchema, body);
    const sponsor: SponsorRecord = {
      ...data,
      id: this.store.newId('spon'),
      spentUsd: paidUsd,
      webhookSecret: crypto.randomBytes(32).toString('hex'),
      createdAt: new Date().toISOString(),
    };
    this.store.sponsors.set(sponsor.id, sponsor);
    this.audit(admin, 'SPONSOR_CREATED', 'sponsor', sponsor.id, ip, { after: this.sponsorView(sponsor) });
    return { sponsor: this.sponsorView(sponsor), webhookSecret: sponsor.webhookSecret };
  }

  public updateSponsor(admin: AdminUserRecord, id: string, body: unknown, ip?: string) {
    const sponsor = this.store.sponsors.get(id);
    if (!sponsor) throw new NotFoundException('SPONSOR_NOT_FOUND');
    const { paidUsd, ...data } = parse(AdminSponsorSchema, body);
    const before = this.sponsorView(sponsor);
    Object.assign(sponsor, data, { spentUsd: paidUsd });
    const after = this.sponsorView(sponsor);
    this.audit(admin, 'SPONSOR_UPDATED', 'sponsor', id, ip, { before, after });
    return { sponsor: after };
  }

  public deleteSponsor(admin: AdminUserRecord, id: string, ip?: string) {
    const sponsor = this.store.sponsors.get(id);
    if (!sponsor) throw new NotFoundException('SPONSOR_NOT_FOUND');
    if (Array.from(this.store.missions.values()).some((m) => m.sponsorCampaignId === id)) {
      throw new ConflictException('SPONSOR_HAS_MISSIONS');
    }
    this.store.deleteFromCatalog('sponsors', id);
    this.audit(admin, 'SPONSOR_DELETED', 'sponsor', id, ip, { before: this.sponsorView(sponsor) });
    return { deleted: true, id };
  }

  public resolveFraudEvent(
    admin: AdminUserRecord,
    fraudId: string,
    status: 'DISMISSED' | 'CONFIRMED',
    ip?: string,
  ) {
    const evt = this.store.fraudEvents.get(fraudId);
    if (!evt) throw new NotFoundException('FRAUD_EVENT_NOT_FOUND');
    evt.status = status;
    evt.reviewedBy = admin.email;
    evt.reviewedAt = new Date().toISOString();
    this.store.createAuditLog({
      adminUserId: admin.id,
      adminEmail: admin.email,
      actorType: 'admin',
      action: `FRAUD_EVENT_${status}`,
      targetType: 'fraud_event',
      targetId: fraudId,
      ipAddress: ip,
    });
    return evt;
  }

  public getRolesOverview() {
    return Object.values(AdminRoleCode).map((role) => ({
      role,
      permissions: ROLE_PERMISSIONS[role],
      admins: Array.from(this.store.adminUsers.values())
        .filter((a) => a.role === role)
        .map((a) => ({
          id: a.id,
          email: a.email,
          name: a.name,
          mfaEnabled: a.mfaEnabled,
          isActive: a.isActive,
          lastLoginAt: a.lastLoginAt,
        })),
    }));
  }
}
