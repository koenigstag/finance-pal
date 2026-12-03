import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { GroupMember } from './group-member.entity.js';
import { MemberRole } from './enums.js';

// A link that lets people join a group, made by one of its owners or admins. Only the token's
// hash is stored; group_invite_preview() and accept_group_invite() are how someone outside the
// group reads and uses it.
@Entity('group_invites')
export class GroupInvite {
  @PrimaryColumn({ type: 'uuid', default: () => 'gen_random_uuid()' })
  id!: string;

  @Index('idx_group_invites_group')
  @Column({ type: 'uuid', name: 'group_id' })
  groupId!: string;

  @Column({ type: 'uuid', name: 'created_by' })
  createdBy!: string;

  // The inviter's place in the group: the link goes when they do.
  @ManyToOne(() => GroupMember, { onDelete: 'CASCADE' })
  @JoinColumn([
    { name: 'group_id', referencedColumnName: 'groupId' },
    { name: 'created_by', referencedColumnName: 'userId' },
  ])
  inviter!: GroupMember;

  // sha256 of the link's token, hex.
  @Column({ type: 'text', name: 'token_hash', unique: true })
  tokenHash!: string;

  @Column({ type: 'enum', enum: MemberRole, enumName: 'member_role' })
  role!: MemberRole;

  // NULL: anyone who has the link may join until it expires.
  @Column({ type: 'integer', name: 'max_uses', nullable: true })
  maxUses!: number | null;

  @Column({ type: 'integer', default: 0 })
  uses!: number;

  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt!: Date;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
