import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, OneToOne, PrimaryColumn } from 'typeorm';
import { User } from './user.entity.js';
import { Currency } from './currency.entity.js';

@Entity('profiles')
export class Profile {
  @PrimaryColumn({ type: 'uuid' })
  id!: string;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'id' })
  user!: User;

  @Column({ type: 'text' })
  email!: string;

  // fixed vs. the source schema: main_currency_id was `int` there with no FK,
  // while currencies.id is `smallint` — matched here and enforced as a real FK
  @Column({ type: 'smallint', name: 'main_currency_id', default: 1 })
  mainCurrencyId!: number;

  @ManyToOne(() => Currency)
  @JoinColumn({ name: 'main_currency_id' })
  mainCurrency!: Currency;

  @Column({ type: 'text', default: 'en' })
  language!: string;

  // Both nullable and filled in only through the onboarding flow, not at profile creation —
  // see the migration that added them for why that matters for isOnboarded/missingFields.
  @Column({ type: 'text', name: 'display_name', nullable: true })
  displayName!: string | null;

  @Column({ type: 'smallint', name: 'start_day_of_week', nullable: true })
  startDayOfWeek!: number | null;

  // ISO code → how much of the main currency one unit buys, as the user typed it: { "USD": "41.5" }.
  // Only totals that span currencies use these.
  @Column({ type: 'jsonb', name: 'exchange_rates', nullable: true })
  exchangeRates!: Record<string, string> | null;

  // Push notifications say what happened without the sums, on every device of the person's.
  @Column({ type: 'boolean', name: 'hide_push_amounts', default: false })
  hidePushAmounts!: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
