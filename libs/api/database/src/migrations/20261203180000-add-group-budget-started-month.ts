import { TableColumn } from 'typeorm';
import type { QueryRunner } from 'typeorm';
import type { Migration } from './migration.interface.js';

// The last month a group's budget was started for (its first day): when a month begins, the
// scheduler carries the month before's lines into it, once, and notes the month here. A month
// somebody emptied afterwards, or set up themselves beforehand, is left as it is. Null for a group
// the scheduler hasn't come to yet.
//
// A group already here counts as started for the month this runs in: whatever its budget has for
// it was somebody's own doing, and lines turning up halfway through would be a surprise.
export const addGroupBudgetStartedMonth: Migration = {
  name: '20261203180000-add-group-budget-started-month',

  async up({ context: queryRunner }: { context: QueryRunner }) {
    await queryRunner.addColumn('groups', new TableColumn({ name: 'budget_started_month', type: 'date', isNullable: true }));
    // Months are counted in UTC, as the scheduler counts them.
    await queryRunner.query(`UPDATE groups SET budget_started_month = date_trunc('month', now() AT TIME ZONE 'UTC')::date`);
  },

  async down({ context: queryRunner }: { context: QueryRunner }) {
    await queryRunner.dropColumn('groups', 'budget_started_month');
  },
};
