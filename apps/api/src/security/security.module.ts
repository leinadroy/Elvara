import { AccessController } from './access.controller.js';
import { AccessService } from './access.service.js';
import { AlarmsService } from './alarms.service.js';
import { CctvService } from './cctv.service.js';
import { R4c2Controller } from './r4c2.controller.js';
import { Module } from '@nestjs/common';
import { CommunicationsModule } from '../communications/communications.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { ServicesModule } from '../services/services.module.js';
import { ExitPermitsService } from './exit-permits.service.js';
import { IncidentsService } from './incidents.service.js';
import { SecurityReportsService } from './security-reports.service.js';
import { SecurityR4bController } from './security-r4b.controller.js';
import { VehiclesService } from './vehicles.service.js';
import { SecurityDutyService } from './security-duty.service.js';
import { SecurityJobsService } from './security-jobs.service.js';
import { SecurityController } from './security.controller.js';
import { VisitsService } from './visits.service.js';

/**
 * Keamanan kampus. R4a: pos jaga, tamu, izin keluar siswa, notifikasi sesuai penugasan (ADR 0009).
 * R4b: insiden keamanan, kendaraan dan parkir, laporan keamanan (ADR 0010).
 */
@Module({
  imports: [CommunicationsModule, DocumentsModule, ServicesModule],
  controllers: [SecurityController, SecurityR4bController, AccessController, R4c2Controller],
  providers: [SecurityDutyService, VisitsService, ExitPermitsService, SecurityJobsService, IncidentsService, VehiclesService, SecurityReportsService, AccessService, AlarmsService, CctvService],
  exports: [SecurityDutyService, VisitsService, ExitPermitsService, SecurityJobsService, IncidentsService, VehiclesService, AccessService, AlarmsService, CctvService],
})
export class SecurityModule {}
