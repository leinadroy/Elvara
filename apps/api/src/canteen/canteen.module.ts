import { Module } from '@nestjs/common';
import { AcademicsModule } from '../academics/academics.module.js';
import { CommunicationsModule } from '../communications/communications.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { CanteenController } from './canteen.controller.js';
import { CanteenService } from './canteen.service.js';

/** Kantin pesan-ambil (PRD R3d E36–E37, ADR 0011). */
@Module({
  imports: [AcademicsModule, CommunicationsModule, DocumentsModule],
  controllers: [CanteenController],
  providers: [CanteenService],
  exports: [CanteenService],
})
export class CanteenModule {}
