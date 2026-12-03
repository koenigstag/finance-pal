import { Table, TableCheck, TableForeignKey, TableIndex } from 'typeorm';
import type { QueryRunner } from 'typeorm';
import type { Migration } from './migration.interface.js';

// Invite links: an owner or admin makes a link with a role and an expiry, and whoever opens it,
// signed in, can join the group with that role. Some links are for one person, some for anyone
// who has them until they expire.
//
// Only the link token's hash is kept, as with API keys and OAuth codes. A link is the inviter's:
// it hangs off their place in the group, so it goes with them if they leave, and stops working
// once they may no longer let people in.
async function up(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.createTable(
    new Table({
      name: 'group_invites',
      columns: [
        { name: 'id', type: 'uuid', isPrimary: true, default: 'gen_random_uuid()' },
        { name: 'group_id', type: 'uuid' },
        { name: 'created_by', type: 'uuid' },
        // sha256 of the link's token, hex.
        { name: 'token_hash', type: 'text', isUnique: true },
        // Never 'owner': ownership moves through a flow of its own.
        { name: 'role', type: 'enum', enumName: 'member_role', enum: ['owner', 'admin', 'member', 'viewer'] },
        // How many people may join through the link; NULL for anyone who has it until it expires.
        { name: 'max_uses', type: 'integer', isNullable: true },
        { name: 'uses', type: 'integer', default: 0 },
        { name: 'expires_at', type: 'timestamptz' },
        { name: 'created_at', type: 'timestamptz', default: 'now()' },
      ],
      checks: [
        new TableCheck({ name: 'chk_group_invites_role', expression: `role <> 'owner'` }),
        new TableCheck({ name: 'chk_group_invites_max_uses', expression: 'max_uses IS NULL OR max_uses > 0' }),
        new TableCheck({ name: 'chk_group_invites_uses', expression: 'uses >= 0' }),
      ],
    }),
    true,
  );

  await queryRunner.createForeignKey(
    'group_invites',
    new TableForeignKey({
      columnNames: ['group_id', 'created_by'],
      referencedTableName: 'group_members',
      referencedColumnNames: ['group_id', 'user_id'],
      onDelete: 'CASCADE',
    }),
  );
  await queryRunner.createIndex('group_invites', new TableIndex({ name: 'idx_group_invites_group', columnNames: ['group_id'] }));

  // The group's owners and admins see its links, make them (as themselves, in a group that isn't
  // archived) and take them back. Everyone else sees none.
  await queryRunner.query('ALTER TABLE group_invites ENABLE ROW LEVEL SECURITY');
  await queryRunner.query(`
    CREATE POLICY group_invites_select ON group_invites FOR SELECT USING (group_role(group_id) IN ('owner', 'admin'))
  `);
  await queryRunner.query(`
    CREATE POLICY group_invites_insert ON group_invites FOR INSERT WITH CHECK (
      group_role(group_id) IN ('owner', 'admin')
      AND created_by = app_current_user_id()
      AND NOT EXISTS (SELECT 1 FROM groups g WHERE g.id = group_id AND g.archived_at IS NOT NULL)
    )
  `);
  await queryRunner.query(`
    CREATE POLICY group_invites_delete ON group_invites FOR DELETE USING (group_role(group_id) IN ('owner', 'admin'))
  `);

  // Whoever opens a link isn't in the group yet, so the policies above hide it from them, as they
  // hide the group itself. These two functions are the way past, given the token's hash: one says
  // what the link is an invitation to, the other joins it.
  //
  // A link works while it hasn't expired or been used up, its group isn't archived, and whoever
  // made it is still an owner or admin there.
  await queryRunner.query(`
    CREATE OR REPLACE FUNCTION group_invite_preview(p_token_hash text)
    RETURNS TABLE (
      group_id uuid,
      group_name text,
      role member_role,
      inviter_name text,
      expires_at timestamptz
    )
    LANGUAGE sql SECURITY DEFINER STABLE
    SET search_path = public, pg_temp
    AS $$
      SELECT i.group_id, g.name, i.role, p.display_name, i.expires_at
      FROM group_invites i
      JOIN groups g ON g.id = i.group_id
      JOIN group_members inviter ON inviter.group_id = i.group_id AND inviter.user_id = i.created_by
      LEFT JOIN profiles p ON p.id = i.created_by
      WHERE i.token_hash = p_token_hash
        AND i.expires_at > now()
        AND (i.max_uses IS NULL OR i.uses < i.max_uses)
        AND g.archived_at IS NULL
        AND inviter.role IN ('owner', 'admin')
    $$
  `);

  // Joins the signed-in user to the link's group with the link's role, and counts the use.
  // Returns nothing for a link that doesn't work, or with nobody signed in.
  //
  // Someone already in the group keeps their role and doesn't use the link up: joined comes back
  // false. The link's row is locked first, so two people can't both take the last place on it.
  await queryRunner.query(`
    CREATE OR REPLACE FUNCTION accept_group_invite(p_token_hash text)
    RETURNS TABLE (
      group_id uuid,
      group_name text,
      role member_role,
      invited_by uuid,
      joined boolean
    )
    LANGUAGE plpgsql SECURITY DEFINER VOLATILE
    SET search_path = public, pg_temp
    AS $$
    #variable_conflict use_column
    DECLARE
      v_user uuid := app_current_user_id();
      v_invite group_invites%ROWTYPE;
      v_group_name text;
      v_existing member_role;
    BEGIN
      IF v_user IS NULL THEN
        RETURN;
      END IF;

      SELECT i.* INTO v_invite
      FROM group_invites i
      JOIN groups g ON g.id = i.group_id
      JOIN group_members inviter ON inviter.group_id = i.group_id AND inviter.user_id = i.created_by
      WHERE i.token_hash = p_token_hash
        AND i.expires_at > now()
        AND (i.max_uses IS NULL OR i.uses < i.max_uses)
        AND g.archived_at IS NULL
        AND inviter.role IN ('owner', 'admin')
      FOR UPDATE OF i;
      IF NOT FOUND THEN
        RETURN;
      END IF;

      SELECT g.name INTO v_group_name FROM groups g WHERE g.id = v_invite.group_id;

      SELECT m.role INTO v_existing
      FROM group_members m
      WHERE m.group_id = v_invite.group_id AND m.user_id = v_user;
      IF FOUND THEN
        RETURN QUERY SELECT v_invite.group_id, v_group_name, v_existing, v_invite.created_by, false;
        RETURN;
      END IF;

      INSERT INTO group_members (group_id, user_id, role) VALUES (v_invite.group_id, v_user, v_invite.role);
      UPDATE group_invites i SET uses = i.uses + 1 WHERE i.id = v_invite.id;
      RETURN QUERY SELECT v_invite.group_id, v_group_name, v_invite.role, v_invite.created_by, true;
    END
    $$
  `);
}

async function down(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.query('DROP FUNCTION IF EXISTS accept_group_invite(text)');
  await queryRunner.query('DROP FUNCTION IF EXISTS group_invite_preview(text)');
  // Takes its policies, index and foreign key along.
  await queryRunner.dropTable('group_invites', true);
}

export const createGroupInvites: Migration = {
  name: '20261203120000-create-group-invites',

  async up({ context: queryRunner }) {
    await up(queryRunner);
  },

  async down({ context: queryRunner }) {
    await down(queryRunner);
  },
};
