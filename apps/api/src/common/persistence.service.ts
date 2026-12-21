import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import crypto from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { DEFAULT_ECONOMY_CONFIG } from '@glitch-pet/shared';
import { StoreService, disableWeakSponsorSecrets } from './store.service';

/**
 * PostgreSQL persistence for the in-memory StoreService.
 *
 * The game logic keeps running against the in-memory collections (fast, and
 * serialized by StoreService.withLock). This service:
 *   1. on boot, loads every persisted collection from Postgres into the store;
 *   2. every FLUSH_INTERVAL_MS, writes only the records that changed since the
 *      last flush (insert / update / delete) in a single transaction;
 *   3. flushes once more on shutdown (SIGTERM from `docker stop`).
 *
 * All data lives in one table, `glitch_store(collection, key, seq, data jsonb)`,
 * created automatically. Enabled with STORAGE_DRIVER=postgres + DATABASE_URL;
 * otherwise the store stays memory-only (local dev and tests).
 *
 * Runs as a single API instance: do not scale the api service horizontally.
 * During a rolling deploy (Render starts the new instance before stopping the old one)
 * the newest instance claims ownership in `glitch_owner`; an older instance then stops
 * writing, so it can never overwrite what the new one loaded.
 */

type Kind =
  /** Map<string, T>: key = map key. */
  | 'map'
  /** Set<string>: key = value. */
  | 'set'
  /** Array whose items have an `id`, newest first (`unshift`). Items may change. */
  | 'list-desc'
  /** Same as list-desc, but items never change once added: only new ids are written. */
  | 'log-desc'
  /** Array appended with `push`, keyed by position. */
  | 'list-asc';

/**
 * How collections merge with the defaults seeded in code when the database already has data:
 * - 'replace': the database copy replaces the seeded one entirely.
 * - 'merge':   database rows win per key, seeded keys missing from the database are kept
 *              (so gifts/missions/admins added in code later still appear).
 */
interface CollectionSpec {
  name: keyof StoreService & string;
  kind: Kind;
  onLoad: 'replace' | 'merge';
}

/** species, achievements and eggCatalog are code catalogs: never persisted, always from code. */
const COLLECTIONS: CollectionSpec[] = [
  { name: 'users', kind: 'map', onLoad: 'replace' },
  { name: 'usersByTelegramId', kind: 'map', onLoad: 'replace' },
  { name: 'usersByReferralCode', kind: 'map', onLoad: 'replace' },
  { name: 'wallets', kind: 'map', onLoad: 'replace' },
  { name: 'ledgerTransactions', kind: 'map', onLoad: 'replace' },
  { name: 'ledgerByIdempotency', kind: 'map', onLoad: 'replace' },
  { name: 'ledgerEntries', kind: 'log-desc', onLoad: 'replace' },
  { name: 'pets', kind: 'map', onLoad: 'replace' },
  { name: 'expeditions', kind: 'map', onLoad: 'replace' },
  { name: 'pendingBotReferrals', kind: 'map', onLoad: 'replace' },
  { name: 'missions', kind: 'map', onLoad: 'merge' },
  { name: 'missionCompletions', kind: 'log-desc', onLoad: 'replace' },
  { name: 'missionConversionIds', kind: 'set', onLoad: 'replace' },
  { name: 'sponsors', kind: 'map', onLoad: 'merge' },
  { name: 'adEvents', kind: 'map', onLoad: 'replace' },
  { name: 'referrals', kind: 'map', onLoad: 'replace' },
  { name: 'battles', kind: 'log-desc', onLoad: 'replace' },
  { name: 'userEggs', kind: 'map', onLoad: 'replace' },
  { name: 'gifts', kind: 'map', onLoad: 'merge' },
  { name: 'redemptions', kind: 'map', onLoad: 'replace' },
  { name: 'redemptionsByIdempotency', kind: 'map', onLoad: 'replace' },
  { name: 'starPayments', kind: 'map', onLoad: 'replace' },
  { name: 'starPaymentByChargeId', kind: 'map', onLoad: 'replace' },
  { name: 'notifications', kind: 'list-desc', onLoad: 'replace' },
  { name: 'claimedAchievements', kind: 'set', onLoad: 'replace' },
  { name: 'adminUsers', kind: 'map', onLoad: 'merge' },
  { name: 'auditLogs', kind: 'log-desc', onLoad: 'replace' },
  { name: 'fraudEvents', kind: 'map', onLoad: 'replace' },
  { name: 'economyVersions', kind: 'list-asc', onLoad: 'replace' },
  { name: 'usedInitDataHashes', kind: 'map', onLoad: 'replace' },
  { name: 'deletedCatalogIds', kind: 'set', onLoad: 'replace' },
];

const FLUSH_INTERVAL_MS = Number(process.env.STORE_FLUSH_INTERVAL_MS || 2000);
/** Rows per INSERT statement (Postgres caps bind parameters at 65535). */
const BATCH = 1000;

interface Row {
  collection: string;
  key: string;
  seq: number;
  data: string;
}

@Injectable()
export class PersistenceService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(PersistenceService.name);
  private pool?: Pool;
  private timer?: NodeJS.Timeout;
  private flushing?: Promise<void>;
  private nextSeq = 1;
  private readonly instanceId = `${process.env.RENDER_INSTANCE_ID || 'local'}:${crypto.randomBytes(6).toString('hex')}`;
  /** Set once a newer instance took over: from then on this one writes nothing. */
  private superseded = false;
  /** collection -> key -> JSON last written (for 'log-desc', just the key). */
  private saved = new Map<string, Map<string, string>>();
  /** collection -> key -> seq already assigned. */
  private seqs = new Map<string, Map<string, number>>();

  constructor(private readonly store: StoreService) {}

  get enabled(): boolean {
    return !!this.pool;
  }

  async onModuleInit() {
    const driver = (process.env.STORAGE_DRIVER || 'memory').toLowerCase();
    if (driver !== 'postgres') {
      this.logger.warn('STORAGE_DRIVER is not "postgres": data lives in memory only and is lost on restart.');
      return;
    }
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('STORAGE_DRIVER=postgres needs DATABASE_URL');

    this.pool = new Pool({ connectionString: url, max: 4 });
    this.pool.on('error', (err) => this.logger.error(`Postgres pool error: ${err.message}`));

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS glitch_store (
        collection TEXT        NOT NULL,
        key        TEXT        NOT NULL,
        seq        BIGINT      NOT NULL,
        data       JSONB       NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (collection, key)
      )`);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS glitch_owner (
        id         INT         PRIMARY KEY,
        instance   TEXT        NOT NULL,
        claimed_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    // Claim before loading: any write the old instance attempts after this point is refused.
    await this.pool.query(
      `INSERT INTO glitch_owner (id, instance) VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE SET instance = EXCLUDED.instance, claimed_at = now()`,
      [this.instanceId],
    );

    await this.load();
    // Write seeded defaults (first boot) and merged catalog rows right away.
    await this.flush();

    this.timer = setInterval(() => {
      this.flush().catch((err) => this.logger.error(`Flush failed: ${err?.message ?? err}`));
    }, FLUSH_INTERVAL_MS);
    this.timer.unref?.();
    this.logger.log(`Postgres persistence on (flush every ${FLUSH_INTERVAL_MS} ms).`);
  }

  async onApplicationShutdown() {
    if (!this.pool) return;
    if (this.timer) clearInterval(this.timer);
    try {
      if (!this.superseded) await this.flush();
      this.logger.log('Final flush to Postgres done.');
    } catch (err: any) {
      this.logger.error(`Final flush failed: ${err?.message ?? err}`);
    }
    await this.pool.end();
    this.pool = undefined;
  }

  // ==========================================================================
  // LOAD
  // ==========================================================================

  private async load() {
    const { rows } = await this.pool!.query<{ collection: string; key: string; seq: string; data: unknown }>(
      'SELECT collection, key, seq, data FROM glitch_store ORDER BY seq ASC',
    );
    if (rows.length === 0) {
      this.logger.log('Database is empty: starting from seeded defaults.');
      return;
    }

    const byCollection = new Map<string, typeof rows>();
    for (const r of rows) {
      const seq = Number(r.seq);
      if (seq >= this.nextSeq) this.nextSeq = seq + 1;
      if (!byCollection.has(r.collection)) byCollection.set(r.collection, []);
      byCollection.get(r.collection)!.push(r);
    }

    const s = this.store as any;
    for (const spec of COLLECTIONS) {
      const list = byCollection.get(spec.name) ?? [];
      if (spec.onLoad === 'merge' && list.length === 0) continue; // keep seeded defaults
      const seqMap = this.seqMapFor(spec.name);
      for (const r of list) seqMap.set(r.key, Number(r.seq));

      // Fill the existing containers in place, so any reference to them stays valid.
      switch (spec.kind) {
        case 'map': {
          const target: Map<string, unknown> = s[spec.name];
          if (spec.onLoad === 'replace') target.clear();
          for (const r of list) target.set(r.key, r.data);
          break;
        }
        case 'set': {
          const target: Set<string> = s[spec.name];
          target.clear();
          for (const r of list) target.add(r.key);
          break;
        }
        case 'list-desc':
        case 'log-desc': {
          // rows come in seq ASC; these arrays keep newest first.
          const target: unknown[] = s[spec.name];
          target.length = 0;
          for (let i = list.length - 1; i >= 0; i--) target.push(list[i].data);
          break;
        }
        case 'list-asc': {
          const target: unknown[] = s[spec.name];
          target.length = 0;
          for (const r of list) target.push(r.data);
          break;
        }
      }
    }

    // Everything just loaded is already in the database.
    for (const spec of COLLECTIONS) {
      const savedMap = this.savedMapFor(spec.name);
      for (const r of byCollection.get(spec.name) ?? []) {
        savedMap.set(r.key, spec.kind === 'log-desc' ? '' : JSON.stringify(r.data));
      }
    }

    // One-time migration: older databases persisted economy v2 with adRewardGiftCoins = 0.
    // Upgrade to the new default (5 Gift Coins per rewarded video) without clobbering future admin edits.
    const currentEco = this.store.economy;
    const alreadyMigrated = this.store.economyVersions.some((v) => v.updatedBy === 'system:ad_reward_5');
    if (
      currentEco &&
      !alreadyMigrated &&
      (currentEco.adRewardGiftCoins ?? 0) < DEFAULT_ECONOMY_CONFIG.adRewardGiftCoins
    ) {
      this.store.economyVersions.push({
        ...DEFAULT_ECONOMY_CONFIG,
        ...currentEco,
        adRewardGiftCoins: DEFAULT_ECONOMY_CONFIG.adRewardGiftCoins,
        version: Math.max(currentEco.version + 1, DEFAULT_ECONOMY_CONFIG.version),
        updatedAt: new Date().toISOString(),
        updatedBy: 'system:ad_reward_5',
      });
      this.logger.log(
        `Migrated persisted economy config: adRewardGiftCoins -> ${DEFAULT_ECONOMY_CONFIG.adRewardGiftCoins}.`,
      );
    }

    this.store.applyCatalogDeletions();
    this.store.removeDemoAdmins();

    const disabledSponsors = disableWeakSponsorSecrets(this.store.sponsors);
    if (disabledSponsors > 0) {
      this.logger.warn(`Disabled ${disabledSponsors} sponsor(s) using a weak webhook secret.`);
    }

    this.logger.log(`Loaded ${rows.length} records from Postgres.`);
  }

  // ==========================================================================
  // FLUSH
  // ==========================================================================

  /** Writes everything that changed since the last flush. Concurrent calls share one run. */
  public flush(): Promise<void> {
    if (!this.pool) return Promise.resolve();
    if (this.superseded) return Promise.reject(new Error('SUPERSEDED_BY_NEWER_INSTANCE'));
    if (this.flushing) return this.flushing.then(() => this.flush());
    this.flushing = this.doFlush().finally(() => {
      this.flushing = undefined;
    });
    return this.flushing;
  }

  private async doFlush() {
    // Snapshot synchronously (no awaits) so the diff is one consistent point in time.
    const upserts: Row[] = [];
    const deletes: { collection: string; key: string }[] = [];
    const commitSaved: (() => void)[] = [];

    for (const spec of COLLECTIONS) {
      const savedMap = this.savedMapFor(spec.name);
      const current = this.currentEntries(spec);
      const seen = new Set<string>();

      for (const [key, value] of current) {
        seen.add(key);
        let json: string;
        if (spec.kind === 'log-desc') {
          if (savedMap.has(key)) continue; // immutable once written
          json = JSON.stringify(value);
        } else {
          json = JSON.stringify(value ?? null);
          if (savedMap.get(key) === json) continue;
        }
        const seq = this.seqFor(spec, key);
        upserts.push({ collection: spec.name, key, seq, data: json });
        const marker = spec.kind === 'log-desc' ? '' : json;
        commitSaved.push(() => savedMap.set(key, marker));
      }

      for (const key of savedMap.keys()) {
        if (!seen.has(key)) {
          deletes.push({ collection: spec.name, key });
          commitSaved.push(() => {
            savedMap.delete(key);
            this.seqMapFor(spec.name).delete(key);
          });
        }
      }
    }

    if (upserts.length === 0 && deletes.length === 0) return;

    const client = await this.pool!.connect();
    try {
      await client.query('BEGIN');
      if (!(await this.stillOwner(client))) {
        await client.query('ROLLBACK');
        this.markSuperseded();
        throw new Error('SUPERSEDED_BY_NEWER_INSTANCE');
      }
      for (let i = 0; i < upserts.length; i += BATCH) {
        const chunk = upserts.slice(i, i + BATCH);
        const params: unknown[] = [];
        const values = chunk.map((r, j) => {
          params.push(r.collection, r.key, r.seq, r.data);
          const b = j * 4;
          return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}::jsonb, now())`;
        });
        await client.query(
          `INSERT INTO glitch_store (collection, key, seq, data, updated_at) VALUES ${values.join(',')}
           ON CONFLICT (collection, key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
          params,
        );
      }
      for (let i = 0; i < deletes.length; i += BATCH) {
        const chunk = deletes.slice(i, i + BATCH);
        await client.query(
          `DELETE FROM glitch_store WHERE (collection, key) IN (SELECT * FROM unnest($1::text[], $2::text[]))`,
          [chunk.map((d) => d.collection), chunk.map((d) => d.key)],
        );
      }
      await client.query('COMMIT');
      for (const fn of commitSaved) fn();
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err; // nothing marked saved: the next flush retries the same changes
    } finally {
      client.release();
    }
  }

  /** Locks the owner row until COMMIT, so ownership cannot change mid-write. */
  private async stillOwner(client: PoolClient): Promise<boolean> {
    const { rows } = await client.query<{ instance: string }>(
      'SELECT instance FROM glitch_owner WHERE id = 1 FOR UPDATE',
    );
    return rows[0]?.instance === this.instanceId;
  }

  private markSuperseded() {
    if (this.superseded) return;
    this.superseded = true;
    if (this.timer) clearInterval(this.timer);
    this.logger.warn('A newer API instance took over the database: this instance stops writing.');
  }

  /**
   * Current [key, value] pairs of a collection. For newest-first arrays they come
   * oldest first, so new items get increasing seq numbers in insertion order.
   */
  private currentEntries(spec: CollectionSpec): [string, unknown][] {
    const value = (this.store as any)[spec.name];
    switch (spec.kind) {
      case 'map':
        return Array.from((value as Map<string, unknown>).entries());
      case 'set':
        return Array.from(value as Set<string>, (k) => [k, true] as [string, unknown]);
      case 'list-desc':
      case 'log-desc': {
        const arr = value as { id: string }[];
        const out: [string, unknown][] = [];
        for (let i = arr.length - 1; i >= 0; i--) out.push([arr[i].id, arr[i]]);
        return out;
      }
      case 'list-asc':
        return (value as unknown[]).map((v, i) => [String(i), v] as [string, unknown]);
    }
  }

  private seqFor(spec: CollectionSpec, key: string): number {
    const seqMap = this.seqMapFor(spec.name);
    let seq = seqMap.get(key);
    if (seq === undefined) {
      seq = this.nextSeq++;
      seqMap.set(key, seq);
    }
    return seq;
  }

  private savedMapFor(name: string) {
    let m = this.saved.get(name);
    if (!m) this.saved.set(name, (m = new Map()));
    return m;
  }

  private seqMapFor(name: string) {
    let m = this.seqs.get(name);
    if (!m) this.seqs.set(name, (m = new Map()));
    return m;
  }
}
