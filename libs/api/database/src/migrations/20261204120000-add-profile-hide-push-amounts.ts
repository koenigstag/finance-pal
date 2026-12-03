import type { QueryRunner } from 'typeorm';
import type { Migration } from './migration.interface.js';

// Notifications without the sums, for a lock screen others can see. A choice of the person's, not
// of a device, so it's kept on the profile: every device they have follows it. (Hiding amounts on
// screen is the other way round, per device, and lives in the browser.)
//
// The push target functions read it alongside the language, so they're redefined to return it.
// A function's result columns can't be changed in place, hence DROP and CREATE.
async function up(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.query('ALTER TABLE profiles ADD COLUMN hide_push_amounts boolean NOT NULL DEFAULT false');
  await createTargetFunctions(queryRunner, true);
}

async function down(queryRunner: QueryRunner): Promise<void> {
  await createTargetFunctions(queryRunner, false);
  await queryRunner.query('ALTER TABLE profiles DROP COLUMN hide_push_amounts');
}

async function createTargetFunctions(queryRunner: QueryRunner, withHideAmounts: boolean): Promise<void> {
  const columns = withHideAmounts
    ? 'subscription_id uuid, user_id uuid, endpoint text, p256dh text, auth text, language text, hide_amounts boolean'
    : 'subscription_id uuid, user_id uuid, endpoint text, p256dh text, auth text, language text';
  const select = withHideAmounts
    ? "s.id, s.user_id, s.endpoint, s.p256dh, s.auth, COALESCE(p.language, 'en'), COALESCE(p.hide_push_amounts, false)"
    : "s.id, s.user_id, s.endpoint, s.p256dh, s.auth, COALESCE(p.language, 'en')";

  await queryRunner.query('DROP FUNCTION IF EXISTS find_push_targets(uuid[], text)');
  await queryRunner.query(`
    CREATE FUNCTION find_push_targets(p_user_ids uuid[], p_topic text)
    RETURNS TABLE (${columns})
    LANGUAGE sql SECURITY DEFINER STABLE
    SET search_path = public, pg_temp
    AS $$
      SELECT ${select}
      FROM push_subscriptions s
      LEFT JOIN profiles p ON p.id = s.user_id
      WHERE s.user_id = ANY(p_user_ids)
        AND (p_topic IS NULL OR p_topic = ANY(s.topics))
    $$
  `);

  await queryRunner.query('DROP FUNCTION IF EXISTS find_group_push_targets(uuid, uuid, text)');
  await queryRunner.query(`
    CREATE FUNCTION find_group_push_targets(p_group_id uuid, p_except_user_id uuid, p_topic text)
    RETURNS TABLE (${columns})
    LANGUAGE sql SECURITY DEFINER STABLE
    SET search_path = public, pg_temp
    AS $$
      SELECT ${select}
      FROM push_subscriptions s
      JOIN group_members m ON m.user_id = s.user_id AND m.group_id = p_group_id
      LEFT JOIN profiles p ON p.id = s.user_id
      WHERE (p_except_user_id IS NULL OR s.user_id <> p_except_user_id)
        AND (p_topic IS NULL OR p_topic = ANY(s.topics))
    $$
  `);
}

export const addProfileHidePushAmounts: Migration = {
  name: '20261204120000-add-profile-hide-push-amounts',
  async up({ context: queryRunner }) {
    await up(queryRunner);
  },
  async down({ context: queryRunner }) {
    await down(queryRunner);
  },
};
