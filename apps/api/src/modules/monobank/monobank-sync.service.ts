import { ForbiddenException, HttpException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { MonobankAccount, MonobankConnection, MonobankStatementItem, type MonobankConnectionStatus } from '@ft/api-database';
import { withRlsUser } from '../_core/rls/with-rls-user';
import { ExternalLookupService } from '../external/external-lookup.service';
import { RealtimeEmitterService } from '../realtime/realtime-emitter.service';
import { applyClientInfo, MonobankAccess } from './monobank-access';
import { MonobankApiError } from './monobank-api';
import { StatementImporter, type SyncedAccount } from './statement-importer';
import { nextRead, type AccountProgress } from './sync-plan';

const LOCK_SQL = `SELECT pg_try_advisory_lock(hashtext('ft:monobank-sync')) AS locked`;
const UNLOCK_SQL = `SELECT pg_advisory_unlock(hashtext('ft:monobank-sync'))`;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
// Monobank's limit is a request a minute per token, for each of its two functions.
const REQUEST_GAP_MS = MINUTE + SECOND;
// How often the list of cards and jars, with their balances, is read: a balance that moved is what
// says a statement has news.
const REFRESH_EVERY_MS = 5 * MINUTE;
// After an error other than the token: monobank down, or something the app refused.
const RETRY_AFTER_MS = 5 * MINUTE;
// After the member lost the right to record in the group: not worth asking every minute.
const FORBIDDEN_RETRY_MS = 60 * MINUTE;

interface ConnectionState {
  connection: MonobankConnection;
  synced: SyncedAccount[];
  progress: Map<string, AccountProgress>;
}

/**
 * Reads the statements of every connected monobank, a step at a time: every 20 seconds it looks at
 * which connections are due, and for each reads the list of cards and jars every few minutes, and
 * one window of one statement at most once a minute (see sync-plan for which). What it reads goes
 * through StatementImporter, as the member who connected it.
 *
 * Nothing waits on monobank inside a database transaction: what to read is worked out in one, the
 * request goes out, and what came back is recorded in another.
 */
@Injectable()
export class MonobankSyncService {
  private readonly logger = new Logger(MonobankSyncService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(MonobankConnection) private readonly connections: Repository<MonobankConnection>,
    @InjectRepository(MonobankAccount) private readonly accounts: Repository<MonobankAccount>,
    @InjectRepository(MonobankStatementItem) private readonly items: Repository<MonobankStatementItem>,
    private readonly access: MonobankAccess,
    private readonly importer: StatementImporter,
    private readonly lookup: ExternalLookupService,
    private readonly realtime: RealtimeEmitterService,
  ) {}

  @Cron('*/20 * * * * *', { name: 'monobank-sync' })
  async tick(): Promise<void> {
    if (!this.access.cipher) {
      return;
    }
    // Serializes ticks across every instance of the API, as the recurring scheduler does: two at
    // once would only trip monobank's limit.
    const lockRunner = this.dataSource.createQueryRunner();
    try {
      await lockRunner.connect();
      const [{ locked }] = await lockRunner.query(LOCK_SQL);
      if (!locked) {
        return;
      }
      try {
        const now = new Date();
        const due: { id: string; user_id: string }[] = await this.dataSource.query(
          'SELECT id, user_id FROM monobank_due_connections($1)',
          [new Date(now.getTime() - REFRESH_EVERY_MS)],
        );
        for (const { id, user_id: userId } of due) {
          await this.syncConnection(id, userId, new Date());
        }
      } finally {
        await lockRunner.query(UNLOCK_SQL);
      }
    } catch (error) {
      this.logger.error('Monobank sync tick failed', error instanceof Error ? error.stack : error);
    } finally {
      await lockRunner.release();
    }
  }

  /** One step of one connection: its list of cards and jars if that's due, then one statement read. */
  async syncConnection(connectionId: string, userId: string, now: Date): Promise<void> {
    const cipher = this.access.cipher;
    let state = await this.asMember(userId, () => this.load(connectionId));
    if (!state || !cipher) {
      return;
    }
    let token: string;
    try {
      token = cipher.decrypt(state.connection.tokenEncrypted);
    } catch {
      await this.mark(state.connection, {
        status: 'token_invalid',
        lastError: 'The token was kept under another BANK_TOKEN_KEY; give it again',
      });
      return;
    }

    if (refreshDue(state.connection, now)) {
      const { connection } = state;
      try {
        const info = await this.access.api.clientInfo(token);
        state = await this.asMember(userId, async () => {
          await applyClientInfo(this.accounts, connection, info);
          await this.connections.update({ id: connection.id }, { accountsRefreshedAt: now, clientName: info.name });
          return this.load(connectionId);
        });
        if (!state) {
          return;
        }
      } catch (error) {
        // Not asked again before the next refresh is due, whatever went wrong.
        await this.asMember(userId, () => this.connections.update({ id: connection.id }, { accountsRefreshedAt: now }));
        await this.failed(connection, error, now);
        return;
      }
    }

    if (state.connection.nextStatementAt > now) {
      return;
    }
    const progress = state.synced.map(({ account }) => state.progress.get(account.id) as AccountProgress);
    const read = nextRead(progress, now, state.connection.syncRequestedAt);
    if (!read) {
      // Nothing to read: looked at again in a minute, or when a balance moves.
      await this.mark(state.connection, { nextStatementAt: new Date(now.getTime() + MINUTE), ...healthy(state.connection) });
      return;
    }
    const synced = state.synced.find(({ account }) => account.id === read.accountId) as SyncedAccount;

    // Set before asking, so that nothing — a crash included — can ask again within the minute.
    await this.mark(state.connection, { nextStatementAt: new Date(now.getTime() + REQUEST_GAP_MS) });
    try {
      const lines = await this.access.api.statement(token, synced.account.externalId, read.from, read.to);
      const loaded = state;
      const outcome = await this.asMember(userId, async () => {
        const result = await this.importer.importPage(
          {
            connection: loaded.connection,
            synced,
            all: loaded.synced,
            progress: loaded.progress.get(synced.account.id) as AccountProgress,
          },
          read,
          lines,
          now,
        );
        await this.connections.update({ id: connectionId }, healthy(loaded.connection));
        return result;
      });
      if (outcome.recorded + outcome.updated + outcome.removed > 0) {
        this.logger.log(
          `Monobank ${read.kind} read of ${synced.account.id}: ${outcome.recorded} recorded, ${outcome.updated} updated, ${outcome.removed} taken back`,
        );
      }
      this.announce(loaded.connection);
    } catch (error) {
      await this.failed(state.connection, error, now);
    }
  }

  /** The connection, its synced cards and jars with the accounts they go to, and how far each is read. */
  private async load(connectionId: string): Promise<ConnectionState | null> {
    const connection = await this.connections.findOne({ where: { id: connectionId } });
    if (!connection) {
      return null;
    }
    const accounts = await this.accounts.find({ where: { connectionId } });
    const groupAccounts = await this.lookup.accountsOf(connection.groupId);
    const synced: SyncedAccount[] = [];
    for (const account of accounts) {
      if (account.accountId === null || account.closed) {
        continue;
      }
      const linked = groupAccounts.find((candidate) => candidate.id === account.accountId);
      if (!linked) {
        // The account it went to was deleted: nothing to sync into any more.
        await this.accounts.update({ id: account.id }, { accountId: null, createdAccount: false });
        continue;
      }
      if (!linked.archived) {
        synced.push({ account, linked });
      }
    }

    const holds: { id: string; oldest: Date }[] =
      synced.length === 0
        ? []
        : await this.items
            .createQueryBuilder('i')
            .select('i.monobank_account_id', 'id')
            .addSelect('min(i.time)', 'oldest')
            .where({ monobankAccountId: In(synced.map(({ account }) => account.id)), hold: true })
            .groupBy('i.monobank_account_id')
            .getRawMany();
    const progress = new Map(
      synced.map(({ account }): [string, AccountProgress] => [
        account.id,
        {
          id: account.id,
          balance: account.balance,
          historyFrom: account.historyFrom,
          syncedFrom: account.syncedFrom,
          syncedUntil: account.syncedUntil,
          gapFrom: account.gapFrom,
          gapTo: account.gapTo,
          readBalance: account.readBalance,
          oldestHold: holds.find((hold) => hold.id === account.id)?.oldest ?? null,
        },
      ]),
    );
    return { connection, synced, progress };
  }

  private async failed(connection: MonobankConnection, error: unknown, now: Date): Promise<void> {
    if (error instanceof MonobankApiError && error.kind === 'rate') {
      await this.mark(connection, { nextStatementAt: new Date(now.getTime() + REQUEST_GAP_MS) });
      return;
    }
    if (error instanceof MonobankApiError && error.kind === 'token') {
      await this.mark(connection, { status: 'token_invalid', lastError: error.message });
      return;
    }
    const forbidden = error instanceof ForbiddenException;
    const message =
      error instanceof MonobankApiError || error instanceof HttpException
        ? error.message
        : `Something went wrong while syncing: ${(error as Error)?.message ?? error}`;
    if (!(error instanceof MonobankApiError) && !forbidden) {
      this.logger.error(`Monobank sync of ${connection.id} failed`, error instanceof Error ? error.stack : error);
    }
    await this.mark(connection, {
      status: 'failing',
      lastError: message,
      nextStatementAt: new Date(now.getTime() + (forbidden ? FORBIDDEN_RETRY_MS : RETRY_AFTER_MS)),
    });
  }

  private async mark(
    connection: MonobankConnection,
    changes: Partial<Pick<MonobankConnection, 'status' | 'lastError' | 'nextStatementAt'>>,
  ): Promise<void> {
    await this.asMember(connection.userId, () => this.connections.update({ id: connection.id }, changes));
    if (changes.status !== undefined && (changes.status !== connection.status || changes.lastError !== connection.lastError)) {
      this.announce(connection);
    }
  }

  private announce(connection: MonobankConnection): void {
    this.realtime.emitToGroupNow(connection.groupId, {
      resourceType: 'MonobankConnection',
      resourceId: connection.id,
      action: 'updated',
      groupId: connection.groupId,
    });
  }

  private asMember<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    return withRlsUser(this.dataSource, userId, fn);
  }
}

function refreshDue(connection: MonobankConnection, now: Date): boolean {
  const refreshed = connection.accountsRefreshedAt;
  if (refreshed === null || now.getTime() - refreshed.getTime() >= REFRESH_EVERY_MS) {
    return true;
  }
  // Sync now reads the balances again too, as soon as monobank allows.
  return (
    connection.syncRequestedAt !== null &&
    refreshed < connection.syncRequestedAt &&
    now.getTime() - refreshed.getTime() >= REQUEST_GAP_MS
  );
}

// A read that went through clears whatever went wrong before.
function healthy(connection: MonobankConnection): { status?: MonobankConnectionStatus; lastError?: null } {
  return connection.status === 'active' && connection.lastError === null ? {} : { status: 'active', lastError: null };
}
