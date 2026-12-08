import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  AddRiderSchema,
  StopProposalDecisionSchema,
  StopProposalSchema,
  TransportMuteSchema,
  TransportRecapQuerySchema,
  BoardingBatchSchema,
  EndRouteStaffSchema,
  EnrollmentApplySchema,
  EnrollmentDecisionSchema,
  EnrollmentEndSchema,
  EnrollmentHandoverSchema,
  EnrollmentQuerySchema,
  PortalGradesQuerySchema,
  RemoveRiderSchema,
  RiderCorrectionSchema,
  RouteStaffSchema,
  RouteVersionSchema,
  SchoolVehicleSchema,
  TransportRouteSchema,
  TransportSkipSchema,
  TransportStopSchema,
  TripCancelSchema,
  TripProgressSchema,
  TripQuerySchema,
  TripUpdateSchema,
  UuidParamSchema,
} from '@smart-school/contracts';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { requestMeta } from '../common/request-meta.js';
import { TransportService } from './transport.service.js';

const StudentSearchSchema = z.object({ q: z.string().max(80).default('') });

/**
 * Antar-jemput (PRD R3d E38–E40, ADR 0011). Data master hanya koordinator (`transport:manage`); daftar dan detail
 * perjalanan juga untuk Manajemen dan pendamping (dicakup di service); portal untuk siswa dan wali.
 */
@ApiTags('Antar-jemput')
@Controller('transport')
export class TransportController {
  constructor(private readonly transport: TransportService) {}

  // ───────────── Data master ─────────────

  @Get('vehicles')
  vehicles(@CurrentAuth() auth: AuthContext) {
    return this.transport.vehicles(auth);
  }

  @Post('vehicles')
  @RequirePermissions('transport:manage')
  createVehicle(@CurrentAuth() auth: AuthContext, @Body({ schema: SchoolVehicleSchema }) body: z.infer<typeof SchoolVehicleSchema>, @Req() req: Request) {
    return this.transport.saveVehicle(auth, null, body, requestMeta(req));
  }

  @Put('vehicles/:id')
  @RequirePermissions('transport:manage')
  updateVehicle(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: SchoolVehicleSchema }) body: z.infer<typeof SchoolVehicleSchema>, @Req() req: Request) {
    return this.transport.saveVehicle(auth, id, body, requestMeta(req));
  }

  @Get('stops')
  stops(@CurrentAuth() auth: AuthContext) {
    return this.transport.stops(auth);
  }

  @Post('stops')
  @RequirePermissions('transport:manage')
  createStop(@CurrentAuth() auth: AuthContext, @Body({ schema: TransportStopSchema }) body: z.infer<typeof TransportStopSchema>, @Req() req: Request) {
    return this.transport.saveStop(auth, null, body, requestMeta(req));
  }

  @Put('stops/:id')
  @RequirePermissions('transport:manage')
  updateStop(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: TransportStopSchema }) body: z.infer<typeof TransportStopSchema>, @Req() req: Request) {
    return this.transport.saveStop(auth, id, body, requestMeta(req));
  }

  @Get('routes')
  routes(@CurrentAuth() auth: AuthContext) {
    return this.transport.routes(auth);
  }

  @Get('routes/:id')
  async route(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return (await this.transport.routes(auth, id))[0];
  }

  @Post('routes')
  @RequirePermissions('transport:manage')
  createRoute(@CurrentAuth() auth: AuthContext, @Body({ schema: TransportRouteSchema }) body: z.infer<typeof TransportRouteSchema>, @Req() req: Request) {
    return this.transport.saveRoute(auth, null, body, requestMeta(req));
  }

  @Put('routes/:id')
  @RequirePermissions('transport:manage')
  updateRoute(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: TransportRouteSchema }) body: z.infer<typeof TransportRouteSchema>, @Req() req: Request) {
    return this.transport.saveRoute(auth, id, body, requestMeta(req));
  }

  @Post('routes/:id/versions')
  @RequirePermissions('transport:manage')
  addVersion(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: RouteVersionSchema }) body: z.infer<typeof RouteVersionSchema>, @Req() req: Request) {
    return this.transport.addVersion(auth, id, body, requestMeta(req));
  }

  @Post('routes/:id/staff')
  @RequirePermissions('transport:manage')
  addStaff(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: RouteStaffSchema }) body: z.infer<typeof RouteStaffSchema>, @Req() req: Request) {
    return this.transport.addStaff(auth, id, body, requestMeta(req));
  }

  @Post('staff/:id/end')
  @RequirePermissions('transport:manage')
  @HttpCode(204)
  async endStaff(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: EndRouteStaffSchema }) body: z.infer<typeof EndRouteStaffSchema>, @Req() req: Request) {
    await this.transport.endStaff(auth, id, body.validUntil, requestMeta(req));
  }

  @Get('students')
  @RequirePermissions('transport:manage')
  students(@CurrentAuth() auth: AuthContext, @Query({ schema: StudentSearchSchema }) q: z.infer<typeof StudentSearchSchema>) {
    return this.transport.studentSearch(auth, q.q);
  }

  @Get('employees')
  @RequirePermissions('transport:manage')
  employees(@CurrentAuth() auth: AuthContext) {
    return this.transport.employeeOptions(auth);
  }

  // ───────────── Pendaftaran ─────────────

  @Get('options')
  options(@CurrentAuth() auth: AuthContext) {
    return this.transport.options(auth);
  }

  @Get('enrollments')
  enrollments(@CurrentAuth() auth: AuthContext, @Query({ schema: EnrollmentQuerySchema }) q: z.infer<typeof EnrollmentQuerySchema>) {
    return this.transport.enrollments(auth, q);
  }

  @Post('enrollments')
  apply(@CurrentAuth() auth: AuthContext, @Body({ schema: EnrollmentApplySchema }) body: z.infer<typeof EnrollmentApplySchema>, @Req() req: Request) {
    return this.transport.apply(auth, body, requestMeta(req));
  }

  @Post('enrollments/:id/decision')
  @RequirePermissions('transport:manage')
  decide(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: EnrollmentDecisionSchema }) body: z.infer<typeof EnrollmentDecisionSchema>, @Req() req: Request) {
    return this.transport.decide(auth, id, body, requestMeta(req));
  }

  @Post('enrollments/:id/end')
  @HttpCode(204)
  async end(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: EnrollmentEndSchema }) body: z.infer<typeof EnrollmentEndSchema>, @Req() req: Request) {
    await this.transport.end(auth, id, body, requestMeta(req));
  }

  @Put('enrollments/:id/handover')
  @RequirePermissions('transport:manage')
  @HttpCode(204)
  async handover(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: EnrollmentHandoverSchema }) body: z.infer<typeof EnrollmentHandoverSchema>, @Req() req: Request) {
    await this.transport.setHandover(auth, id, body, requestMeta(req));
  }

  // ───────────── Portal ─────────────

  @Get('mine')
  mine(@CurrentAuth() auth: AuthContext, @Query({ schema: PortalGradesQuerySchema }) q: z.infer<typeof PortalGradesQuerySchema>) {
    return this.transport.mine(auth, q.studentId);
  }

  @Post('skips')
  skip(@CurrentAuth() auth: AuthContext, @Body({ schema: TransportSkipSchema }) body: z.infer<typeof TransportSkipSchema>, @Req() req: Request) {
    return this.transport.skip(auth, body, requestMeta(req));
  }

  @Delete('skips/:id')
  @HttpCode(204)
  async undoSkip(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Req() req: Request) {
    await this.transport.undoSkip(auth, id, requestMeta(req));
  }

  /** Wali mematikan/menyalakan notifikasi rutin naik/turun untuk satu anak (FR-41.1). */
  @Put('mute')
  @HttpCode(204)
  async mute(@CurrentAuth() auth: AuthContext, @Body({ schema: TransportMuteSchema }) body: z.infer<typeof TransportMuteSchema>, @Req() req: Request) {
    await this.transport.setMute(auth, body.studentId, body.muted, requestMeta(req));
  }

  /** Usulan halte baru dari wali (FR-39.5). */
  @Post('stop-proposals')
  propose(@CurrentAuth() auth: AuthContext, @Body({ schema: StopProposalSchema }) body: z.infer<typeof StopProposalSchema>, @Req() req: Request) {
    return this.transport.proposeStop(auth, body, requestMeta(req));
  }

  @Get('stop-proposals')
  proposals(@CurrentAuth() auth: AuthContext) {
    return this.transport.stopProposals(auth);
  }

  @Post('stop-proposals/:id/decision')
  @RequirePermissions('transport:manage')
  decideProposal(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: StopProposalDecisionSchema }) body: z.infer<typeof StopProposalDecisionSchema>, @Req() req: Request) {
    return this.transport.decideStopProposal(auth, id, body, requestMeta(req));
  }

  /** Rekap per periode (perjalanan tersimpan + rekap yang tetap setelah retensi). */
  @Get('recap')
  recap(@CurrentAuth() auth: AuthContext, @Query({ schema: TransportRecapQuerySchema }) q: z.infer<typeof TransportRecapQuerySchema>) {
    return this.transport.recap(auth, q);
  }

  // ───────────── Perjalanan ─────────────

  @Get('trips')
  trips(@CurrentAuth() auth: AuthContext, @Query({ schema: TripQuerySchema }) q: z.infer<typeof TripQuerySchema>) {
    return this.transport.trips(auth, q);
  }

  @Get('trips/:id')
  trip(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string) {
    return this.transport.detail(auth, id);
  }

  @Put('trips/:id')
  @RequirePermissions('transport:manage')
  @HttpCode(204)
  async updateTrip(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: TripUpdateSchema }) body: z.infer<typeof TripUpdateSchema>, @Req() req: Request) {
    await this.transport.updateTrip(auth, id, body, requestMeta(req));
  }

  @Post('trips/:id/cancel')
  @RequirePermissions('transport:manage')
  @HttpCode(204)
  async cancelTrip(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: TripCancelSchema }) body: z.infer<typeof TripCancelSchema>, @Req() req: Request) {
    await this.transport.cancelTrip(auth, id, body, requestMeta(req));
  }

  @Post('trips/:id/progress')
  @HttpCode(204)
  async progress(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: TripProgressSchema }) body: z.infer<typeof TripProgressSchema>, @Req() req: Request) {
    await this.transport.progress(auth, id, body, requestMeta(req));
  }

  @Post('trips/:id/riders')
  @RequirePermissions('transport:manage')
  @HttpCode(204)
  async addRider(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: AddRiderSchema }) body: z.infer<typeof AddRiderSchema>, @Req() req: Request) {
    await this.transport.addRider(auth, id, body, requestMeta(req));
  }

  @Post('riders/:id/remove')
  @RequirePermissions('transport:manage')
  @HttpCode(204)
  async removeRider(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: RemoveRiderSchema }) body: z.infer<typeof RemoveRiderSchema>, @Req() req: Request) {
    await this.transport.removeRider(auth, id, body, requestMeta(req));
  }

  @Post('riders/:id/correct')
  @HttpCode(204)
  async correct(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: RiderCorrectionSchema }) body: z.infer<typeof RiderCorrectionSchema>, @Req() req: Request) {
    await this.transport.correct(auth, id, body, requestMeta(req));
  }

  /** Antrean naik/turun dari perangkat pendamping; hasil per kejadian. */
  @Post('boarding')
  @HttpCode(200)
  board(@CurrentAuth() auth: AuthContext, @Body({ schema: BoardingBatchSchema }) body: z.infer<typeof BoardingBatchSchema>, @Req() req: Request) {
    return this.transport.board(auth, body.events, requestMeta(req));
  }
}
