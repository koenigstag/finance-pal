import { BadRequestException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { ServerInferRequest } from '@ts-rest/core';
import { Between, IsNull, Repository } from 'typeorm';
import { Transaction, TransactionType, type Account } from '@ft/api-database';
import type { externalContract } from '@ft/shared-contracts';
import type { RequestApiKey } from '../_core/authn/request-user';
import {
  TransactionsService,
  type TransactionIdempotency,
  type UpdateTransactionInput,
} from '../ledger/transactions/transactions.service';
import { ExternalLookupService } from './external-lookup.service';
import { hashIdempotencyKey, movementFingerprint } from './idempotency';
import { candidateWindow, paymentMatch, type PaymentCandidate } from './payment-match';
import { favouriteAccount, findAccount, namesCategory, resolveCategoryPair, transferDestAmount } from './references';

type CreateBody = ServerInferRequest<typeof externalContract.transactions.create>['body'];
type UpdateBody = ServerInferRequest<typeof externalContract.transactions.update>['body'];

export interface CreatedTransaction {
  transaction: Transaction;
  // An earlier request with the same idempotency key recorded it; this one recorded nothing.
  replayed: boolean;
  // It was already in the app, planned or entered by hand, and this request recorded the payment
  // onto it (see CreateOptions.settle) instead of recording a second one.
  settled: boolean;
}

export interface CreateOptions {
  /**
   * Before recording an expense or an income, look for it among what the account already has:
   * planned, or entered by hand (see paymentMatch). One that's there takes the payment, as Add now
   * would, instead of the money being counted twice. Only with an idempotency key, which it keeps.
   */
  settle?: boolean;
  // False to record without a push to the group (see TransactionsService.create).
  announce?: boolean;
}

/**
 * Who records: the member the transaction is recorded as, in their group, and the name it's
 * recorded from — an API key's, or a bank's for what a bank sync brings in.
 */
export type Recorder = Pick<RequestApiKey, 'userId' | 'groupId' | 'name'>;

/**
 * Turns an external request into what TransactionsService takes: names become ids, the currency
 * comes from the account, the date defaults to now. Everything else — permissions, validation,
 * balances, realtime updates — is TransactionsService's, exactly as for the web app.
 */
@Injectable()
export class ExternalTransactionsService {
  constructor(
    private readonly transactions: TransactionsService,
    private readonly lookup: ExternalLookupService,
    @InjectRepository(Transaction) private readonly stored: Repository<Transaction>,
  ) {}

  /**
   * With an idempotency key, a request repeating one the group has had answers with what that
   * one recorded, and records nothing — whether the transaction has been edited since, or deleted,
   * which a repeat mustn't undo. The same key asking for different money is refused instead.
   */
  async create(
    apiKey: Recorder,
    body: CreateBody,
    idempotencyKey?: string,
    options: CreateOptions = {},
  ): Promise<CreatedTransaction> {
    const { userId, groupId } = apiKey;
    let idempotency: TransactionIdempotency | undefined;
    if (idempotencyKey !== undefined) {
      idempotency = { key: hashIdempotencyKey(idempotencyKey), fingerprint: movementFingerprint(body) };
      const earlier = await this.recordedFor(groupId, idempotency.key);
      if (earlier) {
        if (earlier.idempotencyFingerprint !== idempotency.fingerprint) {
          throw new UnprocessableEntityException(
            'This idempotency key was already used for a different transaction; a new transaction needs a new key',
          );
        }
        return { transaction: earlier, replayed: true, settled: false };
      }
    }

    const accounts = await this.lookup.accountsOf(groupId);
    const account = findAccount(accounts, body.accountId, body.accountName, 'account') ?? favouriteAccount(accounts);

    let toAccountId: string | null = null;
    let destAmount: string | null = null;
    if (body.type === 'transfer') {
      const toAccount = findAccount(accounts, body.toAccountId, body.toAccountName, 'toAccount');
      if (!toAccount) {
        throw new BadRequestException('A transfer needs toAccountId or toAccountName');
      }
      assertTwoAccounts(account, toAccount);
      toAccountId = toAccount.id;
      destAmount = transferDestAmount(account, toAccount, body.destAmount);
    } else {
      assertNoTransferFields(body);
    }

    const pair = namesCategory(body) ? resolveCategoryPair(await this.lookup.categoriesOf(groupId), body.type, body) : {};
    const note = body.note?.trim();
    // The moment the request arrives, which for a notification is when the money moved.
    const at = body.date ? new Date(body.date) : new Date();

    if (options.settle && idempotency && body.type !== 'transfer') {
      const categoryId = pair.categoryId ?? null;
      const match = paymentMatch(await this.settleCandidates(groupId, account.id, body.type, at), {
        at,
        amount: body.amount,
        categoryId,
      });
      if (match) {
        const { transaction } = await this.transactions.settle(
          userId,
          groupId,
          match.id,
          { at, amount: body.amount, categoryId, subcategoryId: pair.subcategoryId ?? null, note: note || null },
          idempotency,
        );
        return { transaction, replayed: false, settled: true };
      }
    }

    const { transaction } = await this.transactions.create(
      userId,
      groupId,
      {
        type: body.type,
        date: at.toISOString(),
        amount: body.amount,
        // A transaction is recorded in its account's currency, as the app itself does.
        currencyId: account.currencyId,
        accountId: account.id,
        categoryId: pair.categoryId ?? null,
        subcategoryId: pair.subcategoryId ?? null,
        toAccountId,
        destAmount,
        note: note || undefined,
        source: apiKey.name,
      },
      idempotency,
      { announce: options.announce },
    );
    return { transaction, replayed: false, settled: false };
  }

  /**
   * What on the account might be the payment reported at `at`, for paymentMatch to choose among: of
   * its type, dated near enough, and not itself recorded for an idempotency key — a notification's,
   * which was a payment of its own. Locked until the request ends, so two notifications arriving
   * together can't both take the same one: the second waits, and then no longer finds it.
   */
  private settleCandidates(groupId: string, accountId: string, type: 'expense' | 'income', at: Date): Promise<PaymentCandidate[]> {
    const { from, to } = candidateWindow(at);
    return this.stored.find({
      select: { id: true, date: true, amount: true, categoryId: true, recurringRuleId: true },
      where: {
        groupId,
        accountId,
        type: type as TransactionType,
        idempotencyKey: IsNull(),
        date: Between(from, to),
      },
      order: { date: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
  }

  /**
   * The transaction an earlier request with this key recorded, deleted ones included. Duplicate
   * notifications arrive milliseconds apart, so two requests with one key are often in flight at
   * once: the lock makes the second wait until the first's transaction ends, and then find what it
   * recorded. It's transaction-scoped, so the request's own commit or rollback releases it; the
   * unique index on the key stays as the last word.
   */
  private async recordedFor(groupId: string, keyHash: string): Promise<Transaction | null> {
    await this.stored.query(`SELECT pg_advisory_xact_lock(hashtext('ft:idempotency'), hashtext($1))`, [
      `${groupId}:${keyHash}`,
    ]);
    return this.stored.findOne({ where: { groupId, idempotencyKey: keyHash }, withDeleted: true });
  }

  async update({ userId, groupId }: RequestApiKey, transactionId: string, body: UpdateBody): Promise<Transaction> {
    // Also the 404 for a transaction that isn't there, before any name is looked up.
    const { transaction: existing } = await this.transactions.get(userId, groupId, transactionId);
    const accounts = await this.lookup.accountsOf(groupId);
    const stored = (id: string) => accounts.find((candidate) => candidate.id === id) as Account;

    const patch: UpdateTransactionInput = {};
    const account = findAccount(accounts, body.accountId, body.accountName, 'account');
    const from = account ?? stored(existing.accountId);
    if (account) {
      patch.accountId = account.id;
      patch.currencyId = account.currencyId;
    }

    if (existing.type === 'transfer') {
      const toAccount = findAccount(accounts, body.toAccountId, body.toAccountName, 'toAccount');
      const to = toAccount ?? stored(existing.toAccountId as string);
      assertTwoAccounts(from, to);
      if (toAccount) {
        patch.toAccountId = toAccount.id;
      }
      // Unnamed while the pair of currencies holds, the received amount is left to the service to
      // keep, or to convert again if it's an estimate; sending the stored one back would make it
      // look typed. For another pair, it's worked out afresh (or refused, in one currency).
      const sameCurrencies =
        from.currencyId === stored(existing.accountId).currencyId &&
        to.currencyId === stored(existing.toAccountId as string).currencyId;
      if (body.destAmount !== undefined || !sameCurrencies) {
        patch.destAmount = transferDestAmount(from, to, body.destAmount);
      }
    } else {
      assertNoTransferFields(body);
    }

    if (namesCategory(body)) {
      const pair = resolveCategoryPair(await this.lookup.categoriesOf(groupId), existing.type, body, existing.categoryId);
      if (pair.categoryId !== undefined) {
        patch.categoryId = pair.categoryId;
      }
      if (pair.subcategoryId !== undefined) {
        patch.subcategoryId = pair.subcategoryId;
      }
    }
    if (body.amount !== undefined) {
      patch.amount = body.amount;
    }
    if (body.date !== undefined) {
      patch.date = body.date;
    }
    if (body.note !== undefined) {
      // An empty note clears it, as in the app's own API.
      patch.note = body.note.trim();
    }

    const { transaction } = await this.transactions.update(userId, groupId, transactionId, patch);
    return transaction;
  }
}

function assertTwoAccounts(from: { id: string }, to: { id: string }): void {
  if (from.id === to.id) {
    throw new BadRequestException('A transfer needs two different accounts');
  }
}

function assertNoTransferFields(body: { toAccountId?: string; toAccountName?: string; destAmount?: string }): void {
  if (body.toAccountId !== undefined || body.toAccountName !== undefined) {
    throw new BadRequestException('Only a transfer has a destination account');
  }
  if (body.destAmount !== undefined) {
    throw new BadRequestException('destAmount only applies to transfers');
  }
}
