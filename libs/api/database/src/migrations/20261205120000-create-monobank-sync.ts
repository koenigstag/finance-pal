import type { QueryRunner } from 'typeorm';
import type { Migration } from './migration.interface.js';

// Monobank sync: a member connects their monobank with the personal token from api.monobank.ua,
// chooses which of its cards and jars go to which of the group's accounts, and the API reads
// their statements from then on, recording what it finds there as that member.
//
// - monobank_connections: one per token in a group. The token is kept encrypted with the server's
//   BANK_TOKEN_KEY, since the API has to send it; it hangs off the member's place in the group, so
//   it goes when they leave.
// - monobank_accounts: the cards and jars the token sees, and which account of the group each one
//   is synced into (none: it isn't). Also how far its statement has been read.
// - monobank_statement_items: every statement line read, and the transaction it became. That's
//   how a line read twice isn't recorded twice, how a hold that disappears is taken back, and how
//   the two sides of a move between two synced accounts become one transfer.
async function up(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.query(`
    CREATE TABLE monobank_connections (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      group_id uuid NOT NULL,
      user_id uuid NOT NULL,
      -- Monobank's own id for the person, so one person's monobank is connected to a group once.
      client_id text NOT NULL,
      client_name text NOT NULL,
      -- AES-256-GCM under BANK_TOKEN_KEY: version, nonce, tag and ciphertext, base64url.
      token_encrypted text NOT NULL,
      -- active: syncing. token_invalid: monobank refused the token, so nothing more is tried until
      -- someone gives it a new one. failing: something else went wrong; it's tried again.
      status text NOT NULL DEFAULT 'active',
      last_error text,
      -- When the list of cards and jars, and their balances, was last read.
      accounts_refreshed_at timestamptz,
      -- Monobank answers one statement request a minute per token: the earliest the next may go.
      next_statement_at timestamptz NOT NULL DEFAULT now(),
      -- Someone pressed Sync now: every synced account is read again from this moment.
      sync_requested_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT chk_monobank_connections_status CHECK (status IN ('active', 'token_invalid', 'failing')),
      CONSTRAINT uq_monobank_connections_client UNIQUE (group_id, client_id),
      CONSTRAINT fk_monobank_connections_member FOREIGN KEY (group_id, user_id)
        REFERENCES group_members (group_id, user_id) ON DELETE CASCADE
    )
  `);

  await queryRunner.query(`
    CREATE TABLE monobank_accounts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      connection_id uuid NOT NULL REFERENCES monobank_connections (id) ON DELETE CASCADE,
      group_id uuid NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      -- Monobank's id for the card or jar.
      external_id text NOT NULL,
      kind text NOT NULL,
      -- "Black ·1234", or the jar's title.
      name text NOT NULL,
      -- ISO 4217 numeric, as monobank gives it (980 for UAH).
      currency_code smallint NOT NULL,
      -- Own money, in kopiykas (or cents): the balance less the credit limit.
      balance bigint NOT NULL,
      credit_limit bigint NOT NULL DEFAULT 0,
      -- The group's account it's synced into; NULL while it isn't.
      account_id uuid REFERENCES accounts (id) ON DELETE SET NULL,
      -- The account was made for it, so its opening balance is the sync's to keep right.
      created_account boolean NOT NULL DEFAULT false,
      opening_transaction_id uuid REFERENCES transactions (id) ON DELETE SET NULL,
      -- How far back its statement is to be read.
      history_from timestamptz,
      -- Everything from synced_from to synced_until has been read, except gap_from to gap_to,
      -- which a page cut short at 500 lines left to read.
      synced_from timestamptz,
      synced_until timestamptz,
      gap_from timestamptz,
      gap_to timestamptz,
      -- The balance it had when it was last read up to now: a different one means news.
      read_balance bigint,
      -- No longer among what the token sees: closed, or the jar broken.
      closed boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT chk_monobank_accounts_kind CHECK (kind IN ('card', 'jar')),
      CONSTRAINT uq_monobank_accounts_external UNIQUE (connection_id, external_id)
    )
  `);
  // An account takes one card or jar: two feeding it would count each other's money.
  await queryRunner.query(`
    CREATE UNIQUE INDEX uq_monobank_accounts_account ON monobank_accounts (account_id) WHERE account_id IS NOT NULL
  `);
  await queryRunner.query('CREATE INDEX idx_monobank_accounts_group ON monobank_accounts (group_id)');

  await queryRunner.query(`
    CREATE TABLE monobank_statement_items (
      monobank_account_id uuid NOT NULL REFERENCES monobank_accounts (id) ON DELETE CASCADE,
      -- Monobank's id for the line.
      item_id text NOT NULL,
      group_id uuid NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      -- What it was recorded as; NULL when it moved no money, or its transaction was deleted.
      transaction_id uuid REFERENCES transactions (id) ON DELETE SET NULL,
      time timestamptz NOT NULL,
      -- In the account's currency, kopiykas, negative for money going out.
      amount bigint NOT NULL,
      -- In the currency it was paid in, which for a purchase abroad isn't the account's.
      operation_amount bigint NOT NULL,
      currency_code smallint NOT NULL,
      -- The account's balance after it, credit limit included.
      balance bigint NOT NULL,
      -- Still a hold: the money is set aside, but the payment may yet be cancelled.
      hold boolean NOT NULL,
      mcc smallint NOT NULL,
      description text NOT NULL,
      PRIMARY KEY (monobank_account_id, item_id)
    )
  `);
  await queryRunner.query('CREATE INDEX idx_monobank_items_time ON monobank_statement_items (monobank_account_id, time)');
  await queryRunner.query('CREATE INDEX idx_monobank_items_description ON monobank_statement_items (group_id, lower(description))');
  await queryRunner.query('CREATE INDEX idx_monobank_items_transaction ON monobank_statement_items (transaction_id)');

  // Everyone in the group sees what's connected and to which accounts. A member who may record
  // money connects their own monobank; they, and the group's owners and admins, change and remove
  // it. The sync itself writes as the member who connected it.
  await queryRunner.query('ALTER TABLE monobank_connections ENABLE ROW LEVEL SECURITY');
  await queryRunner.query(`
    CREATE POLICY monobank_connections_select ON monobank_connections FOR SELECT USING (group_role(group_id) IS NOT NULL)
  `);
  await queryRunner.query(`
    CREATE POLICY monobank_connections_insert ON monobank_connections FOR INSERT
    WITH CHECK (can_write_group(group_id) AND user_id = app_current_user_id())
  `);
  await queryRunner.query(`
    CREATE POLICY monobank_connections_update ON monobank_connections FOR UPDATE
    USING (user_id = app_current_user_id() OR group_role(group_id) IN ('owner', 'admin'))
    WITH CHECK (user_id = app_current_user_id() OR group_role(group_id) IN ('owner', 'admin'))
  `);
  await queryRunner.query(`
    CREATE POLICY monobank_connections_delete ON monobank_connections FOR DELETE
    USING (user_id = app_current_user_id() OR group_role(group_id) IN ('owner', 'admin'))
  `);

  const managesAccount = `EXISTS (
    SELECT 1 FROM monobank_connections c
    WHERE c.id = monobank_accounts.connection_id AND c.group_id = monobank_accounts.group_id
      AND (c.user_id = app_current_user_id() OR group_role(c.group_id) IN ('owner', 'admin'))
  )`;
  await queryRunner.query('ALTER TABLE monobank_accounts ENABLE ROW LEVEL SECURITY');
  await queryRunner.query(`
    CREATE POLICY monobank_accounts_select ON monobank_accounts FOR SELECT USING (group_role(group_id) IS NOT NULL)
  `);
  await queryRunner.query(`CREATE POLICY monobank_accounts_insert ON monobank_accounts FOR INSERT WITH CHECK (${managesAccount})`);
  await queryRunner.query(
    `CREATE POLICY monobank_accounts_update ON monobank_accounts FOR UPDATE USING (${managesAccount}) WITH CHECK (${managesAccount})`,
  );
  await queryRunner.query(`CREATE POLICY monobank_accounts_delete ON monobank_accounts FOR DELETE USING (${managesAccount})`);

  const managesItem = `EXISTS (
    SELECT 1 FROM monobank_accounts a JOIN monobank_connections c ON c.id = a.connection_id
    WHERE a.id = monobank_statement_items.monobank_account_id AND a.group_id = monobank_statement_items.group_id
      AND (c.user_id = app_current_user_id() OR group_role(c.group_id) IN ('owner', 'admin'))
  )`;
  await queryRunner.query('ALTER TABLE monobank_statement_items ENABLE ROW LEVEL SECURITY');
  await queryRunner.query(`
    CREATE POLICY monobank_items_select ON monobank_statement_items FOR SELECT USING (group_role(group_id) IS NOT NULL)
  `);
  await queryRunner.query(`CREATE POLICY monobank_items_insert ON monobank_statement_items FOR INSERT WITH CHECK (${managesItem})`);
  await queryRunner.query(
    `CREATE POLICY monobank_items_update ON monobank_statement_items FOR UPDATE USING (${managesItem}) WITH CHECK (${managesItem})`,
  );
  await queryRunner.query(`CREATE POLICY monobank_items_delete ON monobank_statement_items FOR DELETE USING (${managesItem})`);

  // The scheduler acts for nobody until it knows whose connection is due: this tells it which are,
  // and as whom to read each one. Everything after that runs under RLS as that member.
  await queryRunner.query(`
    CREATE OR REPLACE FUNCTION monobank_due_connections(p_refresh_before timestamptz)
    RETURNS TABLE (id uuid, user_id uuid)
    LANGUAGE sql SECURITY DEFINER STABLE
    SET search_path = public, pg_temp
    AS $$
      SELECT c.id, c.user_id
      FROM monobank_connections c
      WHERE c.status <> 'token_invalid'
        AND (
          c.next_statement_at <= now()
          OR c.accounts_refreshed_at IS NULL
          OR c.accounts_refreshed_at < p_refresh_before
          OR c.accounts_refreshed_at < c.sync_requested_at
        )
      ORDER BY c.next_statement_at
    $$
  `);
}

async function down(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.query('DROP FUNCTION IF EXISTS monobank_due_connections(timestamptz)');
  // Each takes its policies, indexes and foreign keys along. What the sync recorded stays.
  await queryRunner.query('DROP TABLE IF EXISTS monobank_statement_items');
  await queryRunner.query('DROP TABLE IF EXISTS monobank_accounts');
  await queryRunner.query('DROP TABLE IF EXISTS monobank_connections');
}

export const createMonobankSync: Migration = {
  name: '20261205120000-create-monobank-sync',

  async up({ context: queryRunner }) {
    await up(queryRunner);
  },

  async down({ context: queryRunner }) {
    await down(queryRunner);
  },
};
