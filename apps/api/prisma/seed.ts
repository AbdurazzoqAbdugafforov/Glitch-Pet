import { PrismaClient, AdminRoleCode, CurrencyCode, GiftCategory, GiftFulfillmentMode, MissionType, MissionVerificationMethod, PetRarity } from '@prisma/client';
import { argon2id } from '@noble/hashes/argon2';
import { randomBytes } from 'node:crypto';
import { DEFAULT_ECONOMY_CONFIG, ROLE_PERMISSIONS } from '@glitch-pet/shared';

const prisma = new PrismaClient();

function hashPasswordArgon2id(password: string): string {
  const salt = randomBytes(16);
  const hash = argon2id(password, salt, { t: 2, m: 19456, p: 1, dkLen: 32 });
  return `argon2id$v=19$m=19456,t=2,p=1$${salt.toString('base64')}$${Buffer.from(hash).toString('base64')}`;
}

async function main() {
  console.log('[Seed] Seeding GLITCH PET PostgreSQL database...');

  // 1. Currencies
  for (const c of [
    { code: CurrencyCode.SPARK, name: 'SPARK', precision: 0 },
    { code: CurrencyCode.DNA, name: 'DNA Helix', precision: 0 },
    { code: CurrencyCode.GIFT_CREDITS, name: 'Gift Credits', precision: 0 },
  ]) {
    await prisma.currency.upsert({
      where: { code: c.code },
      update: {},
      create: c,
    });
  }

  // 2. Admin Roles & Permissions
  const roleDescriptions: Record<AdminRoleCode, string> = {
    SUPER_ADMIN: 'Full platform control including RBAC and financial overrides',
    ADMIN: 'Operations, missions, gifts, moderation, and economy tuning',
    MODERATOR: 'User moderation, fraud review, and mission oversight',
    FINANCE_MANAGER: 'Ledger auditing, balance adjustments, payments, and refunds',
    SUPPORT_AGENT: 'Read-only user, order, and payment investigation',
  };

  for (const roleCode of Object.values(AdminRoleCode)) {
    const role = await prisma.adminRole.upsert({
      where: { code: roleCode },
      update: { description: roleDescriptions[roleCode] },
      create: {
        code: roleCode,
        name: roleCode.replace(/_/g, ' '),
        description: roleDescriptions[roleCode],
      },
    });
    const perms = ROLE_PERMISSIONS[roleCode as keyof typeof ROLE_PERMISSIONS] ?? [];
    for (const perm of perms) {
      await prisma.adminPermission.upsert({
        where: { roleId_code: { roleId: role.id, code: perm } },
        update: {},
        create: { roleId: role.id, code: perm },
      });
    }
  }

  // 3. Seed Super Admin
  const superRole = await prisma.adminRole.findUniqueOrThrow({ where: { code: AdminRoleCode.SUPER_ADMIN } });
  const adminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@glitchpet.game';
  const adminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMe!GlitchPet2026';
  await prisma.adminUser.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      name: 'Principal Architect',
      passwordHash: hashPasswordArgon2id(adminPass),
      roleId: superRole.id,
      mfaEnabled: false,
    },
  });

  // 4. Versioned Economy Config
  await prisma.systemSetting.upsert({
    where: { key_version: { key: 'economy_config', version: 1 } },
    update: {},
    create: {
      key: 'economy_config',
      version: 1,
      valueJson: DEFAULT_ECONOMY_CONFIG as any,
      updatedBy: 'system',
    },
  });

  // 5. Pet Species
  const speciesList = [
    {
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
    },
    {
      slug: 'null-lynx',
      name: 'NullLynx',
      lore: 'Phases between memory addresses to strike before opponents render their next frame.',
      rarity: PetRarity.RARE,
      element: 'VOID',
      baseAttack: 26,
      baseDefense: 19,
      baseSpeed: 29,
      baseGlitchAffinity: 24,
      unlockDnaCost: 120,
    },
    {
      slug: 'hex-drake',
      name: 'HexDrake',
      lore: 'Armored in encrypted obsidian scales. Channels corrupted hex pulses across the arena.',
      rarity: PetRarity.EPIC,
      element: 'PLASMA',
      baseAttack: 34,
      baseDefense: 30,
      baseSpeed: 24,
      baseGlitchAffinity: 33,
      unlockDnaCost: 320,
    },
    {
      slug: 'aether-seraph',
      name: 'AetherSeraph',
      lore: 'A mythic singularity construct forged from pure consensus entropy and neon telemetry.',
      rarity: PetRarity.MYTHIC,
      element: 'AETHER',
      baseAttack: 48,
      baseDefense: 42,
      baseSpeed: 40,
      baseGlitchAffinity: 50,
      unlockDnaCost: 900,
    },
  ];

  for (const sp of speciesList) {
    await prisma.petSpecies.upsert({
      where: { slug: sp.slug },
      update: {},
      create: sp,
    });
  }

  // 6. Telegram Gifts Catalog
  const gifts = [
    {
      slug: 'tg-teddy-spark',
      telegramGiftId: '5170233102089322756',
      name: 'Cyber Bear',
      description: 'Official Telegram collectible gift delivered straight to your Telegram profile.',
      category: GiftCategory.COMMON,
      imageKey: 'cyber-bear',
      sparkPrice: 25000,
      starsCommission: 25,
      procurementCostStars: 15,
      fulfillmentMode: GiftFulfillmentMode.TELEGRAM_API,
      stock: 500,
    },
    {
      slug: 'tg-neon-heart',
      telegramGiftId: '5170145012310081615',
      name: 'Neon Pulse Heart',
      description: 'Rare animated Telegram gift with violet pulse sheen.',
      category: GiftCategory.RARE,
      imageKey: 'neon-heart',
      sparkPrice: 65000,
      starsCommission: 25,
      procurementCostStars: 25,
      fulfillmentMode: GiftFulfillmentMode.TELEGRAM_API,
      stock: 200,
    },
    {
      slug: 'tg-star-trophy',
      telegramGiftId: '5168103777563050263',
      name: 'Glitch Trophy',
      description: 'Epic arena champion Telegram gift. High prestige profile showcase.',
      category: GiftCategory.EPIC,
      imageKey: 'glitch-trophy',
      sparkPrice: 160000,
      starsCommission: 25,
      procurementCostStars: 50,
      fulfillmentMode: GiftFulfillmentMode.TELEGRAM_API,
      stock: 75,
    },
    {
      slug: 'tg-diamond-ring',
      telegramGiftId: null,
      name: 'Obsidian Diamond',
      description: 'Legendary limited collectible. Fulfilled via verified manual dispatch when Bot API stock is unavailable.',
      category: GiftCategory.LEGENDARY,
      imageKey: 'obsidian-diamond',
      sparkPrice: 420000,
      starsCommission: 25,
      procurementCostStars: 100,
      fulfillmentMode: GiftFulfillmentMode.MANUAL_FULFILLMENT,
      stock: 15,
    },
  ];

  for (const g of gifts) {
    const created = await prisma.gift.upsert({
      where: { slug: g.slug },
      update: {},
      create: {
        slug: g.slug,
        telegramGiftId: g.telegramGiftId,
        name: g.name,
        description: g.description,
        category: g.category,
        imageKey: g.imageKey,
        sparkPrice: g.sparkPrice,
        starsCommission: g.starsCommission,
        procurementCostStars: g.procurementCostStars,
        fulfillmentMode: g.fulfillmentMode,
      },
    });
    await prisma.giftInventory.upsert({
      where: { giftId: created.id },
      update: {},
      create: {
        giftId: created.id,
        totalStock: g.stock,
        remainingStock: g.stock,
      },
    });
  }

  // 7. Starter Missions
  const missions = [
    {
      code: 'daily_login',
      type: MissionType.DAILY,
      titleKey: 'missions.daily_login.title',
      descriptionKey: 'missions.daily_login.desc',
      titleFallback: 'Daily Neural Sync',
      descriptionFallback: 'Check in to Glitch Pet and synchronize your creature telemetry.',
      rewardAmount: 500,
      bonusDna: 5,
      verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
    },
    {
      code: 'daily_taps_50',
      type: MissionType.DAILY,
      titleKey: 'missions.daily_taps_50.title',
      descriptionKey: 'missions.daily_taps_50.desc',
      titleFallback: 'Charge the Core (50 Taps)',
      descriptionFallback: 'Execute 50 verified taps to harvest SPARK energy.',
      rewardAmount: 850,
      bonusDna: 8,
      verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
      verificationConfig: { minTaps: 50 },
    },
    {
      code: 'weekly_battles_3',
      type: MissionType.WEEKLY,
      titleKey: 'missions.weekly_battles_3.title',
      descriptionKey: 'missions.weekly_battles_3.desc',
      titleFallback: 'Arena Contender',
      descriptionFallback: 'Win 3 deterministic PvP battles in the Glitch Arena.',
      rewardAmount: 3500,
      bonusDna: 30,
      verificationMethod: MissionVerificationMethod.AUTOMATIC_GAME_STATE,
      verificationConfig: { minWins: 3 },
    },
    {
      code: 'sponsor_tg_channel',
      type: MissionType.SPONSORED,
      titleKey: 'missions.sponsor_tg_channel.title',
      descriptionKey: 'missions.sponsor_tg_channel.desc',
      titleFallback: 'Join Glitch Pet Official Channel',
      descriptionFallback: 'Verified server-side via Telegram getChatMember API.',
      rewardAmount: 2000,
      bonusDna: 15,
      verificationMethod: MissionVerificationMethod.TELEGRAM_CHANNEL_MEMBER,
      verificationConfig: { chatId: '@GlitchPetOfficial' },
    },
  ];

  for (const m of missions) {
    await prisma.mission.upsert({
      where: { code: m.code },
      update: {},
      create: m,
    });
  }

  console.log('[Seed] Completed successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
