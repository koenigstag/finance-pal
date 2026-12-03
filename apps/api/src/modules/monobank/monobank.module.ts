import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Account, Currency, MonobankAccount, MonobankConnection, MonobankStatementItem, Profile, Transaction } from '@ft/api-database';
import { AuthzModule } from '../_core/authz/authz.module';
import { ExternalModule } from '../external/external.module';
import { AccountsModule } from '../ledger/accounts/accounts.module';
import { TransactionsModule } from '../ledger/transactions/transactions.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { MonobankAccess } from './monobank-access';
import { MonobankSyncService } from './monobank-sync.service';
import { MonobankController } from './monobank.controller';
import { MonobankService } from './monobank.service';
import { StatementImporter } from './statement-importer';

/**
 * Monobank sync: connecting a member's monobank to a group, and reading its statements into the
 * group's accounts. See monobankContract for what it does, and MonobankSyncService for how.
 */
@Module({
  imports: [
    // @Cron comes from CoreModule's single ScheduleModule.forRoot(); this module only declares a job.
    TypeOrmModule.forFeature([MonobankConnection, MonobankAccount, MonobankStatementItem, Account, Currency, Profile, Transaction]),
    AuthzModule,
    AccountsModule,
    ExternalModule,
    RealtimeModule,
    TransactionsModule,
  ],
  controllers: [MonobankController],
  providers: [MonobankAccess, MonobankService, MonobankSyncService, StatementImporter],
})
export class MonobankModule {}
