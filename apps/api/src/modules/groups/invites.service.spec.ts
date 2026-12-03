import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { DataSource, Repository } from 'typeorm';
import type { GroupInvite } from '@ft/api-database';
import { defineAbilityFor, type MemberRole } from '@ft/shared-contracts';
import type { AbilityFactory } from '../_core/authz/ability.factory';
import type { PushNotificationsService } from '../push/push-notifications.service';
import type { RealtimeEmitterService } from '../realtime/realtime-emitter.service';
import { InvitesService, hashOf } from './invites.service';

// @Transactional() needs a data source to run in; these calls only need the method's own logic.
jest.mock('typeorm-transactional', () => ({ Transactional: () => () => undefined }));

const GROUP_ID = '3f1c0d8e-7a52-4f6b-9b1e-2d4c5e6f7a80';
const INVITER_ID = '0b7e1d2c-3a4f-4e5d-8c6b-7a9f0e1d2c3b';

function setup(role: MemberRole = 'admin') {
  const cleanup = { delete: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), execute: jest.fn() };
  const repository = {
    createQueryBuilder: jest.fn(() => cleanup),
    create: jest.fn((row: Partial<GroupInvite>) => row),
    save: jest.fn(async (row: Partial<GroupInvite>) => ({ id: 'invite-new', createdAt: new Date(), ...row })),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const dataSource = { query: jest.fn() };
  const abilities = {
    forGroup: jest.fn().mockResolvedValue({
      groupId: GROUP_ID,
      groupName: 'Household',
      role,
      archived: false,
      ability: defineAbilityFor({ role, archived: false }),
    }),
  };
  const realtime = { joinUserToGroup: jest.fn(), emitToGroup: jest.fn() };
  const push = { joinedByInvite: jest.fn() };
  const service = new InvitesService(
    repository as unknown as Repository<GroupInvite>,
    dataSource as unknown as DataSource,
    abilities as unknown as AbilityFactory,
    realtime as unknown as RealtimeEmitterService,
    push as unknown as PushNotificationsService,
  );
  return { service, repository, cleanup, dataSource, realtime, push };
}

describe('InvitesService.create', () => {
  it('makes a link whose token is shown once and kept only as its hash', async () => {
    const { service, repository } = setup();
    const before = Date.now();

    const { invite, token } = await service.create(INVITER_ID, GROUP_ID, { role: 'member', expiresInDays: 7, maxUses: 1 });

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(invite).toMatchObject({ groupId: GROUP_ID, createdBy: INVITER_ID, role: 'member', maxUses: 1, uses: 0 });
    expect(invite.tokenHash).toBe(hashOf(token));
    expect(JSON.stringify(repository.save.mock.calls)).not.toContain(token);
    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    expect(invite.expiresAt?.getTime()).toBeGreaterThanOrEqual(before + sevenDays);
    expect(invite.expiresAt?.getTime()).toBeLessThanOrEqual(Date.now() + sevenDays);
  });

  it('gives every link a token of its own', async () => {
    const { service } = setup();
    const first = await service.create(INVITER_ID, GROUP_ID, { role: 'viewer', expiresInDays: 1, maxUses: null });
    const second = await service.create(INVITER_ID, GROUP_ID, { role: 'viewer', expiresInDays: 1, maxUses: null });

    expect(first.token).not.toBe(second.token);
  });

  it("clears away the group's links that no longer work before making a new one", async () => {
    const { service, repository, cleanup } = setup();
    await service.create(INVITER_ID, GROUP_ID, { role: 'member', expiresInDays: 7, maxUses: null });

    expect(cleanup.where).toHaveBeenCalledWith('group_id = :groupId', { groupId: GROUP_ID });
    expect(cleanup.execute.mock.invocationCallOrder[0]).toBeLessThan(repository.save.mock.invocationCallOrder[0]);
  });

  it.each<MemberRole>(['member', 'viewer'])("refuses a %s: only owners and admins let people in", async (role) => {
    const { service, repository } = setup(role);

    await expect(service.create(INVITER_ID, GROUP_ID, { role: 'member', expiresInDays: 7, maxUses: 1 })).rejects.toThrow(
      ForbiddenException,
    );
    expect(repository.save).not.toHaveBeenCalled();
  });
});

describe('InvitesService.revoke', () => {
  it("deletes the link, looked up within the caller's group", async () => {
    const { service, repository } = setup();
    await service.revoke(INVITER_ID, GROUP_ID, 'invite-1');

    expect(repository.delete).toHaveBeenCalledWith({ id: 'invite-1', groupId: GROUP_ID });
  });

  it('answers 404 for a link that is not there', async () => {
    const { service, repository } = setup();
    repository.delete.mockResolvedValue({ affected: 0 });

    await expect(service.revoke(INVITER_ID, GROUP_ID, 'invite-1')).rejects.toThrow(NotFoundException);
  });
});

describe('InvitesService.preview', () => {
  it('looks the link up by the hash of its token', async () => {
    const { service, dataSource } = setup();
    const expiresAt = new Date('2026-12-10T12:00:00Z');
    dataSource.query.mockResolvedValue([
      { group_id: GROUP_ID, group_name: 'Household', role: 'member', inviter_name: 'Anna', expires_at: expiresAt },
    ]);

    await expect(service.preview('the-token-from-the-link')).resolves.toEqual({
      groupId: GROUP_ID,
      groupName: 'Household',
      role: 'member',
      inviterName: 'Anna',
      expiresAt,
    });
    expect(dataSource.query).toHaveBeenCalledWith(expect.stringContaining('group_invite_preview($1)'), [
      hashOf('the-token-from-the-link'),
    ]);
  });

  it('answers 404 for a link that does not work, whatever the reason', async () => {
    const { service, dataSource } = setup();
    dataSource.query.mockResolvedValue([]);

    await expect(service.preview('the-token-from-the-link')).rejects.toThrow(NotFoundException);
  });
});

describe('InvitesService.accept', () => {
  const JOINER_ID = '9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d';

  it('tells the group and the inviter about someone who joined', async () => {
    const { service, dataSource, realtime, push } = setup();
    dataSource.query.mockResolvedValue([{ group_id: GROUP_ID, group_name: 'Household', invited_by: INVITER_ID, joined: true }]);

    await expect(service.accept(JOINER_ID, 'the-token-from-the-link')).resolves.toEqual({ groupId: GROUP_ID, joined: true });

    expect(dataSource.query).toHaveBeenCalledWith(expect.stringContaining('accept_group_invite($1)'), [
      hashOf('the-token-from-the-link'),
    ]);
    expect(realtime.joinUserToGroup).toHaveBeenCalledWith(JOINER_ID, GROUP_ID);
    expect(realtime.emitToGroup).toHaveBeenCalledWith(GROUP_ID, expect.objectContaining({ resourceType: 'GroupMember', action: 'created' }));
    expect(push.joinedByInvite).toHaveBeenCalledWith({
      groupId: GROUP_ID,
      groupName: 'Household',
      userId: JOINER_ID,
      inviterUserId: INVITER_ID,
    });
  });

  it('says nothing to anyone when the person was in the group already', async () => {
    const { service, dataSource, realtime, push } = setup();
    dataSource.query.mockResolvedValue([{ group_id: GROUP_ID, group_name: 'Household', invited_by: INVITER_ID, joined: false }]);

    await expect(service.accept(JOINER_ID, 'the-token-from-the-link')).resolves.toEqual({ groupId: GROUP_ID, joined: false });
    expect(realtime.emitToGroup).not.toHaveBeenCalled();
    expect(push.joinedByInvite).not.toHaveBeenCalled();
  });

  it('answers 404 for a link that does not work', async () => {
    const { service, dataSource, push } = setup();
    dataSource.query.mockResolvedValue([]);

    await expect(service.accept(JOINER_ID, 'the-token-from-the-link')).rejects.toThrow(NotFoundException);
    expect(push.joinedByInvite).not.toHaveBeenCalled();
  });
});
