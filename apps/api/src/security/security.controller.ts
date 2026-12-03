import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  CancelExitPermitSchema,
  CancelVisitSchema,
  CheckInSchema,
  CheckOutSchema,
  ExitDecisionSchema,
  ExitPermitQuerySchema,
  ExitPermitSchema,
  PickupMismatchSchema,
  PickupOptionsQuerySchema,
  PreregisterVisitSchema,
  ReleaseSchema,
  SecurityPostSchema,
  SecurityPostStatusSchema,
  UuidParamSchema,
  VisitorSearchSchema,
  VisitQuerySchema,
  WalkInVisitSchema,
  type SecurityBoard,
} from '@smart-school/contracts';
import { z } from 'zod';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { validOn } from '../academics/classes.service.js';
import { requestMeta } from '../common/request-meta.js';
import { todayIn } from '../common/school-time.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { schoolTz } from '../services/service-helpers.js';
import { ExitPermitsService } from './exit-permits.service.js';
import { IncidentsService } from './incidents.service.js';
import { SecurityDutyService } from './security-duty.service.js';
import { VehiclesService } from './vehicles.service.js';
import { VisitsService } from './visits.service.js';

const StudentPickQuery = z.object({ q: z.string().trim().max(60).optional() });

/** R4a Keamanan kampus (PRD R4a, ADR 0009). Cakupan gedung/pos, host, wali kelas, dan anak wali diperiksa di service. */
@ApiTags('Keamanan')
@Controller()
export class SecurityController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly duty: SecurityDutyService,
    private readonly visits: VisitsService,
    private readonly permits: ExitPermitsService,
    private readonly incidents: IncidentsService,
    private readonly vehicles: VehiclesService,
  ) {}

  // ───────────── Pos dan penugasan ─────────────

  @Get('security/posts')
  @RequirePermissions('security:operate')
  posts(@CurrentAuth() auth: AuthContext) {
    return this.duty.posts(auth);
  }

  @Post('security/posts')
  @RequirePermissions('security:coordinate')
  createPost(@CurrentAuth() auth: AuthContext, @Body({ schema: SecurityPostSchema }) body: z.infer<typeof SecurityPostSchema>, @Req() req: Request) {
    return this.duty.createPost(auth, body.roomId, requestMeta(req));
  }

  @Put('security/posts/:id/status')
  @HttpCode(204)
  @RequirePermissions('security:coordinate')
  postStatus(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: SecurityPostStatusSchema }) body: z.infer<typeof SecurityPostStatusSchema>, @Req() req: Request) {
    return this.duty.setPostActive(auth, id, body.isActive, requestMeta(req));
  }

  /** Pos aktif untuk pilihan "pos keluar" di form izin (wali, wali kelas, admin). */
  @Get('security/post-options')
  postOptions(@CurrentAuth() auth: AuthContext) {
    return this.duty.activePostOptions(auth.schoolId);
  }

  @Get('security/me')
  @RequirePermissions('security:operate')
  me(@CurrentAuth() auth: AuthContext) {
    return this.duty.myDuty(auth);
  }

  @Get('security/board')
  @RequirePermissions('security:operate')
  async board(@CurrentAuth() auth: AuthContext): Promise<SecurityBoard> {
    const duty = await this.duty.myDuty(auth);
    const [inside, expected, exits, posts, incidents, vehicles] = await Promise.all([
      this.visits.list(auth, { status: 'INSIDE' }, duty),
      this.visits.list(auth, { status: 'SCHEDULED' }, duty),
      this.permits.forGuards(auth, duty),
      duty.coordinator ? this.duty.posts(auth) : Promise.resolve(null),
      this.incidents.list(auth, { status: 'OPEN' }),
      this.vehicles.counts(auth, duty),
    ]);
    return { duty, inside, expected, overdue: inside.filter((v) => v.overdue), exits, needsReview: exits.filter((e) => e.status === 'NEEDS_REVIEW').length, posts, incidents: incidents.slice(0, 20), vehicles };
  }

  // ───────────── Tamu: petugas ─────────────

  @Get('security/visits')
  @RequirePermissions('security:operate')
  visitList(@CurrentAuth() auth: AuthContext, @Query({ schema: VisitQuerySchema }) q: z.infer<typeof VisitQuerySchema>) {
    return this.visits.list(auth, q);
  }

  @Post('security/visits')
  @RequirePermissions('security:operate')
  walkIn(@CurrentAuth() auth: AuthContext, @Body({ schema: WalkInVisitSchema }) body: z.infer<typeof WalkInVisitSchema>, @Req() req: Request) {
    return this.visits.walkIn(auth, body, requestMeta(req));
  }

  @Post('security/visits/:id/check-in')
  @HttpCode(204)
  @RequirePermissions('security:operate')
  checkIn(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: CheckInSchema }) body: z.infer<typeof CheckInSchema>, @Req() req: Request) {
    return this.visits.checkIn(auth, id, body, requestMeta(req));
  }

  @Post('security/visits/:id/check-out')
  @HttpCode(204)
  @RequirePermissions('security:operate')
  checkOut(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: CheckOutSchema }) body: z.infer<typeof CheckOutSchema>, @Req() req: Request) {
    return this.visits.checkOut(auth, id, body.postId, requestMeta(req), body.vehicleExit);
  }

  @Get('security/hosts')
  @RequirePermissions('security:operate')
  hosts(@CurrentAuth() auth: AuthContext) {
    return this.visits.hostOptions(auth);
  }

  /** Tamu berulang: petugas dan pegawai yang mendaftarkan tamu. */
  @Get('security/visitors')
  visitors(@CurrentAuth() auth: AuthContext, @Query({ schema: VisitorSearchSchema }) q: z.infer<typeof VisitorSearchSchema>) {
    if (!auth.permissions.has('security:operate') && !auth.permissions.has('visits:register')) throw new ForbiddenException('Anda tidak berhak mencari data tamu.');
    return this.visits.searchVisitors(auth, q.q);
  }

  // ───────────── Tamu: pegawai (host) ─────────────

  @Post('visits')
  @RequirePermissions('visits:register')
  preregister(@CurrentAuth() auth: AuthContext, @Body({ schema: PreregisterVisitSchema }) body: z.infer<typeof PreregisterVisitSchema>, @Req() req: Request) {
    return this.visits.preregister(auth, body, requestMeta(req));
  }

  @Get('visits/mine')
  @RequirePermissions('visits:register')
  myVisits(@CurrentAuth() auth: AuthContext) {
    return this.visits.mine(auth);
  }

  @Post('visits/:id/cancel')
  @HttpCode(204)
  cancelVisit(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: CancelVisitSchema }) body: z.infer<typeof CancelVisitSchema>, @Req() req: Request) {
    return this.visits.cancel(auth, id, body.reason, requestMeta(req));
  }

  // ───────────── Izin keluar ─────────────

  /** Wali, siswa, wali kelas, dan admin; cakupan per peran di service. */
  @Get('exit-permits')
  permitList(@CurrentAuth() auth: AuthContext, @Query({ schema: ExitPermitQuerySchema }) q: z.infer<typeof ExitPermitQuerySchema>) {
    return this.permits.list(auth, q);
  }

  @Post('exit-permits')
  createPermit(@CurrentAuth() auth: AuthContext, @Body({ schema: ExitPermitSchema }) body: z.infer<typeof ExitPermitSchema>, @Req() req: Request) {
    return this.permits.create(auth, body, requestMeta(req));
  }

  @Get('exit-permits/pickup-options')
  pickupOptions(@CurrentAuth() auth: AuthContext, @Query({ schema: PickupOptionsQuerySchema }) q: z.infer<typeof PickupOptionsQuerySchema>) {
    return this.permits.pickupOptions(auth, q.studentId);
  }

  /** Siswa yang boleh diajukan izinnya oleh pengguna: anak (wali), rombel binaan (wali kelas), atau pencarian (admin). */
  @Get('exit-permits/students')
  async students(@CurrentAuth() auth: AuthContext, @Query({ schema: StudentPickQuery }) q: z.infer<typeof StudentPickQuery>) {
    const today = todayIn(await schoolTz(this.prisma, auth.schoolId));
    const now = new Date();
    let where: object;
    if (auth.activeRole === 'GUARDIAN') {
      if (!auth.personId) return [];
      where = { guardians: { some: { status: 'VERIFIED', validFrom: { lte: now }, OR: [{ validUntil: null }, { validUntil: { gt: now } }], guardian: { personId: auth.personId } } } };
    } else if (auth.permissions.has('security:coordinate')) {
      where = q.q ? { OR: [{ person: { fullName: { contains: q.q, mode: 'insensitive' } } }, { nis: { contains: q.q } }] } : { enrollments: { some: validOn(today) } };
    } else if (auth.permissions.has('exit-permits:request') && auth.personId) {
      where = { enrollments: { some: { ...validOn(today), classGroup: { homeroomAssignments: { some: { ...validOn(today), employee: { personId: auth.personId } } } } } } };
    } else {
      throw new ForbiddenException('Anda tidak berhak mengajukan izin keluar.');
    }
    const rows = await this.prisma.student.findMany({
      where: { schoolId: auth.schoolId, status: 'ACTIVE', ...where },
      select: { id: true, nis: true, person: { select: { fullName: true } }, enrollments: { where: validOn(today), select: { classGroup: { select: { code: true } } }, take: 1 } },
      orderBy: { person: { fullName: 'asc' } },
      take: 50,
    });
    return rows.map((r) => ({ id: r.id, fullName: r.person.fullName, nis: r.nis, classCode: r.enrollments[0]?.classGroup.code ?? null }));
  }

  @Post('exit-permits/:id/decision')
  @HttpCode(204)
  @RequirePermissions('exit-permits:approve')
  decide(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ExitDecisionSchema }) body: z.infer<typeof ExitDecisionSchema>, @Req() req: Request) {
    return this.permits.decide(auth, id, body, requestMeta(req));
  }

  @Post('exit-permits/:id/cancel')
  @HttpCode(204)
  cancelPermit(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: CancelExitPermitSchema }) body: z.infer<typeof CancelExitPermitSchema>, @Req() req: Request) {
    return this.permits.cancel(auth, id, body.reason, requestMeta(req));
  }

  // ───────────── Izin keluar: pos ─────────────

  @Get('security/exit-permits')
  @RequirePermissions('security:operate')
  async guardPermits(@CurrentAuth() auth: AuthContext) {
    return this.permits.forGuards(auth, await this.duty.myDuty(auth));
  }

  @Post('security/exit-permits/:id/release')
  @HttpCode(204)
  @RequirePermissions('security:operate')
  release(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: ReleaseSchema }) body: z.infer<typeof ReleaseSchema>, @Req() req: Request) {
    return this.permits.release(auth, id, body, requestMeta(req));
  }

  @Post('security/exit-permits/:id/mismatch')
  @HttpCode(204)
  @RequirePermissions('security:operate')
  mismatch(@CurrentAuth() auth: AuthContext, @Param('id', { schema: UuidParamSchema }) id: string, @Body({ schema: PickupMismatchSchema }) body: z.infer<typeof PickupMismatchSchema>, @Req() req: Request) {
    return this.permits.mismatch(auth, id, body.postId, body.note, requestMeta(req));
  }
}
