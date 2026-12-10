import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Put, Query, Req, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  CounselingAppointmentActionSchema,
  CounselingDeclineSchema,
  CounselingNoteSchema,
  CounselingRequestSchema,
  CounselingScheduleSchema,
  CreateEmergencySchema,
  CreateSafetyReportSchema,
  EmergencyActionSchema,
  HealthCloseSchema,
  HealthVisitQuerySchema,
  HealthVisitSchema,
  HealthVisitUpdateSchema,
  isoDate,
  SafetyAccessGrantSchema,
  SafetyAnalyticsQuerySchema,
  SafetyCaseMemberSchema,
  SafetyCaseNoteSchema,
  SafetyCaseStatusSchema,
  SafetyCaseTaskSchema,
  SafetyChangeOwnerSchema,
  SafetyGuardianNoticeSchema,
  SafetyReferCounselingSchema,
  SafetyReplySchema,
  SafetyReporterMessageSchema,
  SafetySettingSchema,
  SafetyTriageSchema,
  UuidParamSchema,
} from '@smart-school/contracts';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { requestMeta } from '../common/request-meta.js';
import type { UploadedFile as Upload } from '../documents/documents.service.js';
import { CounselingService } from './counseling.service.js';
import { EmergencyService } from './emergency.service.js';
import { HealthService } from './health.service.js';
import { SafetyAnalyticsService } from './safety-analytics.service.js';
import { SafetyCasesService } from './safety-cases.service.js';
import { SafetyReportsService } from './safety-reports.service.js';

const SearchQuery = z.object({ q: z.string().trim().max(80).optional() });
const FromQuery = z.object({ from: isoDate.optional() });
const Id = { schema: UuidParamSchema };

const download = (res: Response, file: { stream: NodeJS.ReadableStream; size: number; mimeType: string; fileName: string }) => {
  res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
  return new StreamableFile(file.stream as never, { type: file.mimeType, length: file.size, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}` });
};

/**
 * R4d Keselamatan siswa, SOS, UKS, konseling (PRD R4d, ADR 0012). Akses kasus diperiksa per catatan di service;
 * pengguna tanpa hak mendapat 404.
 */
@ApiTags('Keselamatan R4d')
@Controller()
export class SafetyController {
  constructor(
    private readonly reports: SafetyReportsService,
    private readonly cases: SafetyCasesService,
    private readonly sos: EmergencyService,
    private readonly health: HealthService,
    private readonly counseling: CounselingService,
    private readonly analytics: SafetyAnalyticsService,
  ) {}

  // ───────────── Pengaturan dan Bantuan ─────────────

  @Get('safety/settings')
  @RequirePermissions('safety:settings')
  settings(@CurrentAuth() auth: AuthContext) {
    return this.reports.setting(auth.schoolId);
  }

  @Put('safety/settings')
  @RequirePermissions('safety:settings')
  saveSettings(@CurrentAuth() auth: AuthContext, @Body({ schema: SafetySettingSchema }) body: z.infer<typeof SafetySettingSchema>, @Req() req: Request) {
    return this.reports.saveSetting(auth, body, requestMeta(req));
  }

  /** Halaman Bantuan: semua pengguna yang masuk. */
  @Get('safety/help')
  help(@CurrentAuth() auth: AuthContext) {
    return this.reports.help(auth);
  }

  @Get('safety/employee-options')
  @RequirePermissions('safety:report')
  employeeOptions(@CurrentAuth() auth: AuthContext, @Query({ schema: SearchQuery }) q: z.infer<typeof SearchQuery>) {
    return this.reports.employeeOptions(auth, q.q);
  }

  @Get('safety/student-options')
  @RequirePermissions('safety:report')
  studentOptions(@CurrentAuth() auth: AuthContext, @Query({ schema: SearchQuery }) q: z.infer<typeof SearchQuery>) {
    return this.reports.studentOptions(auth, q.q);
  }

  // ───────────── Laporan (E36) ─────────────

  @Post('safety/reports')
  @RequirePermissions('safety:report')
  createReport(@CurrentAuth() auth: AuthContext, @Body({ schema: CreateSafetyReportSchema }) body: z.infer<typeof CreateSafetyReportSchema>, @Req() req: Request) {
    return this.reports.create(auth, body, requestMeta(req));
  }

  @Get('safety/reports/mine')
  myReports(@CurrentAuth() auth: AuthContext) {
    return this.reports.mine(auth);
  }

  @Get('safety/reports/mine/:id')
  myReport(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string) {
    return this.reports.myDetail(auth, id);
  }

  @Post('safety/reports/mine/:id/replies')
  @HttpCode(204)
  reply(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: SafetyReplySchema }) body: z.infer<typeof SafetyReplySchema>, @Req() req: Request) {
    return this.reports.reply(auth, id, body.body, requestMeta(req));
  }

  @Post('safety/reports/mine/:id/attachments')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 6 * 1024 * 1024, files: 1 } }))
  upload(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @UploadedFile() file: Upload | undefined, @Req() req: Request) {
    return this.reports.upload(auth, id, file, requestMeta(req));
  }

  @Get('safety/attachments/:id/content')
  async attachment(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return download(res, await this.reports.openAttachment(auth, id, requestMeta(req)));
  }

  // ───────────── Triase (E37) ─────────────

  @Get('safety/triage')
  triageQueue(@CurrentAuth() auth: AuthContext) {
    if (!auth.permissions.has('safety:triage') && !auth.permissions.has('safety:oversee')) throw new ForbiddenException('Antrean laporan untuk konselor.');
    return this.reports.queue(auth);
  }

  @Get('safety/triage/:id')
  triageDetail(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Req() req: Request) {
    return this.reports.triageDetail(auth, id, requestMeta(req));
  }

  @Post('safety/triage/:id')
  triage(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: SafetyTriageSchema }) body: z.infer<typeof SafetyTriageSchema>, @Req() req: Request) {
    return this.reports.triage(auth, id, body, requestMeta(req));
  }

  // ───────────── Kasus (E37) ─────────────

  @Get('safety/cases')
  caseList(@CurrentAuth() auth: AuthContext) {
    return this.cases.list(auth);
  }

  @Get('safety/oversight')
  @RequirePermissions('safety:oversee')
  oversight(@CurrentAuth() auth: AuthContext) {
    return this.cases.oversight(auth);
  }

  @Get('safety/cases/:id')
  caseDetail(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Req() req: Request) {
    return this.cases.detail(auth, id, requestMeta(req));
  }

  @Get('safety/cases/:id/member-options')
  memberOptions(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Query({ schema: SearchQuery }) q: z.infer<typeof SearchQuery>) {
    return this.cases.memberOptions(auth, id, q.q);
  }

  @Get('safety/cases/:id/owner-options')
  async ownerOptions(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string) {
    const { reportId } = await this.cases.detailRef(auth, id);
    return this.reports.ownerOptions(auth.schoolId, reportId);
  }

  @Post('safety/cases/:id/members')
  addMember(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: SafetyCaseMemberSchema }) body: z.infer<typeof SafetyCaseMemberSchema>, @Req() req: Request) {
    return this.cases.addMember(auth, id, body, requestMeta(req));
  }

  @Post('safety/cases/:id/members/:memberId/end')
  @HttpCode(204)
  endMember(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Param('memberId', Id) memberId: string, @Req() req: Request) {
    return this.cases.endMember(auth, id, memberId, requestMeta(req));
  }

  @Post('safety/cases/:id/owner')
  @HttpCode(204)
  changeOwner(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: SafetyChangeOwnerSchema }) body: z.infer<typeof SafetyChangeOwnerSchema>, @Req() req: Request) {
    return this.cases.changeOwner(auth, id, body, requestMeta(req));
  }

  @Post('safety/cases/:id/notes')
  addNote(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: SafetyCaseNoteSchema }) body: z.infer<typeof SafetyCaseNoteSchema>, @Req() req: Request) {
    return this.cases.addNote(auth, id, body, requestMeta(req));
  }

  @Post('safety/cases/:id/tasks')
  addTask(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: SafetyCaseTaskSchema }) body: z.infer<typeof SafetyCaseTaskSchema>, @Req() req: Request) {
    return this.cases.addTask(auth, id, body, requestMeta(req));
  }

  @Post('safety/cases/:id/tasks/:taskId/done')
  @HttpCode(204)
  completeTask(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Param('taskId', Id) taskId: string, @Req() req: Request) {
    return this.cases.completeTask(auth, id, taskId, requestMeta(req));
  }

  @Post('safety/cases/:id/messages')
  message(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: SafetyReporterMessageSchema }) body: z.infer<typeof SafetyReporterMessageSchema>, @Req() req: Request) {
    return this.cases.messageReporter(auth, id, body, requestMeta(req));
  }

  @Post('safety/cases/:id/status')
  @HttpCode(204)
  status(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: SafetyCaseStatusSchema }) body: z.infer<typeof SafetyCaseStatusSchema>, @Req() req: Request) {
    return this.cases.setStatus(auth, id, body, requestMeta(req));
  }

  @Post('safety/cases/:id/grant')
  @RequirePermissions('safety:oversee')
  grant(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: SafetyAccessGrantSchema }) body: z.infer<typeof SafetyAccessGrantSchema>, @Req() req: Request) {
    return this.cases.grant(auth, id, body.reason, requestMeta(req));
  }

  @Post('safety/cases/:id/guardians')
  notifyGuardians(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: SafetyGuardianNoticeSchema }) body: z.infer<typeof SafetyGuardianNoticeSchema>, @Req() req: Request) {
    return this.cases.notifyGuardians(auth, id, body.message, requestMeta(req));
  }

  @Post('safety/cases/:id/counseling')
  refer(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: SafetyReferCounselingSchema }) body: z.infer<typeof SafetyReferCounselingSchema>, @Req() req: Request) {
    return this.cases.referCounseling(auth, id, body, requestMeta(req));
  }

  // ───────────── Agregat (FR-41.8) ─────────────

  @Get('safety/analytics')
  analyticsView(@CurrentAuth() auth: AuthContext, @Query({ schema: SafetyAnalyticsQuerySchema }) q: z.infer<typeof SafetyAnalyticsQuerySchema>, @Req() req: Request) {
    if (!auth.permissions.has('safety:oversee') && !auth.permissions.has('safety:triage')) throw new ForbiddenException('Ringkasan untuk kepala sekolah dan konselor.');
    return this.analytics.aggregate(auth, q, requestMeta(req));
  }

  // ───────────── SOS (E38) ─────────────

  /** Izin kirim diperiksa di service: sos:send, atau peran latihan untuk SOS latihan. */
  @Post('safety/emergencies')
  sendSos(@CurrentAuth() auth: AuthContext, @Body({ schema: CreateEmergencySchema }) body: z.infer<typeof CreateEmergencySchema>, @Req() req: Request) {
    return this.sos.send(auth, body, requestMeta(req));
  }

  @Get('safety/emergencies/mine')
  mySos(@CurrentAuth() auth: AuthContext) {
    return this.sos.mine(auth);
  }

  @Get('safety/emergencies')
  @RequirePermissions('sos:respond')
  sosQueue(@CurrentAuth() auth: AuthContext) {
    return this.sos.queue(auth);
  }

  @Get('safety/emergencies/:id')
  sosView(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string) {
    return this.sos.view(auth, id);
  }

  @Post('safety/emergencies/:id/actions')
  @HttpCode(204)
  @RequirePermissions('sos:respond')
  sosAction(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: EmergencyActionSchema }) body: z.infer<typeof EmergencyActionSchema>, @Req() req: Request) {
    return this.sos.act(auth, id, body, requestMeta(req));
  }

  @Post('safety/emergencies/:id/cancel')
  @HttpCode(204)
  sosCancel(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Req() req: Request) {
    return this.sos.cancel(auth, id, requestMeta(req));
  }

  // ───────────── UKS (E39) ─────────────

  @Get('health/visits')
  @RequirePermissions('health:record')
  visits(@CurrentAuth() auth: AuthContext, @Query({ schema: HealthVisitQuerySchema }) q: z.infer<typeof HealthVisitQuerySchema>) {
    return this.health.list(auth, q.date, q.studentId);
  }

  @Get('health/student-options')
  @RequirePermissions('health:record')
  healthStudents(@CurrentAuth() auth: AuthContext, @Query({ schema: SearchQuery }) q: z.infer<typeof SearchQuery>) {
    return this.health.studentOptions(auth, q.q);
  }

  @Post('health/visits')
  @RequirePermissions('health:record')
  createVisit(@CurrentAuth() auth: AuthContext, @Body({ schema: HealthVisitSchema }) body: z.infer<typeof HealthVisitSchema>, @Req() req: Request) {
    return this.health.create(auth, body, requestMeta(req));
  }

  @Get('health/visits/:id')
  @RequirePermissions('health:record')
  visit(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Req() req: Request) {
    return this.health.detail(auth, id, requestMeta(req));
  }

  @Put('health/visits/:id')
  @HttpCode(204)
  @RequirePermissions('health:record')
  updateVisit(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: HealthVisitUpdateSchema }) body: z.infer<typeof HealthVisitUpdateSchema>, @Req() req: Request) {
    return this.health.update(auth, id, body, requestMeta(req));
  }

  @Post('health/visits/:id/close')
  @RequirePermissions('health:record')
  closeVisit(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: HealthCloseSchema }) body: z.infer<typeof HealthCloseSchema>, @Req() req: Request) {
    return this.health.close(auth, id, body, requestMeta(req));
  }

  // ───────────── Konseling (E40) ─────────────

  @Get('counseling/options')
  counselingOptions(@CurrentAuth() auth: AuthContext, @Query({ schema: SearchQuery }) q: z.infer<typeof SearchQuery>) {
    if (!auth.permissions.has('counseling:request') && !auth.permissions.has('counseling:manage')) throw new ForbiddenException('Konseling tidak tersedia untuk peran ini.');
    return this.counseling.options(auth, q.q);
  }

  @Post('counseling/requests')
  @RequirePermissions('counseling:request')
  requestCounseling(@CurrentAuth() auth: AuthContext, @Body({ schema: CounselingRequestSchema }) body: z.infer<typeof CounselingRequestSchema>, @Req() req: Request) {
    return this.counseling.request(auth, body, requestMeta(req));
  }

  @Get('counseling/requests/mine')
  myCounseling(@CurrentAuth() auth: AuthContext) {
    return this.counseling.mine(auth);
  }

  @Post('counseling/requests/:id/cancel')
  @HttpCode(204)
  cancelCounseling(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Req() req: Request) {
    return this.counseling.cancel(auth, id, requestMeta(req));
  }

  @Get('counseling/queue')
  @RequirePermissions('counseling:manage')
  counselingQueue(@CurrentAuth() auth: AuthContext) {
    return this.counseling.queue(auth);
  }

  @Post('counseling/requests/:id/schedule')
  @RequirePermissions('counseling:manage')
  schedule(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: CounselingScheduleSchema }) body: z.infer<typeof CounselingScheduleSchema>, @Req() req: Request) {
    return this.counseling.schedule(auth, id, body, requestMeta(req));
  }

  @Post('counseling/requests/:id/decline')
  @HttpCode(204)
  @RequirePermissions('counseling:manage')
  declineCounseling(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: CounselingDeclineSchema }) body: z.infer<typeof CounselingDeclineSchema>, @Req() req: Request) {
    return this.counseling.decline(auth, id, body, requestMeta(req));
  }

  @Get('counseling/appointments')
  @RequirePermissions('counseling:manage')
  appointments(@CurrentAuth() auth: AuthContext, @Query({ schema: FromQuery }) q: z.infer<typeof FromQuery>) {
    return this.counseling.appointments(auth, q.from);
  }

  @Get('counseling/appointments/:id')
  @RequirePermissions('counseling:manage')
  appointment(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Req() req: Request) {
    return this.counseling.appointment(auth, id, requestMeta(req));
  }

  @Post('counseling/appointments/:id/actions')
  @HttpCode(204)
  @RequirePermissions('counseling:manage')
  appointmentAction(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: CounselingAppointmentActionSchema }) body: z.infer<typeof CounselingAppointmentActionSchema>, @Req() req: Request) {
    return this.counseling.appointmentAction(auth, id, body, requestMeta(req));
  }

  @Post('counseling/appointments/:id/notes')
  @RequirePermissions('counseling:manage')
  addCounselingNote(@CurrentAuth() auth: AuthContext, @Param('id', Id) id: string, @Body({ schema: CounselingNoteSchema }) body: z.infer<typeof CounselingNoteSchema>, @Req() req: Request) {
    return this.counseling.addNote(auth, id, body.content, requestMeta(req));
  }
}
