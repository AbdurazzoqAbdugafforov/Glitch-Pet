# GLITCH PET — REST API Reference

Base URL: `/v1`

## Authentication
- `POST /v1/auth/telegram` — Verify official Telegram Mini App `initData` and issue JWT.
- `POST /v1/auth/sandbox` — Local sandbox login (disabled in production).
- `POST /v1/auth/admin/login` — Admin Argon2id + optional TOTP MFA login.

## Player & Gameplay (`Bearer <playerToken>`)
- `GET /v1/users/me` — Profile, wallets, pets with projected needs (hunger / joy / energy / mood), expedition locations, check-in state and economy limits.
- `POST /v1/users/onboarding` — Mark onboarding complete.
- `PATCH /v1/users/settings` — Update `locale` (`en` | `uz` | `ru`), `displayName` or `botNotifications` (bot reminders on/off).
- `POST /v1/pets/:petId/feed` — Spend SPARK, +hunger, +XP. Fails with `PET_NOT_HUNGRY` when hunger ≥ 95.
- `POST /v1/pets/:petId/play` — +joy, +XP, costs pet energy. Cooldown → `PLAY_ON_COOLDOWN`; low energy → `PET_TOO_TIRED`.
- `POST /v1/pets/:petId/cuddle` — Small free joy boost (short cooldown, works while sleeping).
- `POST /v1/pets/:petId/sleep` — Body `{ sleeping: boolean }`. Sleeping regenerates energy faster and slows hunger.
- `GET /v1/expeditions` — Active and recent expeditions.
- `POST /v1/expeditions` — Body `{ petId, locationId }`. Sends a pet away (needs level + energy). Outcome is seeded on the server at start.
- `POST /v1/expeditions/:id/claim` — After it returns: SPARK, DNA, XP, maybe Gift Coins (daily cap) and an egg. Mood boosts rewards.
- `POST /v1/pets/:petId/upgrade` — Upgrade `attack | defense | speed | glitchAffinity`.
- `POST /v1/pets/:petId/evolve` — Spend DNA to evolve (needs level and mood ≥ `minMoodToEvolve`).
- `PATCH /v1/pets/:petId/rename` — Body `{ nickname }`.
- `POST /v1/pets/unlock` — Unlock a new species with DNA.
- `POST /v1/pets/:petId/skin` — Unlock or equip skin.
- `POST /v1/pets/:petId/activate` — Switch main pet.
- `GET /v1/eggs`, `POST /v1/eggs/buy`, `POST /v1/eggs/:eggId/hatch` — Egg shop and hatching.
- `POST /v1/game/checkin/claim` — 7-day check-in (day 7 = RARE egg; a missed day restarts at day 1).
- `GET /v1/achievements`, `POST /v1/achievements/:id/claim`
- `GET /v1/notifications`, `POST /v1/notifications/read-all`
- `GET /v1/ledger/history` — Immutable user ledger entries.

## Engagement & Monetization
- `GET /v1/missions` — List active Daily, Weekly, Sponsored, and Special Event missions.
- `POST /v1/missions/:id/verify` — Server-side verify & claim mission.
- `POST /v1/webhooks/sponsors/:sponsorId` — HMAC-signed sponsor conversion callback.
- `POST /v1/ads/rewarded/start` — Open a Monetag rewarded ad show; returns `{ provider, zoneId, ymid }`. Optional body `{ placement, targetId }`: `bonus` (default, SPARK + Gift Coins), `expedition_double` / `expedition_speedup` (expedition id), `energy` / `booster_full_energy` (pet id), `booster_turbo`. Each placement has its own daily limit; only `bonus` pays Gift Coins.
- `GET /v1/ads/rewarded/:ymid` — Status of that show (`PENDING` / `VERIFIED` / `REJECTED`).
- `GET /v1/ads/monetag/postback?secret=…&ymid={ymid}&event_type={event_type}&reward_event_type={reward_event_type}&estimated_price={estimated_price}&telegram_id={telegram_id}` — Monetag server postback; the only way rewards are granted in production.
- `POST /v1/ads/rewarded` — Sandbox only: reward without a provider.
- `GET /v1/referrals` — Unique Telegram deep link & qualified referral stats.
- `POST /v1/referrals/share` — `{messageId}` of a picture invite for `WebApp.shareMessage`, or null.
- `POST /v1/battles/fight` — Body `{ petId, tier, stance }`. Deterministic server-seeded battle; costs the pet's own energy, mood adds a small power bonus.
- `GET /v1/battles/history` — Recent battle logs.
- `GET /v1/leaderboard?category=power|spark|battles|referrals` — Season rankings.

## Telegram Gift Shop & Payments
- `GET /v1/gifts` — Gift catalog with SPARK price, 25 Stars commission, stock, and eligibility.
- `POST /v1/gifts/redeem` — Atomically reserve SPARK & generate Telegram Stars (`XTR`) invoice link.
- `GET /v1/gifts/orders` — User gift redemption history & statuses.
- `POST /v1/gifts/orders/:id/cancel` — Cancel `WAITING_FOR_STARS` order and release reserved SPARK.
- `POST /v1/telegram/webhook` — Official Telegram Bot webhook: payments (`pre_checkout_query`, `successful_payment`) and bot commands (`/start [ref_CODE]`, `/pet`, `/help`, `/stop`, `/notify`).

## Admin Console (`Bearer <adminToken>`, RBAC-enforced)
- `GET /v1/admin/overview`, `GET /v1/admin/users?q=`, `GET /v1/admin/users/:id`
- `PATCH /v1/admin/users/:id/status` — `{status, reason}`. `SUSPENDED` blocks sign-in, `RESTRICTED` only blocks gift redemption.
- `DELETE /v1/admin/users/:id` — `{reason}`. Permanent; refused with `USER_HAS_OPEN_ORDERS`. Money history and audit log are kept.
- `GET /v1/admin/economy`, `PATCH /v1/admin/economy`
- `GET /v1/admin/ledger`, `POST /v1/admin/ledger/adjust`
- `GET|POST /v1/admin/missions`, `PATCH|DELETE /v1/admin/missions/:id`, `PATCH /v1/admin/missions/:id/status`, `GET /v1/admin/missions/:id/channel` — `{problem}`, null when the bot can check subscriptions
- `GET|POST /v1/admin/sponsors`, `PATCH|DELETE /v1/admin/sponsors/:id` — the webhook secret is returned once, on creation.
- `GET|POST /v1/admin/gifts`, `PATCH|DELETE /v1/admin/gifts/:id`
- `GET /v1/admin/orders`, `POST /v1/admin/orders/:id/fulfill`, `POST /v1/admin/orders/:id/reject` — `{reason}`, refunds coins and Stars.
- `GET /v1/admin/ads`, `GET /v1/admin/payments`, `GET /v1/admin/fraud`, `PATCH /v1/admin/fraud/:id`
- `GET /v1/admin/roles`, `GET /v1/admin/audit`
