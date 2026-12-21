import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  CurrencyCode,
  LocaleCode,
  UserStatus,
} from '@glitch-pet/shared';
import crypto from 'node:crypto';
import {
  validateTelegramInitData,
  verifyPasswordArgon2id,
  verifyTotpCode,
} from '../../common/crypto';
import { LedgerService } from '../../common/ledger.service';
import {
  StoreService,
  UserRecord,
  emptyCounters,
  isoWeekKey,
  utcDayKey,
} from '../../common/store.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly store: StoreService,
    private readonly ledger: LedgerService,
    private readonly jwt: JwtService,
  ) {}

  private get jwtSecret(): string {
    return process.env.JWT_SECRET || 'glitch-pet-dev-jwt-secret-change-in-prod';
  }

  private get jwtRefreshSecret(): string {
    return process.env.JWT_REFRESH_SECRET || 'glitch-pet-dev-refresh-secret-change-in-prod';
  }

  public async authenticateTelegram(rawInitData: string) {
    const botToken = process.env.TELEGRAM_BOT_TOKEN || '';
    const maxAge = Number(process.env.INIT_DATA_MAX_AGE_SECONDS ?? 3600);
    const result = validateTelegramInitData(rawInitData, botToken, maxAge);
    if (!result.ok) {
      throw new UnauthorizedException(`TELEGRAM_AUTH_FAILED:${result.reason}`);
    }

    const { data } = result;
    // Replay protection for identical initData hash within short window
    const seenAt = this.store.usedInitDataHashes.get(data.hash);
    if (seenAt && Date.now() - seenAt < 5_000) {
      throw new UnauthorizedException('INIT_DATA_REPLAY_DETECTED');
    }
    this.store.usedInitDataHashes.set(data.hash, Date.now());
    // Oldest first: drop hashes past the replay window, so the list (saved to the database) can't grow forever.
    for (const [hash, at] of this.store.usedInitDataHashes) {
      if (Date.now() - at < 60_000) break;
      this.store.usedInitDataHashes.delete(hash);
    }

    const user = await this.upsertTelegramUser({
      telegramId: String(data.user.id),
      username: data.user.username || `player_${data.user.id}`,
      displayName: [data.user.first_name, data.user.last_name].filter(Boolean).join(' '),
      languageCode: data.user.language_code,
      startParam: data.startParam,
    });

    return this.issuePlayerTokens(user, false);
  }

  /**
   * Explicitly separated Sandbox authentication for local development & testing.
   * Disabled in production when SANDBOX_MODE !== 'true'.
   */
  public async authenticateSandbox(input: {
    telegramId?: string;
    username?: string;
    displayName?: string;
    referralCode?: string;
  }) {
    // Sandbox login lets anyone act as any Telegram id: only when sandbox mode is explicitly on.
    if (process.env.SANDBOX_MODE !== 'true') {
      throw new ForbiddenException('SANDBOX_AUTH_DISABLED');
    }
    const tgId = input.telegramId || '777000111';
    const user = await this.upsertTelegramUser({
      telegramId: tgId,
      username: input.username || 'neo_glitcher',
      displayName: input.displayName || 'Neo Glitcher',
      languageCode: 'en',
      startParam: input.referralCode,
    });
    return this.issuePlayerTokens(user, true);
  }

  public async upsertTelegramUser(params: {
    telegramId: string;
    username: string;
    displayName: string;
    languageCode?: string;
    startParam?: string;
  }): Promise<UserRecord> {
    return this.store.withLock(`auth:tg:${params.telegramId}`, async () => {
      const existingId = this.store.usersByTelegramId.get(params.telegramId);
      if (existingId) {
        const existing = this.store.users.get(existingId)!;
        if (existing.status === UserStatus.SUSPENDED) {
          throw new ForbiddenException('ACCOUNT_SUSPENDED');
        }
        // Update daily streak if > 20 hours since last login
        const hoursSince =
          (Date.now() - new Date(existing.lastLoginAt).getTime()) / 3_600_000;
        if (hoursSince >= 20 && hoursSince <= 48) {
          existing.loginStreak += 1;
        } else if (hoursSince > 48) {
          existing.loginStreak = 1;
        }
        const today = utcDayKey();
        if (existing.lastActiveDay !== today) {
          existing.activeDays = (existing.activeDays ?? 1) + 1;
          existing.lastActiveDay = today;
        }
        existing.lastLoginAt = new Date().toISOString();
        return existing;
      }

      const userId = this.store.newId('usr');
      const localeMap: Record<string, LocaleCode> = {
        uz: LocaleCode.UZ,
        ru: LocaleCode.RU,
        en: LocaleCode.EN,
      };
      const locale =
        localeMap[(params.languageCode || 'en').slice(0, 2).toLowerCase()] ??
        LocaleCode.EN;

      // Never reuse a code: the earlier player's invites would start counting for this one.
      let referralCode: string;
      do referralCode = `GP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      while (this.store.usersByReferralCode.has(referralCode));

      // Validate referral code (prevent self-referral and invalid loops)
      let referredByUserId: string | undefined;
      // Mini App start_param wins; otherwise use the code captured by the bot /start link.
      const startParam = params.startParam || this.store.pendingBotReferrals.get(params.telegramId);
      this.store.pendingBotReferrals.delete(params.telegramId);
      if (startParam) {
        const refCode = startParam.replace(/^ref_/, '').toUpperCase();
        const referrerId = this.store.usersByReferralCode.get(refCode);
        if (referrerId && referrerId !== userId) {
          referredByUserId = referrerId;
        }
      }

      const now = new Date().toISOString();
      const user: UserRecord = {
        id: userId,
        telegramId: params.telegramId,
        username: params.username,
        displayName: params.displayName,
        locale,
        status: UserStatus.ACTIVE,
        referralCode,
        referredByUserId,
        onboardingCompleted: false,
        loginStreak: 1,
        activeDays: 1,
        lastActiveDay: utcDayKey(),
        lastLoginAt: now,
        battlesWon: 0,
        battlesLost: 0,
        riskScore: 0,
        dailyCheckInDay: 0,
        totalExpeditions: 0,
        totalCareActions: 0,
        daily: { period: utcDayKey(), ...emptyCounters() },
        weekly: { period: isoWeekKey(), ...emptyCounters() },
        botNotifications: true,
        lastHungerReminderMs: 0,
        createdAt: now,
      };

      this.store.users.set(user.id, user);
      this.store.usersByTelegramId.set(user.telegramId, user.id);
      this.store.usersByReferralCode.set(user.referralCode, user.id);

      // Initialize wallets
      this.store.getWallet(user.id, CurrencyCode.SPARK);
      this.store.getWallet(user.id, CurrencyCode.DNA);
      this.store.getWallet(user.id, CurrencyCode.GIFT_CREDITS);

      // Starter welcome bonus via immutable ledger
      await this.ledger.credit({
        idempotencyKey: `welcome_spark:${user.id}`,
        userId: user.id,
        currency: CurrencyCode.SPARK,
        type: 'DAILY_STREAK_REWARD',
        amount: 1200,
        source: 'system:onboarding',
        destination: `wallet:${user.id}:SPARK`,
      });
      await this.ledger.credit({
        idempotencyKey: `welcome_dna:${user.id}`,
        userId: user.id,
        currency: CurrencyCode.DNA,
        type: 'DAILY_STREAK_REWARD',
        amount: 35,
        source: 'system:onboarding',
        destination: `wallet:${user.id}:DNA`,
      });

      // Grant starter pet (VoltKit) with full needs
      const starterSpecies = this.store.species.get('sp_volt_kit')!;
      const starterPet = this.store.createPet(user.id, starterSpecies, { isActive: true });
      starterPet.nickname = 'Volti';
      this.store.pets.set(starterPet.id, starterPet);

      // Grant 1 starter Volt Glitch Egg in the Hatchery so new players can experience egg hatching
      const starterEggId = this.store.newId('egg');
      this.store.userEggs.set(starterEggId, {
        id: starterEggId,
        userId: user.id,
        tier: 'COMMON',
        name: 'Volt Glitch Egg',
        source: 'Starter Welcome Gift',
        hatched: false,
        createdAt: now,
      });

      // Record pending referral (only paid out after qualifying gameplay action!)
      if (referredByUserId) {
        const refId = this.store.newId('ref');
        this.store.referrals.set(refId, {
          id: refId,
          referrerId: referredByUserId,
          refereeId: user.id,
          refereeName: user.displayName,
          isQualified: false,
          rewardSparkPaid: 0,
          rewardDnaPaid: 0,
          createdAt: now,
        });
      }

      this.store.pushNotification(
        user.id,
        'WELCOME',
        'Meet Volti!',
        'Your first pet hatched. Feed it, play with it and send it on its first expedition.',
      );

      return user;
    });
  }

  public issuePlayerTokens(user: UserRecord, isSandbox: boolean) {
    const accessToken = this.jwt.sign(
      { sub: user.id, typ: 'player', tgId: user.telegramId },
      { secret: this.jwtSecret, expiresIn: '2h' },
    );
    const refreshToken = this.jwt.sign(
      { sub: user.id, typ: 'player_refresh' },
      { secret: this.jwtRefreshSecret, expiresIn: '30d' },
    );
    return {
      accessToken,
      refreshToken,
      isSandbox,
      user,
    };
  }

  public async loginAdmin(email: string, password: string, mfaCode?: string, ip?: string) {
    if (typeof email !== 'string' || typeof password !== 'string' || password.length > 256 || email.length > 254) {
      throw new UnauthorizedException('INVALID_ADMIN_CREDENTIALS');
    }
    const admin = Array.from(this.store.adminUsers.values()).find(
      (a) => a.email.toLowerCase() === email.trim().toLowerCase(),
    );
    if (!admin || !admin.isActive) {
      throw new UnauthorizedException('INVALID_ADMIN_CREDENTIALS');
    }

    if (admin.lockedUntilMs && Date.now() < admin.lockedUntilMs) {
      throw new ForbiddenException('ADMIN_ACCOUNT_TEMPORARILY_LOCKED');
    }

    const valid = verifyPasswordArgon2id(password, admin.passwordHash);
    if (!valid) {
      admin.failedLoginCount += 1;
      if (admin.failedLoginCount >= 5) {
        admin.lockedUntilMs = Date.now() + 15 * 60_000;
      }
      this.store.createAuditLog({
        adminUserId: admin.id,
        adminEmail: admin.email,
        actorType: 'admin',
        action: 'ADMIN_LOGIN_FAILED',
        targetType: 'admin_user',
        targetId: admin.id,
        ipAddress: ip,
      });
      throw new UnauthorizedException('INVALID_ADMIN_CREDENTIALS');
    }

    if (admin.mfaEnabled && admin.mfaSecret) {
      if (!mfaCode || !verifyTotpCode(admin.mfaSecret, String(mfaCode))) {
        // Wrong codes count toward the lockout too, so the 6-digit code cannot be brute-forced.
        if (mfaCode) {
          admin.failedLoginCount += 1;
          if (admin.failedLoginCount >= 5) admin.lockedUntilMs = Date.now() + 15 * 60_000;
        }
        throw new BadRequestException('MFA_CODE_REQUIRED_OR_INVALID');
      }
    }

    admin.failedLoginCount = 0;
    admin.lockedUntilMs = undefined;
    admin.lastLoginAt = new Date().toISOString();

    const accessToken = this.jwt.sign(
      { sub: admin.id, typ: 'admin', role: admin.role, email: admin.email },
      { secret: this.jwtSecret, expiresIn: '4h' },
    );

    this.store.createAuditLog({
      adminUserId: admin.id,
      adminEmail: admin.email,
      actorType: 'admin',
      action: 'ADMIN_LOGIN_SUCCESS',
      targetType: 'admin_user',
      targetId: admin.id,
      ipAddress: ip,
    });

    return {
      accessToken,
      admin: {
        id: admin.id,
        email: admin.email,
        name: admin.name,
        role: admin.role,
        mfaEnabled: admin.mfaEnabled,
      },
    };
  }
}
