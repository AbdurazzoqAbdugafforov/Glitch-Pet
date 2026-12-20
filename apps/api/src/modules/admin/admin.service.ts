import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AdminBalanceAdjustSchema,
  AdminRoleCode,
  CurrencyCode,
  EconomyConfig,
  GiftCategory,
  GiftFulfillmentMode,
  MissionType,
  MissionVerificationMethod,
  ROLE_PERMISSIONS,
  RedemptionStatus,
  UserStatus,
} from '@glitch-pet/shared';
import { LedgerService } from '../../common/ledger.service';
import { AdminUserRecord, StoreService } from '../../common/store.service';
import { GiftsService } from '../gifts/gifts.service';
import { TelegramGiftAdapter } from '../gifts/telegram-gift.adapter';

@Injectable()
export class AdminService {
  constructor(
    private readonly store: StoreService,
    private readonly ledger: LedgerService,
    private readonly gifts: GiftsService,
    private readonly telegramAdapter: TelegramGiftAdapter,
  ) {}

  public getOverview() {
    const users = Array.from(this.store.users.values());
    const now = Date.now();
    const dau = users.filter((u) => now - new Date(u.lastLoginAt).getTime() <= 86400_000).length;
    const wau = users.filter((u) => now - new Date(u.lastLoginAt).getTime() <= 7 * 86400_000).length;
    const mau = users.filter((u) => now - new Date(u.lastLoginAt).getTime() <= 30 * 86400_000).length;

    let totalSparkIssued = 0;
    let totalSparkSpent = 0;
    for (const w of this.store.wallets.values()) {
      if (w.currency === CurrencyCode.SPARK) {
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
      (confirmedAdRevenueUsd + sponsorRevenueUsd + starsRevenueUsd - giftProcurementCostUsd).toFixed(2),
    );

    const openFraudAlerts = Array.from(this.store.fraudEvents.values()).filter(
      (f) => f.status === 'OPEN',
    ).length;

    return {
      users: { total: users.length, dau, wau, mau },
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
      .map((u) => ({
        ...u,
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
    if (!reason || reason.trim().length < 4) {
      throw new BadRequestException('REASON_REQUIRED');
    }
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
    if (typeof patch.defaultStarsCommission === 'number') {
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

  public createGift(
    admin: AdminUserRecord,
    body: {
      name: string;
      description: string;
      category: GiftCategory;
      sparkPrice: number;
      starsCommission?: number;
      totalStock?: number | null;
      fulfillmentMode?: GiftFulfillmentMode;
      telegramGiftId?: string | null;
      imageKey?: string;
    },
    ip?: string,
  ) {
    const id = this.store.newId('gift');
    const gift = {
      id,
      slug: body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + id.slice(-4),
      telegramGiftId: body.telegramGiftId ?? null,
      name: body.name,
      description: body.description,
      category: body.category || GiftCategory.RARE,
      imageKey: body.imageKey || 'cyber-bear',
      sparkPrice: Math.max(100, Number(body.sparkPrice)),
      giftCoinPrice: Math.max(10, Number((body as any).giftCoinPrice ?? Math.ceil(Number(body.sparkPrice) / 500))),
      requirements: (body as any).requirements ?? {
        minQualifiedReferrals: 5,
        minPetLevel: 5,
        minEvolutionStage: 1,
        minBattlesWon: 3,
        minLoginStreak: 3,
      },
      starsCommission: body.starsCommission ?? this.store.economy.defaultStarsCommission,
      procurementCostStars: 25,
      fulfillmentMode: body.fulfillmentMode ?? GiftFulfillmentMode.MANUAL_FULFILLMENT,
      totalStock: body.totalStock ?? 100,
      remainingStock: body.totalStock ?? 100,
      reservedStock: 0,
      isEnabled: true,
    };
    this.store.gifts.set(gift.id, gift);
    this.store.createAuditLog({
      adminUserId: admin.id,
      adminEmail: admin.email,
      actorType: 'admin',
      action: 'GIFT_CREATED',
      targetType: 'gift',
      targetId: gift.id,
      after: gift,
      ipAddress: ip,
    });
    return gift;
  }

  public updateGift(admin: AdminUserRecord, giftId: string, patch: any, ip?: string) {
    const gift = this.store.gifts.get(giftId);
    if (!gift) throw new NotFoundException('GIFT_NOT_FOUND');
    const before = { ...gift };
    Object.assign(gift, {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.sparkPrice !== undefined ? { sparkPrice: Number(patch.sparkPrice) } : {}),
      ...(patch.starsCommission !== undefined ? { starsCommission: Number(patch.starsCommission) } : {}),
      ...(patch.remainingStock !== undefined ? { remainingStock: Number(patch.remainingStock) } : {}),
      ...(patch.isEnabled !== undefined ? { isEnabled: Boolean(patch.isEnabled) } : {}),
    });
    this.store.createAuditLog({
      adminUserId: admin.id,
      adminEmail: admin.email,
      actorType: 'admin',
      action: 'GIFT_UPDATED',
      targetType: 'gift',
      targetId: giftId,
      before,
      after: gift,
      ipAddress: ip,
    });
    return gift;
  }

  public async fulfillManualOrder(admin: AdminUserRecord, orderId: string, deliveryRef: string, ip?: string) {
    const order = this.store.redemptions.get(orderId);
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    if (order.status !== RedemptionStatus.PROCESSING) {
      throw new ConflictException('ORDER_NOT_IN_PROCESSING_STATE');
    }

    await this.ledger.captureReserved({
      idempotencyKey: `gift_manual_capture:${order.id}`,
      userId: order.userId,
      currency: CurrencyCode.SPARK,
      type: 'GIFT_CAPTURE',
      amount: order.sparkAmount,
      source: `escrow:gift:${order.id}`,
      destination: 'system:treasury:gifts',
      referenceId: order.id,
    });

    const gift = this.store.gifts.get(order.giftId);
    if (gift && gift.reservedStock > 0) gift.reservedStock -= 1;

    order.telegramDeliveryRef = deliveryRef || `MANUAL_${Date.now()}`;
    order.status = RedemptionStatus.DELIVERED;
    order.updatedAt = new Date().toISOString();

    this.store.pushNotification(
      order.userId,
      'GIFT_DELIVERED',
      `Gift Delivered: ${order.giftName}`,
      `Manually verified and dispatched (Ref: ${order.telegramDeliveryRef}).`,
    );

    this.store.createAuditLog({
      adminUserId: admin.id,
      adminEmail: admin.email,
      actorType: 'admin',
      action: 'GIFT_ORDER_MANUAL_FULFILLED',
      targetType: 'gift_redemption',
      targetId: orderId,
      after: { status: order.status, deliveryRef: order.telegramDeliveryRef },
      ipAddress: ip,
    });
    return order;
  }

  public createMission(
    admin: AdminUserRecord,
    body: {
      code: string;
      type: MissionType;
      titleFallback: string;
      descriptionFallback: string;
      rewardAmount: number;
      bonusDna?: number;
      verificationMethod?: MissionVerificationMethod;
      sponsorName?: string;
    },
    ip?: string,
  ) {
    const id = this.store.newId('mis');
    const mission = {
      id,
      code: body.code || `mission_${id.slice(-6)}`,
      type: body.type || MissionType.DAILY,
      status: 'ACTIVE' as const,
      titleKey: `missions.${body.code}.title`,
      descriptionKey: `missions.${body.code}.desc`,
      titleFallback: body.titleFallback,
      descriptionFallback: body.descriptionFallback,
      rewardCurrency: CurrencyCode.SPARK,
      rewardAmount: Number(body.rewardAmount),
      bonusDna: Number(body.bonusDna || 0),
      verificationMethod: body.verificationMethod || MissionVerificationMethod.AUTOMATIC_GAME_STATE,
      maxCompletionsPerUser: 1,
      currentCompletions: 0,
      sponsorName: body.sponsorName,
    };
    this.store.missions.set(mission.id, mission);
    this.store.createAuditLog({
      adminUserId: admin.id,
      adminEmail: admin.email,
      actorType: 'admin',
      action: 'MISSION_CREATED',
      targetType: 'mission',
      targetId: mission.id,
      after: mission,
      ipAddress: ip,
    });
    return mission;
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
