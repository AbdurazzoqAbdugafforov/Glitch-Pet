import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import crypto from 'node:crypto';
import { PlayerAuthGuard } from '../../common/auth.guard';
import { PersistenceService } from '../../common/persistence.service';
import { telegramWebhookSecret } from '../../common/platform-env';
import { BotService } from '../bot/bot.service';
import { GiftsService } from './gifts.service';
import { TelegramGiftAdapter } from './telegram-gift.adapter';

function safeEqual(a: string, b: string): boolean {
  const h = (v: string) => crypto.createHash('sha256').update(v).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

@Controller('v1')
export class GiftsController {
  constructor(
    private readonly gifts: GiftsService,
    private readonly telegramAdapter: TelegramGiftAdapter,
    private readonly bot: BotService,
    private readonly persistence: PersistenceService,
  ) {}

  @Get('gifts')
  @UseGuards(PlayerAuthGuard)
  async listGifts(@Req() req: any) {
    return { gifts: await this.gifts.listCatalog(req.player.id) };
  }

  /**
   * Secure backend proxy for official Telegram Gift stickers (TGS/Lottie JSON, WEBM, WEBP).
   * Strictly allowlisted to file_ids returned by Telegram `getAvailableGifts`; never exposes Bot Token.
   */
  @Get('gifts/sticker/:fileId')
  async getGiftSticker(@Param('fileId') fileId: string, @Res() res: Response) {
    const file = await this.telegramAdapter.downloadGiftStickerFile(fileId);
    if (!file) {
      throw new NotFoundException('GIFT_STICKER_NOT_FOUND');
    }
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.setHeader('X-Sticker-Format', file.format);
    res.send(file.buffer);
  }

  @Post('gifts/redeem')
  @UseGuards(PlayerAuthGuard)
  redeemGift(@Req() req: any, @Body() body: any) {
    return this.gifts.initiateRedemption(req.player.id, body);
  }

  @Get('gifts/orders')
  @UseGuards(PlayerAuthGuard)
  listOrders(@Req() req: any) {
    return { orders: this.gifts.getUserOrders(req.player.id) };
  }

  @Get('gifts/orders/:id')
  @UseGuards(PlayerAuthGuard)
  getOrder(@Req() req: any, @Param('id') id: string) {
    return { order: this.gifts.getOrderById(req.player.id, id) };
  }

  @Post('gifts/orders/:id/cancel')
  @UseGuards(PlayerAuthGuard)
  cancelOrder(@Req() req: any, @Param('id') id: string) {
    return { order: this.gifts.cancelWaitingRedemption(req.player.id, id) };
  }

  /**
   * Explicit Sandbox-only Stars payment confirmation endpoint.
   * Disabled in production so real payments can ONLY be confirmed by Telegram webhooks.
   */
  @Post('sandbox/payments/:redemptionId/confirm')
  @UseGuards(PlayerAuthGuard)
  async confirmSandboxPayment(@Req() req: any, @Param('redemptionId') redemptionId: string) {
    if (process.env.SANDBOX_MODE !== 'true') {
      throw new ForbiddenException('SANDBOX_PAYMENTS_DISABLED');
    }
    const order = this.gifts.getOrderById(req.player.id, redemptionId);
    return this.gifts.handleSuccessfulStarPayment({
      invoicePayload: order.invoicePayload,
      telegramPaymentChargeId: `sandbox_chg_${order.id}`,
      totalAmountStars: order.starsCommission,
      currency: 'XTR',
    });
  }

  /**
   * Official Telegram Bot Webhook endpoint.
   * Verifies `X-Telegram-Bot-Api-Secret-Token` header before processing
   * `pre_checkout_query`, `message.successful_payment`, or `/start` bot commands.
   */
  @Post('telegram/webhook')
  async handleTelegramWebhook(
    @Headers('x-telegram-bot-api-secret-token') secretHeader: string,
    @Body() update: any,
  ) {
    const expectedSecret = telegramWebhookSecret();
    // Without a configured secret only sandbox may accept updates (production requires one).
    if (!expectedSecret && process.env.SANDBOX_MODE !== 'true') {
      throw new UnauthorizedException('TELEGRAM_WEBHOOK_SECRET_NOT_CONFIGURED');
    }
    if (expectedSecret && !safeEqual(String(secretHeader ?? ''), expectedSecret)) {
      throw new UnauthorizedException('INVALID_TELEGRAM_WEBHOOK_SECRET');
    }

    if (update?.pre_checkout_query) {
      const q = update.pre_checkout_query;
      const check = this.gifts.checkPreCheckout({
        invoicePayload: q.invoice_payload,
        totalAmount: q.total_amount,
        currency: q.currency,
        fromTelegramId: q.from?.id,
      });
      await this.telegramAdapter.answerPreCheckoutQuery(q.id, check.ok, check.ok ? undefined : check.error);
      return { ok: true, handled: 'pre_checkout_query', accepted: check.ok };
    }

    const payment = update?.message?.successful_payment;
    if (payment) {
      const res = await this.gifts.handleSuccessfulStarPayment({
        invoicePayload: payment.invoice_payload,
        telegramPaymentChargeId: payment.telegram_payment_charge_id,
        totalAmountStars: payment.total_amount,
        currency: payment.currency,
      });
      // Real money moved: write it to Postgres before telling Telegram we got it.
      // If this throws, Telegram retries the update and the charge-id idempotency check absorbs it.
      await this.persistence.flush();
      return { ok: true, handled: 'successful_payment', ...res };
    }

    // Everything else (commands like /start, /pet, /help) goes to the bot.
    const res = await this.bot.handleUpdate(update);
    return { ok: true, ...res };
  }
}
