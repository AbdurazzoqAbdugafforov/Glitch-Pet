# GLITCH PET — Collect. Evolve. Battle. Earn.

Production-grade Telegram Mini App Play-to-Earn Collectible Gaming Ecosystem with:
- **Telegram Mini App** (`apps/mini-app`) — React + TypeScript + Vite + Tailwind + Framer Motion + EN/UZ/RU localization + custom SVG Glitch Pets & Telegram Gifts
- **Backend API & Telegram Bot Webhook** (`apps/api`) — NestJS modular monolith, Prisma PostgreSQL 34-table schema, immutable double-entry ledger, official Telegram `initData` HMAC-SHA256 verification, Telegram Stars (`XTR`) payments (`createInvoiceLink`, `pre_checkout_query`, `successful_payment`, `refundStarPayment`), Telegram Gifts adapter (`getAvailableGifts`, `sendGift`), deterministic server-seeded PvP battles, missions, referrals, and anti-cheat fraud monitoring
- **Admin Web Console** (`apps/admin`) — Enterprise Operations & Finance dashboard with Argon2id auth, MFA support, 5-role RBAC, versioned economy config, audited ledger adjustments, gift order fulfillment, fraud review, and audit logs

---

## How the game works (v3)

- **Care for your pet.** Every pet has hunger, joy and energy that change over time (computed on the server from timestamps, no ticking). Feed, play, cuddle or put it to sleep. Mood = 40% hunger + 35% joy + 25% energy.
- **Send it on expeditions.** Four places from 30 min to 8 h. Each needs a pet level and energy; success chance depends on power and mood. A pet brings back SPARK, DNA, XP, sometimes Gift Coins (daily cap) and eggs. A happy pet earns up to ×1.2, a sad one ×0.6.
- **Grow.** Upgrade stats, evolve (needs level, DNA and mood ≥ 60), unlock species, hatch eggs, fight in the arena with the pet's own energy.
- **Telegram bot.** `/start` opens the game (and keeps the referral code), `/pet` shows pet status, `/stop` and `/notify` turn reminders off/on. The bot sends a message when a pet returns from an expedition and when a pet gets hungry (at most every 6 h). Set `BOT_REMINDERS=false` to turn the reminder loop off.
- **Gifts.** Gift Coins plus unlock requirements (friends, pet level, arena wins, streak) buy real Telegram gifts; the Stars delivery fee is paid in Telegram.

---

## Quick Start (Local Development — Sandbox Mode)

```bash
# 1. Install all workspace dependencies
npm install

# 2. Build shared package
npm run build --workspace=@glitch-pet/shared

# 3. Copy environment template
cp .env.example .env

# 4. Run API (4000) + Mini App (5173) + Admin Console (5174)
npm run dev
```

- **Mini App (Player)**: http://localhost:5173
- **Admin Console**: http://localhost:5174
  - Default Super Admin: `admin@glitchpet.game` / `ChangeMe!GlitchPet2026`
- **API Health**: http://localhost:4000/health

---

## Automated Tests

```bash
npm test
```

Runs 20 scenarios: ledger safety, concurrency, idempotency, payment webhooks, RBAC, anti-cheat, needs decay, expeditions, missions and the bot.

---

## Production Docker Deployment

```bash
# Configure real secrets in .env (set SANDBOX_MODE=false, GIFT_PROVIDER_MODE=telegram)
docker compose up -d --build

```

### Data storage

The API keeps game state in memory and, with `STORAGE_DRIVER=postgres` (set in `docker-compose.yml`),
saves it to PostgreSQL: it loads everything on boot, writes changes every 2 s (`STORE_FLUSH_INTERVAL_MS`),
writes right away after a Stars payment, and once more on shutdown. All of it lives in one table,
`glitch_store`, created automatically, so no migration step is needed. Run a single `api` instance.
With `STORAGE_DRIVER=memory` (local dev, tests) data is lost on restart.

Backup: `docker compose exec postgres pg_dump -U glitchpet glitchpet > backup.sql`

See also:
- [Security Architecture](docs/SECURITY.md)
- [API Reference](docs/API.md)
- [Database Architecture](docs/DATABASE.md)
