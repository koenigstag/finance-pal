import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { Account } from './account.entity.js';
import { GroupMember } from './group-member.entity.js';

// Sums from monobank are whole kopiykas (or cents) in bigint columns, which come back as strings;
// they're read as numbers, which holds them exactly well past any balance.
const minorUnits = {
  to: (value: number | null) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};

export type MonobankConnectionStatus = 'active' | 'token_invalid' | 'failing';
export type MonobankAccountKind = 'card' | 'jar';

// A member's monobank, connected to a group through their personal token. See the migration
// that creates it for what each table keeps.
@Entity('monobank_connections')
export class MonobankConnection {
  @PrimaryColumn({ type: 'uuid', default: () => 'gen_random_uuid()' })
  id!: string;

  @Column({ type: 'uuid', name: 'group_id' })
  groupId!: string;

  // Whoever connected it: the sync records as them.
  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @ManyToOne(() => GroupMember, { onDelete: 'CASCADE' })
  @JoinColumn([
    { name: 'group_id', referencedColumnName: 'groupId' },
    { name: 'user_id', referencedColumnName: 'userId' },
  ])
  member!: GroupMember;

  @Column({ type: 'text', name: 'client_id' })
  clientId!: string;

  @Column({ type: 'text', name: 'client_name' })
  clientName!: string;

  @Column({ type: 'text', name: 'token_encrypted' })
  tokenEncrypted!: string;

  @Column({ type: 'text', default: 'active' })
  status!: MonobankConnectionStatus;

  @Column({ type: 'text', name: 'last_error', nullable: true })
  lastError!: string | null;

  @Column({ type: 'timestamptz', name: 'accounts_refreshed_at', nullable: true })
  accountsRefreshedAt!: Date | null;

  @Column({ type: 'timestamptz', name: 'next_statement_at', default: () => 'now()' })
  nextStatementAt!: Date;

  @Column({ type: 'timestamptz', name: 'sync_requested_at', nullable: true })
  syncRequestedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}

// A card or jar a connection's token sees, and the account of the group it's synced into.
@Entity('monobank_accounts')
export class MonobankAccount {
  @PrimaryColumn({ type: 'uuid', default: () => 'gen_random_uuid()' })
  id!: string;

  @Column({ type: 'uuid', name: 'connection_id' })
  connectionId!: string;

  @ManyToOne(() => MonobankConnection, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'connection_id' })
  connection!: MonobankConnection;

  @Column({ type: 'uuid', name: 'group_id' })
  groupId!: string;

  @Column({ type: 'text', name: 'external_id' })
  externalId!: string;

  @Column({ type: 'text' })
  kind!: MonobankAccountKind;

  @Column({ type: 'text' })
  name!: string;

  // ISO 4217 numeric.
  @Column({ type: 'smallint', name: 'currency_code' })
  currencyCode!: number;

  // Own money in minor units: the balance less the credit limit.
  @Column({ type: 'bigint', transformer: minorUnits })
  balance!: number;

  @Column({ type: 'bigint', name: 'credit_limit', default: 0, transformer: minorUnits })
  creditLimit!: number;

  @Column({ type: 'uuid', name: 'account_id', nullable: true })
  accountId!: string | null;

  @ManyToOne(() => Account, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'account_id' })
  account!: Account | null;

  @Column({ type: 'boolean', name: 'created_account', default: false })
  createdAccount!: boolean;

  @Column({ type: 'uuid', name: 'opening_transaction_id', nullable: true })
  openingTransactionId!: string | null;

  @Column({ type: 'timestamptz', name: 'history_from', nullable: true })
  historyFrom!: Date | null;

  @Column({ type: 'timestamptz', name: 'synced_from', nullable: true })
  syncedFrom!: Date | null;

  @Column({ type: 'timestamptz', name: 'synced_until', nullable: true })
  syncedUntil!: Date | null;

  @Column({ type: 'timestamptz', name: 'gap_from', nullable: true })
  gapFrom!: Date | null;

  @Column({ type: 'timestamptz', name: 'gap_to', nullable: true })
  gapTo!: Date | null;

  @Column({ type: 'bigint', name: 'read_balance', nullable: true, transformer: minorUnits })
  readBalance!: number | null;

  @Column({ type: 'boolean', default: false })
  closed!: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}

// A statement line read from monobank, and the transaction it became.
@Entity('monobank_statement_items')
export class MonobankStatementItem {
  @PrimaryColumn({ type: 'uuid', name: 'monobank_account_id' })
  monobankAccountId!: string;

  @PrimaryColumn({ type: 'text', name: 'item_id' })
  itemId!: string;

  @Column({ type: 'uuid', name: 'group_id' })
  groupId!: string;

  @Column({ type: 'uuid', name: 'transaction_id', nullable: true })
  transactionId!: string | null;

  @Column({ type: 'timestamptz' })
  time!: Date;

  @Column({ type: 'bigint', transformer: minorUnits })
  amount!: number;

  @Column({ type: 'bigint', name: 'operation_amount', transformer: minorUnits })
  operationAmount!: number;

  @Column({ type: 'smallint', name: 'currency_code' })
  currencyCode!: number;

  @Column({ type: 'bigint', transformer: minorUnits })
  balance!: number;

  @Column({ type: 'boolean' })
  hold!: boolean;

  @Column({ type: 'smallint' })
  mcc!: number;

  @Column({ type: 'text' })
  description!: string;
}
