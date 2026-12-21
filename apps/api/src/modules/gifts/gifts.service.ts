import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CurrencyCode,
  GiftFulfillmentMode,
  RedeemGiftRequestSchema,
  RedemptionStatus,
  UserStatus,
  canTransitionRedemption,
} from '@glitch-pet/shared';
import { LedgerService } from '../../common/ledger.service';
import {
  GiftRedemptionRecord,
  StarPaymentRecord,
  StoreService,
} from '../../common/store.service';
import { TelegramGiftAdapter, TelegramGiftMeta } from './telegram-gift.adapter';

@Injectable()
export class GiftsService {
  constructor(
    private readonly store: StoreService,
    private readonly ledger: LedgerService,
    private readonly telegramAdapter: TelegramGiftAdapter,
  ) {}

  public evaluateGiftRequirements(userId: string, gift: { requirements?: any }) {
    const user = this.store.users.get(userId);
    const pets = Array.from(this.store.pets.values()).filter((p) => p.userId === userId);
    const maxPetLevel = Math.max(1, ...pets.map((p) => p.level));
    const maxEvolutionStage = Math.max(1, ...pets.map((p) => p.evolutionStage));

    const req = gift.requirements ?? {
      minQualifiedReferrals: 5,
      minReferralActiveDays: 7,
      minPetLevel: 5,
      minEvolutionStage: 1,
      minBattlesWon: 3,
      minLoginStreak: 3,
    };
    const minRefActiveDays = req.minReferralActiveDays ?? 7;

    const qualifiedReferrals = Array.from(this.store.referrals.values()).filter((r) => {
      if (r.referrerId !== userId || !r.isQualified) return false;
      const referee = this.store.users.get(r.refereeId);
      const activeDays = referee
        ? Math.max(referee.activeDays ?? 1, referee.loginStreak ?? 1)
        : (r.activeDays ?? minRefActiveDays);
      return activeDays >= minRefActiveDays;
    }).length;
    const battlesWon = user?.battlesWon ?? 0;
    const loginStreak = user?.loginStreak ?? 1;

    const checks = {
      qualifiedReferrals: {
        current: qualifiedReferrals,
        required: req.minQualifiedReferrals,
        met: qualifiedReferrals >= req.minQualifiedReferrals,
      },
      petLevel: {
        current: maxPetLevel,
        required: req.minPetLevel,
        met: maxPetLevel >= req.minPetLevel,
      },
      evolutionStage: {
        current: maxEvolutionStage,
        required: req.minEvolutionStage,
        met: maxEvolutionStage >= req.minEvolutionStage,
      },
      battlesWon: {
        current: battlesWon,
        required: req.minBattlesWon,
        met: battlesWon >= req.minBattlesWon,
      },
      loginStreak: {
        current: loginStreak,
        required: req.minLoginStreak,
        met: loginStreak >= req.minLoginStreak,
      },
    };

    const unmetReasons: string[] = [];
    if (!checks.qualifiedReferrals.met) {
      unmetReasons.push(`NEED_${req.minQualifiedReferrals}_FRIENDS`);
    }
    if (!checks.petLevel.met) {
      unmetReasons.push(`NEED_PET_LEVEL_${req.minPetLevel}`);
    }
    if (!checks.evolutionStage.met) {
      unmetReasons.push(`NEED_EVOLUTION_STAGE_${req.minEvolutionStage}`);
    }
    if (!checks.battlesWon.met) {
      unmetReasons.push(`NEED_${req.minBattlesWon}_BATTLE_WINS`);
    }
    if (!checks.loginStreak.met) {
      unmetReasons.push(`NEED_${req.minLoginStreak}_DAY_STREAK`);
    }

    return {
      checks,
      allRequirementsMet: unmetReasons.length === 0,
      unmetReasons,
    };
  }

  private stickerPayload(tgGift: TelegramGiftMeta) {
    const st = tgGift.sticker;
    const format: 'tgs' | 'webm' | 'webp' = st.is_animated
      ? 'tgs'
      : st.is_video
        ? 'webm'
        : 'webp';
    return {
      giftId: tgGift.id,
      fileId: st.file_id,
      format,
      url: `/v1/gifts/sticker/${encodeURIComponent(st.file_id)}`,
      thumbnailUrl: st.thumbnail?.file_id
        ? `/v1/gifts/sticker/${encodeURIComponent(st.thumbnail.file_id)}`
        : undefined,
      width: st.width || 512,
      height: st.height || 512,
      starCount: tgGift.star_count,
    };
  }

  public async listCatalog(userId: string) {
    const giftCoinBalance = this.store.getWallet(userId, CurrencyCode.GIFT_CREDITS).available;
    const defaultCommission = this.store.economy.defaultStarsCommission;

    // Fetch live Telegram Gift metadata (cached 10m on server); game prices/rarity/stock stay in game DB.
    const tgRes = await this.telegramAdapter.getAvailableGifts();
    const tgGifts = tgRes.ok ? tgRes.gifts : [];
    const tgById = new Map(tgGifts.map((t) => [t.id, t]));
    const usedTgIds = new Set<string>();

    const enabledGifts = Array.from(this.store.gifts.values()).filter((g) => g.isEnabled);
    // Reserve exact ID matches first so fallback matching never steals another gift's exact Telegram ID
    for (const g of enabledGifts) {
      if (g.telegramGiftId && tgById.has(g.telegramGiftId)) {
        usedTgIds.add(g.telegramGiftId);
      }
    }

    return enabledGifts.map((g) => {
      const starsCommission = g.starsCommission ?? defaultCommission;
      const inStock = g.remainingStock === null || g.remainingStock > 0;
      const available = inStock && g.fulfillmentMode !== GiftFulfillmentMode.UNAVAILABLE;
      const reqEval = this.evaluateGiftRequirements(userId, g);
      const hasEnoughGiftCoins = giftCoinBalance >= g.giftCoinPrice;
      const eligible = available && reqEval.allRequirementsMet && hasEnoughGiftCoins;

      let matchedTg: TelegramGiftMeta | undefined = g.telegramGiftId
        ? tgById.get(g.telegramGiftId)
        : undefined;
      if (!matchedTg && tgGifts.length > 0) {
        const candidates = tgGifts.filter((t) => !usedTgIds.has(t.id));
        const pool = candidates.length > 0 ? candidates : tgGifts;
        matchedTg = [...pool].sort(
          (a, b) =>
            Math.abs(a.star_count - g.procurementCostStars) -
            Math.abs(b.star_count - g.procurementCostStars),
        )[0];
        if (matchedTg) usedTgIds.add(matchedTg.id);
      }

      return {
        ...g,
        starsCommission,
        inStock,
        eligible,
        eligibleWithGiftCoins: hasEnoughGiftCoins,
        requirementChecks: reqEval.checks,
        allRequirementsMet: reqEval.allRequirementsMet,
        unmetReasons: reqEval.unmetReasons,
        missingGiftCoins: Math.max(0, g.giftCoinPrice - giftCoinBalance),
        providerMode: this.telegramAdapter.mode,
        telegramSticker: matchedTg ? this.stickerPayload(matchedTg) : null,
      };
    });
  }

  public getUserOrders(userId: string) {
    return Array.from(this.store.redemptions.values())
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public getOrderById(userId: string, redemptionId: string) {
    const order = this.store.redemptions.get(redemptionId);
    if (!order || order.userId !== userId) {
      throw new NotFoundException('REDEMPTION_NOT_FOUND');
    }
    return order;
  }

  private transition(order: GiftRedemptionRecord, next: RedemptionStatus) {
    if (!canTransitionRedemption(order.status, next)) {
      throw new ConflictException(
        `INVALID_REDEMPTION_TRANSITION:${order.status}->${next}`,
      );
    }
    order.status = next;
    order.updatedAt = new Date().toISOString();
  }

  /**
   * Step 1-6 of Gift Purchase Flow:
   * - Validates balance, availability, and explicit commission acceptance
   * - Atomically reserves SPARK + stock (prevents concurrent double-spend!)
   * - Creates official Telegram Stars (XTR) invoice link for the 25 Stars commission
   */
  public async initiateRedemption(userId: string, body: unknown) {
    const parsed = RedeemGiftRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    const { giftId, idempotencyKey } = parsed.data;
    const currencyCode = CurrencyCode.GIFT_CREDITS;

    if (this.store.users.get(userId)?.status === UserStatus.RESTRICTED) {
      throw new ForbiddenException('ACCOUNT_RESTRICTED');
    }

    // Idempotency check BEFORE acquiring locks
    const existingId = this.store.redemptionsByIdempotency.get(idempotencyKey);
    if (existingId) {
      const existing = this.store.redemptions.get(existingId)!;
      if (existing.userId !== userId) {
        throw new ForbiddenException('IDEMPOTENCY_KEY_OWNED_BY_OTHER_USER');
      }
      return { redemption: existing, idempotentReplay: true };
    }

    return this.store.withLock(`redeem:user:${userId}`, async () => {
      // Re-check idempotency inside lock
      const replayId = this.store.redemptionsByIdempotency.get(idempotencyKey);
      if (replayId) {
        return { redemption: this.store.redemptions.get(replayId)!, idempotentReplay: true };
      }

      const gift = this.store.gifts.get(giftId);
      if (!gift || !gift.isEnabled || gift.fulfillmentMode === GiftFulfillmentMode.UNAVAILABLE) {
        throw new NotFoundException('GIFT_UNAVAILABLE');
      }

      // Enforce Virus-style viral & progression unlock requirements on the server!
      const reqEval = this.evaluateGiftRequirements(userId, gift);
      if (!reqEval.allRequirementsMet) {
        throw new ConflictException(`GIFT_REQUIREMENTS_NOT_MET:${reqEval.unmetReasons.join(',')}`);
      }

      const starsCommission = gift.starsCommission ?? this.store.economy.defaultStarsCommission;

      // Reserve stock inside gift lock
      await this.store.withLock(`gift:stock:${giftId}`, async () => {
        if (gift.remainingStock !== null) {
          if (gift.remainingStock <= 0) {
            throw new ConflictException('GIFT_OUT_OF_STOCK');
          }
          gift.remainingStock -= 1;
          gift.reservedStock += 1;
        }
      });

      const redemptionId = this.store.newId('rdm');
      const invoicePayload = `gp_stars_${redemptionId}`;
      const now = new Date().toISOString();
      const paymentAmount = gift.giftCoinPrice;

      // Atomically reserve GIFT_CREDITS so two concurrent redemptions CANNOT double-spend!
      try {
        await this.ledger.reserve({
          idempotencyKey: `gift_reserve:${redemptionId}`,
          userId,
          currency: currencyCode,
          type: 'GIFT_RESERVE',
          amount: paymentAmount,
          source: `wallet:${userId}:${currencyCode}`,
          destination: `escrow:gift:${redemptionId}`,
          referenceId: redemptionId,
        });
      } catch (err) {
        // Roll back stock reservation if balance is insufficient
        await this.store.withLock(`gift:stock:${giftId}`, () => {
          if (gift.remainingStock !== null) {
            gift.remainingStock += 1;
            gift.reservedStock = Math.max(0, gift.reservedStock - 1);
          }
        });
        throw err;
      }

      let invoice: { invoiceUrl: string; isSandbox: boolean };
      try {
        invoice = await this.telegramAdapter.createStarsInvoiceLink({
          title: `GLITCH PET: ${gift.name}`,
          description: `Redeem ${gift.name} (${paymentAmount.toLocaleString()} Gift Coins reserved). Commission: ${starsCommission} Telegram Stars.`,
          payload: invoicePayload,
          starsAmount: starsCommission,
        });
      } catch (err) {
        // No order exists yet, so nothing else would ever release this reservation.
        await this.ledger.releaseReserved({
          idempotencyKey: `gift_invoice_fail_release:${redemptionId}`,
          userId,
          currency: currencyCode,
          type: 'GIFT_RELEASE',
          amount: paymentAmount,
          source: `escrow:gift:${redemptionId}`,
          destination: `wallet:${userId}:${currencyCode}`,
          referenceId: redemptionId,
        });
        await this.store.withLock(`gift:stock:${giftId}`, () => {
          if (gift.remainingStock !== null) {
            gift.remainingStock += 1;
            gift.reservedStock = Math.max(0, gift.reservedStock - 1);
          }
        });
        throw err;
      }

      const order: GiftRedemptionRecord = {
        id: redemptionId,
        idempotencyKey,
        userId,
        giftId: gift.id,
        giftName: gift.name,
        status: RedemptionStatus.CREATED,
        paymentCurrency: currencyCode,
        paymentAmount,
        sparkAmount: 0,
        starsCommission,
        invoiceUrl: invoice.invoiceUrl,
        invoicePayload,
        isSandbox: invoice.isSandbox,
        createdAt: now,
        updatedAt: now,
      };
      this.transition(order, RedemptionStatus.WAITING_FOR_STARS);

      this.store.redemptions.set(order.id, order);
      this.store.redemptionsByIdempotency.set(idempotencyKey, order.id);

      const payment: StarPaymentRecord = {
        id: this.store.newId('pay'),
        redemptionId: order.id,
        userId,
        invoicePayload,
        starsAmount: starsCommission,
        currency: 'XTR',
        status: 'INVOICE_CREATED',
        createdAt: now,
      };
      this.store.starPayments.set(payment.id, payment);

      return { redemption: order, idempotentReplay: false };
    });
  }

  /**
   * Handles verified Telegram `successful_payment` webhook (or explicit Sandbox confirmation).
   * Strictly idempotent on `telegramPaymentChargeId` so duplicate callbacks NEVER double-deliver or double-deduct!
   */
  /**
   * Telegram asks before charging. Only accept a payment for an order that is still waiting,
   * in Stars, for the exact amount, by the player who owns it.
   */
  public checkPreCheckout(q: {
    invoicePayload?: string;
    totalAmount?: number;
    currency?: string;
    fromTelegramId?: string | number;
  }): { ok: true } | { ok: false; error: string } {
    const order = Array.from(this.store.redemptions.values()).find(
      (r) => r.invoicePayload === q.invoicePayload,
    );
    if (!order) return { ok: false, error: 'Order not found. Please start the redemption again.' };
    if (order.status !== RedemptionStatus.WAITING_FOR_STARS) {
      return { ok: false, error: 'This order is no longer waiting for payment.' };
    }
    if (q.currency !== 'XTR' || Number(q.totalAmount) !== order.starsCommission) {
      return { ok: false, error: 'Payment amount does not match the order.' };
    }
    const owner = this.store.users.get(order.userId);
    if (!owner || String(owner.telegramId) !== String(q.fromTelegramId ?? '')) {
      return { ok: false, error: 'This invoice belongs to another player.' };
    }
    return { ok: true };
  }

  public async handleSuccessfulStarPayment(params: {
    invoicePayload: string;
    telegramPaymentChargeId: string;
    totalAmountStars: number;
    currency: string;
  }) {
    if (params.currency !== 'XTR') {
      throw new BadRequestException('INVALID_PAYMENT_CURRENCY');
    }

    // Strict deduplication on telegram_payment_charge_id
    const seenRedemptionId = this.store.starPaymentByChargeId.get(
      params.telegramPaymentChargeId,
    );
    if (seenRedemptionId) {
      return {
        redemption: this.store.redemptions.get(seenRedemptionId)!,
        idempotentReplay: true,
      };
    }

    const order = Array.from(this.store.redemptions.values()).find(
      (r) => r.invoicePayload === params.invoicePayload,
    );
    if (!order) {
      throw new NotFoundException('ORDER_FOR_INVOICE_NOT_FOUND');
    }

    return this.store.withLock(`redeem:order:${order.id}`, async () => {
      if (this.store.starPaymentByChargeId.has(params.telegramPaymentChargeId)) {
        return { redemption: order, idempotentReplay: true };
      }
      if (order.status !== RedemptionStatus.WAITING_FOR_STARS || params.totalAmountStars < order.starsCommission) {
        // Paid for an order that was cancelled/finished meanwhile (or underpaid): give the Stars back
        // instead of keeping them for nothing. The charge id is recorded so a retry does not refund twice.
        this.store.starPaymentByChargeId.set(params.telegramPaymentChargeId, order.id);
        const owner = this.store.users.get(order.userId);
        const refund = owner
          ? await this.telegramAdapter.refundStarPayment(owner.telegramId, params.telegramPaymentChargeId)
          : { ok: false, error: 'OWNER_NOT_FOUND' };
        this.store.createAuditLog({
          actorType: 'system',
          action: refund.ok ? 'STARS_PAYMENT_AUTO_REFUNDED' : 'STARS_PAYMENT_REFUND_FAILED',
          targetType: 'gift_redemption',
          targetId: order.id,
          reason: `Payment for order in status ${order.status} (${params.totalAmountStars} XTR)`,
          after: { chargeId: params.telegramPaymentChargeId, refundError: refund.error },
        });
        return { redemption: order, idempotentReplay: false, refunded: refund.ok };
      }

      // Mark Stars payment confirmed
      this.store.starPaymentByChargeId.set(params.telegramPaymentChargeId, order.id);
      order.telegramPaymentChargeId = params.telegramPaymentChargeId;
      this.transition(order, RedemptionStatus.PAYMENT_CONFIRMED);

      const payment = Array.from(this.store.starPayments.values()).find(
        (p) => p.redemptionId === order.id,
      );
      if (payment) {
        payment.telegramPaymentChargeId = params.telegramPaymentChargeId;
        payment.status = 'PAID';
        payment.paidAt = new Date().toISOString();
      }

      // Coins are already reserved in initiateRedemption; record state transition
      this.transition(order, RedemptionStatus.COINS_RESERVED);

      // Dispatch Gift delivery!
      return {
        redemption: await this.executeGiftDelivery(order),
        idempotentReplay: false,
      };
    });
  }

  public async executeGiftDelivery(order: GiftRedemptionRecord): Promise<GiftRedemptionRecord> {
    const gift = this.store.gifts.get(order.giftId)!;
    const user = this.store.users.get(order.userId)!;

    this.transition(order, RedemptionStatus.PROCESSING);

    // If gift requires manual fulfillment (e.g. non-API collectible), leave in PROCESSING & notify admin
    if (gift.fulfillmentMode === GiftFulfillmentMode.MANUAL_FULFILLMENT || !gift.telegramGiftId) {
      order.supportTicketId = this.store.newId('tkt');
      this.store.pushNotification(
        user.id,
        'GIFT_PROCESSING',
        `${gift.name} Queued for Verified Dispatch`,
        `Your 25 Stars commission is confirmed and ${this.priceLabel(order)} are reserved. Ticket ${order.supportTicketId}.`,
      );
      this.store.createAuditLog({
        actorType: 'system',
        action: 'GIFT_MANUAL_FULFILLMENT_QUEUED',
        targetType: 'gift_redemption',
        targetId: order.id,
        after: { supportTicketId: order.supportTicketId },
      });
      return order;
    }

    const result = await this.telegramAdapter.sendGift({
      telegramUserId: user.telegramId,
      telegramGiftId: gift.telegramGiftId,
      text: `GLITCH PET Reward: ${gift.name}`,
      idempotencyKey: order.idempotencyKey,
    });

    const orderCurrency = order.paymentCurrency ?? CurrencyCode.SPARK;
    const orderAmount = order.paymentAmount ?? order.sparkAmount;

    // No answer from Telegram: the gift may have arrived, so refunding could give it away for free.
    // The order waits for an operator, who can complete or reject it.
    if (!result.ok && result.errorMessage === 'TELEGRAM_NETWORK_ERROR') {
      order.supportTicketId = this.store.newId('tkt');
      order.failureReason = 'TELEGRAM_NO_ANSWER_CHECK_DELIVERY';
      this.store.createAuditLog({
        actorType: 'system',
        action: 'GIFT_DELIVERY_UNCONFIRMED',
        targetType: 'gift_redemption',
        targetId: order.id,
        after: { supportTicketId: order.supportTicketId },
      });
      return order;
    }

    if (result.ok) {
      // Permanently capture reserved coins (SPARK or GIFT_CREDITS)
      await this.ledger.captureReserved({
        idempotencyKey: `gift_capture:${order.id}`,
        userId: order.userId,
        currency: orderCurrency,
        type: 'GIFT_CAPTURE',
        amount: orderAmount,
        source: `escrow:gift:${order.id}`,
        destination: 'system:treasury:gifts',
        referenceId: order.id,
      });

      if (gift.reservedStock > 0) gift.reservedStock -= 1;

      order.telegramDeliveryRef = result.deliveryRef;
      this.transition(order, RedemptionStatus.DELIVERED);

      this.store.pushNotification(
        user.id,
        'GIFT_DELIVERED',
        `Gift Delivered: ${gift.name}!`,
        `Delivered to your Telegram profile (Ref: ${result.deliveryRef}).`,
      );
      return order;
    }

    return this.failAndRefund(order, `${result.errorCode}: ${result.errorMessage}`);
  }

  private priceLabel(order: GiftRedemptionRecord): string {
    const amount = (order.paymentAmount ?? order.sparkAmount).toLocaleString();
    return order.paymentCurrency === CurrencyCode.GIFT_CREDITS ? `${amount} Gift Coins` : `${amount} SPARK`;
  }

  /** An operator hands the gift over by hand: takes the reserved coins for good and closes the order. */
  public async completeManualOrder(orderId: string, deliveryRef: string): Promise<GiftRedemptionRecord> {
    return this.store.withLock(`redeem:order:${orderId}`, async () => {
      const order = this.store.redemptions.get(orderId);
      if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
      if (order.status !== RedemptionStatus.PROCESSING) {
        throw new ConflictException('ORDER_NOT_IN_PROCESSING_STATE');
      }
      await this.ledger.captureReserved({
        idempotencyKey: `gift_manual_capture:${order.id}`,
        userId: order.userId,
        currency: order.paymentCurrency ?? CurrencyCode.SPARK,
        type: 'GIFT_CAPTURE',
        amount: order.paymentAmount ?? order.sparkAmount,
        source: `escrow:gift:${order.id}`,
        destination: 'system:treasury:gifts',
        referenceId: order.id,
      });
      const gift = this.store.gifts.get(order.giftId);
      if (gift && gift.reservedStock > 0) gift.reservedStock -= 1;
      order.telegramDeliveryRef = deliveryRef || `MANUAL_${Date.now()}`;
      this.transition(order, RedemptionStatus.DELIVERED);
      this.store.pushNotification(
        order.userId,
        'GIFT_DELIVERED',
        `Gift Delivered: ${order.giftName}`,
        `Manually verified and dispatched (Ref: ${order.telegramDeliveryRef}).`,
      );
      return order;
    });
  }

  /** An operator refuses a queued order, or retries a Stars refund that did not go through. */
  public async rejectOrder(orderId: string, reason: string): Promise<GiftRedemptionRecord> {
    return this.store.withLock(`redeem:order:${orderId}`, async () => {
      const order = this.store.redemptions.get(orderId);
      if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
      if (order.status === RedemptionStatus.REFUND_PENDING) {
        await this.refundStars(order);
        return order;
      }
      if (order.status !== RedemptionStatus.PROCESSING) {
        throw new ConflictException('ORDER_NOT_IN_PROCESSING_STATE');
      }
      return this.failAndRefund(order, reason);
    });
  }

  /** Gives the Stars back; the order stays REFUND_PENDING when Telegram refuses. */
  private async refundStars(order: GiftRedemptionRecord) {
    const user = this.store.users.get(order.userId);
    if (!user || !order.telegramPaymentChargeId) return;
    const refund = await this.telegramAdapter.refundStarPayment(user.telegramId, order.telegramPaymentChargeId);
    if (!refund.ok) return;
    this.transition(order, RedemptionStatus.REFUNDED);
    const payment = Array.from(this.store.starPayments.values()).find((p) => p.redemptionId === order.id);
    if (payment) {
      payment.status = 'REFUNDED';
      payment.refundedAt = new Date().toISOString();
    }
  }

  /**
   * The gift will not be delivered: release the reserved coins and stock, then refund the Stars.
   */
  private async failAndRefund(order: GiftRedemptionRecord, reason: string): Promise<GiftRedemptionRecord> {
    const orderCurrency = order.paymentCurrency ?? CurrencyCode.SPARK;
    const orderAmount = order.paymentAmount ?? order.sparkAmount;
    const gift = this.store.gifts.get(order.giftId);
    order.failureReason = reason;
    order.supportTicketId = this.store.newId('tkt');
    this.transition(order, RedemptionStatus.FAILED);

    await this.ledger.releaseReserved({
      idempotencyKey: `gift_release:${order.id}`,
      userId: order.userId,
      currency: orderCurrency,
      type: 'GIFT_RELEASE',
      amount: orderAmount,
      source: `escrow:gift:${order.id}`,
      destination: `wallet:${order.userId}:${orderCurrency}`,
      referenceId: order.id,
      metadata: { reason: order.failureReason },
    });

    if (gift && gift.remainingStock !== null) {
      gift.remainingStock += 1;
      gift.reservedStock = Math.max(0, gift.reservedStock - 1);
    }

    this.transition(order, RedemptionStatus.REFUND_PENDING);
    await this.refundStars(order);

    this.store.pushNotification(
      order.userId,
      'GIFT_REFUNDED',
      `Gift Delivery Failed — Funds Protected`,
      `Your ${this.priceLabel(order)} have been returned and Stars refund initiated. Ticket: ${order.supportTicketId}.`,
    );

    this.store.createAuditLog({
      actorType: 'system',
      action: 'GIFT_DELIVERY_FAILED_AUTO_REFUND',
      targetType: 'gift_redemption',
      targetId: order.id,
      reason: order.failureReason,
      after: { status: order.status, supportTicketId: order.supportTicketId },
    });

    return order;
  }

  public async cancelWaitingRedemption(userId: string, redemptionId: string) {
    const order = this.getOrderById(userId, redemptionId);
    return this.store.withLock(`redeem:order:${order.id}`, async () => {
      if (order.status !== RedemptionStatus.WAITING_FOR_STARS) {
        throw new ConflictException('CANNOT_CANCEL_ORDER_IN_CURRENT_STATE');
      }
      const cancelCurrency = order.paymentCurrency ?? CurrencyCode.SPARK;
      const cancelAmount = order.paymentAmount ?? order.sparkAmount;
      this.transition(order, RedemptionStatus.CANCELLED);
      await this.ledger.releaseReserved({
        idempotencyKey: `gift_cancel_release:${order.id}`,
        userId,
        currency: cancelCurrency,
        type: 'GIFT_RELEASE',
        amount: cancelAmount,
        source: `escrow:gift:${order.id}`,
        destination: `wallet:${userId}:${cancelCurrency}`,
        referenceId: order.id,
      });
      const gift = this.store.gifts.get(order.giftId);
      if (gift && gift.remainingStock !== null) {
        gift.remainingStock += 1;
        gift.reservedStock = Math.max(0, gift.reservedStock - 1);
      }
      return order;
    });
  }
}
