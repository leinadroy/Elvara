import { Module } from '@nestjs/common';
import { CommunicationsModule } from '../communications/communications.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { FinanceJobsService } from './finance-jobs.service.js';
import { FinanceController } from './finance.controller.js';
import { FinanceService } from './finance.service.js';
import { ReconciliationService } from './reconciliation.service.js';

/** Keuangan R3c: tagihan, pembayaran manual, rekonsiliasi, refund, portal wali (PRD R3c, ADR 0013). */
@Module({
  imports: [CommunicationsModule, DocumentsModule],
  controllers: [FinanceController],
  providers: [FinanceService, ReconciliationService, FinanceJobsService],
  exports: [FinanceService, FinanceJobsService],
})
export class FinanceModule {}
