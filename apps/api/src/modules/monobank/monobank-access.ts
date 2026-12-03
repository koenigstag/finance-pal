import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import type { MonobankAccount, MonobankConnection } from '@ft/api-database';
import type { Env } from '../_core/config/env.schema';
import { cardName, MonobankApi, type MonobankClientInfo } from './monobank-api';
import { TokenCipher } from './token-cipher';

/**
 * What talking to monobank takes: its API, and the cipher tokens are kept under. Without
 * BANK_TOKEN_KEY there's no cipher, and nobody can connect a bank.
 */
@Injectable()
export class MonobankAccess {
  private readonly logger = new Logger(MonobankAccess.name);
  readonly cipher: TokenCipher | null;
  readonly api: MonobankApi;

  constructor(config: ConfigService<Env, true>) {
    const key = config.get('BANK_TOKEN_KEY', { infer: true });
    this.cipher = key ? new TokenCipher(key) : null;
    this.api = new MonobankApi(config.get('MONOBANK_API_URL', { infer: true }));
    if (!this.cipher) {
      this.logger.log('No BANK_TOKEN_KEY configured — monobank sync is off');
    }
  }
}

/**
 * Brings a connection's cards and jars in line with what monobank lists now: new ones added, not
 * synced; names and balances updated; ones no longer listed marked closed. The links stay.
 */
export async function applyClientInfo(
  accounts: Repository<MonobankAccount>,
  connection: Pick<MonobankConnection, 'id' | 'groupId'>,
  info: MonobankClientInfo,
): Promise<void> {
  const existing = await accounts.find({ where: { connectionId: connection.id } });
  const listed = [
    ...info.accounts.map((card) => ({
      externalId: card.id,
      kind: 'card' as const,
      name: cardName(card),
      currencyCode: card.currencyCode,
      balance: card.balance - card.creditLimit,
      creditLimit: card.creditLimit,
    })),
    ...info.jars.map((jar) => ({
      externalId: jar.id,
      kind: 'jar' as const,
      name: jar.title.trim() || 'Jar',
      currencyCode: jar.currencyCode,
      balance: jar.balance,
      creditLimit: 0,
    })),
  ];

  for (const item of listed) {
    const known = existing.find((account) => account.externalId === item.externalId);
    if (known) {
      await accounts.update({ id: known.id }, { ...item, closed: false });
    } else {
      await accounts.save(accounts.create({ ...item, connectionId: connection.id, groupId: connection.groupId }));
    }
  }
  const gone = existing.filter((account) => !account.closed && !listed.some((item) => item.externalId === account.externalId));
  for (const account of gone) {
    await accounts.update({ id: account.id }, { closed: true });
  }
}
