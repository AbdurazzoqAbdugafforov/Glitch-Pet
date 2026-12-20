import { Injectable, Logger } from '@nestjs/common';

export interface TelegramInvoiceRequest {
  title: string;
  description: string;
  payload: string;
  starsAmount: number;
}

export interface GiftDeliveryRequest {
  telegramUserId: string;
  telegramGiftId: string;
  text: string;
  idempotencyKey: string;
}

export interface GiftDeliveryResult {
  ok: boolean;
  deliveryRef?: string;
  errorCode?: string;
  errorMessage?: string;
  isSandbox: boolean;
}

export interface IGiftProviderAdapter {
  readonly mode: 'telegram' | 'sandbox';
  createStarsInvoiceLink(req: TelegramInvoiceRequest): Promise<{ invoiceUrl: string; isSandbox: boolean }>;
  sendGift(req: GiftDeliveryRequest): Promise<GiftDeliveryResult>;
  refundStarPayment(telegramUserId: string, telegramPaymentChargeId: string): Promise<{ ok: boolean; error?: string }>;
  getAvailableGifts(): Promise<{ ok: boolean; gifts: unknown[] }>;
  verifyChannelMembership(telegramUserId: string, chatId: string): Promise<boolean>;
}

/**
 * Official Telegram Bot API Adapter.
 * Uses real Telegram Bot API endpoints:
 * - POST /createInvoiceLink (currency: "XTR", provider_token: "")
 * - POST /getAvailableGifts
 * - POST /sendGift
 * - POST /refundStarPayment
 * - POST /answerPreCheckoutQuery
 * - POST /getChatMember
 */
@Injectable()
export class TelegramGiftAdapter implements IGiftProviderAdapter {
  private readonly logger = new Logger(TelegramGiftAdapter.name);

  public get mode(): 'telegram' | 'sandbox' {
    const token = process.env.TELEGRAM_BOT_TOKEN || '';
    const isPlaceholder = !token || token.includes('REPLACE_WITH_REAL_BOT_TOKEN');
    if (process.env.GIFT_PROVIDER_MODE === 'telegram' && !isPlaceholder) {
      return 'telegram';
    }
    return 'sandbox';
  }

  private async callTelegramApi<T = any>(method: string, body: Record<string, unknown>): Promise<{ ok: boolean; result?: T; description?: string; error_code?: number }> {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token || token.includes('REPLACE_WITH_REAL_BOT_TOKEN')) {
      return { ok: false, description: 'TELEGRAM_BOT_TOKEN_NOT_CONFIGURED' };
    }
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return (await res.json()) as any;
  }

  public async createStarsInvoiceLink(req: TelegramInvoiceRequest): Promise<{ invoiceUrl: string; isSandbox: boolean }> {
    if (this.mode === 'sandbox') {
      return {
        invoiceUrl: `sandbox://telegram-stars-invoice/${encodeURIComponent(req.payload)}?stars=${req.starsAmount}`,
        isSandbox: true,
      };
    }

    const res = await this.callTelegramApi<string>('createInvoiceLink', {
      title: req.title,
      description: req.description,
      payload: req.payload,
      provider_token: '', // MUST be empty string for Telegram Stars (XTR)
      currency: 'XTR',
      prices: [{ label: `${req.starsAmount} Telegram Stars Commission`, amount: req.starsAmount }],
    });

    if (!res.ok || !res.result) {
      this.logger.error(`createInvoiceLink failed: ${res.description}`);
      throw new Error(`TELEGRAM_INVOICE_FAILED:${res.description || 'UNKNOWN'}`);
    }
    return { invoiceUrl: res.result, isSandbox: false };
  }

  public async answerPreCheckoutQuery(preCheckoutQueryId: string, ok: boolean, errorMessage?: string) {
    if (this.mode === 'sandbox') return { ok: true };
    return this.callTelegramApi('answerPreCheckoutQuery', {
      pre_checkout_query_id: preCheckoutQueryId,
      ok,
      error_message: errorMessage,
    });
  }

  public async getAvailableGifts(): Promise<{ ok: boolean; gifts: unknown[] }> {
    if (this.mode === 'sandbox') {
      return { ok: true, gifts: [] };
    }
    const res = await this.callTelegramApi<{ gifts: unknown[] }>('getAvailableGifts', {});
    return { ok: res.ok, gifts: res.result?.gifts ?? [] };
  }

  public async sendGift(req: GiftDeliveryRequest): Promise<GiftDeliveryResult> {
    if (this.mode === 'sandbox') {
      // Explicit sandbox simulation hook: allow tests to trigger simulated failure
      if (req.telegramGiftId === 'SIMULATE_DELIVERY_FAILURE') {
        return {
          ok: false,
          errorCode: 'STARGIFT_USAGE_LIMITED',
          errorMessage: 'Simulated sandbox gift delivery failure (out of stock)',
          isSandbox: true,
        };
      }
      return {
        ok: true,
        deliveryRef: `SANDBOX_GIFT_${Date.now()}`,
        isSandbox: true,
      };
    }

    const res = await this.callTelegramApi<boolean>('sendGift', {
      user_id: Number(req.telegramUserId),
      gift_id: req.telegramGiftId,
      text: req.text.slice(0, 128),
    });

    if (!res.ok) {
      return {
        ok: false,
        errorCode: String(res.error_code ?? 'TELEGRAM_ERROR'),
        errorMessage: res.description || 'sendGift failed',
        isSandbox: false,
      };
    }

    return {
      ok: true,
      deliveryRef: `TG_GIFT_${req.telegramGiftId}_${Date.now()}`,
      isSandbox: false,
    };
  }

  public async refundStarPayment(
    telegramUserId: string,
    telegramPaymentChargeId: string,
  ): Promise<{ ok: boolean; error?: string }> {
    if (this.mode === 'sandbox') {
      return { ok: true };
    }
    const res = await this.callTelegramApi<boolean>('refundStarPayment', {
      user_id: Number(telegramUserId),
      telegram_payment_charge_id: telegramPaymentChargeId,
    });
    return { ok: res.ok, error: res.description };
  }

  /**
   * Plain bot message (used by /start replies and reminders).
   * In sandbox mode messages are only logged so local development never spams real chats.
   */
  public async sendMessage(
    chatId: string,
    text: string,
    replyMarkup?: Record<string, unknown>,
  ): Promise<{ ok: boolean; sandbox: boolean; error?: string }> {
    const token = process.env.TELEGRAM_BOT_TOKEN || "";
    if (!token || token.includes("REPLACE_WITH_REAL_BOT_TOKEN")) {
      this.logger.log(`[sandbox bot -> ${chatId}] ${text.replace(/\n/g, " ")}`);
      return { ok: true, sandbox: true };
    }
    const res = await this.callTelegramApi("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      reply_markup: replyMarkup,
      disable_web_page_preview: true,
    });
    return { ok: res.ok, sandbox: false, error: res.description };
  }

  public async verifyChannelMembership(telegramUserId: string, chatId: string): Promise<boolean> {
    if (this.mode === 'sandbox') {
      // In sandbox mode, allow verification explicitly marked as sandbox
      return true;
    }
    const res = await this.callTelegramApi<{ status: string }>('getChatMember', {
      chat_id: chatId,
      user_id: Number(telegramUserId),
    });
    if (!res.ok || !res.result) return false;
    return ['member', 'administrator', 'creator'].includes(res.result.status);
  }
}
