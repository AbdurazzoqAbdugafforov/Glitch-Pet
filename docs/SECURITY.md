# GLITCH PET — Security Architecture

## 1. Telegram Mini App Authentication
- Validates `initData` strictly server-side using HMAC-SHA256 with secret key `HMAC_SHA256("WebAppData", TELEGRAM_BOT_TOKEN)`.
- Uses `crypto.timingSafeEqual` for constant-time hash comparison.
- Enforces `auth_date` expiration (`INIT_DATA_MAX_AGE_SECONDS=3600`) and rejects future clock skew (`>60s`).
- Deduplicates `initData` hashes to mitigate short-window replay attacks.
- Client-supplied user IDs, balances, XP, and energy values are NEVER trusted.

## 2. Immutable Double-Entry Ledger & Concurrency Control
- Every currency balance mutation (`SPARK`, `DNA`, `GIFT_CREDITS`) flows exclusively through `LedgerService` with:
  - Per-wallet atomic mutex / PostgreSQL row-level locking (`SELECT ... FOR UPDATE`).
  - Unique `idempotencyKey` constraint preventing replay and duplicate payouts.
  - Strict non-negative balance invariants (`available >= 0`, `reserved >= 0`).
- Gift redemptions atomically **reserve** SPARK before creating the Telegram Stars invoice, **capture** on verified `sendGift` success, and automatically **release** + initiate `refundStarPayment` on delivery failure.

## 3. Payment & Webhook Security
- Telegram webhook verifies `X-Telegram-Bot-Api-Secret-Token` against `TELEGRAM_WEBHOOK_SECRET`.
- `successful_payment` deduplicates on `telegram_payment_charge_id` so duplicate Telegram retries never double-deliver gifts or double-deduct SPARK.
- Sponsor & Ad provider webhooks validate `X-GlitchPet-Signature` (HMAC-SHA256) and deduplicate on unique `conversionId`.
- Sandbox payment confirmation endpoint (`/v1/sandbox/payments/:id/confirm`) is blocked in production (`NODE_ENV=production` & `SANDBOX_MODE !== 'true'`).

## 4. Admin Security & RBAC
- Passwords hashed with RFC 9106 **Argon2id** (`m=19456, t=2, p=1`).
- Brute-force lockout after 5 failed attempts (15-minute cooldown).
- Optional RFC 6238 TOTP MFA verification.
- 5 strict roles (`SUPER_ADMIN`, `ADMIN`, `MODERATOR`, `FINANCE_MANAGER`, `SUPPORT_AGENT`) enforced via `@RequirePermission(...)`.
- All moderation, economy config changes, manual fulfillments, and ledger balance adjustments require a reason and write to `audit_logs`.
