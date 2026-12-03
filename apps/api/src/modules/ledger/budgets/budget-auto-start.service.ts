import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource, type QueryRunner } from 'typeorm';
import { createMigrationDataSource } from '@ft/api-database';
import { effectiveRates, type Rate } from '@ft/shared-contracts';
import { RealtimeEmitterService } from '../../realtime/realtime-emitter.service';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { AVERAGED_MONTHS, addMonths, monthOf, startOf, startingAmount, sumIn } from './budget-auto-start';
import { COPYABLE_LINES } from './budgets.service';

// Session-level advisory lock serializing runs across every instance of the API, as the recurring
// scheduler's does.
const LOCK_SQL = `SELECT pg_try_advisory_lock(hashtext('ft:budget-auto-start')) AS locked`;
const UNLOCK_SQL = `SELECT pg_advisory_unlock(hashtext('ft:budget-auto-start'))`;

// Groups whose budget hasn't been started for the month ($1) yet. An archived group takes no new
// money, and has no month to start.
const DUE_GROUPS_SQL = `
  SELECT g.id FROM groups g
  WHERE g.archived_at IS NULL
    AND (g.budget_started_month IS NULL OR g.budget_started_month < $1::date)
`;

// The same, for one group, under a row lock: another run may have got to it in the meantime.
const CLAIM_GROUP_SQL = `
  SELECT g.id FROM groups g
  WHERE g.id = $1
    AND g.archived_at IS NULL
    AND (g.budget_started_month IS NULL OR g.budget_started_month < $2::date)
  FOR UPDATE
`;

const MARK_STARTED_SQL = `UPDATE groups SET budget_started_month = $2::date WHERE id = $1`;

// Whether anybody has set the month up already, through the app, a copy or an assistant.
const HAS_LINES_SQL = `SELECT EXISTS (SELECT 1 FROM budgets WHERE group_id = $1 AND month = $2::date) AS "hasLines"`;

// The month before's lines ($2) that copy would copy, with what an expense category's amount is
// worked out by: its type, and the rates its creator keeps by hand.
const SOURCE_LINES_SQL = `
  SELECT b.category_id AS "categoryId",
         b.account_id AS "accountId",
         b.amount::text AS amount,
         b.currency_id AS "currencyId",
         b.created_by AS "createdBy",
         c.type::text AS "categoryType",
         (SELECT p.main_currency_id FROM profiles p WHERE p.id = b.created_by) AS "creatorCurrencyId",
         (SELECT p.exchange_rates FROM profiles p WHERE p.id = b.created_by) AS "creatorRates"
  ${COPYABLE_LINES}
    AND b.month = $2::date
  ORDER BY b.created_at, b.id
`;

// What went out to each top-level category, by currency: in the months averaged (from $2 until
// $3), and in the month being started ($3 until $4), which at its start is what's planned for it.
// A subcategory's money carries its parent's id in category_id, as the budget's own totals count it.
const EXPENSES_SQL = `
  SELECT t.category_id AS "categoryId",
         t.currency_id AS "currencyId",
         COALESCE(SUM(t.amount) FILTER (WHERE t.date < $3), 0)::text AS spent,
         COALESCE(SUM(t.amount) FILTER (WHERE t.date >= $3), 0)::text AS planned
  FROM transactions t
  WHERE t.group_id = $1
    AND t.deleted_at IS NULL
    AND t.type = 'expense'
    AND t.category_id IS NOT NULL
    AND t.date >= $2
    AND t.date < $4
  GROUP BY t.category_id, t.currency_id
`;

// Each line on its own, so it takes the amount worked out for it. A line the month has by now (a
// request beat the row lock to it) stays as it is.
const INSERT_LINE_SQL = `
  INSERT INTO budgets (group_id, month, category_id, account_id, amount, currency_id, created_by)
  VALUES ($1, $2::date, $3, $4, $5, $6, $7)
  ON CONFLICT DO NOTHING
  RETURNING id
`;

// The currencies the month before's lines of the groups due are in: the rates to have fresh.
const LINE_CURRENCIES_SQL = `
  SELECT DISTINCT cur.code
  FROM budgets b
  JOIN groups g ON g.id = b.group_id
  JOIN currencies cur ON cur.id = b.currency_id
  WHERE b.month = $2::date
    AND g.archived_at IS NULL
    AND (g.budget_started_month IS NULL OR g.budget_started_month < $1::date)
`;

const CURRENCY_CODES_SQL = `SELECT id, code FROM currencies`;

// Can this connection see and write every group's budget despite RLS? Only a table's owner, a
// superuser or a BYPASSRLS role can.
const BYPASSES_RLS_SQL = `
  SELECT (r.rolsuper OR r.rolbypassrls OR t.tableowner = current_user) AS bypasses
  FROM pg_roles r, pg_tables t
  WHERE r.rolname = current_user AND t.schemaname = 'public' AND t.tablename = 'budgets'
`;

interface SourceLine {
  categoryId: string | null;
  accountId: string | null;
  amount: string;
  currencyId: number;
  createdBy: string;
  categoryType: 'expense' | 'income' | null;
  creatorCurrencyId: number | null;
  creatorRates: Record<string, string> | null;
}

// A currency's rates as the provider quoted them, cached for a run; undefined without any.
type QuotedRates = { base: string; rates: Record<string, string> } | undefined;
type RatesFor = (code: string) => Promise<QuotedRates>;

interface CategoryExpense {
  categoryId: string;
  currencyId: number;
  spent: string;
  planned: string;
}

/**
 * Starts each group's budget for a month as it begins: the month before's lines are carried into
 * it, once, as copying a month in the app would carry them — what could still be budgeted, by
 * whoever set it, in its currency. An expense category's limit is brought to what's usually spent
 * on it, though: the average of the AVERAGED_MONTHS months before, or what's already planned for
 * the month where that's more (see startingAmount). An income, and what's put into a debt or
 * savings account, is an intention more than a measure, and keeps its amount.
 *
 * A month somebody already put a line into, before it began, is theirs and left as it is; so is
 * one emptied afterwards: each group's month is started once, and noted on the group
 * (budget_started_month). A group whose month before had no budget gets none either, so clearing a
 * month is how a group stops it.
 *
 * Months are counted in UTC: a group has no time zone of its own. Runs on its own connection as
 * the schema owner, bypassing RLS, as the recurring scheduler does, and for the same reasons: it
 * acts for no user, and the advisory lock keeps two runs from overlapping.
 */
@Injectable()
export class BudgetAutoStartService implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(BudgetAutoStartService.name);
  private dataSource!: DataSource;

  constructor(
    private readonly realtime: RealtimeEmitterService,
    private readonly rates: ExchangeRatesService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Two connections are enough: one holds the advisory lock, one starts groups in turn.
    this.dataSource = new DataSource({ ...createMigrationDataSource().options, extra: { max: 2 } });
    await this.dataSource.initialize();

    // As the recurring scheduler checks: an RLS-bound role would see no group due, forever.
    const [{ bypasses }] = await this.dataSource.query(BYPASSES_RLS_SQL);
    if (!bypasses) {
      await this.dataSource.destroy();
      throw new Error('Budget auto-start needs a connection that bypasses RLS (the schema owner) — set MIGRATION_DATABASE_URL');
    }
  }

  onApplicationBootstrap(): void {
    // A month that began while the app was down is started straight away. Not awaited, so the app
    // doesn't wait on it to take requests.
    void this.tick();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.dataSource?.isInitialized) {
      await this.dataSource.destroy();
    }
  }

  // Hourly is soon enough after midnight; a run with nothing due is a single query.
  @Cron(CronExpression.EVERY_HOUR, { name: 'budget-auto-start' })
  async tick(): Promise<void> {
    await this.startDue(monthOf(new Date()));
  }

  /** Starts `month` (its first day) for every group that hasn't had it started yet. */
  async startDue(month: string): Promise<void> {
    const due: { id: string }[] = await this.dataSource.query(DUE_GROUPS_SQL, [month]).catch((error) => {
      this.logger.error('Finding the budgets to start failed', error instanceof Error ? error.stack : error);
      return [];
    });
    if (due.length === 0) {
      return;
    }

    // Before the lock, so no provider is waited on under it.
    await this.warmRates(month);

    const lockRunner = this.dataSource.createQueryRunner();
    try {
      await lockRunner.connect();
      const [{ locked }] = await lockRunner.query(LOCK_SQL);
      if (!locked) {
        this.logger.debug('Another run holds the budget auto-start lock, skipping');
        return;
      }
      try {
        await this.startGroups(due, month);
      } finally {
        await lockRunner.query(UNLOCK_SQL);
      }
    } catch (error) {
      this.logger.error('Budget auto-start failed', error instanceof Error ? error.stack : error);
    } finally {
      await lockRunner.release();
    }
  }

  private async startGroups(due: { id: string }[], month: string): Promise<void> {
    const codes = new Map<number, string>(
      (await this.dataSource.query(CURRENCY_CODES_SQL)).map(({ id, code }: { id: number; code: string }) => [Number(id), code]),
    );
    const fetched = new Map<string, Promise<QuotedRates>>();
    const ratesFor: RatesFor = (code) => {
      let rates = fetched.get(code);
      if (!rates) {
        rates = this.fetchRates(code);
        fetched.set(code, rates);
      }
      return rates;
    };

    let started = 0;
    for (const { id } of due) {
      const added = await this.startGroup(id, month, codes, ratesFor);
      if (added.length > 0) {
        started++;
      }
      for (const lineId of added) {
        this.realtime.emitToGroupNow(id, { resourceType: 'Budget', resourceId: lineId, action: 'created', groupId: id });
      }
    }
    if (started > 0) {
      this.logger.log(`Started the ${month.slice(0, 7)} budget of ${started} group(s)`);
    }
  }

  // Each group in its own transaction: one that fails is logged and tried again on the next run,
  // without taking the others back.
  private async startGroup(
    groupId: string,
    month: string,
    codes: Map<number, string>,
    ratesFor: RatesFor,
  ): Promise<string[]> {
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const [claimed] = await runner.query(CLAIM_GROUP_SQL, [groupId, month]);
      if (!claimed) {
        await runner.commitTransaction();
        return [];
      }
      const [{ hasLines }] = await runner.query(HAS_LINES_SQL, [groupId, month]);
      const added = hasLines ? [] : await this.carryLines(runner, groupId, month, codes, ratesFor);
      await runner.query(MARK_STARTED_SQL, [groupId, month]);
      await runner.commitTransaction();
      return added;
    } catch (error) {
      if (runner.isTransactionActive) {
        await runner.rollbackTransaction();
      }
      this.logger.error(`Starting the budget of group ${groupId} failed`, error instanceof Error ? error.stack : error);
      return [];
    } finally {
      await runner.release();
    }
  }

  private async carryLines(
    runner: QueryRunner,
    groupId: string,
    month: string,
    codes: Map<number, string>,
    ratesFor: RatesFor,
  ): Promise<string[]> {
    const lines: SourceLine[] = await runner.query(SOURCE_LINES_SQL, [groupId, addMonths(month, -1)]);
    if (lines.length === 0) {
      return [];
    }
    const expenses: CategoryExpense[] = lines.some((line) => line.categoryType === 'expense')
      ? await runner.query(EXPENSES_SQL, [
          groupId,
          startOf(addMonths(month, -AVERAGED_MONTHS)),
          startOf(month),
          startOf(addMonths(month, 1)),
        ])
      : [];

    const added: string[] = [];
    for (const line of lines) {
      const amount =
        line.categoryType === 'expense' && line.categoryId
          ? await this.averagedAmount(line, expenses.filter((row) => row.categoryId === line.categoryId), codes, ratesFor)
          : line.amount;
      const [row] = await runner.query(INSERT_LINE_SQL, [
        groupId,
        month,
        line.categoryId,
        line.accountId,
        amount,
        line.currencyId,
        line.createdBy,
      ]);
      if (row) {
        added.push(row.id);
      }
    }
    return added;
  }

  // At the rates the line's creator sees: the provider's, and their own for a currency no provider
  // quotes — those are against their main currency, so they only count for a line in it.
  private async averagedAmount(
    line: SourceLine,
    expenses: CategoryExpense[],
    codes: Map<number, string>,
    ratesFor: RatesFor,
  ): Promise<string> {
    const currency = codes.get(Number(line.currencyId));
    if (!currency) {
      return line.amount;
    }
    const manual = Number(line.creatorCurrencyId) === Number(line.currencyId) ? line.creatorRates : null;
    const rates: Record<string, Rate> = effectiveRates(currency, await ratesFor(currency), manual);
    const valued = (pick: (row: CategoryExpense) => string) =>
      sumIn(
        currency,
        expenses.flatMap((row) => {
          const code = codes.get(Number(row.currencyId));
          return code ? [{ amount: pick(row), currency: code }] : [];
        }),
        rates,
      );
    return startingAmount({ amount: line.amount, spent: valued((row) => row.spent), planned: valued((row) => row.planned) });
  }

  // Read from the cache warmed before the lock; without any, only what needs no rate counts.
  private async fetchRates(code: string): Promise<QuotedRates> {
    try {
      const snapshot = await this.rates.getRates(code);
      return { base: snapshot.baseCode, rates: snapshot.rates };
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) {
        this.logger.warn(`Couldn't read ${code} rates: ${error instanceof Error ? error.message : error}`);
      }
      return undefined;
    }
  }

  // Never fails a run: without fresh rates, amounts are worked out at the cached ones.
  private async warmRates(month: string): Promise<void> {
    try {
      const rows: { code: string }[] = await this.dataSource.query(LINE_CURRENCIES_SQL, [month, addMonths(month, -1)]);
      await this.rates.warm(rows.map(({ code }) => code));
    } catch (error) {
      this.logger.warn(`Couldn't find which rates to warm: ${error instanceof Error ? error.message : error}`);
    }
  }
}
