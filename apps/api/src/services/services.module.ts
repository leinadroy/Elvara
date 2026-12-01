import { Module } from '@nestjs/common';
import { AcademicsModule } from '../academics/academics.module.js';
import { CommunicationsModule } from '../communications/communications.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { AchievementsService } from './achievements.service.js';
import { DigitalLibraryService } from './digital-library.service.js';
import { ExtracurricularService } from './extracurricular.service.js';
import { LibraryService } from './library.service.js';
import { MaintenanceService } from './maintenance.service.js';
import { RoomsService } from './rooms.service.js';
import { ServicesController } from './services.controller.js';

/** R3b layanan sekolah: perpustakaan, peminjaman ruang, aset dan tiket, ekstrakurikuler (PRD R3, ADR 0007). */
@Module({
  imports: [AcademicsModule, CommunicationsModule, DocumentsModule],
  controllers: [ServicesController],
  providers: [LibraryService, DigitalLibraryService, AchievementsService, RoomsService, MaintenanceService, ExtracurricularService],
  exports: [LibraryService, RoomsService, MaintenanceService, ExtracurricularService],
})
export class ServicesModule {}
