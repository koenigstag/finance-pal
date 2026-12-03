import { Controller } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { invitesContract, type AssignableMemberRole } from '@ft/shared-contracts';
import type { GroupInvite } from '@ft/api-database';
import { Public } from '../_core/authn/public.decorator';
import { CurrentUser, type RequestUser } from '../_core/authn/request-user';
import { requireUser } from '../_core/authn/require-user';
import { InvitesService } from './invites.service';

function toInviteDto(invite: GroupInvite) {
  return {
    id: invite.id,
    // Never the owner's: the table refuses it.
    role: invite.role as AssignableMemberRole,
    maxUses: invite.maxUses,
    uses: invite.uses,
    expiresAt: invite.expiresAt.toISOString(),
    createdAt: invite.createdAt.toISOString(),
    createdBy: invite.createdBy,
  };
}

@Controller()
export class InvitesController {
  constructor(private readonly invites: InvitesService) {}

  @TsRestHandler(invitesContract.list)
  list(@CurrentUser() user?: RequestUser) {
    return tsRestHandler(invitesContract.list, async ({ params }) => {
      const invites = await this.invites.list(requireUser(user).id, params.groupId);
      return { status: 200 as const, body: invites.map(toInviteDto) };
    });
  }

  @TsRestHandler(invitesContract.create)
  create(@CurrentUser() user?: RequestUser) {
    return tsRestHandler(invitesContract.create, async ({ params, body }) => {
      const { invite, token } = await this.invites.create(requireUser(user).id, params.groupId, body);
      return { status: 201 as const, body: { invite: toInviteDto(invite), token } };
    });
  }

  @TsRestHandler(invitesContract.revoke)
  revoke(@CurrentUser() user?: RequestUser) {
    return tsRestHandler(invitesContract.revoke, async ({ params }) => {
      await this.invites.revoke(requireUser(user).id, params.groupId, params.inviteId);
      return { status: 200 as const, body: { id: params.inviteId } };
    });
  }

  // Signed out is the usual case: someone opening the link before they have an account.
  @Public()
  @TsRestHandler(invitesContract.preview)
  preview() {
    return tsRestHandler(invitesContract.preview, async ({ params }) => {
      const preview = await this.invites.preview(params.token);
      return { status: 200 as const, body: { ...preview, expiresAt: preview.expiresAt.toISOString() } };
    });
  }

  @TsRestHandler(invitesContract.accept)
  accept(@CurrentUser() user?: RequestUser) {
    return tsRestHandler(invitesContract.accept, async ({ params }) => {
      const accepted = await this.invites.accept(requireUser(user).id, params.token);
      return { status: 200 as const, body: accepted };
    });
  }
}
