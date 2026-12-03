import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Account, Budget, Category, Profile } from '@ft/api-database';
import { AuthzModule } from '../../_core/authz/authz.module';
import { RealtimeModule } from '../../realtime/realtime.module';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { BudgetAutoStartService } from './budget-auto-start.service';
import { BudgetsController } from './budgets.controller';
import { BudgetsService } from './budgets.service';

@Module({
  imports: [
    // @Cron comes from CoreModule's single ScheduleModule.forRoot(); this module only declares a job.
    TypeOrmModule.forFeature([Budget, Category, Account, Profile]),
    AuthzModule,
    RealtimeModule,
    ExchangeRatesModule,
  ],
  controllers: [BudgetsController],
  providers: [BudgetsService, BudgetAutoStartService],
  // To the MCP endpoint, which reports a month's budget.
  exports: [BudgetsService],
})
export class BudgetsModule {}
