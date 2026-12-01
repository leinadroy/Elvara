import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Req, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  AchievementSchema,
  AssetQuerySchema,
  ConsentDecisionSchema,
  VerifyAchievementSchema,
  AssetSchema,
  BookCopySchema,
  BookingDecisionSchema,
  BorrowerQuerySchema,
  CatalogItemSchema,
  CatalogQuerySchema,
  CheckoutSchema,
  CoachSchema,
  DigitalResourceSchema,
  MaintenancePlanSchema,
  PostponePlanSchema,
  ReserveSchema,
  TicketMaterialSchema,
  UpdateDigitalResourceSchema,
  UpdateMaintenancePlanSchema,
  ExAttendanceSchema,
  ExSessionSchema,
  ExtracurricularSchema,
  ExtracurricularStatusSchema,
  LibraryPolicySchema,
  LoanQuerySchema,
  MemberDecisionSchema,
  MoveAssetSchema,
  ReturnLoanSchema,
  RoomAgendaQuerySchema,
  RoomBlockSchema,
  RoomBookableSchema,
  RoomBookingQuerySchema,
  RoomBookingSchema,
  SettleFineSchema,
  TicketAssignSchema,
  TicketCloseSchema,
  TicketProgressSchema,
  TicketQuerySchema,
  TicketSchema,
  UpdateAssetSchema,
  UpdateCopySchema,
  UuidParamSchema,
  UpdateRoomBlockSchema,
  UpdateTicketSchema,
} from '@smart-school/contracts';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { requestMeta } from '../common/request-meta.js';
import type { UploadedFile as Upload } from '../documents/documents.service.js';
import { AchievementsService } from './achievements.service.js';
import { DigitalLibraryService } from './digital-library.service.js';
import { ExtracurricularService } from './extracurricular.service.js';
import { LibraryService } from './library.service.js';
import { MaintenanceService } from './maintenance.service.js';
import { RoomsService } from './rooms.service.js';

const ItemStatusSchema = z.object({ status: z.enum(['ACTIVE', 'WITHDRAWN']) });
const StudentQuery = z.object({ studentId: z.uuid().optional() });
const AchievementQuery = z.object({ status: z.enum(['SUBMITTED', 'VERIFIED', 'REJECTED']).optional(), extracurricularId: z.uuid().optional() });
/** Batas keras parser multipart; batas sebenarnya (MAX_UPLOAD_MB) diperiksa di service. */
const HARD_LIMIT = 50 * 1024 * 1024;
const AssetDocumentBody = z.object({ title: z.string().trim().max(120).optional() });

/** R3b layanan sekolah (PRD R3 E21–E24, ADR 0007). Scope milik sendiri, pembina, dan petugas diperiksa di service. */
@ApiTags('Layanan')
@Controller()
export class ServicesController {
  constructor(
    private readonly library: LibraryService,
    private readonly digital: DigitalLibraryService,
    private readonly rooms: RoomsService,
    private readonly maintenance: MaintenanceService,
    private readonly ex: ExtracurricularService,
    private readonly achievements: AchievementsService,
  ) {}

  // ───────────── Perpustakaan ─────────────

  @Get('library/policies')
  policies(@CurrentAuth() auth: AuthContext) {
    return this.library.policies(auth);
  }

  @Put('library/policies')
  @HttpCode(204)
  @RequirePermissions('library:manage')
  savePolicy(@CurrentAuth() auth: AuthContext, @Body({ schema: LibraryPolicySchema }) body: z.infer<typeof LibraryPolicySchema>, @Req() req: Request) {
    return this.library.savePolicy(auth, body, requestMeta(req));
  }

  @Get('library/items')
  catalog(@CurrentAuth() auth: AuthContext, @Query({ schema: CatalogQuerySchema }) q: z.infer<typeof CatalogQuerySchema>) {
    return this.library.catalog(auth, q);
  }

  @Post('library/items')
  @RequirePermissions('library:manage')
  createItem(@CurrentAuth() auth: AuthContext, @Body({ schema: CatalogItemSchema }) body: z.infer<typeof CatalogItemSchema>, @Req() req: Request) {
    return this.library.createItem(auth, body, requestMeta(req));
  }

  @Get('library/items/:id')
  item(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.library.item(auth, id);
  }

  @Put('library/items/:id')
  @HttpCode(204)
  @RequirePermissions('library:manage')
  updateItem(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: CatalogItemSchema }) body: z.infer<typeof CatalogItemSchema>, @Req() req: Request) {
    return this.library.updateItem(auth, id, body, requestMeta(req));
  }

  @Post('library/items/:id/status')
  @HttpCode(204)
  @RequirePermissions('library:manage')
  itemStatus(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ItemStatusSchema }) body: z.infer<typeof ItemStatusSchema>, @Req() req: Request) {
    return this.library.setItemStatus(auth, id, body.status, requestMeta(req));
  }

  @Post('library/items/:id/copies')
  @RequirePermissions('library:manage')
  addCopy(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: BookCopySchema }) body: z.infer<typeof BookCopySchema>, @Req() req: Request) {
    return this.library.addCopy(auth, id, body, requestMeta(req));
  }

  @Patch('library/copies/:id')
  @HttpCode(204)
  @RequirePermissions('library:manage')
  updateCopy(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: UpdateCopySchema }) body: z.infer<typeof UpdateCopySchema>, @Req() req: Request) {
    return this.library.updateCopy(auth, id, body, requestMeta(req));
  }

  @Get('library/borrowers')
  @RequirePermissions('library:manage')
  borrowers(@CurrentAuth() auth: AuthContext, @Query({ schema: BorrowerQuerySchema }) q: z.infer<typeof BorrowerQuerySchema>) {
    return this.library.borrowers(auth, q.q);
  }

  @Post('library/loans')
  @RequirePermissions('library:manage')
  checkout(@CurrentAuth() auth: AuthContext, @Body({ schema: CheckoutSchema }) body: z.infer<typeof CheckoutSchema>, @Req() req: Request) {
    return this.library.checkout(auth, body, requestMeta(req));
  }

  @Get('library/loans')
  @RequirePermissions('library:manage')
  loans(@CurrentAuth() auth: AuthContext, @Query({ schema: LoanQuerySchema }) q: z.infer<typeof LoanQuerySchema>) {
    return this.library.loans(auth, q.status);
  }

  @Post('library/loans/:id/renew')
  @RequirePermissions('library:manage')
  renew(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.library.renew(auth, id, requestMeta(req));
  }

  @Post('library/loans/:id/return')
  @RequirePermissions('library:manage')
  returnLoan(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ReturnLoanSchema }) body: z.infer<typeof ReturnLoanSchema>, @Req() req: Request) {
    return this.library.returnLoan(auth, id, body, requestMeta(req));
  }

  @Get('library/fines')
  @RequirePermissions('library:manage')
  fines(@CurrentAuth() auth: AuthContext) {
    return this.library.unpaidFines(auth);
  }

  @Post('library/fines/:id/settle')
  @HttpCode(204)
  @RequirePermissions('library:manage')
  settleFine(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: SettleFineSchema }) body: z.infer<typeof SettleFineSchema>, @Req() req: Request) {
    return this.library.settleFine(auth, id, body, requestMeta(req));
  }

  @Get('library/me')
  myLibrary(@CurrentAuth() auth: AuthContext) {
    return this.library.mine(auth);
  }

  // Reservasi
  @Post('library/items/:id/reservations')
  reserve(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ReserveSchema }) body: z.infer<typeof ReserveSchema>, @Req() req: Request) {
    return this.library.reserve(auth, id, body.borrowerPersonId, requestMeta(req));
  }

  @Get('library/reservations')
  @RequirePermissions('library:manage')
  reservations(@CurrentAuth() auth: AuthContext) {
    return this.library.reservations(auth);
  }

  @Post('library/reservations/:id/cancel')
  @HttpCode(204)
  cancelReservation(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.library.cancelReservation(auth, id, requestMeta(req));
  }

  // Materi digital
  @Get('library/digital')
  digitalList(@CurrentAuth() auth: AuthContext) {
    return this.digital.list(auth);
  }

  @Post('library/digital')
  @RequirePermissions('library:manage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: HARD_LIMIT, files: 1 } }))
  digitalUpload(@CurrentAuth() auth: AuthContext, @Body({ schema: DigitalResourceSchema }) body: z.infer<typeof DigitalResourceSchema>, @UploadedFile() file: Upload | undefined, @Req() req: Request) {
    return this.digital.upload(auth, body, file, requestMeta(req));
  }

  @Put('library/digital/:id')
  @HttpCode(204)
  @RequirePermissions('library:manage')
  digitalUpdate(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: UpdateDigitalResourceSchema }) body: z.infer<typeof UpdateDigitalResourceSchema>, @Req() req: Request) {
    return this.digital.update(auth, id, body, requestMeta(req));
  }

  /** Isi materi: tidak di-cache dan browser dilarang menebak tipenya. */
  @Get('library/digital/:id/content')
  async digitalContent(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const file = await this.digital.open(auth, id, requestMeta(req));
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    return new StreamableFile(file.stream, { type: file.mimeType, length: file.size, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}` });
  }

  // ───────────── Ruang ─────────────

  @Get('facilities/rooms')
  @RequirePermissions('room-bookings:request')
  bookableRooms(@CurrentAuth() auth: AuthContext) {
    return this.rooms.rooms(auth);
  }

  @Put('facilities/rooms/:id/bookable')
  @HttpCode(204)
  @RequirePermissions('facilities:manage')
  setBookable(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: RoomBookableSchema }) body: z.infer<typeof RoomBookableSchema>, @Req() req: Request) {
    return this.rooms.setBookable(auth, id, body.bookable, requestMeta(req));
  }

  @Get('facilities/bookings')
  @RequirePermissions('room-bookings:request')
  bookings(@CurrentAuth() auth: AuthContext, @Query({ schema: RoomBookingQuerySchema }) q: z.infer<typeof RoomBookingQuerySchema>) {
    return this.rooms.list(auth, q);
  }

  @Post('facilities/bookings')
  @RequirePermissions('room-bookings:request')
  requestBooking(@CurrentAuth() auth: AuthContext, @Body({ schema: RoomBookingSchema }) body: z.infer<typeof RoomBookingSchema>, @Req() req: Request) {
    return this.rooms.request(auth, body, requestMeta(req));
  }

  @Put('facilities/bookings/:id')
  @HttpCode(204)
  @RequirePermissions('room-bookings:request')
  updateBooking(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: RoomBookingSchema }) body: z.infer<typeof RoomBookingSchema>, @Req() req: Request) {
    return this.rooms.update(auth, id, body, requestMeta(req));
  }

  @Post('facilities/bookings/:id/decision')
  @HttpCode(204)
  @RequirePermissions('facilities:manage')
  decideBooking(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: BookingDecisionSchema }) body: z.infer<typeof BookingDecisionSchema>, @Req() req: Request) {
    return this.rooms.decide(auth, id, body, requestMeta(req));
  }

  @Post('facilities/bookings/series/:seriesId/decision')
  @RequirePermissions('facilities:manage')
  decideSeries(@CurrentAuth() auth: AuthContext, @Param('seriesId', { schema: UuidParamSchema }) seriesId: string, @Body({ schema: BookingDecisionSchema }) body: z.infer<typeof BookingDecisionSchema>, @Req() req: Request) {
    return this.rooms.decideSeries(auth, seriesId, body, requestMeta(req));
  }

  @Post('facilities/bookings/series/:seriesId/cancel')
  @RequirePermissions('room-bookings:request')
  cancelSeries(@CurrentAuth() auth: AuthContext, @Param('seriesId', { schema: UuidParamSchema }) seriesId: string, @Req() req: Request) {
    return this.rooms.cancelSeries(auth, seriesId, requestMeta(req));
  }

  @Post('facilities/bookings/:id/cancel')
  @HttpCode(204)
  @RequirePermissions('room-bookings:request')
  cancelBooking(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.rooms.cancel(auth, id, requestMeta(req));
  }

  @Get('facilities/blocks')
  @RequirePermissions('room-bookings:request')
  blocks(@CurrentAuth() auth: AuthContext) {
    return this.rooms.blocks(auth);
  }

  @Post('facilities/blocks')
  @RequirePermissions('facilities:manage')
  createBlock(@CurrentAuth() auth: AuthContext, @Body({ schema: RoomBlockSchema }) body: z.infer<typeof RoomBlockSchema>, @Req() req: Request) {
    return this.rooms.createBlock(auth, body, requestMeta(req));
  }

  @Put('facilities/blocks/:id')
  @HttpCode(204)
  @RequirePermissions('facilities:manage')
  updateBlock(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: UpdateRoomBlockSchema }) body: z.infer<typeof UpdateRoomBlockSchema>, @Req() req: Request) {
    return this.rooms.updateBlock(auth, id, body, requestMeta(req));
  }

  @Post('facilities/blocks/:id/end')
  @HttpCode(204)
  @RequirePermissions('facilities:manage')
  endBlock(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.rooms.endBlock(auth, id, requestMeta(req));
  }

  @Get('facilities/agenda')
  @RequirePermissions('room-bookings:request')
  agenda(@CurrentAuth() auth: AuthContext, @Query({ schema: RoomAgendaQuerySchema }) q: z.infer<typeof RoomAgendaQuerySchema>) {
    return this.rooms.agenda(auth, q);
  }

  // ───────────── Aset dan tiket ─────────────

  @Get('maintenance/options')
  @RequirePermissions('maintenance:report')
  maintenanceOptions(@CurrentAuth() auth: AuthContext) {
    return this.maintenance.options(auth);
  }

  @Get('assets')
  @RequirePermissions('assets:manage')
  assets(@CurrentAuth() auth: AuthContext, @Query({ schema: AssetQuerySchema }) q: z.infer<typeof AssetQuerySchema>) {
    return this.maintenance.assets(auth, q);
  }

  @Post('assets')
  @RequirePermissions('assets:manage')
  createAsset(@CurrentAuth() auth: AuthContext, @Body({ schema: AssetSchema }) body: z.infer<typeof AssetSchema>, @Req() req: Request) {
    return this.maintenance.createAsset(auth, body, requestMeta(req));
  }

  @Get('assets/:id')
  @RequirePermissions('assets:manage')
  asset(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.maintenance.asset(auth, id);
  }

  @Put('assets/:id')
  @HttpCode(204)
  @RequirePermissions('assets:manage')
  updateAsset(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: UpdateAssetSchema }) body: z.infer<typeof UpdateAssetSchema>, @Req() req: Request) {
    return this.maintenance.updateAsset(auth, id, body, requestMeta(req));
  }

  @Post('assets/:id/move')
  @HttpCode(204)
  @RequirePermissions('assets:manage')
  moveAsset(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: MoveAssetSchema }) body: z.infer<typeof MoveAssetSchema>, @Req() req: Request) {
    return this.maintenance.moveAsset(auth, id, body, requestMeta(req));
  }

  @Post('assets/:id/documents')
  @RequirePermissions('assets:manage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: HARD_LIMIT, files: 1 } }))
  uploadAssetDocument(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: AssetDocumentBody }) body: z.infer<typeof AssetDocumentBody>, @UploadedFile() file: Upload | undefined, @Req() req: Request) {
    return this.maintenance.uploadDocument(auth, id, body.title, file, requestMeta(req));
  }

  @Delete('asset-documents/:id')
  @HttpCode(204)
  @RequirePermissions('assets:manage')
  removeAssetDocument(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.maintenance.removeDocument(auth, id, requestMeta(req));
  }

  @Get('asset-documents/:id/content')
  @RequirePermissions('assets:manage')
  async assetDocument(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Res({ passthrough: true }) res: Response) {
    const file = await this.maintenance.openDocument(auth, id);
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    return new StreamableFile(file.stream, { type: file.mimeType, length: file.size, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}` });
  }

  @Get('maintenance/tickets')
  @RequirePermissions('maintenance:report')
  tickets(@CurrentAuth() auth: AuthContext, @Query({ schema: TicketQuerySchema }) q: z.infer<typeof TicketQuerySchema>) {
    return this.maintenance.tickets(auth, q);
  }

  @Post('maintenance/tickets')
  @RequirePermissions('maintenance:report')
  report(@CurrentAuth() auth: AuthContext, @Body({ schema: TicketSchema }) body: z.infer<typeof TicketSchema>, @Req() req: Request) {
    return this.maintenance.report(auth, body, requestMeta(req));
  }

  @Get('maintenance/tickets/:id')
  @RequirePermissions('maintenance:report')
  ticket(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.maintenance.ticket(auth, id);
  }

  @Put('maintenance/tickets/:id')
  @HttpCode(204)
  @RequirePermissions('maintenance:report')
  updateTicket(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: UpdateTicketSchema }) body: z.infer<typeof UpdateTicketSchema>, @Req() req: Request) {
    return this.maintenance.updateTicket(auth, id, body, requestMeta(req));
  }

  @Post('maintenance/tickets/:id/assign')
  @HttpCode(204)
  @RequirePermissions('maintenance:manage')
  assign(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: TicketAssignSchema }) body: z.infer<typeof TicketAssignSchema>, @Req() req: Request) {
    return this.maintenance.assign(auth, id, body, requestMeta(req));
  }

  @Post('maintenance/tickets/:id/progress')
  @HttpCode(204)
  @RequirePermissions('maintenance:report')
  progress(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: TicketProgressSchema }) body: z.infer<typeof TicketProgressSchema>, @Req() req: Request) {
    return this.maintenance.progress(auth, id, body, requestMeta(req));
  }

  @Post('maintenance/tickets/:id/close')
  @HttpCode(204)
  @RequirePermissions('maintenance:report')
  closeTicket(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: TicketCloseSchema }) body: z.infer<typeof TicketCloseSchema>, @Req() req: Request) {
    return this.maintenance.close(auth, id, body, requestMeta(req));
  }

  // Material tiket
  @Post('maintenance/tickets/:id/materials')
  @RequirePermissions('maintenance:report')
  addMaterial(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: TicketMaterialSchema }) body: z.infer<typeof TicketMaterialSchema>, @Req() req: Request) {
    return this.maintenance.addMaterial(auth, id, body, requestMeta(req));
  }

  @Delete('maintenance/materials/:id')
  @HttpCode(204)
  @RequirePermissions('maintenance:report')
  removeMaterial(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.maintenance.removeMaterial(auth, id, requestMeta(req));
  }

  // Pemeliharaan rutin
  @Get('maintenance/plans')
  @RequirePermissions('maintenance:manage')
  plans(@CurrentAuth() auth: AuthContext) {
    return this.maintenance.plans(auth);
  }

  @Post('maintenance/plans')
  @RequirePermissions('maintenance:manage')
  createPlan(@CurrentAuth() auth: AuthContext, @Body({ schema: MaintenancePlanSchema }) body: z.infer<typeof MaintenancePlanSchema>, @Req() req: Request) {
    return this.maintenance.createPlan(auth, body, requestMeta(req));
  }

  @Post('maintenance/plans/generate')
  @RequirePermissions('maintenance:manage')
  generatePlans(@CurrentAuth() auth: AuthContext) {
    return this.maintenance.generateDue(auth.schoolId);
  }

  @Put('maintenance/plans/:id')
  @HttpCode(204)
  @RequirePermissions('maintenance:manage')
  updatePlan(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: UpdateMaintenancePlanSchema }) body: z.infer<typeof UpdateMaintenancePlanSchema>, @Req() req: Request) {
    return this.maintenance.updatePlan(auth, id, body, requestMeta(req));
  }

  @Post('maintenance/plans/:id/postpone')
  @HttpCode(204)
  @RequirePermissions('maintenance:manage')
  postponePlan(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: PostponePlanSchema }) body: z.infer<typeof PostponePlanSchema>, @Req() req: Request) {
    return this.maintenance.postponePlan(auth, id, body, requestMeta(req));
  }

  // ───────────── Ekstrakurikuler ─────────────

  @Get('extracurriculars')
  extracurriculars(@CurrentAuth() auth: AuthContext) {
    return this.ex.list(auth);
  }

  @Get('extracurriculars/options')
  @RequirePermissions('extracurricular:manage')
  exOptions(@CurrentAuth() auth: AuthContext) {
    return this.ex.options(auth);
  }

  @Post('extracurriculars')
  @RequirePermissions('extracurricular:manage')
  createEx(@CurrentAuth() auth: AuthContext, @Body({ schema: ExtracurricularSchema }) body: z.infer<typeof ExtracurricularSchema>, @Req() req: Request) {
    return this.ex.create(auth, body, requestMeta(req));
  }

  @Get('extracurriculars/:id')
  exDetail(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.ex.detail(auth, id);
  }

  @Put('extracurriculars/:id')
  @HttpCode(204)
  @RequirePermissions('extracurricular:manage')
  updateEx(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ExtracurricularSchema }) body: z.infer<typeof ExtracurricularSchema>, @Req() req: Request) {
    return this.ex.update(auth, id, body, requestMeta(req));
  }

  @Post('extracurriculars/:id/status')
  @HttpCode(204)
  @RequirePermissions('extracurricular:manage')
  exStatus(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ExtracurricularStatusSchema }) body: z.infer<typeof ExtracurricularStatusSchema>, @Req() req: Request) {
    return this.ex.setStatus(auth, id, body.status, requestMeta(req));
  }

  @Post('extracurriculars/:id/coaches')
  @HttpCode(204)
  @RequirePermissions('extracurricular:manage')
  addCoach(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: CoachSchema }) body: z.infer<typeof CoachSchema>, @Req() req: Request) {
    return this.ex.addCoach(auth, id, body.employeeId, requestMeta(req));
  }

  @Delete('extracurriculars/:id/coaches/:employeeId')
  @HttpCode(204)
  @RequirePermissions('extracurricular:manage')
  removeCoach(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Param('employeeId', { schema: UuidParamSchema }) employeeId: string, @Req() req: Request) {
    return this.ex.removeCoach(auth, id, employeeId, requestMeta(req));
  }

  @Post('extracurriculars/:id/apply')
  apply(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.ex.apply(auth, id, requestMeta(req));
  }

  @Post('extracurricular-members/:id/withdraw')
  @HttpCode(204)
  withdraw(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    return this.ex.withdraw(auth, id, requestMeta(req));
  }

  @Post('extracurricular-members/:id/decision')
  decideMember(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: MemberDecisionSchema }) body: z.infer<typeof MemberDecisionSchema>, @Req() req: Request) {
    return this.ex.decide(auth, id, body, requestMeta(req));
  }

  @Post('extracurriculars/:id/sessions')
  createSession(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ExSessionSchema }) body: z.infer<typeof ExSessionSchema>, @Req() req: Request) {
    return this.ex.createSession(auth, id, body, requestMeta(req));
  }

  @Get('extracurricular-sessions/:id')
  session(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.ex.session(auth, id);
  }

  @Put('extracurricular-sessions/:id')
  @HttpCode(204)
  updateSession(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ExSessionSchema }) body: z.infer<typeof ExSessionSchema>, @Req() req: Request) {
    return this.ex.updateSession(auth, id, body, requestMeta(req));
  }

  @Put('extracurricular-sessions/:id/attendance')
  @HttpCode(204)
  saveAttendance(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ExAttendanceSchema }) body: z.infer<typeof ExAttendanceSchema>, @Req() req: Request) {
    return this.ex.saveAttendance(auth, id, body, requestMeta(req));
  }

  @Post('extracurricular-members/:id/consent')
  @HttpCode(204)
  consent(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ConsentDecisionSchema }) body: z.infer<typeof ConsentDecisionSchema>, @Req() req: Request) {
    return this.ex.consent(auth, id, body, requestMeta(req));
  }

  // Prestasi
  @Get('achievements')
  achievementList(@CurrentAuth() auth: AuthContext, @Query({ schema: AchievementQuery }) q: z.infer<typeof AchievementQuery>) {
    return this.achievements.list(auth, q);
  }

  @Post('achievements')
  createAchievement(@CurrentAuth() auth: AuthContext, @Body({ schema: AchievementSchema }) body: z.infer<typeof AchievementSchema>, @Req() req: Request) {
    return this.achievements.create(auth, body, requestMeta(req));
  }

  @Post('achievements/:id/proof')
  @HttpCode(204)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: HARD_LIMIT, files: 1 } }))
  achievementProof(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @UploadedFile() file: Upload | undefined, @Req() req: Request) {
    return this.achievements.uploadProof(auth, id, file, requestMeta(req));
  }

  @Get('achievements/:id/proof')
  async achievementProofContent(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const file = await this.achievements.openProof(auth, id, requestMeta(req));
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    return new StreamableFile(file.stream, { type: file.mimeType, length: file.size, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}` });
  }

  @Post('achievements/:id/verify')
  @HttpCode(204)
  verifyAchievement(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: VerifyAchievementSchema }) body: z.infer<typeof VerifyAchievementSchema>, @Req() req: Request) {
    return this.achievements.verify(auth, id, body, requestMeta(req));
  }

  @Get('me/extracurriculars')
  myExtracurriculars(@CurrentAuth() auth: AuthContext, @Query({ schema: StudentQuery }) q: z.infer<typeof StudentQuery>) {
    return this.ex.mine(auth, q.studentId);
  }
}
