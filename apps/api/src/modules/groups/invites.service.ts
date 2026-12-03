import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import { GroupInvite, MemberRole } from '@ft/api-database';
import type { AssignableMemberRole } from '@ft/shared-contracts';
import { AbilityFactory, type GroupAuthzContext } from '../_core/authz/ability.factory';
import { PushNotificationsService } from '../push/push-notifications.service';
import { RealtimeEmitterService } from '../realtime/realtime-emitter.service';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CreateInviteInput {
  role: AssignableMemberRole;
  expiresInDays: number;
  maxUses: number | null;
}

export interface InvitePreview {
  groupId: string;
  groupName: string;
  role: AssignableMemberRole;
  inviterName: string | null;
  expiresAt: Date;
}

interface PreviewRow {
  group_id: string;
  group_name: string;
  role: AssignableMemberRole;
  inviter_name: string | null;
  expires_at: Date;
}

interface AcceptedRow {
  group_id: string;
  group_name: string;
  invited_by: string;
  joined: boolean;
}

/**
 * Invite links. An owner or admin makes one with a role and an expiry; whoever opens it, signed in,
 * joins the group with that role. The link's token is shown once, when it's made: like an API key,
 * only its hash is kept.
 *
 * Reading and using a link happen in SQL functions (see the migration that creates group_invites):
 * the person holding it isn't in the group yet, so row-level security hides it from them.
 */
@Injectable()
export class InvitesService {
  constructor(
    @InjectRepository(GroupInvite) private readonly invites: Repository<GroupInvite>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly abilities: AbilityFactory,
    private readonly realtime: RealtimeEmitterService,
    private readonly push: PushNotificationsService,
  ) {}

  /** The group's links that still work, newest first. */
  async list(userId: string, groupId: string): Promise<GroupInvite[]> {
    const ctx = await this.authorizeManage(userId, groupId);
    return this.invites
      .createQueryBuilder('invite')
      .where('invite.groupId = :groupId', { groupId: ctx.groupId })
      .andWhere('invite.expiresAt > now()')
      .andWhere('(invite.maxUses IS NULL OR invite.uses < invite.maxUses)')
      .orderBy('invite.createdAt', 'DESC')
      .getMany();
  }

  @Transactional()
  async create(userId: string, groupId: string, input: CreateInviteInput): Promise<{ invite: GroupInvite; token: string }> {
    const ctx = await this.authorizeManage(userId, groupId);
    // The group's links that no longer work go now: there's nothing left to do with them.
    await this.invites
      .createQueryBuilder()
      .delete()
      .where('group_id = :groupId', { groupId: ctx.groupId })
      .andWhere('(expires_at <= now() OR (max_uses IS NOT NULL AND uses >= max_uses))')
      .execute();

    const token = randomBytes(32).toString('base64url');
    const invite = await this.invites.save(
      this.invites.create({
        groupId: ctx.groupId,
        createdBy: userId,
        tokenHash: hashOf(token),
        role: input.role as MemberRole,
        maxUses: input.maxUses,
        uses: 0,
        expiresAt: new Date(Date.now() + input.expiresInDays * DAY_MS),
      }),
    );
    return { invite, token };
  }

  async revoke(userId: string, groupId: string, inviteId: string): Promise<void> {
    const ctx = await this.authorizeManage(userId, groupId);
    const { affected } = await this.invites.delete({ id: inviteId, groupId: ctx.groupId });
    if (!affected) {
      throw new NotFoundException('Invite not found');
    }
  }

  /**
   * What a link invites to, for anyone holding it, signed in or not. A link that doesn't work, for
   * whatever reason, is a 404 with no reason given: the reasons are the group's business.
   */
  async preview(token: string): Promise<InvitePreview> {
    const rows: PreviewRow[] = await this.dataSource.query(
      'SELECT group_id, group_name, role, inviter_name, expires_at FROM group_invite_preview($1)',
      [hashOf(token)],
    );
    const [row] = rows;
    if (!row) {
      throw new NotFoundException('This invite link has expired, been used up or been revoked');
    }
    return {
      groupId: row.group_id,
      groupName: row.group_name,
      role: row.role,
      inviterName: row.inviter_name,
      expiresAt: new Date(row.expires_at),
    };
  }

  /** The signed-in user joins the link's group. Someone already in it stays as they were. */
  @Transactional()
  async accept(userId: string, token: string): Promise<{ groupId: string; joined: boolean }> {
    // Runs as the signed-in user (app.current_user_id), whom the function joins.
    const rows: AcceptedRow[] = await this.dataSource.query(
      'SELECT group_id, group_name, invited_by, joined FROM accept_group_invite($1)',
      [hashOf(token)],
    );
    const [row] = rows;
    if (!row) {
      throw new NotFoundException('This invite link has expired, been used up or been revoked');
    }

    if (row.joined) {
      this.realtime.joinUserToGroup(userId, row.group_id);
      this.realtime.emitToGroup(row.group_id, {
        resourceType: 'GroupMember',
        resourceId: userId,
        action: 'created',
        groupId: row.group_id,
      });
      await this.push.joinedByInvite({
        groupId: row.group_id,
        groupName: row.group_name,
        userId,
        inviterUserId: row.invited_by,
      });
    }
    return { groupId: row.group_id, joined: row.joined };
  }

  private async authorizeManage(userId: string, groupId: string): Promise<GroupAuthzContext> {
    const ctx = await this.abilities.forGroup(userId, groupId);
    if (!ctx.ability.can('manage', 'GroupMember')) {
      throw new ForbiddenException('Not allowed to invite people to this group');
    }
    return ctx;
  }
}

export function hashOf(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
