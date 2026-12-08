import { Module } from '@nestjs/common';
import { AcademicsModule } from '../academics/academics.module.js';
import { CommunicationsModule } from '../communications/communications.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { SecurityModule } from '../security/security.module.js';
import { CounselingService } from './counseling.service.js';
import { EmergencyService } from './emergency.service.js';
import { HealthService } from './health.service.js';
import { SafetyAnalyticsService } from './safety-analytics.service.js';
import { SafetyCasesService } from './safety-cases.service.js';
import { SafetyJobsService } from './safety-jobs.service.js';
import { SafetyReportsService } from './safety-reports.service.js';
import { SafetyController } from './safety.controller.js';

/** R4d Keselamatan siswa: laporan dan kasus, SOS, UKS, konseling (PRD R4d, ADR 0012). */
@Module({
  imports: [AcademicsModule, CommunicationsModule, DocumentsModule, SecurityModule],
  controllers: [SafetyController],
  providers: [SafetyReportsService, SafetyCasesService, EmergencyService, HealthService, CounselingService, SafetyAnalyticsService, SafetyJobsService],
  exports: [SafetyReportsService, SafetyCasesService, EmergencyService, HealthService, CounselingService, SafetyAnalyticsService, SafetyJobsService],
})
export class SafetyModule {}
