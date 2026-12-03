import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import { Account, Currency, MonobankAccount, MonobankConnection, MonobankStatementItem } from '@ft/api-database';
import type { MonobankLink } from '@ft/shared-contracts';
import { AbilityFactory } from '../_core/authz/ability.factory';
import { AccountsService } from '../ledger/accounts/accounts.service';
import { RealtimeEmitterService } from '../realtime/realtime-emitter.service';
import { currencyAlpha } from './currency-codes';
import { applyClientInfo, MonobankAccess } from './monobank-access';
import { MonobankApiError, type MonobankClientInfo } from './monobank-api';
import { HISTORY_MS } from './sync-plan';

export interface ConnectionWithAccounts {
  connection: MonobankConnection;
  accounts: MonobankAccount[];
}

/**
 * Connecting monobank to a group, and choosing where each of its cards and jars is synced. The
 * reading itself is MonobankSyncService's. Runs in the request's transaction, under RLS as the
 * caller, like every other route.
 */
@Injectable()
export class MonobankService {
  constructor(
    @InjectRepository(MonobankConnection) private readonly connections: Repository<MonobankConnection>,
    @InjectRepository(MonobankAccount) private readonly accounts: Repository<MonobankAccount>,
    @InjectRepository(MonobankStatementItem) private readonly items: Repository<MonobankStatementItem>,
    @InjectRepository(Account) private readonly groupAccounts: Repository<Account>,
    @InjectRepository(Currency) private readonly currencies: Repository<Currency>,
    private readonly access: MonobankAccess,
    private readonly abilities: AbilityFactory,
    private readonly accountsService: AccountsService,
    private readonly realtime: RealtimeEmitterService,
  ) {}

  get available(): boolean {
    return this.access.cipher !== null;
  }

  async list(userId: string, groupId: string): Promise<ConnectionWithAccounts[]> {
    // Also the 404 for a group the caller isn't in.
    await this.abilities.forGroup(userId, groupId);
    const connections = await this.connections.find({ where: { groupId }, order: { createdAt: 'ASC' } });
    return Promise.all(connections.map((connection) => this.withAccounts(connection)));
  }

  /** Connects the token's monobank to the group; its cards and jars come back, none synced yet. */
  @Transactional()
  async connect(userId: string, groupId: string, token: string): Promise<ConnectionWithAccounts> {
    const { ability } = await this.abilities.forGroup(userId, groupId);
    if (!ability.can('create', 'Transaction')) {
      throw new ForbiddenException('Only a member who records money can connect a bank');
    }
    const cipher = this.cipherOrFail();
    const info = await this.clientInfo(token);

    const existing = await this.connections.findOne({ where: { groupId, clientId: info.clientId } });
    if (existing) {
      throw new ConflictException(`${info.name}'s monobank is connected to this group already`);
    }

    const now = new Date();
    const connection = await this.connections.save(
      this.connections.create({
        groupId,
        userId,
        clientId: info.clientId,
        clientName: info.name,
        tokenEncrypted: cipher.encrypt(token),
        status: 'active',
        lastError: null,
        accountsRefreshedAt: now,
        nextStatementAt: now,
        syncRequestedAt: null,
      }),
    );
    await applyClientInfo(this.accounts, connection, info);
    this.announce(groupId, connection.id, 'created');
    return this.withAccounts(connection);
  }

  /**
   * Where each card and jar named is synced. A change starts it afresh: what it read before, and
   * recorded where it was synced, stays there.
   */
  @Transactional()
  async link(
    userId: string,
    groupId: string,
    connectionId: string,
    links: readonly { id: string; link: MonobankLink }[],
  ): Promise<ConnectionWithAccounts> {
    const connection = await this.manageable(userId, groupId, connectionId);
    const accounts = await this.accounts.find({ where: { connectionId } });
    const now = new Date();

    for (const { id, link } of links) {
      const account = accounts.find((candidate) => candidate.id === id);
      if (!account) {
        throw new NotFoundException('That card or jar isn\'t part of this connection');
      }
      if (link.kind === 'none') {
        if (account.accountId !== null) {
          await this.restart(account, { accountId: null, createdAccount: false, historyFrom: null });
        }
        continue;
      }

      const currency = await this.currencyOf(account);
      if (link.kind === 'account') {
        if (account.accountId === link.accountId) {
          continue;
        }
        const target = await this.groupAccounts.findOne({ where: { id: link.accountId, groupId } });
        if (!target) {
          throw new NotFoundException('Account not found');
        }
        if (target.archived) {
          throw new BadRequestException(`"${target.name}" is archived`);
        }
        if (target.currencyId !== currency.id) {
          throw new BadRequestException(`"${target.name}" isn't in ${currency.code}, as ${account.name} is`);
        }
        const taken = await this.accounts.findOne({ where: { accountId: target.id } });
        if (taken && taken.id !== account.id) {
          throw new BadRequestException(`"${target.name}" is synced from ${taken.name} already`);
        }
        // Its history is in the app already: synced from now on.
        await this.restart(account, { accountId: target.id, createdAccount: false, historyFrom: now });
        continue;
      }

      if (account.accountId !== null && account.createdAccount) {
        continue;
      }
      const { account: made } = await this.accountsService.create(userId, groupId, {
        type: account.kind === 'jar' ? 'savings' : 'regular',
        name: account.kind === 'jar' ? account.name : `monobank ${account.name}`,
        currencyId: currency.id,
      });
      await this.restart(account, {
        accountId: made.id,
        createdAccount: true,
        historyFrom: new Date(now.getTime() - HISTORY_MS),
      });
    }

    this.announce(groupId, connectionId, 'updated');
    return this.withAccounts(await this.connections.findOneOrFail({ where: { id: connection.id } }));
  }

  /** Every synced card and jar is read again from now, as soon as monobank allows. */
  @Transactional()
  async requestSync(userId: string, groupId: string, connectionId: string): Promise<ConnectionWithAccounts> {
    await this.manageable(userId, groupId, connectionId);
    await this.connections.update({ id: connectionId }, { syncRequestedAt: new Date() });
    this.announce(groupId, connectionId, 'updated');
    return this.withAccounts(await this.connections.findOneOrFail({ where: { id: connectionId } }));
  }

  /** A new token for the same monobank: the one that stopped working is replaced, and syncing goes on. */
  @Transactional()
  async replaceToken(userId: string, groupId: string, connectionId: string, token: string): Promise<ConnectionWithAccounts> {
    const connection = await this.manageable(userId, groupId, connectionId);
    const cipher = this.cipherOrFail();
    const info = await this.clientInfo(token);
    if (info.clientId !== connection.clientId) {
      throw new BadRequestException(`This token is ${info.name}'s, not ${connection.clientName}'s`);
    }
    await this.connections.update(
      { id: connectionId },
      {
        tokenEncrypted: cipher.encrypt(token),
        clientName: info.name,
        status: 'active',
        lastError: null,
        accountsRefreshedAt: new Date(),
      },
    );
    await applyClientInfo(this.accounts, connection, info);
    this.announce(groupId, connectionId, 'updated');
    return this.withAccounts(await this.connections.findOneOrFail({ where: { id: connectionId } }));
  }

  /** Disconnects: the token is forgotten; what the sync recorded, and the accounts it made, stay. */
  @Transactional()
  async remove(userId: string, groupId: string, connectionId: string): Promise<ConnectionWithAccounts> {
    const connection = await this.manageable(userId, groupId, connectionId);
    const removed = await this.withAccounts(connection);
    await this.connections.delete({ id: connectionId });
    this.announce(groupId, connectionId, 'deleted');
    return removed;
  }

  private async withAccounts(connection: MonobankConnection): Promise<ConnectionWithAccounts> {
    const accounts = await this.accounts.find({ where: { connectionId: connection.id }, order: { kind: 'ASC', createdAt: 'ASC' } });
    return { connection, accounts };
  }

  // Whoever connected it, and the group's owners and admins, may change it; everyone else in the
  // group may only look.
  private async manageable(userId: string, groupId: string, connectionId: string): Promise<MonobankConnection> {
    const { role } = await this.abilities.forGroup(userId, groupId);
    const connection = await this.connections.findOne({ where: { id: connectionId, groupId } });
    if (!connection) {
      throw new NotFoundException('Monobank connection not found');
    }
    if (connection.userId !== userId && role !== 'owner' && role !== 'admin') {
      throw new ForbiddenException('Only whoever connected it, or an owner or admin, can change a monobank connection');
    }
    return connection;
  }

  private cipherOrFail() {
    if (!this.access.cipher) {
      throw new ServiceUnavailableException("This server can't keep bank tokens: BANK_TOKEN_KEY isn't set");
    }
    return this.access.cipher;
  }

  private async clientInfo(token: string): Promise<MonobankClientInfo> {
    try {
      return await this.access.api.clientInfo(token);
    } catch (error) {
      if (error instanceof MonobankApiError) {
        if (error.kind === 'token') {
          throw new BadRequestException("Monobank doesn't accept this token");
        }
        throw new BadGatewayException(
          error.kind === 'rate' ? 'Monobank asks to wait a minute between requests; try again then' : error.message,
        );
      }
      throw new BadGatewayException("Monobank's answer couldn't be read");
    }
  }

  private async currencyOf(account: MonobankAccount): Promise<Currency> {
    const code = currencyAlpha(account.currencyCode);
    const currency = code ? await this.currencies.findOne({ where: { code } }) : null;
    if (!currency) {
      throw new BadRequestException(`${account.name} is in a currency the app doesn't have`);
    }
    return currency;
  }

  // A card or jar synced somewhere new, or nowhere: read afresh from where its history starts.
  private async restart(
    account: MonobankAccount,
    changes: Pick<MonobankAccount, 'accountId' | 'createdAccount' | 'historyFrom'>,
  ): Promise<void> {
    await this.items.delete({ monobankAccountId: account.id });
    await this.accounts.update(
      { id: account.id },
      {
        ...changes,
        openingTransactionId: null,
        syncedFrom: null,
        syncedUntil: null,
        gapFrom: null,
        gapTo: null,
        readBalance: null,
      },
    );
  }

  private announce(groupId: string, connectionId: string, action: 'created' | 'updated' | 'deleted'): void {
    this.realtime.emitToGroup(groupId, { resourceType: 'MonobankConnection', resourceId: connectionId, action, groupId });
  }
}
