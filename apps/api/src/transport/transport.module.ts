import { Module } from '@nestjs/common';
import { AcademicsModule } from '../academics/academics.module.js';
import { CanteenModule } from '../canteen/canteen.module.js';
import { CommunicationsModule } from '../communications/communications.module.js';
import { R3dJobsService } from './r3d-jobs.service.js';
import { TransportController } from './transport.controller.js';
import { TransportService } from './transport.service.js';

/** Antar-jemput (PRD R3d E38–E41, ADR 0011), termasuk job pemeliharaan kantin dan antar-jemput. */
@Module({
  imports: [AcademicsModule, CommunicationsModule, CanteenModule],
  controllers: [TransportController],
  providers: [TransportService, R3dJobsService],
  exports: [TransportService, R3dJobsService],
})
export class TransportModule {}
