import { Injectable, Logger } from '@nestjs/common';
import zlib from 'node:zlib';

export interface TelegramStickerMeta {
  file_id: string;
  file_unique_id: string;
  type?: string;
  width: number;
  height: number;
  is_animated: boolean;
  is_video: boolean;
  emoji?: string;
  thumbnail?: {
    file_id: string;
    file_unique_id: string;
    width: number;
    height: number;
  };
}

export interface TelegramGiftMeta {
  id: string;
  sticker: TelegramStickerMeta;
  star_count: number;
  upgrade_star_count?: number;
  total_count?: number;
  remaining_count?: number;
}

export interface ProxiedStickerFile {
  buffer: Buffer;
  contentType: string;
  format: 'tgs' | 'webm' | 'webp';
}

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

/** Pictures in the Mini App's public/bot folder; the welcome and invite ones carry text per language. */
export type BotImage = `welcome-${'uz' | 'ru' | 'en'}` | `invite-${'uz' | 'ru' | 'en'}` | 'back' | 'hungry';

/** 'unavailable': Telegram could not tell us, which is not the player's fault. */
export type ChannelMembership = 'member' | 'not_member' | 'unavailable';
export type ChannelProblem = 'CHANNEL_NOT_FOUND' | 'CHANNEL_BOT_NOT_ADMIN' | 'CHANNEL_CHECK_FAILED';

export interface IGiftProviderAdapter {
  readonly mode: 'telegram' | 'sandbox';
  createStarsInvoiceLink(req: TelegramInvoiceRequest): Promise<{ invoiceUrl: string; isSandbox: boolean }>;
  sendGift(req: GiftDeliveryRequest): Promise<GiftDeliveryResult>;
  refundStarPayment(telegramUserId: string, telegramPaymentChargeId: string): Promise<{ ok: boolean; error?: string }>;
  getAvailableGifts(): Promise<{ ok: boolean; gifts: TelegramGiftMeta[] }>;
  downloadGiftStickerFile(fileId: string): Promise<ProxiedStickerFile | null>;
  verifyChannelMembership(telegramUserId: string, chatId: string): Promise<ChannelMembership>;
  checkChannelAccess(chatId: string): Promise<ChannelProblem | null>;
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
  private giftsCache: { fetchedAtMs: number; gifts: TelegramGiftMeta[] } | null = null;
  private allowedStickerFileIds = new Set<string>();
  private stickerFileCache = new Map<string, { fetchedAtMs: number; file: ProxiedStickerFile }>();
  private static readonly GIFTS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
  private static readonly FILE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
  private static readonly MAX_CACHED_FILES = 128;

  public hasRealBotToken(): boolean {
    const token = process.env.TELEGRAM_BOT_TOKEN || '';
    return (
      token.length > 10 &&
      token.includes(':') &&
      !token.includes('REPLACE_WITH_REAL_BOT_TOKEN') &&
      !token.includes('TEST_BOT_TOKEN')
    );
  }

  public get mode(): 'telegram' | 'sandbox' {
    if (process.env.GIFT_PROVIDER_MODE === 'telegram' && this.hasRealBotToken()) {
      return 'telegram';
    }
    return 'sandbox';
  }

  private async callTelegramApi<T = any>(method: string, body: Record<string, unknown>): Promise<{ ok: boolean; result?: T; description?: string; error_code?: number }> {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token || !this.hasRealBotToken()) {
      return { ok: false, description: 'TELEGRAM_BOT_TOKEN_NOT_CONFIGURED' };
    }
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      return (await res.json()) as any;
    } catch (err: any) {
      this.logger.warn(`Telegram Bot API ${method} failed: ${err?.message ?? 'network error'}`);
      return { ok: false, description: 'TELEGRAM_NETWORK_ERROR' };
    }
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

  /**
   * Fetches official Telegram Gifts via Bot API `getAvailableGifts` (read-only metadata).
   * Cached in memory for 10 minutes and populates the strict sticker file_id allowlist.
   */
  public async getAvailableGifts(forceRefresh = false): Promise<{ ok: boolean; gifts: TelegramGiftMeta[] }> {
    if (!this.hasRealBotToken()) {
      return { ok: false, gifts: [] };
    }
    const now = Date.now();
    if (
      !forceRefresh &&
      this.giftsCache &&
      now - this.giftsCache.fetchedAtMs < TelegramGiftAdapter.GIFTS_CACHE_TTL_MS
    ) {
      return { ok: true, gifts: this.giftsCache.gifts };
    }

    const res = await this.callTelegramApi<{ gifts: TelegramGiftMeta[] }>('getAvailableGifts', {});
    if (!res.ok || !Array.isArray(res.result?.gifts)) {
      if (this.giftsCache) {
        return { ok: true, gifts: this.giftsCache.gifts };
      }
      return { ok: false, gifts: [] };
    }

    const gifts = res.result.gifts.filter((g) => g && g.id && g.sticker?.file_id);
    this.giftsCache = { fetchedAtMs: now, gifts };
    for (const g of gifts) {
      this.allowedStickerFileIds.add(g.sticker.file_id);
      if (g.sticker.thumbnail?.file_id) {
        this.allowedStickerFileIds.add(g.sticker.thumbnail.file_id);
      }
    }
    return { ok: true, gifts };
  }

  /**
   * Securely downloads an allowlisted Telegram Gift sticker file on the backend
   * without exposing the Bot Token. Automatically gunzips `.tgs` to Lottie JSON.
   */
  public async downloadGiftStickerFile(fileId: string): Promise<ProxiedStickerFile | null> {
    if (!this.hasRealBotToken() || !fileId || fileId.length > 256) {
      return null;
    }

    if (!this.allowedStickerFileIds.has(fileId)) {
      await this.getAvailableGifts();
      if (!this.allowedStickerFileIds.has(fileId)) {
        return null;
      }
    }

    const now = Date.now();
    const cached = this.stickerFileCache.get(fileId);
    if (cached && now - cached.fetchedAtMs < TelegramGiftAdapter.FILE_CACHE_TTL_MS) {
      return cached.file;
    }

    const fileRes = await this.callTelegramApi<{ file_path?: string }>('getFile', { file_id: fileId });
    const filePath = fileRes.result?.file_path;
    if (!fileRes.ok || !filePath) {
      return null;
    }

    const token = process.env.TELEGRAM_BOT_TOKEN!;
    try {
      const downloadRes = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`, {
        signal: AbortSignal.timeout(12_000),
      });
      if (!downloadRes.ok) return null;
      const raw = Buffer.from(await downloadRes.arrayBuffer());
      const lower = filePath.toLowerCase();

      let file: ProxiedStickerFile;
      const isGzip = raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b;
      if (lower.endsWith('.tgs') || isGzip) {
        const jsonBuf = isGzip ? zlib.gunzipSync(raw) : raw;
        file = {
          buffer: jsonBuf,
          contentType: 'application/json; charset=utf-8',
          format: 'tgs',
        };
      } else if (lower.endsWith('.webm')) {
        file = { buffer: raw, contentType: 'video/webm', format: 'webm' };
      } else if (lower.endsWith('.png')) {
        file = { buffer: raw, contentType: 'image/png', format: 'webp' };
      } else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
        file = { buffer: raw, contentType: 'image/jpeg', format: 'webp' };
      } else {
        file = { buffer: raw, contentType: 'image/webp', format: 'webp' };
      }

      if (this.stickerFileCache.size >= TelegramGiftAdapter.MAX_CACHED_FILES) {
        const oldestKey = this.stickerFileCache.keys().next().value;
        if (oldestKey) this.stickerFileCache.delete(oldestKey);
      }
      this.stickerFileCache.set(fileId, { fetchedAtMs: now, file });
      return file;
    } catch (err: any) {
      this.logger.warn(`Failed to download Telegram sticker file: ${err?.message ?? 'network error'}`);
      return null;
    }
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

  /** Public address of a bot picture, or null when this server has no https address (local development). */
  private imageUrl(image: BotImage): string | null {
    const base = process.env.TELEGRAM_MINI_APP_URL || '';
    return base.startsWith('https://') ? new URL(`/bot/${image}.jpg`, base).href : null;
  }

  /** file_id of pictures Telegram already has, so each is downloaded from us only once per run. */
  private readonly imageFileIds = new Map<BotImage, string>();

  /** A picture with text under it. Falls back to plain text, so the player always gets an answer. */
  public async sendPhoto(
    chatId: string,
    image: BotImage,
    caption: string,
    replyMarkup?: Record<string, unknown>,
  ): Promise<{ ok: boolean; sandbox: boolean; error?: string }> {
    const url = this.imageUrl(image);
    if (!url || !this.hasRealBotToken()) return this.sendMessage(chatId, caption, replyMarkup);
    const res = await this.callTelegramApi<{ photo?: { file_id: string }[] }>('sendPhoto', {
      chat_id: chatId,
      photo: this.imageFileIds.get(image) ?? url,
      caption,
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
    });
    if (res.ok) {
      const fileId = res.result?.photo?.at(-1)?.file_id;
      if (fileId) this.imageFileIds.set(image, fileId);
      return { ok: true, sandbox: false };
    }
    // Only a refused picture is worth a second try: 403 means the player blocked the bot,
    // and after a timeout the picture may have arrived.
    if (res.error_code !== 400) return { ok: false, sandbox: false, error: res.description };
    this.logger.warn(`Bot picture ${image} refused: ${res.description}`);
    this.imageFileIds.delete(image);
    return this.sendMessage(chatId, caption, replyMarkup);
  }

  /** Prepares a picture message that the player can send to any chat from the Mini App (WebApp.shareMessage). */
  public async prepareShareMessage(
    telegramUserId: string,
    image: BotImage,
    caption: string,
    button: { text: string; url: string },
  ): Promise<string | null> {
    const url = this.imageUrl(image);
    if (this.mode === 'sandbox' || !url) return null;
    const res = await this.callTelegramApi<{ id: string }>('savePreparedInlineMessage', {
      user_id: Number(telegramUserId),
      result: {
        type: 'photo',
        id: 'invite',
        photo_url: url,
        thumbnail_url: url,
        photo_width: 1280,
        photo_height: 720,
        caption,
        reply_markup: { inline_keyboard: [[button]] },
      },
      allow_user_chats: true,
      allow_group_chats: true,
      allow_channel_chats: true,
    });
    if (!res.ok) this.logger.warn(`Invite picture could not be prepared: ${res.description}`);
    return res.result?.id ?? null;
  }

  public async verifyChannelMembership(telegramUserId: string, chatId: string): Promise<ChannelMembership> {
    if (this.mode === 'sandbox') {
      // In sandbox mode, allow verification explicitly marked as sandbox
      return 'member';
    }
    const res = await this.callTelegramApi<{ status: string; is_member?: boolean }>('getChatMember', {
      chat_id: chatId,
      user_id: Number(telegramUserId),
    });
    const status = res.result?.status ?? '';
    if (['member', 'administrator', 'creator'].includes(status)) return 'member';
    if (status === 'restricted' && res.result?.is_member) return 'member';

    // Telegram only answers reliably for a bot that is an admin of the channel,
    // so a "no" from any other bot must not be blamed on the player.
    const problem = await this.checkChannelAccess(chatId);
    if (problem) {
      this.logger.warn(`Channel mission can't be checked in ${chatId}: ${problem} (${res.description ?? status})`);
      return 'unavailable';
    }
    return 'not_member';
  }

  /** What stops the bot from checking subscriptions in this channel, or null when it can. */
  public async checkChannelAccess(chatId: string): Promise<ChannelProblem | null> {
    if (this.mode === 'sandbox') return null;
    const res = await this.callTelegramApi<{ status: string }>('getChatMember', {
      chat_id: chatId,
      user_id: Number((process.env.TELEGRAM_BOT_TOKEN || '').split(':')[0]),
    });
    if (res.ok) return res.result?.status === 'administrator' ? null : 'CHANNEL_BOT_NOT_ADMIN';
    if (/chat not found/i.test(res.description ?? '')) return 'CHANNEL_NOT_FOUND';
    if (res.error_code === 400 || res.error_code === 403) return 'CHANNEL_BOT_NOT_ADMIN';
    return 'CHANNEL_CHECK_FAILED';
  }
}
