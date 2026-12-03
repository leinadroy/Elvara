import { Module } from '@nestjs/common';
import { CommunicationsModule } from '../communications/communications.module.js';
import { ExitPermitsService } from './exit-permits.service.js';
import { SecurityDutyService } from './security-duty.service.js';
import { SecurityJobsService } from './security-jobs.service.js';
import { SecurityController } from './security.controller.js';
import { VisitsService } from './visits.service.js';

/** R4a Keamanan kampus: pos jaga, tamu, izin keluar siswa, notifikasi sesuai penugasan (PRD R4a, ADR 0009). */
@Module({
  imports: [CommunicationsModule],
  controllers: [SecurityController],
  providers: [SecurityDutyService, VisitsService, ExitPermitsService, SecurityJobsService],
  exports: [SecurityDutyService, VisitsService, ExitPermitsService, SecurityJobsService],
})
export class SecurityModule {}
