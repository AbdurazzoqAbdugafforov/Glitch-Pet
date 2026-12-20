import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { CurrencyCode } from '@glitch-pet/shared';
import {
  LedgerEntryRecord,
  LedgerTransactionRecord,
  StoreService,
  WalletRecord,
} from './store.service';

export interface LedgerMutationInput {
  idempotencyKey: string;
  userId: string;
  currency: CurrencyCode;
  type: string;
  amount: number; // positive integer
  source: string;
  destination: string;
  referenceId?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Immutable Double-Entry Ledger Service.
 * Every balance change MUST flow through this service inside a per-wallet atomic lock.
 * Guarantees:
 * - No negative available or reserved balances
 * - Idempotency key deduplication (prevents replay & double-credit/debit)
 * - Atomic reserve -> capture / release lifecycle for Gift Redemptions
 */
@Injectable()
export class LedgerService {
  constructor(private readonly store: StoreService) {}

  public async credit(input: LedgerMutationInput): Promise<{
    transaction: LedgerTransactionRecord;
    wallet: WalletRecord;
    idempotentReplay: boolean;
  }> {
    if (!Number.isInteger(input.amount) || input.amount <= 0) {
      throw new BadRequestException('Credit amount must be a positive integer');
    }

    return this.store.withLock(`wallet:${input.userId}:${input.currency}`, () => {
      const existingId = this.store.ledgerByIdempotency.get(input.idempotencyKey);
      if (existingId) {
        const tx = this.store.ledgerTransactions.get(existingId)!;
        const wallet = this.store.getWallet(input.userId, input.currency);
        return { transaction: tx, wallet, idempotentReplay: true };
      }

      const wallet = this.store.getWallet(input.userId, input.currency);
      wallet.available += input.amount;
      wallet.lifetimeEarned += input.amount;
      wallet.version += 1;
      wallet.updatedAt = new Date().toISOString();

      const tx = this.recordTx(input, wallet, input.amount, 0);
      return { transaction: tx, wallet, idempotentReplay: false };
    });
  }

  public async debit(input: LedgerMutationInput): Promise<{
    transaction: LedgerTransactionRecord;
    wallet: WalletRecord;
    idempotentReplay: boolean;
  }> {
    if (!Number.isInteger(input.amount) || input.amount <= 0) {
      throw new BadRequestException('Debit amount must be a positive integer');
    }

    return this.store.withLock(`wallet:${input.userId}:${input.currency}`, () => {
      const existingId = this.store.ledgerByIdempotency.get(input.idempotencyKey);
      if (existingId) {
        const tx = this.store.ledgerTransactions.get(existingId)!;
        const wallet = this.store.getWallet(input.userId, input.currency);
        return { transaction: tx, wallet, idempotentReplay: true };
      }

      const wallet = this.store.getWallet(input.userId, input.currency);
      if (wallet.available < input.amount) {
        throw new ConflictException(
          `INSUFFICIENT_${input.currency}: have ${wallet.available}, need ${input.amount}`,
        );
      }

      wallet.available -= input.amount;
      wallet.lifetimeSpent += input.amount;
      wallet.version += 1;
      wallet.updatedAt = new Date().toISOString();

      const tx = this.recordTx(input, wallet, -input.amount, 0);
      return { transaction: tx, wallet, idempotentReplay: false };
    });
  }

  /**
   * Atomically moves funds from `available` to `reserved` (for Gift Redemption).
   */
  public async reserve(input: LedgerMutationInput): Promise<{
    transaction: LedgerTransactionRecord;
    wallet: WalletRecord;
    idempotentReplay: boolean;
  }> {
    if (!Number.isInteger(input.amount) || input.amount <= 0) {
      throw new BadRequestException('Reserve amount must be a positive integer');
    }

    return this.store.withLock(`wallet:${input.userId}:${input.currency}`, () => {
      const existingId = this.store.ledgerByIdempotency.get(input.idempotencyKey);
      if (existingId) {
        const tx = this.store.ledgerTransactions.get(existingId)!;
        const wallet = this.store.getWallet(input.userId, input.currency);
        return { transaction: tx, wallet, idempotentReplay: true };
      }

      const wallet = this.store.getWallet(input.userId, input.currency);
      if (wallet.available < input.amount) {
        throw new ConflictException(
          `INSUFFICIENT_${input.currency}: have ${wallet.available}, need ${input.amount}`,
        );
      }

      wallet.available -= input.amount;
      wallet.reserved += input.amount;
      wallet.version += 1;
      wallet.updatedAt = new Date().toISOString();

      const tx = this.recordTx(input, wallet, -input.amount, input.amount);
      return { transaction: tx, wallet, idempotentReplay: false };
    });
  }

  /**
   * Captures reserved funds permanently once Telegram Gift delivery succeeds.
   */
  public async captureReserved(input: LedgerMutationInput): Promise<{
    transaction: LedgerTransactionRecord;
    wallet: WalletRecord;
    idempotentReplay: boolean;
  }> {
    return this.store.withLock(`wallet:${input.userId}:${input.currency}`, () => {
      const existingId = this.store.ledgerByIdempotency.get(input.idempotencyKey);
      if (existingId) {
        const tx = this.store.ledgerTransactions.get(existingId)!;
        const wallet = this.store.getWallet(input.userId, input.currency);
        return { transaction: tx, wallet, idempotentReplay: true };
      }

      const wallet = this.store.getWallet(input.userId, input.currency);
      if (wallet.reserved < input.amount) {
        throw new ConflictException('INSUFFICIENT_RESERVED_FUNDS');
      }

      wallet.reserved -= input.amount;
      wallet.lifetimeSpent += input.amount;
      wallet.version += 1;
      wallet.updatedAt = new Date().toISOString();

      const tx = this.recordTx(input, wallet, 0, -input.amount);
      return { transaction: tx, wallet, idempotentReplay: false };
    });
  }

  /**
   * Releases reserved funds back to `available` if Gift delivery fails or is cancelled.
   */
  public async releaseReserved(input: LedgerMutationInput): Promise<{
    transaction: LedgerTransactionRecord;
    wallet: WalletRecord;
    idempotentReplay: boolean;
  }> {
    return this.store.withLock(`wallet:${input.userId}:${input.currency}`, () => {
      const existingId = this.store.ledgerByIdempotency.get(input.idempotencyKey);
      if (existingId) {
        const tx = this.store.ledgerTransactions.get(existingId)!;
        const wallet = this.store.getWallet(input.userId, input.currency);
        return { transaction: tx, wallet, idempotentReplay: true };
      }

      const wallet = this.store.getWallet(input.userId, input.currency);
      if (wallet.reserved < input.amount) {
        throw new ConflictException('INSUFFICIENT_RESERVED_FUNDS');
      }

      wallet.reserved -= input.amount;
      wallet.available += input.amount;
      wallet.version += 1;
      wallet.updatedAt = new Date().toISOString();

      const tx = this.recordTx(input, wallet, input.amount, -input.amount);
      return { transaction: tx, wallet, idempotentReplay: false };
    });
  }

  public getUserWallets(userId: string) {
    return {
      SPARK: this.store.getWallet(userId, CurrencyCode.SPARK),
      DNA: this.store.getWallet(userId, CurrencyCode.DNA),
      GIFT_CREDITS: this.store.getWallet(userId, CurrencyCode.GIFT_CREDITS),
    };
  }

  public getUserHistory(userId: string, limit = 50) {
    return this.store.ledgerEntries
      .filter((e) => e.userId === userId)
      .slice(0, limit)
      .map((entry) => {
        const tx = this.store.ledgerTransactions.get(entry.transactionId);
        return {
          ...entry,
          type: tx?.type ?? 'UNKNOWN',
          source: tx?.source ?? '',
          destination: tx?.destination ?? '',
          referenceId: tx?.referenceId,
          status: tx?.status ?? 'COMMITTED',
        };
      });
  }

  private recordTx(
    input: LedgerMutationInput,
    wallet: WalletRecord,
    deltaAvailable: number,
    deltaReserved: number,
  ): LedgerTransactionRecord {
    const now = new Date().toISOString();
    const tx: LedgerTransactionRecord = {
      id: this.store.newId('ltx'),
      idempotencyKey: input.idempotencyKey,
      type: input.type,
      status: 'COMMITTED',
      currency: input.currency,
      amount: input.amount,
      source: input.source,
      destination: input.destination,
      referenceId: input.referenceId,
      metadata: input.metadata,
      createdAt: now,
    };
    this.store.ledgerTransactions.set(tx.id, tx);
    this.store.ledgerByIdempotency.set(tx.idempotencyKey, tx.id);

    const entry: LedgerEntryRecord = {
      id: this.store.newId('len'),
      transactionId: tx.id,
      walletId: wallet.id,
      userId: input.userId,
      currency: input.currency,
      deltaAvailable,
      deltaReserved,
      balanceAfter: wallet.available,
      createdAt: now,
    };
    this.store.ledgerEntries.unshift(entry);
    return tx;
  }
}
