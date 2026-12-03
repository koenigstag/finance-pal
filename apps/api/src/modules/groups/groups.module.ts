import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Group, GroupInvite, GroupMember, User } from '@ft/api-database';
import { AuthzModule } from '../_core/authz/authz.module';
import { PushModule } from '../push/push.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { OnboardingModule } from '../onboarding/onboarding.module';
import { GroupsController } from './groups.controller';
import { GroupsService } from './groups.service';
import { InvitesController } from './invites.controller';
import { InvitesService } from './invites.service';
import { MembersService } from './members.service';

@Module({
  imports: [TypeOrmModule.forFeature([Group, GroupInvite, GroupMember, User]), AuthzModule, OnboardingModule, PushModule, RealtimeModule],
  controllers: [GroupsController, InvitesController],
  providers: [GroupsService, InvitesService, MembersService],
})
export class GroupsModule {}
