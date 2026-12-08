import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, Post, Put, Query, Req, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  NotifyIncidentGuardiansSchema,
  EmployeeVehicleSchema,
  IncidentNoteSchema,
  IncidentPartySchema,
  IncidentQuerySchema,
  IncidentReferralSchema,
  IncidentTicketSchema,
  OwnVehicleSchema,
  ParkingAreaSchema,
  ParkingAreaUpdateSchema,
  PartyPickQuerySchema,
  PlateLookupSchema,
  ReopenIncidentSchema,
  ReportIncidentSchema,
  ResolveIncidentSchema,
  SecurityExportSchema,
  SecurityReportQuerySchema,
  TriageIncidentSchema,
  UuidParamSchema,
  VEHICLE_CATEGORIES,
  VehicleEntrySchema,
  VehicleExitSchema,
  VehicleQuerySchema,
} from '@smart-school/contracts';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { requestMeta } from '../common/request-meta.js';
import type { UploadedFile as Upload } from '../documents/documents.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { IncidentsService } from './incidents.service.js';
import { SecurityReportsService } from './security-reports.service.js';
import { VehiclesService } from './vehicles.service.js';

const VehicleHistoryQuery = SecurityReportQuerySchema.and(z.object({ category: z.enum(VEHICLE_CATEGORIES).optional() }));

/** R4b Insiden keamanan, kendaraan, laporan (PRD R4b, ADR 0010). Cakupan pelapor/penangan/gedung/rujukan diperiksa di service. */
@ApiTags('Keamanan R4b')
@Controller()
export class SecurityR4bController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly incidents: IncidentsService,
    private readonly vehicles: VehiclesService,
    private readonly reports: SecurityReportsService,
  ) {}

  // ───────────── Insiden ─────────────

  /** Pelapor, penangan, petugas (gedung tugas), koordinator, dan Manajemen; cakupan di service. */
  @Get('security/incidents')
  incidentList(@CurrentAuth() auth: AuthContext, @Query({ schema: IncidentQuerySchema }) q: z.infer<typeof IncidentQuerySchema>) {
    return this.incidents.list(auth, q);
  }

  @Post('security/incidents')
  @RequirePermissions('security-incidents:report')
  report(@CurrentAuth() auth: AuthContext, @Body({ schema: ReportIncidentSchema }) body: z.infer<typeof ReportIncidentSchema>, @Req() req: Request) {
    return this.incidents.report(auth, body, requestMeta(req));
  }

  @Get('security/incidents/summary')
  summary(@CurrentAuth() auth: AuthContext) {
    return this.incidents.counts(auth);
  }

  /** Gedung dan ruang untuk lokasi insiden. */
  @Get('security/incidents/location-options')
  async locations(@CurrentAuth() auth: AuthContext) {
    const rows = await this.prisma.building.findMany({
      where: { schoolId: auth.schoolId },
      select: { id: true, name: true, floors: { select: { rooms: { where: { isActive: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } } }, orderBy: { level: 'asc' } } },
      orderBy: { name: 'asc' },
    });
    return rows.map((b) => ({ id: b.id, name: b.name, rooms: b.floors.flatMap((f) => f.rooms) }));
  }

  @Get('security/incidents/handler-options')
  @RequirePermissions('security-incidents:manage')
  handlerOptions(@CurrentAuth() auth: AuthContext) {
    return this.incidents.handlerOptions(auth);
  }

  @Get('security/incidents/party-options')
  partyOptions(@CurrentAuth() auth: AuthContext, @Query({ schema: PartyPickQuerySchema }) q: z.infer<typeof PartyPickQuerySchema>) {
    return this.incidents.partyOptions(auth, q.kind, q.q);
  }

  @Get('security/incidents/:id')
  incident(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.incidents.detail(auth, id);
  }

  @Post('security/incidents/:id/triage')
  @HttpCode(204)
  @RequirePermissions('security-incidents:manage')
  triage(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: TriageIncidentSchema }) body: z.infer<typeof TriageIncidentSchema>, @Req() req: Request) {
    return this.incidents.triage(auth, id, body, requestMeta(req));
  }

  @Post('security/incidents/:id/notes')
  @HttpCode(204)
  note(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: IncidentNoteSchema }) body: z.infer<typeof IncidentNoteSchema>, @Req() req: Request) {
    return this.incidents.note(auth, id, body.version, body.note, requestMeta(req));
  }

  @Post('security/incidents/:id/resolve')
  @HttpCode(204)
  @RequirePermissions('security-incidents:manage')
  resolve(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ResolveIncidentSchema }) body: z.infer<typeof ResolveIncidentSchema>, @Req() req: Request) {
    return this.incidents.resolve(auth, id, body.version, body.summary, requestMeta(req));
  }

  @Post('security/incidents/:id/reopen')
  @HttpCode(204)
  @RequirePermissions('security-incidents:manage')
  reopen(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ReopenIncidentSchema }) body: z.infer<typeof ReopenIncidentSchema>, @Req() req: Request) {
    return this.incidents.reopen(auth, id, body.version, body.reason, requestMeta(req));
  }

  @Put('security/incidents/:id/referral')
  @HttpCode(204)
  referral(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: IncidentReferralSchema }) body: z.infer<typeof IncidentReferralSchema>, @Req() req: Request) {
    return this.incidents.setReferral(auth, id, body, requestMeta(req));
  }

  @Post('security/incidents/:id/parties')
  addParty(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: IncidentPartySchema }) body: z.infer<typeof IncidentPartySchema>, @Req() req: Request) {
    return this.incidents.addParty(auth, id, body, requestMeta(req));
  }

  @Delete('security/incidents/:id/parties/:partyId')
  @HttpCode(204)
  removeParty(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Param('partyId', { schema: UuidParamSchema }) partyId: string, @Req() req: Request) {
    return this.incidents.removeParty(auth, id, partyId, requestMeta(req));
  }

  /** Koordinator memberi tahu wali siswa yang terlibat (sekali per pihak). */
  @Post('security/incidents/:id/parties/:partyId/notify-guardians')
  @RequirePermissions('security-incidents:manage')
  notifyGuardians(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Param('partyId', { schema: UuidParamSchema }) partyId: string, @Body({ schema: NotifyIncidentGuardiansSchema }) body: z.infer<typeof NotifyIncidentGuardiansSchema>, @Req() req: Request) {
    return this.incidents.notifyGuardians(auth, id, partyId, body.message, requestMeta(req));
  }

  @Post('security/incidents/:id/attachments')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 6 * 1024 * 1024, files: 1 } }))
  upload(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @UploadedFile() file: Upload | undefined, @Req() req: Request) {
    return this.incidents.uploadAttachment(auth, id, file, requestMeta(req));
  }

  /** Isi bukti: tidak di-cache, diunduh sebagai file, setiap unduhan diaudit. */
  @Get('security/incident-attachments/:id/content')
  async attachment(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const file = await this.incidents.openAttachment(auth, id, requestMeta(req));
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    return new StreamableFile(file.stream, { type: file.mimeType, length: file.size, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}` });
  }

  @Post('security/incidents/:id/ticket')
  ticket(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: IncidentTicketSchema }) body: z.infer<typeof IncidentTicketSchema>, @Req() req: Request) {
    return this.incidents.createTicket(auth, id, body.version, body.roomId, requestMeta(req));
  }

  // ───────────── Area parkir ─────────────

  @Get('security/parking-areas')
  parkingAreas(@CurrentAuth() auth: AuthContext) {
    if (!auth.permissions.has('parking:manage') && !auth.permissions.has('security:operate')) throw new ForbiddenException('Anda tidak berhak melihat area parkir.');
    return this.vehicles.areas(auth);
  }

  @Post('security/parking-areas')
  @RequirePermissions('parking:manage')
  createArea(@CurrentAuth() auth: AuthContext, @Body({ schema: ParkingAreaSchema }) body: z.infer<typeof ParkingAreaSchema>, @Req() req: Request) {
    return this.vehicles.createArea(auth, body, requestMeta(req));
  }

  @Put('security/parking-areas/:id')
  @HttpCode(204)
  @RequirePermissions('parking:manage')
  updateArea(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ParkingAreaUpdateSchema }) body: z.infer<typeof ParkingAreaUpdateSchema>, @Req() req: Request) {
    return this.vehicles.updateArea(auth, id, body, requestMeta(req));
  }

  // ───────────── Kendaraan di pos ─────────────

  @Get('security/vehicles')
  @RequirePermissions('security:operate')
  vehicleBoard(@CurrentAuth() auth: AuthContext, @Query({ schema: VehicleQuerySchema }) q: z.infer<typeof VehicleQuerySchema>) {
    return this.vehicles.board(auth, q.buildingId);
  }

  @Get('security/vehicles/exited-today')
  @RequirePermissions('security:operate')
  exitedToday(@CurrentAuth() auth: AuthContext) {
    return this.vehicles.todayExited(auth);
  }

  @Get('security/vehicles/lookup')
  @RequirePermissions('security:operate')
  lookup(@CurrentAuth() auth: AuthContext, @Query({ schema: PlateLookupSchema }) q: z.infer<typeof PlateLookupSchema>) {
    return this.vehicles.lookup(auth, q.plate);
  }

  @Post('security/vehicles')
  @RequirePermissions('security:operate')
  enter(@CurrentAuth() auth: AuthContext, @Body({ schema: VehicleEntrySchema }) body: z.infer<typeof VehicleEntrySchema>, @Req() req: Request) {
    return this.vehicles.enter(auth, body, requestMeta(req));
  }

  @Post('security/vehicles/:id/exit')
  @HttpCode(204)
  @RequirePermissions('security:operate')
  exit(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: VehicleExitSchema }) body: z.infer<typeof VehicleExitSchema>, @Req() req: Request) {
    return this.vehicles.exit(auth, id, body.postId, requestMeta(req));
  }

  // ───────────── Kendaraan pegawai ─────────────

  @Get('vehicles/mine')
  @RequirePermissions('vehicles:register')
  myVehicles(@CurrentAuth() auth: AuthContext) {
    return this.vehicles.mine(auth);
  }

  @Post('vehicles/mine')
  @RequirePermissions('vehicles:register')
  registerMine(@CurrentAuth() auth: AuthContext, @Body({ schema: OwnVehicleSchema }) body: z.infer<typeof OwnVehicleSchema>, @Req() req: Request) {
    return this.vehicles.register(auth, null, body, requestMeta(req));
  }

  @Delete('vehicles/:id')
  @HttpCode(204)
  unregister(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.vehicles.unregister(auth, id, requestMeta(req));
  }

  @Get('security/employee-vehicles')
  @RequirePermissions('parking:manage')
  employeeVehicles(@CurrentAuth() auth: AuthContext) {
    return this.vehicles.employeeVehicles(auth);
  }

  @Post('security/employee-vehicles')
  @RequirePermissions('parking:manage')
  registerFor(@CurrentAuth() auth: AuthContext, @Body({ schema: EmployeeVehicleSchema }) body: z.infer<typeof EmployeeVehicleSchema>, @Req() req: Request) {
    return this.vehicles.register(auth, body.employeeId, body, requestMeta(req));
  }

  // ───────────── Laporan ─────────────

  @Get('security/reports')
  @RequirePermissions('security-reports:read')
  securityReport(@CurrentAuth() auth: AuthContext, @Query({ schema: SecurityReportQuerySchema }) q: z.infer<typeof SecurityReportQuerySchema>) {
    return this.reports.report(auth, q);
  }

  @Get('security/reports/vehicles')
  @RequirePermissions('security-reports:read')
  vehicleHistory(@CurrentAuth() auth: AuthContext, @Query({ schema: VehicleHistoryQuery }) q: z.infer<typeof VehicleHistoryQuery>) {
    return this.reports.vehicleHistory(auth, q);
  }

  /** CSV beraudit; identitas disamarkan kecuali dipilih dengan alasan. */
  @Post('security/reports/export')
  @RequirePermissions('security-reports:export')
  async exportCsv(@CurrentAuth() auth: AuthContext, @Body({ schema: SecurityExportSchema }) body: z.infer<typeof SecurityExportSchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const out = await this.reports.export(auth, body, requestMeta(req));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${out.fileName}"`, 'Cache-Control': 'private, no-store' });
    return out.content;
  }
}
