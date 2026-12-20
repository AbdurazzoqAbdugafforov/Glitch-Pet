# GLITCH PET — Database Architecture

Full PostgreSQL 16 schema is defined in `apps/api/prisma/schema.prisma` (34 normalized tables).

## Entity Groups
1. **Identity & Sessions**: `users`, `telegram_accounts`, `user_sessions`
2. **Creature Progression**: `pet_species`, `pets` (with needs snapshot: hunger, joy, energy, sleeping), `pet_upgrades`, `expeditions`
3. **Financial Ledger**: `currencies`, `wallets`, `ledger_transactions`, `ledger_entries`
4. **Missions & Ads**: `sponsors`, `sponsor_campaigns`, `missions`, `mission_completions`, `ad_events`, `ad_conversions`
5. **Social & Competitive**: `referrals`, `battles`, `battle_participants`, `leaderboards`, `achievements`, `user_achievements`
6. **Gift Shop & Stars**: `gifts`, `gift_inventory`, `gift_redemptions`, `star_payments`
7. **Governance & Trust**: `notifications`, `admin_roles`, `admin_permissions`, `admin_users`, `audit_logs`, `system_settings`, `fraud_events`

## Key Integrity Invariants
- All timestamps use PostgreSQL `TIMESTAMPTZ(3)` (UTC).
- Currency balances use `BIGINT` (`available`, `reserved`, `lifetimeEarned`, `lifetimeSpent`).
- Revenue metrics use `DECIMAL(12, 2)` / `DECIMAL(10, 4)`.
- Every balance mutation has a unique `idempotency_key` on `ledger_transactions`.
- Every Telegram Stars payment has a unique `telegram_payment_charge_id` on `star_payments`.
- Every mission conversion has a unique `conversion_id` on `mission_completions`.
