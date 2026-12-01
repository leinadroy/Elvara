import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  CancelLeaveSchema,
  CheckInOutSchema,
  CorrectionDecisionSchema,
  EndWorkScheduleSchema,
  GenerateShiftsSchema,
  LeaveDecisionSchema,
  LeaveQuerySchema,
  LeaveRequestSchema,
  LeaveTypeSchema,
  MonthQuerySchema,
  StaffAttendanceCorrectionSchema,
  StaffDailyQuerySchema,
  UuidParamSchema,
  WorkScheduleSchema,
} from '@smart-school/contracts';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { requestMeta } from '../common/request-meta.js';
import type { UploadedFile as Upload } from '../documents/documents.service.js';
import { LeaveService } from './leave.service.js';
import { StaffAttendanceService } from './staff-attendance.service.js';
import { WorkSchedulesService } from './work-schedules.service.js';

const CorrectionQuery = z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional() });
const LeaveTypeQuery = z.object({ all: z.enum(['1']).optional() });

/** R3a pegawai (PRD R3 E17–E19): pola kerja, kehadiran, koreksi, cuti dan izin. Scope diri sendiri diperiksa di service. */
@ApiTags('Pegawai')
@Controller()
export class StaffR3Controller {
  constructor(
    private readonly schedules: WorkSchedulesService,
    private readonly attendance: StaffAttendanceService,
    private readonly leave: LeaveService,
  ) {}

  // Pola kerja
  @Get('work-schedules')
  @RequirePermissions('work-schedules:manage')
  listSchedules(@CurrentAuth() auth: AuthContext) {
    return this.schedules.list(auth);
  }

  @Post('work-schedules')
  @RequirePermissions('work-schedules:manage')
  createSchedule(@CurrentAuth() auth: AuthContext, @Body({ schema: WorkScheduleSchema }) body: z.infer<typeof WorkScheduleSchema>, @Req() req: Request) {
    return this.schedules.create(auth, body, requestMeta(req));
  }

  @Post('work-schedules/generate')
  @RequirePermissions('work-schedules:manage')
  generate(@CurrentAuth() auth: AuthContext, @Body({ schema: GenerateShiftsSchema }) body: z.infer<typeof GenerateShiftsSchema>, @Req() req: Request) {
    return this.schedules.generate(auth, body, requestMeta(req));
  }

  @Post('work-schedules/:id/end')
  @HttpCode(204)
  @RequirePermissions('work-schedules:manage')
  endSchedule(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: EndWorkScheduleSchema }) body: z.infer<typeof EndWorkScheduleSchema>, @Req() req: Request) {
    return this.schedules.end(auth, id, body.validTo, requestMeta(req));
  }

  // Kehadiran pribadi
  @Get('me/staff-attendance')
  myAttendance(@CurrentAuth() auth: AuthContext, @Query({ schema: MonthQuerySchema }) q: z.infer<typeof MonthQuerySchema>) {
    return this.attendance.mine(auth, q);
  }

  @Post('me/staff-attendance')
  checkInOut(@CurrentAuth() auth: AuthContext, @Body({ schema: CheckInOutSchema }) body: z.infer<typeof CheckInOutSchema>, @Req() req: Request) {
    return this.attendance.checkInOut(auth, body, requestMeta(req));
  }

  @Get('me/staff-attendance/corrections')
  myCorrections(@CurrentAuth() auth: AuthContext) {
    return this.attendance.corrections(auth, { mine: true });
  }

  @Post('me/staff-attendance/corrections')
  requestCorrection(@CurrentAuth() auth: AuthContext, @Body({ schema: StaffAttendanceCorrectionSchema }) body: z.infer<typeof StaffAttendanceCorrectionSchema>, @Req() req: Request) {
    return this.attendance.requestCorrection(auth, body, requestMeta(req));
  }

  // Kehadiran semua pegawai
  @Get('staff-attendance/daily')
  @RequirePermissions('staff-attendance:read')
  daily(@CurrentAuth() auth: AuthContext, @Query({ schema: StaffDailyQuerySchema }) q: z.infer<typeof StaffDailyQuerySchema>) {
    return this.attendance.daily(auth, q);
  }

  @Get('staff-attendance/employees/:id')
  @RequirePermissions('staff-attendance:read')
  employeeMonth(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Query({ schema: MonthQuerySchema }) q: z.infer<typeof MonthQuerySchema>) {
    return this.attendance.employeeMonth(auth, id, q);
  }

  @Get('staff-attendance/corrections')
  @RequirePermissions('staff-attendance:manage')
  corrections(@CurrentAuth() auth: AuthContext, @Query({ schema: CorrectionQuery }) q: z.infer<typeof CorrectionQuery>) {
    return this.attendance.corrections(auth, { status: q.status ?? 'PENDING' });
  }

  @Post('staff-attendance/corrections/:id/decision')
  @HttpCode(204)
  @RequirePermissions('staff-attendance:manage')
  decideCorrection(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: CorrectionDecisionSchema }) body: z.infer<typeof CorrectionDecisionSchema>, @Req() req: Request) {
    return this.attendance.decideCorrection(auth, id, body, requestMeta(req));
  }

  // Jenis cuti
  @Get('leave-types')
  leaveTypes(@CurrentAuth() auth: AuthContext, @Query({ schema: LeaveTypeQuery }) q: z.infer<typeof LeaveTypeQuery>) {
    return this.leave.types(auth, q.all === '1' && auth.permissions.has('leave:manage'));
  }

  @Post('leave-types')
  @RequirePermissions('leave:manage')
  createLeaveType(@CurrentAuth() auth: AuthContext, @Body({ schema: LeaveTypeSchema }) body: z.infer<typeof LeaveTypeSchema>, @Req() req: Request) {
    return this.leave.saveType(auth, null, body, requestMeta(req));
  }

  @Put('leave-types/:id')
  @RequirePermissions('leave:manage')
  updateLeaveType(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: LeaveTypeSchema }) body: z.infer<typeof LeaveTypeSchema>, @Req() req: Request) {
    return this.leave.saveType(auth, id, body, requestMeta(req));
  }

  // Cuti dan izin
  @Get('me/leave')
  myLeave(@CurrentAuth() auth: AuthContext) {
    return this.leave.mine(auth);
  }

  @Post('me/leave-requests')
  requestLeave(@CurrentAuth() auth: AuthContext, @Body({ schema: LeaveRequestSchema }) body: z.infer<typeof LeaveRequestSchema>, @Req() req: Request) {
    return this.leave.request(auth, body, requestMeta(req));
  }

  /** FR-19.6: pertemuan yang perlu guru pengganti selama cuti guru. */
  @Put('me/leave-requests/:id')
  updateLeave(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: LeaveRequestSchema }) body: z.infer<typeof LeaveRequestSchema>, @Req() req: Request) {
    return this.leave.updateRequest(auth, id, body, requestMeta(req));
  }

  @Post('me/leave-requests/:id/attachments')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024, files: 1 } }))
  uploadLeaveAttachment(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @UploadedFile() file: Upload | undefined, @Req() req: Request) {
    return this.leave.uploadAttachment(auth, id, file, requestMeta(req));
  }

  @Delete('me/leave-attachments/:id')
  @HttpCode(204)
  removeLeaveAttachment(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.leave.removeAttachment(auth, id, requestMeta(req));
  }

  /** Isi lampiran: tidak di-cache, diunduh sebagai file, browser dilarang menebak tipe. */
  @Get('leave-attachments/:id/content')
  async leaveAttachment(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const file = await this.leave.openAttachment(auth, id, requestMeta(req));
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    return new StreamableFile(file.stream, { type: file.mimeType, length: file.size, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}` });
  }

  @Get('leave-requests/coverage')
  @RequirePermissions('curriculum:manage')
  leaveCoverage(@CurrentAuth() auth: AuthContext) {
    return this.leave.coverage(auth);
  }

  @Get('leave-requests')
  @RequirePermissions('leave:approve')
  leaveRequests(@CurrentAuth() auth: AuthContext, @Query({ schema: LeaveQuerySchema }) q: z.infer<typeof LeaveQuerySchema>) {
    return this.leave.list(auth, q);
  }

  @Post('leave-requests/:id/decision')
  @HttpCode(204)
  @RequirePermissions('leave:approve')
  decideLeave(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: LeaveDecisionSchema }) body: z.infer<typeof LeaveDecisionSchema>, @Req() req: Request) {
    return this.leave.decide(auth, id, body, requestMeta(req));
  }

  @Post('leave-requests/:id/cancel')
  @HttpCode(204)
  cancelLeave(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: CancelLeaveSchema }) body: z.infer<typeof CancelLeaveSchema>, @Req() req: Request) {
    return this.leave.cancel(auth, id, body.reason, requestMeta(req));
  }
}
