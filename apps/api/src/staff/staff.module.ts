import { Module } from '@nestjs/common';
import { AcademicsModule } from '../academics/academics.module.js';
import { CommunicationsModule } from '../communications/communications.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { LeaveService } from './leave.service.js';
import { StaffAttendanceService } from './staff-attendance.service.js';
import { StaffR3Controller } from './staff-r3.controller.js';
import { StaffController } from './staff.controller.js';
import { WorkSchedulesService } from './work-schedules.service.js';
import { WorkShiftsService } from './work-shifts.service.js';

/**
 * Pekerjaan pegawai. R1: jadwal tugas staf (work_shift, ADR 0004). R3a: pola kerja, kehadiran pegawai,
 * koreksi, cuti dan izin (PRD R3, ADR 0006).
 */
@Module({
  imports: [AcademicsModule, CommunicationsModule, DocumentsModule],
  controllers: [StaffController, StaffR3Controller],
  providers: [WorkShiftsService, WorkSchedulesService, StaffAttendanceService, LeaveService],
  exports: [WorkShiftsService, StaffAttendanceService, LeaveService],
})
export class StaffModule {}
