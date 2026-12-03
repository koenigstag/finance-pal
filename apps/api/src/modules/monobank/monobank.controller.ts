import { Controller } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { monobankContract } from '@ft/shared-contracts';
import { CurrentUser, type RequestUser } from '../_core/authn/request-user';
import { requireUser } from '../_core/authn/require-user';
import { currencyAlpha, fromMinorUnits } from './currency-codes';
import { MonobankService, type ConnectionWithAccounts } from './monobank.service';

function toDto({ connection, accounts }: ConnectionWithAccounts) {
  return {
    id: connection.id,
    groupId: connection.groupId,
    userId: connection.userId,
    clientName: connection.clientName,
    status: connection.status,
    lastError: connection.lastError,
    syncRequestedAt: connection.syncRequestedAt?.toISOString() ?? null,
    createdAt: connection.createdAt.toISOString(),
    accounts: accounts.map((account) => ({
      id: account.id,
      kind: account.kind,
      name: account.name,
      currency: currencyAlpha(account.currencyCode),
      balance: `${account.balance < 0 ? '-' : ''}${fromMinorUnits(account.balance, account.currencyCode)}`,
      accountId: account.accountId,
      createdAccount: account.createdAccount,
      closed: account.closed,
      syncedFrom: account.syncedFrom?.toISOString() ?? null,
      syncedUntil: account.syncedUntil?.toISOString() ?? null,
      historyFrom: account.historyFrom?.toISOString() ?? null,
    })),
  };
}

@Controller()
export class MonobankController {
  constructor(private readonly monobank: MonobankService) {}

  @TsRestHandler(monobankContract.list)
  list(@CurrentUser() user?: RequestUser) {
    return tsRestHandler(monobankContract.list, async ({ params }) => {
      const connections = await this.monobank.list(requireUser(user).id, params.groupId);
      return { status: 200 as const, body: { available: this.monobank.available, connections: connections.map(toDto) } };
    });
  }

  @TsRestHandler(monobankContract.connect)
  connect(@CurrentUser() user?: RequestUser) {
    return tsRestHandler(monobankContract.connect, async ({ params, body }) => {
      const connected = await this.monobank.connect(requireUser(user).id, params.groupId, body.token);
      return { status: 201 as const, body: toDto(connected) };
    });
  }

  @TsRestHandler(monobankContract.link)
  link(@CurrentUser() user?: RequestUser) {
    return tsRestHandler(monobankContract.link, async ({ params, body }) => {
      const linked = await this.monobank.link(requireUser(user).id, params.groupId, params.connectionId, body.accounts);
      return { status: 200 as const, body: toDto(linked) };
    });
  }

  @TsRestHandler(monobankContract.sync)
  sync(@CurrentUser() user?: RequestUser) {
    return tsRestHandler(monobankContract.sync, async ({ params }) => {
      const requested = await this.monobank.requestSync(requireUser(user).id, params.groupId, params.connectionId);
      return { status: 202 as const, body: toDto(requested) };
    });
  }

  @TsRestHandler(monobankContract.replaceToken)
  replaceToken(@CurrentUser() user?: RequestUser) {
    return tsRestHandler(monobankContract.replaceToken, async ({ params, body }) => {
      const replaced = await this.monobank.replaceToken(requireUser(user).id, params.groupId, params.connectionId, body.token);
      return { status: 200 as const, body: toDto(replaced) };
    });
  }

  @TsRestHandler(monobankContract.remove)
  remove(@CurrentUser() user?: RequestUser) {
    return tsRestHandler(monobankContract.remove, async ({ params }) => {
      const removed = await this.monobank.remove(requireUser(user).id, params.groupId, params.connectionId);
      return { status: 200 as const, body: toDto(removed) };
    });
  }
}
