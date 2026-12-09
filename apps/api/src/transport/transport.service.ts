import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  ATTENDANCE_STATUS_LABELS,
  GUARDIAN_RELATIONSHIP_LABELS,
  NOT_BOARDED_REASON_LABELS,
  normalizePlate,
  SKIP_CUTOFF,
  STOP_PROPOSAL_MAX_PENDING,
  TRIP_DIRECTION_LABELS,
  type AddRiderSchema,
  type BoardingEventSchema,
  type EnrollmentApplySchema,
  type EnrollmentDecisionSchema,
  type EnrollmentEndSchema,
  type EnrollmentHandoverSchema,
  type EnrollmentQuerySchema,
  type MyTransport,
  type RemoveRiderSchema,
  type RiderCorrectionSchema,
  type RiderView,
  type RouteStaffSchema,
  type RouteVersionSchema,
  type RouteVersionView,
  type SchoolVehicleSchema,
  type SchoolVehicleView,
  type TransportEnrollmentView,
  type TransportOptions,
  type StopProposalDecisionSchema,
  type StopProposalSchema,
  type StopProposalView,
  type TransportPeriodRecap,
  type TransportRecap,
  type TransportRecapQuerySchema,
  type TransportRouteSchema,
  type TransportRouteView,
  type TransportSkipSchema,
  type TransportStopSchema,
  type TransportStopView,
  type TripCancelSchema,
  type TripCounts,
  type TripDetail,
  type TripDirection,
  type TripProgressSchema,
  type TripQuerySchema,
  type TripUpdateSchema,
  type TripView,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { activeOn } from '../academics/classes.service.js';
import { ScopeService } from '../academics/scope.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { isSchoolDay } from '../canteen/canteen.service.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, isoDayOfWeek, localParts } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Prisma, RiderStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { isUniqueViolation, schoolTz, usersWithRoles, type Db } from '../services/service-helpers.js';

const ACTIVE_ENROLLMENT = ['APPLIED', 'ACCEPTED', 'WAITLISTED'] as const;
const OPEN_TICKET = ['SUBMITTED', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_PARTS'] as const;
/** Perjalanan dianggap terlambat selesai 60 menit setelah perkiraan halte terakhir (ADR 0011). */
const OVERDUE_MINUTES = 60;
/** Manifest hari sekolah berikutnya dibuat mulai pukul ini (ADR 0011). */
const MANIFEST_TIME = '18:00';

const VEHICLE_INCLUDE = {
  vehicle: { select: { plate: true, type: true } },
  asset: { select: { id: true, assetTag: true, name: true, tickets: { where: { roomUnsafe: true, status: { in: [...OPEN_TICKET] } }, select: { id: true, ticketNo: true, title: true }, take: 1 } } },
} satisfies Prisma.SchoolVehicleInclude;
type VehicleRow = Prisma.SchoolVehicleGetPayload<{ include: typeof VEHICLE_INCLUDE }>;

const ENROLLMENT_INCLUDE = {
  student: { select: { id: true, person: { select: { fullName: true } } } },
  route: { select: { id: true, code: true, name: true } },
  pickupStop: { select: { id: true, name: true } },
  dropoffStop: { select: { id: true, name: true } },
} satisfies Prisma.TransportEnrollmentInclude;
type EnrollmentRow = Prisma.TransportEnrollmentGetPayload<{ include: typeof ENROLLMENT_INCLUDE }>;

const TRIP_INCLUDE = {
  route: { select: { id: true, code: true, name: true } },
  routeVersion: { select: { stops: { select: { stopId: true, stopOrder: true, morningTime: true, afternoonTime: true, stop: { select: { name: true, landmark: true } } }, orderBy: { stopOrder: 'asc' } } } },
  vehicle: { select: { id: true, label: true, vehicle: { select: { plate: true } } } },
  escort: { select: { id: true, person: { select: { fullName: true } } } },
  driver: { select: { id: true, person: { select: { fullName: true } } } },
  riders: { select: { status: true } },
} satisfies Prisma.TransportTripInclude;
type TripRow = Prisma.TransportTripGetPayload<{ include: typeof TRIP_INCLUDE }>;

/**
 * Antar-jemput (PRD R3d E38–E40, ADR 0011). Koordinator (`transport:manage`) mengelola kendaraan, halte, rute,
 * pendamping, pendaftaran, dan perjalanan; Manajemen (`transport:read`) membaca. Pendamping hanya perjalanan yang
 * ditugaskan kepadanya. Wali terverifikasi (hak lihat kehadiran) mendaftarkan anak dan menandai tidak ikut.
 */
@Injectable()
export class TransportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly notifications: NotificationsService,
  ) {}

  private isManager(auth: AuthContext) {
    return auth.permissions.has('transport:manage');
  }

  private canRead(auth: AuthContext) {
    return this.isManager(auth) || auth.permissions.has('transport:read');
  }

  private requireManager(auth: AuthContext) {
    if (!this.isManager(auth)) throw new ForbiddenException('Hanya koordinator transportasi.');
  }

  private async clock(schoolId: string, now = new Date()) {
    const tz = await schoolTz(this.prisma, schoolId);
    const p = localParts(now, tz);
    return { tz, today: p.date, time: p.time };
  }

  private async myEmployeeId(auth: AuthContext) {
    return (await this.scope.employee(auth))?.id ?? null;
  }

  private async coordinatorIds(db: Db, schoolId: string, except?: string) {
    return (await usersWithRoles(db, schoolId, ['ADMIN', 'STAFF'], except)).map((u) => u.id);
  }

  // ───────────── Kendaraan sekolah (FR-38.1, FR-38.2) ─────────────

  private vehicleView(v: VehicleRow): SchoolVehicleView {
    const unsafe = v.asset?.tickets[0] ?? null;
    return {
      id: v.id, label: v.label, plate: v.vehicle.plate, type: v.vehicle.type, seatCapacity: v.seatCapacity,
      asset: v.asset ? { id: v.asset.id, assetTag: v.asset.assetTag, name: v.asset.name } : null,
      outOfService: v.outOfService, serviceNote: v.serviceNote, unsafeTicket: unsafe, fit: v.isActive && !v.outOfService && !unsafe, isActive: v.isActive,
    };
  }

  async vehicles(auth: AuthContext): Promise<SchoolVehicleView[]> {
    if (!this.canRead(auth)) throw new ForbiddenException('Hanya koordinator transportasi.');
    const rows = await this.prisma.schoolVehicle.findMany({ where: { schoolId: auth.schoolId }, include: VEHICLE_INCLUDE, orderBy: { label: 'asc' } });
    return rows.map((v) => this.vehicleView(v));
  }

  private async vehicleFit(db: Db, id: string) {
    const v = await db.schoolVehicle.findUnique({ where: { id }, include: VEHICLE_INCLUDE });
    return v ? this.vehicleView(v) : null;
  }

  async saveVehicle(auth: AuthContext, id: string | null, input: z.infer<typeof SchoolVehicleSchema>, meta: RequestMeta) {
    this.requireManager(auth);
    if (input.assetId && !(await this.prisma.asset.findFirst({ where: { id: input.assetId, schoolId: auth.schoolId } }))) throw validationFailed('Aset tidak ditemukan.', { assetId: ['Pilih aset.'] });
    const plateNormalized = normalizePlate(input.plate);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const current = id ? await tx.schoolVehicle.findFirst({ where: { id, schoolId: auth.schoolId } }) : null;
        if (id && !current) throw new NotFoundException('Kendaraan tidak ditemukan.');
        const existing = await tx.vehicle.findUnique({ where: { schoolId_plateNormalized: { schoolId: auth.schoolId, plateNormalized } }, include: { schoolVehicle: { select: { id: true } } } });
        if (existing?.ownerEmployeeId) throw conflict('Nomor polisi ini terdaftar sebagai kendaraan pegawai.', { plate: ['Sudah terdaftar milik pegawai.'] });
        if (existing?.schoolVehicle && existing.schoolVehicle.id !== id) throw conflict('Nomor polisi ini sudah terdaftar sebagai kendaraan sekolah lain.', { plate: ['Sudah terdaftar.'] });
        const vehicle = existing
          ? await tx.vehicle.update({ where: { id: existing.id }, data: { plate: input.plate, type: input.type, anonymizedAt: null } })
          : await tx.vehicle.create({ data: { schoolId: auth.schoolId, plate: input.plate, plateNormalized, type: input.type } });
        const data = { vehicleId: vehicle.id, label: input.label, seatCapacity: input.seatCapacity, assetId: input.assetId ?? null, outOfService: input.outOfService, serviceNote: input.serviceNote, isActive: input.isActive };
        const sv = current ? await tx.schoolVehicle.update({ where: { id: current.id }, data }) : await tx.schoolVehicle.create({ data: { ...data, schoolId: auth.schoolId } });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: id ? 'transport.vehicle_update' : 'transport.vehicle_create', entityType: 'school_vehicle', entityId: sv.id, requestId: meta.requestId, metadata: { ...input } }, tx);
        return sv;
      });
      return { id: row.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Nama kendaraan atau aset sudah dipakai kendaraan lain.', { label: ['Sudah dipakai.'] });
      throw err;
    }
  }

  // ───────────── Halte (FR-38.3) ─────────────

  async stops(auth: AuthContext): Promise<TransportStopView[]> {
    const rows = await this.prisma.transportStop.findMany({ where: { schoolId: auth.schoolId, ...(this.canRead(auth) ? {} : { isActive: true }) }, orderBy: { name: 'asc' } });
    return rows.map((s) => ({ id: s.id, name: s.name, landmark: s.landmark, isActive: s.isActive }));
  }

  async saveStop(auth: AuthContext, id: string | null, input: z.infer<typeof TransportStopSchema>, meta: RequestMeta) {
    this.requireManager(auth);
    try {
      let rowId = id;
      if (id) {
        const n = await this.prisma.transportStop.updateMany({ where: { id, schoolId: auth.schoolId }, data: input });
        if (!n.count) throw new NotFoundException('Halte tidak ditemukan.');
      } else rowId = (await this.prisma.transportStop.create({ data: { ...input, schoolId: auth.schoolId } })).id;
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: id ? 'transport.stop_update' : 'transport.stop_create', entityType: 'transport_stop', entityId: rowId!, requestId: meta.requestId, metadata: input });
      return { id: rowId! };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Nama halte sudah dipakai.', { name: ['Sudah ada.'] });
      throw err;
    }
  }

  // ───────────── Rute dan pendamping (FR-38.4, FR-38.5) ─────────────

  private versionView(v: { id: string; versionNo: number; effectiveFrom: Date; stops: { stopId: string; stopOrder: number; morningTime: string; afternoonTime: string; stop: { name: string; landmark: string | null } }[] }): RouteVersionView {
    return {
      id: v.id, versionNo: v.versionNo, effectiveFrom: fromDbDate(v.effectiveFrom),
      stops: v.stops.map((s) => ({ stopId: s.stopId, name: s.stop.name, landmark: s.stop.landmark, order: s.stopOrder, morningTime: s.morningTime, afternoonTime: s.afternoonTime })),
    };
  }

  private readonly routeInclude = {
    defaultVehicle: { select: { id: true, label: true, seatCapacity: true, vehicle: { select: { plate: true } } } },
    versions: { include: { stops: { include: { stop: { select: { name: true, landmark: true } } }, orderBy: { stopOrder: 'asc' } } }, orderBy: { effectiveFrom: 'asc' } },
    staff: { include: { employee: { select: { id: true, person: { select: { fullName: true } } } } }, orderBy: { validFrom: 'asc' } },
    driverEmployee: { select: { id: true, person: { select: { fullName: true } } } },
  } satisfies Prisma.TransportRouteInclude;

  /** Kursi terpakai: pendaftaran disetujui, termasuk yang berhenti tetapi masih ikut sampai tanggal akhirnya. */
  private seatsTakenWhere(routeId: string, today: string, exceptId?: string): Prisma.TransportEnrollmentWhereInput {
    return { routeId, ...(exceptId ? { id: { not: exceptId } } : {}), OR: [{ status: 'ACCEPTED' }, { status: 'ENDED', endDate: { gte: toDbDate(today) } }] };
  }

  async routes(auth: AuthContext, onlyId?: string): Promise<TransportRouteView[]> {
    if (!this.canRead(auth)) throw new ForbiddenException('Hanya koordinator transportasi.');
    const { today } = await this.clock(auth.schoolId);
    const rows = await this.prisma.transportRoute.findMany({ where: { schoolId: auth.schoolId, ...(onlyId ? { id: onlyId } : {}) }, include: this.routeInclude, orderBy: { code: 'asc' } });
    if (onlyId && !rows.length) throw new NotFoundException('Rute tidak ditemukan.');
    const counts = await this.prisma.transportEnrollment.groupBy({ by: ['routeId', 'status'], where: { routeId: { in: rows.map((r) => r.id) }, status: { in: [...ACTIVE_ENROLLMENT] } }, _count: { _all: true } });
    const endingSeats = await this.prisma.transportEnrollment.groupBy({ by: ['routeId'], where: { routeId: { in: rows.map((r) => r.id) }, status: 'ENDED', endDate: { gte: toDbDate(today) } }, _count: { _all: true } });
    const c = (id: string, s: string) => counts.find((x) => x.routeId === id && x.status === s)?._count._all ?? 0;
    return rows.map((r) => {
      const current = [...r.versions].reverse().find((v) => fromDbDate(v.effectiveFrom) <= today) ?? null;
      return {
        id: r.id, code: r.code, name: r.name,
        defaultVehicle: r.defaultVehicle ? { id: r.defaultVehicle.id, label: r.defaultVehicle.label, plate: r.defaultVehicle.vehicle.plate, seatCapacity: r.defaultVehicle.seatCapacity } : null,
        driverName: r.driverName, driverPhone: r.driverPhone, isActive: r.isActive, feeRoundTrip: r.feeRoundTrip, feeOneWay: r.feeOneWay,
        driverEmployee: r.driverEmployee ? { id: r.driverEmployee.id, fullName: r.driverEmployee.person.fullName } : null,
        current: current ? this.versionView(current) : null,
        upcoming: r.versions.filter((v) => fromDbDate(v.effectiveFrom) > today).map((v) => this.versionView(v)),
        staff: r.staff.map((s) => ({ id: s.id, employee: { id: s.employee.id, fullName: s.employee.person.fullName }, validFrom: fromDbDate(s.validFrom), validUntil: fromDbDate(s.validUntil) })),
        counts: { accepted: c(r.id, 'ACCEPTED') + (endingSeats.find((x) => x.routeId === r.id)?._count._all ?? 0), applied: c(r.id, 'APPLIED'), waitlisted: c(r.id, 'WAITLISTED'), capacity: r.defaultVehicle?.seatCapacity ?? null },
      };
    });
  }

  async saveRoute(auth: AuthContext, id: string | null, input: z.infer<typeof TransportRouteSchema>, meta: RequestMeta) {
    this.requireManager(auth);
    if (input.defaultVehicleId && !(await this.prisma.schoolVehicle.findFirst({ where: { id: input.defaultVehicleId, schoolId: auth.schoolId } }))) throw validationFailed('Kendaraan tidak ditemukan.', { defaultVehicleId: ['Pilih kendaraan.'] });
    const driver = await this.activeEmployee(auth, input.driverEmployeeId, 'driverEmployeeId', 'Pengemudi');
    // Pengemudi pegawai: namanya dipakai bila nama pengemudi tidak diisi.
    const data = { ...input, defaultVehicleId: input.defaultVehicleId ?? null, driverEmployeeId: driver?.id ?? null, driverName: input.driverName ?? driver?.fullName ?? null };
    try {
      let rowId = id;
      if (id) {
        const n = await this.prisma.transportRoute.updateMany({ where: { id, schoolId: auth.schoolId }, data });
        if (!n.count) throw new NotFoundException('Rute tidak ditemukan.');
      } else rowId = (await this.prisma.transportRoute.create({ data: { ...data, schoolId: auth.schoolId } })).id;
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: id ? 'transport.route_update' : 'transport.route_create', entityType: 'transport_route', entityId: rowId!, requestId: meta.requestId, metadata: input });
      return { id: rowId! };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Kode rute sudah dipakai.', { code: ['Sudah ada.'] });
      throw err;
    }
  }

  private async activeEmployee(auth: AuthContext, id: string | null | undefined, field: string, label: string) {
    if (!id) return null;
    const e = await this.prisma.employee.findFirst({ where: { id, schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true, person: { select: { fullName: true } } } });
    if (!e) throw validationFailed(`${label} harus pegawai aktif.`, { [field]: ['Pilih pegawai.'] });
    return { id: e.id, fullName: e.person.fullName };
  }

  private async ownRoute(auth: AuthContext, id: string) {
    const r = await this.prisma.transportRoute.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!r) throw new NotFoundException('Rute tidak ditemukan.');
    return r;
  }

  /** Versi baru urutan halte, berlaku mulai tanggal tertentu (hari ini atau sesudahnya). */
  async addVersion(auth: AuthContext, routeId: string, input: z.infer<typeof RouteVersionSchema>, meta: RequestMeta) {
    this.requireManager(auth);
    await this.ownRoute(auth, routeId);
    const { today } = await this.clock(auth.schoolId);
    if (input.effectiveFrom < today) throw validationFailed('Versi rute berlaku mulai hari ini atau sesudahnya.', { effectiveFrom: ['Tidak boleh tanggal lalu.'] });
    const stops = await this.prisma.transportStop.findMany({ where: { id: { in: input.stops.map((s) => s.stopId) }, schoolId: auth.schoolId, isActive: true }, select: { id: true } });
    if (stops.length !== input.stops.length) throw validationFailed('Ada halte yang tidak ditemukan atau nonaktif.', { stops: ['Periksa halte.'] });
    try {
      const v = await this.prisma.$transaction(async (tx) => {
        const last = await tx.transportRouteVersion.aggregate({ where: { routeId }, _max: { versionNo: true } });
        // Versi yang belum berlaku boleh diganti dengan versi baru pada tanggal yang sama.
        await tx.transportRouteVersion.deleteMany({ where: { routeId, effectiveFrom: toDbDate(input.effectiveFrom), trips: { none: {} } } });
        const row = await tx.transportRouteVersion.create({
          data: {
            routeId, versionNo: (last._max.versionNo ?? 0) + 1, effectiveFrom: toDbDate(input.effectiveFrom), createdById: auth.userId,
            stops: { create: input.stops.map((s, i) => ({ stopId: s.stopId, stopOrder: i + 1, morningTime: s.morningTime, afternoonTime: s.afternoonTime })) },
          },
        });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'transport.route_version', entityType: 'transport_route', entityId: routeId, requestId: meta.requestId, metadata: { versionNo: row.versionNo, effectiveFrom: input.effectiveFrom, stops: input.stops.length } }, tx);
        return row;
      });
      return { id: v.id, versionNo: v.versionNo };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Sudah ada versi yang dipakai perjalanan pada tanggal itu. Pilih tanggal berlaku lain.', { effectiveFrom: ['Sudah ada.'] });
      throw err;
    }
  }

  async addStaff(auth: AuthContext, routeId: string, input: z.infer<typeof RouteStaffSchema>, meta: RequestMeta) {
    this.requireManager(auth);
    await this.ownRoute(auth, routeId);
    const emp = await this.prisma.employee.findFirst({ where: { id: input.employeeId, schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true } });
    if (!emp) throw validationFailed('Pendamping harus pegawai aktif.', { employeeId: ['Pilih pegawai aktif.'] });
    const from = toDbDate(input.validFrom);
    const until = toDbDate(input.validUntil ?? null);
    const clash = await this.prisma.transportRouteStaff.findFirst({
      where: { employeeId: emp.id, OR: [{ validUntil: null }, { validUntil: { gte: from } }], ...(until ? { validFrom: { lte: until } } : {}) },
      select: { route: { select: { id: true, code: true } } },
    });
    if (clash) throw conflict(clash.route.id === routeId ? 'Pegawai ini sudah menjadi pendamping rute ini pada tanggal itu.' : `Pegawai ini sudah mendampingi rute ${clash.route.code} pada tanggal itu.`, { employeeId: ['Bentrok penugasan.'] });
    const row = await this.prisma.transportRouteStaff.create({ data: { routeId, employeeId: emp.id, validFrom: from, validUntil: until, createdById: auth.userId } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'transport.staff_add', entityType: 'transport_route', entityId: routeId, requestId: meta.requestId, metadata: input });
    return { id: row.id };
  }

  async endStaff(auth: AuthContext, staffId: string, validUntil: string, meta: RequestMeta) {
    this.requireManager(auth);
    const s = await this.prisma.transportRouteStaff.findFirst({ where: { id: staffId, route: { schoolId: auth.schoolId } } });
    if (!s) throw new NotFoundException('Penugasan tidak ditemukan.');
    if (validUntil < fromDbDate(s.validFrom)) {
      await this.prisma.transportRouteStaff.delete({ where: { id: s.id } });
    } else {
      await this.prisma.transportRouteStaff.update({ where: { id: s.id }, data: { validUntil: toDbDate(validUntil) } });
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'transport.staff_end', entityType: 'transport_route', entityId: s.routeId, requestId: meta.requestId, metadata: { staffId, validUntil } });
  }

  /** Rute aktif untuk pendaftaran oleh wali (FR-39.1). */
  async options(auth: AuthContext): Promise<TransportOptions> {
    const routes = await this.prisma.transportRoute.findMany({ where: { schoolId: auth.schoolId, isActive: true }, include: this.routeInclude, orderBy: { code: 'asc' } });
    const { today } = await this.clock(auth.schoolId);
    const out: TransportOptions['routes'] = [];
    for (const r of routes) {
      const current = [...r.versions].reverse().find((v) => fromDbDate(v.effectiveFrom) <= today) ?? r.versions[0];
      if (!current) continue;
      const taken = await this.prisma.transportEnrollment.count({ where: this.seatsTakenWhere(r.id, today) });
      out.push({ id: r.id, code: r.code, name: r.name, stops: this.versionView(current).stops, seatsLeft: r.defaultVehicle ? Math.max(0, r.defaultVehicle.seatCapacity - taken) : null, feeRoundTrip: r.feeRoundTrip, feeOneWay: r.feeOneWay });
    }
    return { routes: out };
  }

  // ───────────── Pendaftaran (E39) ─────────────

  private async classes(studentIds: string[], date: string) {
    const rows = await this.prisma.enrollment.findMany({ where: { studentId: { in: studentIds }, ...activeOn(date) }, select: { studentId: true, classGroup: { select: { code: true } } } });
    return new Map(rows.map((r) => [r.studentId, r.classGroup.code]));
  }

  private enrollmentView(e: EnrollmentRow, cls: Map<string, string>): TransportEnrollmentView {
    return {
      id: e.id, student: { id: e.student.id, fullName: e.student.person.fullName, classGroup: cls.get(e.studentId) ?? null }, route: e.route,
      pickupStop: e.pickupStop, dropoffStop: e.dropoffStop, direction: e.direction, weekdays: e.weekdays, startDate: fromDbDate(e.startDate), endDate: fromDbDate(e.endDate),
      status: e.status, handover: e.handover, note: e.note, appliedAt: e.appliedAt.toISOString(), decisionNote: e.decisionNote, replacesId: e.replacesId, version: e.version,
    };
  }

  async enrollments(auth: AuthContext, q: z.infer<typeof EnrollmentQuerySchema>): Promise<TransportEnrollmentView[]> {
    if (!this.canRead(auth)) throw new ForbiddenException('Hanya koordinator transportasi.');
    const rows = await this.prisma.transportEnrollment.findMany({
      where: { schoolId: auth.schoolId, ...(q.status ? { status: q.status } : { status: { in: [...ACTIVE_ENROLLMENT] } }), ...(q.routeId ? { routeId: q.routeId } : {}) },
      include: ENROLLMENT_INCLUDE,
      orderBy: [{ status: 'asc' }, { appliedAt: 'asc' }],
    });
    const { today } = await this.clock(auth.schoolId);
    const cls = await this.classes([...new Set(rows.map((r) => r.studentId))], today);
    return rows.map((r) => this.enrollmentView(r, cls));
  }

  private async guardianChild(auth: AuthContext, studentId: string) {
    if (auth.activeRole !== 'GUARDIAN') throw new ForbiddenException('Pendaftaran antar-jemput diajukan orang tua/wali.');
    if (!(await this.scope.guardianChildIds(auth, 'attendance')).includes(studentId)) throw new NotFoundException('Siswa tidak ditemukan.');
  }

  async apply(auth: AuthContext, input: z.infer<typeof EnrollmentApplySchema>, meta: RequestMeta) {
    await this.guardianChild(auth, input.studentId);
    const { today } = await this.clock(auth.schoolId);
    if (input.startDate < today) throw validationFailed('Tanggal mulai tidak boleh sebelum hari ini.', { startDate: ['Pilih hari ini atau sesudahnya.'] });
    const route = await this.prisma.transportRoute.findFirst({ where: { id: input.routeId, schoolId: auth.schoolId, isActive: true }, include: { versions: { include: { stops: { select: { stopId: true } } }, orderBy: { effectiveFrom: 'asc' } } } });
    if (!route) throw validationFailed('Rute tidak tersedia.', { routeId: ['Pilih rute lain.'] });
    const version = [...route.versions].reverse().find((v) => fromDbDate(v.effectiveFrom) <= input.startDate) ?? route.versions[0];
    if (!version) throw validationFailed('Rute ini belum punya halte.', { routeId: ['Pilih rute lain.'] });
    const onRoute = new Set(version.stops.map((s) => s.stopId));
    const pickup = input.direction === 'AFTERNOON' ? null : input.pickupStopId;
    const dropoff = input.direction === 'MORNING' ? null : input.dropoffStopId;
    if (pickup && !onRoute.has(pickup)) throw validationFailed('Halte naik tidak ada di rute ini.', { pickupStopId: ['Pilih halte pada rute.'] });
    if (dropoff && !onRoute.has(dropoff)) throw validationFailed('Halte turun tidak ada di rute ini.', { dropoffStopId: ['Pilih halte pada rute.'] });
    const active = await this.prisma.transportEnrollment.findMany({ where: { studentId: input.studentId, status: { in: [...ACTIVE_ENROLLMENT] } }, select: { id: true, status: true, replacesId: true } });
    if (input.replacesId) {
      if (!active.some((a) => a.id === input.replacesId && a.status === 'ACCEPTED')) throw conflict('Pendaftaran yang ingin diganti tidak sedang berjalan.');
      if (active.some((a) => a.replacesId === input.replacesId)) throw conflict('Sudah ada pengajuan pindah yang menunggu. Batalkan dulu bila ingin mengubahnya.');
    } else if (active.length) {
      throw conflict('Anak ini sudah terdaftar atau sedang mengajukan antar-jemput. Ajukan pindah rute/halte dari pendaftaran yang berjalan.');
    }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const e = await tx.transportEnrollment.create({
          data: {
            schoolId: auth.schoolId, studentId: input.studentId, routeId: route.id, pickupStopId: pickup, dropoffStopId: dropoff, direction: input.direction,
            weekdays: [...new Set(input.weekdays)].sort((a, b) => a - b), startDate: toDbDate(input.startDate), note: input.note, replacesId: input.replacesId ?? null, appliedById: auth.userId,
          },
          include: ENROLLMENT_INCLUDE,
        });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'transport.enrollment_apply', entityType: 'transport_enrollment', entityId: e.id, requestId: meta.requestId, metadata: { routeId: route.id, direction: input.direction, replacesId: input.replacesId ?? null } }, tx);
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `transport.enrollment_applied:${e.id}`, eventType: 'transport.enrollment_applied' },
          (await this.coordinatorIds(tx, auth.schoolId, auth.userId)).map((u) => ({ recipientId: u, title: `${input.replacesId ? 'Pengajuan pindah' : 'Pendaftaran'} antar-jemput: ${e.student.person.fullName}`, body: `Rute ${route.code} · mulai ${input.startDate}`, link: '/transport/enrollments' })));
        return e;
      });
      return { id: row.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Anak ini sudah terdaftar atau sedang mengajukan antar-jemput.');
      throw err;
    }
  }

  /** Menaikkan daftar tunggu tertua selama kursi masih ada. Aman diulang. */
  private async promoteWaitlist(tx: Db, routeId: string, actorId: string, today: string) {
    await tx.$queryRaw`SELECT id FROM transport_route WHERE id = ${routeId}::uuid FOR UPDATE`;
    const route = await tx.transportRoute.findUniqueOrThrow({ where: { id: routeId }, select: { schoolId: true, code: true, defaultVehicle: { select: { seatCapacity: true } } } });
    if (!route.defaultVehicle) return 0;
    let taken = await tx.transportEnrollment.count({ where: this.seatsTakenWhere(routeId, today) });
    const waiting = await tx.transportEnrollment.findMany({ where: { routeId, status: 'WAITLISTED' }, orderBy: { appliedAt: 'asc' }, include: ENROLLMENT_INCLUDE });
    let n = 0;
    for (const w of waiting) {
      if (taken >= route.defaultVehicle.seatCapacity) break;
      await tx.transportEnrollment.update({ where: { id: w.id }, data: { status: 'ACCEPTED', decidedAt: new Date(), decidedById: actorId, decisionNote: 'Naik dari daftar tunggu.', version: { increment: 1 } } });
      if (w.replacesId) await this.endReplaced(tx, w.replacesId, fromDbDate(w.startDate), actorId, today);
      taken++;
      n++;
      await this.notifications.emit(tx, { schoolId: route.schoolId, sourceEventId: `transport.enrollment_promoted:${w.id}`, eventType: 'transport.enrollment_decided' }, [
        { recipientId: w.appliedById, title: `Antar-jemput disetujui: ${w.student.person.fullName}`, body: `Naik dari daftar tunggu rute ${route.code}, mulai ${fromDbDate(w.startDate)}.`, link: '/guardian/transport' },
      ]);
      const coordinators = await this.coordinatorIds(tx, route.schoolId);
      await this.notifications.emit(tx, { schoolId: route.schoolId, sourceEventId: `transport.waitlist_promoted:${w.id}`, eventType: 'transport.waitlist_promoted' },
        coordinators.map((u) => ({ recipientId: u, title: `Daftar tunggu naik: ${w.student.person.fullName}`, body: `Rute ${route.code}.`, link: '/transport/enrollments' })));
    }
    return n;
  }

  /** Pendaftaran lama yang digantikan berhenti sehari sebelum pendaftaran baru mulai. */
  private async endReplaced(tx: Db, oldId: string, newStart: string, actorId: string, today: string) {
    const old = await tx.transportEnrollment.findUnique({ where: { id: oldId } });
    if (!old || old.status !== 'ACCEPTED') return;
    const end = addDays(newStart, -1) < fromDbDate(old.startDate) ? fromDbDate(old.startDate) : addDays(newStart, -1);
    await tx.transportEnrollment.update({ where: { id: oldId }, data: { status: 'ENDED', endDate: toDbDate(end), decisionNote: 'Digantikan pengajuan pindah.', decidedById: actorId, version: { increment: 1 } } });
    await this.promoteWaitlist(tx, old.routeId, actorId, today);
  }

  async decide(auth: AuthContext, id: string, input: z.infer<typeof EnrollmentDecisionSchema>, meta: RequestMeta) {
    this.requireManager(auth);
    const e = await this.prisma.transportEnrollment.findFirst({ where: { id, schoolId: auth.schoolId }, include: { ...ENROLLMENT_INCLUDE, route: { select: { id: true, code: true, name: true, defaultVehicle: { select: { seatCapacity: true } } } } } });
    if (!e) throw new NotFoundException('Pendaftaran tidak ditemukan.');
    if (e.version !== input.version) throw conflict('Pendaftaran ini baru saja berubah. Muat ulang halaman.');
    if (e.status !== 'APPLIED' && e.status !== 'WAITLISTED') throw conflict('Pendaftaran sudah diputuskan.');
    const { today } = await this.clock(auth.schoolId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM transport_route WHERE id = ${e.routeId}::uuid FOR UPDATE`;
      let to: 'ACCEPTED' | 'WAITLISTED' | 'REJECTED' = 'REJECTED';
      if (input.accept) {
        if (!e.route.defaultVehicle) throw validationFailed('Tetapkan kendaraan bawaan rute ini dulu agar kapasitas kursi diketahui.');
        // Pindah halte pada rute yang sama tidak menambah kursi: kursi lama dipakai pendaftaran baru.
        const old = e.replacesId ? await tx.transportEnrollment.findUnique({ where: { id: e.replacesId }, select: { routeId: true } }) : null;
        const taken = await tx.transportEnrollment.count({ where: this.seatsTakenWhere(e.routeId, today, old?.routeId === e.routeId ? e.replacesId! : undefined) });
        to = taken < e.route.defaultVehicle.seatCapacity ? 'ACCEPTED' : 'WAITLISTED';
        if (to === 'WAITLISTED' && e.status === 'WAITLISTED') throw conflict(`Kursi penuh (${e.route.defaultVehicle.seatCapacity}); pendaftaran tetap di daftar tunggu.`);
      }
      const n = await tx.transportEnrollment.updateMany({
        where: { id, version: e.version },
        data: { status: to, decidedAt: new Date(), decidedById: auth.userId, decisionNote: to === 'WAITLISTED' ? (input.note ?? 'Kursi penuh.') : input.note, version: { increment: 1 } },
      });
      if (!n.count) throw conflict('Pendaftaran ini baru saja berubah. Muat ulang halaman.');
      if (to === 'ACCEPTED' && e.replacesId) await this.endReplaced(tx, e.replacesId, fromDbDate(e.startDate), auth.userId, today);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `transport.enrollment_${to.toLowerCase()}`, entityType: 'transport_enrollment', entityId: id, requestId: meta.requestId, metadata: { note: input.note } }, tx);
      const title = to === 'ACCEPTED' ? 'Antar-jemput disetujui' : to === 'WAITLISTED' ? 'Antar-jemput: daftar tunggu' : 'Antar-jemput ditolak';
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `transport.enrollment_decided:${id}:${to}`, eventType: 'transport.enrollment_decided' }, [
        { recipientId: e.appliedById, title: `${title}: ${e.student.person.fullName}`, body: input.note ?? (to === 'WAITLISTED' ? 'Kursi penuh; anak Anda naik otomatis bila ada kursi.' : `Rute ${e.route.code}, mulai ${fromDbDate(e.startDate)}.`), link: '/guardian/transport' },
      ]);
      return { status: to };
    }, { timeout: 20000 });
  }

  /** Wali atau koordinator menghentikan pendaftaran (tanggal akhir inklusif), atau membatalkan pengajuan. */
  async end(auth: AuthContext, id: string, input: z.infer<typeof EnrollmentEndSchema>, meta: RequestMeta) {
    const e = await this.prisma.transportEnrollment.findFirst({ where: { id, schoolId: auth.schoolId }, include: ENROLLMENT_INCLUDE });
    if (!e) throw new NotFoundException('Pendaftaran tidak ditemukan.');
    if (!this.isManager(auth)) await this.guardianChild(auth, e.studentId);
    if (e.version !== input.version) throw conflict('Pendaftaran ini baru saja berubah. Muat ulang halaman.');
    const { today } = await this.clock(auth.schoolId);
    if (!(ACTIVE_ENROLLMENT as readonly string[]).includes(e.status)) throw conflict('Pendaftaran ini sudah tidak aktif.');
    const accepted = e.status === 'ACCEPTED';
    if (accepted && input.endDate < addDays(today, -1)) throw validationFailed('Tanggal akhir paling awal kemarin.', { endDate: ['Pilih kemarin, hari ini, atau sesudahnya.'] });
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.transportEnrollment.updateMany({
        where: { id, version: e.version },
        data: accepted ? { status: 'ENDED', endDate: toDbDate(input.endDate < fromDbDate(e.startDate) ? fromDbDate(e.startDate) : input.endDate), version: { increment: 1 } } : { status: 'CANCELLED', version: { increment: 1 } },
      });
      if (!n.count) throw conflict('Pendaftaran ini baru saja berubah. Muat ulang halaman.');
      // Pendaftaran berhenti sebelum mulai tidak ikut sama sekali.
      if (accepted && input.endDate < fromDbDate(e.startDate)) await tx.transportEnrollment.update({ where: { id }, data: { status: 'CANCELLED' } });
      if (accepted) await this.promoteWaitlist(tx, e.routeId, auth.userId, today);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: accepted ? 'transport.enrollment_end' : 'transport.enrollment_cancel', entityType: 'transport_enrollment', entityId: id, requestId: meta.requestId, metadata: { endDate: input.endDate } }, tx);
    }, { timeout: 20000 });
  }

  async setHandover(auth: AuthContext, id: string, input: z.infer<typeof EnrollmentHandoverSchema>, meta: RequestMeta) {
    this.requireManager(auth);
    const n = await this.prisma.transportEnrollment.updateMany({ where: { id, schoolId: auth.schoolId, version: input.version }, data: { handover: input.handover, version: { increment: 1 } } });
    if (!n.count) throw conflict('Pendaftaran ini baru saja berubah atau tidak ditemukan. Muat ulang halaman.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'transport.enrollment_handover', entityType: 'transport_enrollment', entityId: id, requestId: meta.requestId, metadata: { handover: input.handover } });
  }

  // ───────────── Tidak ikut (FR-39.4) ─────────────

  private skipOpen(date: string, direction: TripDirection, today: string, time: string) {
    return date > today || (date === today && time < SKIP_CUTOFF[direction]);
  }

  async skip(auth: AuthContext, input: z.infer<typeof TransportSkipSchema>, meta: RequestMeta, now = new Date()) {
    await this.guardianChild(auth, input.studentId);
    const { today, time } = await this.clock(auth.schoolId, now);
    if (!this.skipOpen(input.date, input.direction, today, time)) throw conflict(`Batas memberi tahu tidak ikut (${SKIP_CUTOFF[input.direction]}) sudah lewat. Hubungi pendamping.`);
    const e = await this.prisma.transportEnrollment.findFirst({
      where: { studentId: input.studentId, direction: { in: [input.direction, 'BOTH'] }, startDate: { lte: toDbDate(input.date) }, OR: [{ status: 'ACCEPTED' }, { status: 'ENDED', endDate: { gte: toDbDate(input.date) } }] },
      select: { id: true },
    });
    if (!e) throw conflict('Anak tidak terdaftar antar-jemput untuk tanggal dan arah itu.');
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const s = await tx.transportSkip.create({ data: { studentId: input.studentId, date: toDbDate(input.date), direction: input.direction, createdById: auth.userId } });
        const riders = await tx.transportTripRider.findMany({ where: { studentId: input.studentId, status: 'SCHEDULED', trip: { date: toDbDate(input.date), direction: input.direction } }, select: { id: true } });
        for (const r of riders) await this.applyStatus(tx, r.id, 'SCHEDULED', { status: 'SKIPPED', changeReason: 'Diberitahukan wali tidak ikut.' }, auth.userId, 'CORRECTED', 'Wali: tidak ikut', `skip:${s.id}:${r.id}`);
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'transport.skip', entityType: 'transport_skip', entityId: s.id, requestId: meta.requestId, metadata: input }, tx);
        return s;
      });
      return { id: row.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Sudah ditandai tidak ikut.');
      throw err;
    }
  }

  async undoSkip(auth: AuthContext, id: string, meta: RequestMeta, now = new Date()) {
    const s = await this.prisma.transportSkip.findFirst({ where: { id, student: { schoolId: auth.schoolId } } });
    if (!s) throw new NotFoundException('Tanda tidak ikut tidak ditemukan.');
    await this.guardianChild(auth, s.studentId);
    const { today, time } = await this.clock(auth.schoolId, now);
    const dir = s.direction as TripDirection;
    if (!this.skipOpen(fromDbDate(s.date), dir, today, time)) throw conflict(`Batas waktu (${SKIP_CUTOFF[dir]}) sudah lewat. Hubungi pendamping.`);
    await this.prisma.$transaction(async (tx) => {
      await tx.transportSkip.delete({ where: { id } });
      const riders = await tx.transportTripRider.findMany({ where: { studentId: s.studentId, status: 'SKIPPED', trip: { date: s.date, direction: s.direction } }, select: { id: true } });
      for (const r of riders) await this.applyStatus(tx, r.id, 'SKIPPED', { status: 'SCHEDULED', changeReason: null }, auth.userId, 'CORRECTED', 'Wali: batal tidak ikut', `unskip:${id}:${r.id}`);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'transport.skip_undo', entityType: 'transport_skip', entityId: id, requestId: meta.requestId }, tx);
    });
  }

  /** Mengubah status penumpang bila status saat ini masih sama, sekaligus mencatat kejadiannya. */
  private async applyStatus(tx: Db, riderId: string, from: RiderStatus, data: Prisma.TransportTripRiderUpdateManyMutationInput & { status: RiderStatus }, actorId: string, kind: 'BOARDED' | 'ALIGHTED' | 'NOT_BOARDED' | 'CORRECTED', note: string | null, clientKey: string, occurredAt = new Date(), stopId: string | null = null) {
    const n = await tx.transportTripRider.updateMany({ where: { id: riderId, status: from }, data: { ...data, version: { increment: 1 } } });
    if (!n.count) return false;
    await tx.transportBoardingEvent.create({ data: { riderId, kind, stopId, occurredAt, actorId, clientKey, fromStatus: from, toStatus: data.status, note } });
    return true;
  }

  // ───────────── Perjalanan dan manifest (E40) ─────────────

  private counts(riders: { status: RiderStatus }[]): TripCounts {
    const c = (s: RiderStatus) => riders.filter((r) => r.status === s).length;
    return { total: riders.filter((r) => r.status !== 'REMOVED').length, scheduled: c('SCHEDULED'), boarded: c('BOARDED'), alighted: c('ALIGHTED'), notBoarded: c('NOT_BOARDED'), skipped: c('SKIPPED') };
  }

  private tripTimes(t: TripRow) {
    const times = t.routeVersion.stops.map((s) => (t.direction === 'MORNING' ? s.morningTime : s.afternoonTime)).sort();
    return { first: times[0] ?? null, last: times.at(-1) ?? null };
  }

  private tripView(t: TripRow): TripView {
    const { first, last } = this.tripTimes(t);
    return {
      id: t.id, route: t.route, date: fromDbDate(t.date), direction: t.direction as TripDirection, status: t.status,
      vehicle: t.vehicle ? { id: t.vehicle.id, label: t.vehicle.label, plate: t.vehicle.vehicle.plate } : null, driverName: t.driverName,
      driverEmployee: t.driver ? { id: t.driver.id, fullName: t.driver.person.fullName } : null,
      escort: t.escort ? { id: t.escort.id, fullName: t.escort.person.fullName } : null, delayMinutes: t.delayMinutes,
      departedAt: t.departedAt?.toISOString() ?? null, completedAt: t.completedAt?.toISOString() ?? null, cancelReason: t.cancelReason,
      firstTime: first, lastTime: last, counts: this.counts(t.riders), version: t.version,
    };
  }

  /**
   * Membuat perjalanan pagi dan pulang untuk semua rute aktif pada satu hari sekolah, beserta manifestnya
   * (snapshot pendaftaran saat itu). Perjalanan yang sudah ada tidak diubah, sehingga aman diulang (FR-40.1).
   */
  async ensureTrips(schoolId: string, date: string) {
    if (!(await isSchoolDay(this.prisma, schoolId, date))) return 0;
    const routes = await this.prisma.transportRoute.findMany({
      where: { schoolId, isActive: true },
      include: { versions: { where: { effectiveFrom: { lte: toDbDate(date) } }, orderBy: { effectiveFrom: 'desc' }, take: 1, select: { id: true } }, staff: { where: { validFrom: { lte: toDbDate(date) }, OR: [{ validUntil: null }, { validUntil: { gte: toDbDate(date) } }], employee: { status: 'ACTIVE' } }, orderBy: { validFrom: 'asc' }, select: { employeeId: true } } },
    });
    let created = 0;
    for (const r of routes) {
      const version = r.versions[0];
      if (!version) continue;
      for (const direction of ['MORNING', 'AFTERNOON'] as const) {
        if (await this.prisma.transportTrip.findUnique({ where: { routeId_date_direction: { routeId: r.id, date: toDbDate(date), direction } }, select: { id: true } })) continue;
        const vehicle = r.defaultVehicleId ? await this.vehicleFit(this.prisma, r.defaultVehicleId) : null;
        const enrollments = await this.prisma.transportEnrollment.findMany({
          where: {
            routeId: r.id, direction: { in: [direction, 'BOTH'] }, weekdays: { has: isoDayOfWeek(date) }, startDate: { lte: toDbDate(date) },
            OR: [{ status: 'ACCEPTED', OR: [{ endDate: null }, { endDate: { gte: toDbDate(date) } }] }, { status: 'ENDED', endDate: { gte: toDbDate(date) } }],
            student: { status: 'ACTIVE' },
          },
          select: { id: true, studentId: true, pickupStopId: true, dropoffStopId: true, handover: true, note: true },
        });
        const skips = new Set((await this.prisma.transportSkip.findMany({ where: { studentId: { in: enrollments.map((e) => e.studentId) }, date: toDbDate(date), direction }, select: { studentId: true } })).map((s) => s.studentId));
        try {
          await this.prisma.transportTrip.create({
            data: {
              schoolId, routeId: r.id, versionId: version.id, date: toDbDate(date), direction, vehicleId: vehicle?.fit ? vehicle.id : null, driverName: r.driverName, driverEmployeeId: r.driverEmployeeId, escortEmployeeId: r.staff[0]?.employeeId ?? null,
              riders: {
                create: enrollments.map((e) => ({
                  studentId: e.studentId, enrollmentId: e.id, stopId: direction === 'MORNING' ? e.pickupStopId : e.dropoffStopId, note: e.note,
                  handover: direction === 'AFTERNOON' && e.handover, status: skips.has(e.studentId) ? 'SKIPPED' : 'SCHEDULED', changeReason: skips.has(e.studentId) ? 'Diberitahukan wali tidak ikut.' : null,
                })),
              },
            },
          });
          created++;
        } catch (err) {
          if (!isUniqueViolation(err)) throw err;
        }
      }
    }
    return created;
  }

  async trips(auth: AuthContext, q: z.infer<typeof TripQuerySchema>): Promise<TripView[]> {
    const { today } = await this.clock(auth.schoolId);
    const date = q.date ?? today;
    const mine = q.mine === '1' || !this.canRead(auth);
    const me = mine ? await this.myEmployeeId(auth) : null;
    if (mine && !me) return [];
    const rows = await this.prisma.transportTrip.findMany({
      where: { schoolId: auth.schoolId, date: toDbDate(date), ...(q.routeId ? { routeId: q.routeId } : {}), ...(mine ? { OR: [{ escortEmployeeId: me! }, { driverEmployeeId: me! }] } : {}) },
      include: TRIP_INCLUDE,
      orderBy: [{ direction: 'asc' }, { route: { code: 'asc' } }],
    });
    return rows.map((t) => this.tripView(t));
  }

  private async tripAccess(auth: AuthContext, id: string) {
    const t = await this.prisma.transportTrip.findFirst({ where: { id, schoolId: auth.schoolId }, include: TRIP_INCLUDE });
    if (!t) throw new NotFoundException('Perjalanan tidak ditemukan.');
    const me = await this.myEmployeeId(auth);
    const isEscort = !!me && t.escortEmployeeId === me;
    // Pengemudi berakun hanya membaca manifest (kecuali juga ditugaskan sebagai pendamping).
    const isDriver = !!me && t.driverEmployeeId === me;
    if (!this.canRead(auth) && !isEscort && !isDriver) throw new NotFoundException('Perjalanan tidak ditemukan.');
    const { today } = await this.clock(auth.schoolId);
    // Pendamping mencatat pada hari perjalanan; koordinator juga boleh mengoreksi sesudahnya.
    const canOperate = (this.isManager(auth) || (isEscort && fromDbDate(t.date) === today)) && t.status !== 'CANCELLED';
    return { t, canOperate, canManage: this.isManager(auth), today };
  }

  /** Siswa yang sudah dilepas lewat izin keluar hari itu otomatis "tidak naik: izin keluar" di perjalanan pulang (FR-40.4). */
  async syncExitPermits(tripId: string) {
    const t = await this.prisma.transportTrip.findUnique({ where: { id: tripId }, select: { direction: true, date: true, status: true, riders: { where: { status: 'SCHEDULED' }, select: { id: true, studentId: true } } } });
    if (!t || t.direction !== 'AFTERNOON' || t.status === 'CANCELLED' || !t.riders.length) return 0;
    const permits = await this.prisma.studentExitPermit.findMany({
      where: { studentId: { in: t.riders.map((r) => r.studentId) }, permitDate: t.date, status: 'RELEASED' },
      select: { id: true, studentId: true, release: { select: { releasedAt: true, guardUserId: true } } },
    });
    let n = 0;
    for (const p of permits) {
      const r = t.riders.find((x) => x.studentId === p.studentId);
      if (!r || !p.release) continue;
      const ok = await this.applyStatus(this.prisma, r.id, 'SCHEDULED', { status: 'NOT_BOARDED', notBoardedReason: 'EXIT_PERMIT' }, p.release.guardUserId, 'NOT_BOARDED', 'Dilepas lewat izin keluar.', `exit:${p.id}:${r.id}`, p.release.releasedAt);
      if (ok) n++;
    }
    return n;
  }

  async detail(auth: AuthContext, id: string): Promise<TripDetail> {
    const first = await this.tripAccess(auth, id);
    if (fromDbDate(first.t.date) === first.today) await this.syncExitPermits(id);
    const { t, canOperate, canManage } = await this.tripAccess(auth, id);
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const date = fromDbDate(t.date);
    const riders = await this.prisma.transportTripRider.findMany({
      where: { tripId: id },
      include: { student: { select: { id: true, person: { select: { fullName: true } } } }, stop: { select: { id: true, name: true } } },
      orderBy: { student: { person: { fullName: 'asc' } } },
    });
    const ids = riders.map((r) => r.studentId);
    const [cls, permits, attendance, pickup, events] = await Promise.all([
      this.classes(ids, date),
      this.prisma.studentExitPermit.findMany({ where: { studentId: { in: ids }, permitDate: t.date, status: { in: ['APPROVED', 'RELEASED'] } }, select: { studentId: true, status: true, plannedTime: true, release: { select: { releasedAt: true } } } }),
      t.direction === 'AFTERNOON'
        ? this.prisma.studentAttendanceRecord.findMany({ where: { studentId: { in: ids }, status: { in: ['ABSENT', 'SICK', 'EXCUSED'] }, session: { sessionDate: t.date, status: { not: 'CANCELLED' } } }, select: { studentId: true, status: true } })
        : Promise.resolve([]),
      this.prisma.studentGuardian.findMany({
        where: { studentId: { in: riders.filter((r) => r.handover).map((r) => r.studentId) }, status: 'VERIFIED', canPickUp: true, OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }] },
        select: { studentId: true, relationship: true, guardian: { select: { person: { select: { fullName: true } } } } },
      }),
      this.prisma.transportBoardingEvent.findMany({ where: { rider: { tripId: id } }, include: { rider: { select: { student: { select: { person: { select: { fullName: true } } } } } } }, orderBy: { occurredAt: 'desc' }, take: 100 }),
    ]);
    const actors = await this.prisma.user.findMany({ where: { id: { in: [...new Set(events.map((e) => e.actorId))] } }, select: { id: true, email: true, person: { select: { fullName: true } } } });
    const actorName = (uid: string) => { const u = actors.find((a) => a.id === uid); return u?.person?.fullName ?? u?.email ?? '—'; };
    const hhmm = (d: Date | null | undefined) => (d ? localParts(d, tz).time : null);
    const riderView = (r: (typeof riders)[number]): RiderView => {
      const flags: string[] = [];
      for (const p of permits.filter((x) => x.studentId === r.studentId)) flags.push(p.status === 'RELEASED' ? `Izin keluar: dilepas ${hhmm(p.release?.releasedAt) ?? ''}`.trim() : `Izin keluar disetujui (rencana ${p.plannedTime})`);
      const att = [...new Set(attendance.filter((a) => a.studentId === r.studentId).map((a) => a.status!))];
      if (att.length) flags.push(`Tercatat ${att.map((s) => ATTENDANCE_STATUS_LABELS[s].toLowerCase()).join('/')} di absensi hari ini`);
      return {
        id: r.id, student: { id: r.student.id, fullName: r.student.person.fullName, classGroup: cls.get(r.studentId) ?? null }, stop: r.stop, status: r.status,
        notBoardedReason: r.notBoardedReason, note: r.note, handover: r.handover, handoverTo: r.handoverTo, boardedAt: r.boardedAt?.toISOString() ?? null, alightedAt: r.alightedAt?.toISOString() ?? null,
        changeReason: r.changeReason, flags,
        pickupOptions: r.handover ? pickup.filter((p) => p.studentId === r.studentId).map((p) => `${p.guardian.person.fullName} (${GUARDIAN_RELATIONSHIP_LABELS[p.relationship]})`) : [],
        version: r.version,
      };
    };
    const visible = riders.filter((r) => r.status !== 'REMOVED' || canManage);
    const stops: TripDetail['stops'] = t.routeVersion.stops.map((s) => ({
      stopId: s.stopId, name: s.stop.name, landmark: s.stop.landmark, time: t.direction === 'MORNING' ? s.morningTime : s.afternoonTime,
      riders: visible.filter((r) => r.stopId === s.stopId).map(riderView),
    }));
    const known = new Set(t.routeVersion.stops.map((s) => s.stopId));
    const loose = visible.filter((r) => !r.stopId || !known.has(r.stopId));
    if (loose.length) stops.push({ stopId: null, name: 'Halte lain / belum ditentukan', landmark: null, time: null, riders: loose.map(riderView) });
    if (t.direction === 'AFTERNOON') stops.sort((a, b) => (a.time ?? '99') .localeCompare(b.time ?? '99'));
    let options: TripDetail['options'] = null;
    if (canManage) {
      const [vehicles, escorts] = await Promise.all([this.vehicles(auth), this.prisma.employee.findMany({ where: { schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true, person: { select: { fullName: true } } }, orderBy: { person: { fullName: 'asc' } } })]);
      options = { vehicles: vehicles.filter((v) => v.isActive).map((v) => ({ id: v.id, label: `${v.label} · ${v.plate}`, fit: v.fit })), escorts: escorts.map((e) => ({ id: e.id, fullName: e.person.fullName })) };
    }
    return {
      trip: this.tripView(t), stops, canOperate, canManage, options,
      events: events.map((e) => ({ at: e.occurredAt.toISOString(), kind: e.toStatus, student: e.rider.student.person.fullName, actor: actorName(e.actorId), note: e.note })),
    };
  }

  private async managedTrip(auth: AuthContext, id: string, version: number) {
    this.requireManager(auth);
    const t = await this.prisma.transportTrip.findFirst({ where: { id, schoolId: auth.schoolId }, include: TRIP_INCLUDE });
    if (!t) throw new NotFoundException('Perjalanan tidak ditemukan.');
    if (t.version !== version) throw conflict('Perjalanan ini baru saja berubah. Muat ulang halaman.');
    if (t.status === 'COMPLETED' || t.status === 'CANCELLED') throw conflict('Perjalanan sudah selesai atau dibatalkan.');
    return t;
  }

  async updateTrip(auth: AuthContext, id: string, input: z.infer<typeof TripUpdateSchema>, meta: RequestMeta) {
    const t = await this.managedTrip(auth, id, input.version);
    if (input.vehicleId) {
      const v = await this.vehicleFit(this.prisma, input.vehicleId);
      if (!v || !v.isActive) throw validationFailed('Kendaraan tidak ditemukan.', { vehicleId: ['Pilih kendaraan.'] });
      if (!v.fit) throw validationFailed(`${v.label} tidak layak dipakai${v.unsafeTicket ? ` (tiket ${v.unsafeTicket.ticketNo})` : ''}.`, { vehicleId: ['Kendaraan tidak layak.'] });
    }
    await this.activeEmployee(auth, input.escortEmployeeId, 'escortEmployeeId', 'Pendamping');
    const driver = await this.activeEmployee(auth, input.driverEmployeeId, 'driverEmployeeId', 'Pengemudi');
    const n = await this.prisma.transportTrip.updateMany({ where: { id, version: t.version }, data: { vehicleId: input.vehicleId ?? null, driverName: input.driverName ?? driver?.fullName ?? null, driverEmployeeId: driver?.id ?? null, escortEmployeeId: input.escortEmployeeId ?? null, version: { increment: 1 } } });
    if (!n.count) throw conflict('Perjalanan ini baru saja berubah. Muat ulang halaman.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'transport.trip_update', entityType: 'transport_trip', entityId: id, requestId: meta.requestId, metadata: { ...input } });
  }

  private async riderGuardians(db: Db, studentIds: string[]) {
    const out = new Map<string, string[]>();
    for (const sid of studentIds) out.set(sid, await this.notifications.attendanceGuardianUserIds(db as never, sid));
    return out;
  }

  async cancelTrip(auth: AuthContext, id: string, input: z.infer<typeof TripCancelSchema>, meta: RequestMeta) {
    const t = await this.managedTrip(auth, id, input.version);
    if (t.status === 'DEPARTED' && t.riders.some((r) => r.status === 'BOARDED')) throw conflict('Masih ada siswa di kendaraan. Catat turun dulu sebelum membatalkan.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.transportTrip.updateMany({ where: { id, version: t.version }, data: { status: 'CANCELLED', cancelReason: input.reason, version: { increment: 1 } } });
      if (!n.count) throw conflict('Perjalanan ini baru saja berubah. Muat ulang halaman.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'transport.trip_cancel', entityType: 'transport_trip', entityId: id, requestId: meta.requestId, metadata: { reason: input.reason } }, tx);
      const riders = await tx.transportTripRider.findMany({ where: { tripId: id, status: 'SCHEDULED' }, select: { studentId: true } });
      const g = await this.riderGuardians(tx, riders.map((r) => r.studentId));
      const label = `${TRIP_DIRECTION_LABELS[t.direction as TripDirection].toLowerCase()} rute ${t.route.code}`;
      // FR-41.3: wali siswa di perjalanan itu diberi tahu.
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `transport.trip_cancelled:${id}`, eventType: 'transport.trip_cancelled' },
        [...new Set([...g.values()].flat())].map((u) => ({ recipientId: u, title: `Antar-jemput ${label} dibatalkan`, body: `${fromDbDate(t.date)}: ${input.reason}`, link: '/guardian/transport' })));
    });
  }

  async progress(auth: AuthContext, id: string, input: z.infer<typeof TripProgressSchema>, meta: RequestMeta) {
    const { t, canOperate } = await this.tripAccess(auth, id);
    if (!canOperate) throw new ForbiddenException('Hanya pendamping perjalanan ini pada hari perjalanan, atau koordinator.');
    if (t.version !== input.version) throw conflict('Perjalanan ini baru saja berubah. Muat ulang halaman.');
    if (t.status === 'COMPLETED' || t.status === 'CANCELLED') throw conflict('Perjalanan sudah selesai atau dibatalkan.');
    const label = `${TRIP_DIRECTION_LABELS[t.direction as TripDirection].toLowerCase()} rute ${t.route.code}`;
    if (input.action === 'COMPLETE') {
      const riders = await this.prisma.transportTripRider.findMany({ where: { tripId: id, status: { in: ['BOARDED', 'SCHEDULED'] } }, select: { status: true, student: { select: { person: { select: { fullName: true } } } } } });
      const onBoard = riders.filter((r) => r.status === 'BOARDED');
      if (onBoard.length) throw conflict(`Masih ada ${onBoard.length} siswa yang belum dicatat turun: ${onBoard.slice(0, 5).map((r) => r.student.person.fullName).join(', ')}. Perjalanan tidak dapat ditutup.`);
      if (riders.length) throw conflict(`Masih ada ${riders.length} siswa yang belum dicatat (naik atau tidak naik).`);
    }
    await this.prisma.$transaction(async (tx) => {
      const data: Prisma.TransportTripUpdateManyMutationInput =
        input.action === 'DEPART' ? { status: 'DEPARTED', departedAt: t.departedAt ?? new Date() }
        : input.action === 'DELAY' ? { delayMinutes: input.delayMinutes }
        : { status: 'COMPLETED', completedAt: new Date(), departedAt: t.departedAt ?? new Date() };
      const n = await tx.transportTrip.updateMany({ where: { id, version: t.version }, data: { ...data, version: { increment: 1 } } });
      if (!n.count) throw conflict('Perjalanan ini baru saja berubah. Muat ulang halaman.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `transport.trip_${input.action.toLowerCase()}`, entityType: 'transport_trip', entityId: id, requestId: meta.requestId, metadata: { delayMinutes: input.delayMinutes ?? null } }, tx);
      if (input.action === 'DELAY') {
        const riders = await tx.transportTripRider.findMany({ where: { tripId: id, status: { in: ['SCHEDULED', 'BOARDED'] } }, select: { studentId: true } });
        const g = await this.riderGuardians(tx, riders.map((r) => r.studentId));
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `transport.trip_delayed:${id}:${input.delayMinutes}:${t.version}`, eventType: 'transport.trip_delayed' },
          [...new Set([...g.values()].flat())].map((u) => ({ recipientId: u, title: `Antar-jemput ${label} terlambat ±${input.delayMinutes} menit`, body: 'Perkiraan waktu bergeser. Pendamping memberi kabar bila ada perubahan lagi.', link: '/guardian/transport' })));
      }
    });
  }

  async addRider(auth: AuthContext, tripId: string, input: z.infer<typeof AddRiderSchema>, meta: RequestMeta) {
    this.requireManager(auth);
    const t = await this.prisma.transportTrip.findFirst({ where: { id: tripId, schoolId: auth.schoolId }, include: { routeVersion: { select: { stops: { select: { stopId: true } } } } } });
    if (!t) throw new NotFoundException('Perjalanan tidak ditemukan.');
    if (t.status === 'COMPLETED' || t.status === 'CANCELLED') throw conflict('Perjalanan sudah selesai atau dibatalkan.');
    if (!(await this.prisma.student.findFirst({ where: { id: input.studentId, schoolId: auth.schoolId, status: 'ACTIVE' } }))) throw validationFailed('Siswa tidak ditemukan.', { studentId: ['Pilih siswa aktif.'] });
    if (input.stopId && !t.routeVersion.stops.some((s) => s.stopId === input.stopId)) throw validationFailed('Halte tidak ada di rute ini.', { stopId: ['Pilih halte pada rute.'] });
    const existing = await this.prisma.transportTripRider.findUnique({ where: { tripId_studentId: { tripId, studentId: input.studentId } } });
    if (existing && existing.status !== 'REMOVED') throw conflict('Siswa ini sudah ada di manifest.');
    await this.prisma.$transaction(async (tx) => {
      const r = existing
        ? await tx.transportTripRider.update({ where: { id: existing.id }, data: { status: 'SCHEDULED', stopId: input.stopId ?? existing.stopId, changeReason: input.reason, version: { increment: 1 } } })
        : await tx.transportTripRider.create({ data: { tripId, studentId: input.studentId, stopId: input.stopId ?? null, changeReason: input.reason } });
      await tx.transportBoardingEvent.create({ data: { riderId: r.id, kind: 'CORRECTED', occurredAt: new Date(), actorId: auth.userId, clientKey: `add:${r.id}:${Date.now()}`, fromStatus: existing?.status ?? null, toStatus: 'SCHEDULED', note: `Ditambahkan: ${input.reason}` } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'transport.rider_add', entityType: 'transport_trip', entityId: tripId, requestId: meta.requestId, metadata: { ...input } }, tx);
    });
  }

  async removeRider(auth: AuthContext, riderId: string, input: z.infer<typeof RemoveRiderSchema>, meta: RequestMeta) {
    this.requireManager(auth);
    const r = await this.prisma.transportTripRider.findFirst({ where: { id: riderId, trip: { schoolId: auth.schoolId } }, include: { trip: { select: { status: true } } } });
    if (!r) throw new NotFoundException('Siswa tidak ada di manifest.');
    if (r.version !== input.version) throw conflict('Data siswa ini baru saja berubah. Muat ulang halaman.');
    if (r.trip.status === 'COMPLETED' || r.trip.status === 'CANCELLED') throw conflict('Perjalanan sudah selesai atau dibatalkan.');
    if (r.status === 'BOARDED' || r.status === 'ALIGHTED' || r.status === 'REMOVED') throw conflict('Siswa yang sudah naik tidak dapat dihapus dari manifest; gunakan koreksi.');
    await this.prisma.$transaction(async (tx) => {
      const ok = await this.applyStatus(tx, riderId, r.status, { status: 'REMOVED', changeReason: input.reason }, auth.userId, 'CORRECTED', `Dihapus: ${input.reason}`, `remove:${riderId}:${r.version}`);
      if (!ok) throw conflict('Data siswa ini baru saja berubah. Muat ulang halaman.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'transport.rider_remove', entityType: 'transport_trip_rider', entityId: riderId, requestId: meta.requestId, metadata: { reason: input.reason } }, tx);
    });
  }

  /**
   * Catatan naik/turun dari pendamping (FR-40.3). Diproses satu per satu agar antrean dari perangkat yang
   * sempat luring tidak gagal seluruhnya; kunci perangkat yang sama tidak dicatat dua kali.
   */
  async board(auth: AuthContext, events: z.infer<typeof BoardingEventSchema>[], meta: RequestMeta) {
    const results: { clientKey: string; ok: boolean; status?: RiderStatus; error?: string }[] = [];
    for (const ev of events) {
      try {
        results.push({ clientKey: ev.clientKey, ok: true, status: await this.boardOne(auth, ev, meta) });
      } catch (err) {
        results.push({ clientKey: ev.clientKey, ok: false, error: (err as Error).message });
      }
    }
    return { results };
  }

  private async boardOne(auth: AuthContext, ev: z.infer<typeof BoardingEventSchema>, meta: RequestMeta): Promise<RiderStatus> {
    const dup = await this.prisma.transportBoardingEvent.findUnique({ where: { clientKey: ev.clientKey }, select: { rider: { select: { status: true } } } });
    if (dup) return dup.rider.status;
    const r = await this.prisma.transportTripRider.findFirst({
      where: { id: ev.riderId, trip: { schoolId: auth.schoolId } },
      include: { student: { select: { person: { select: { fullName: true } } } }, stop: { select: { name: true } }, trip: { select: { id: true, direction: true, status: true, route: { select: { code: true } } } } },
    });
    if (!r) throw new NotFoundException('Siswa tidak ada di manifest.');
    const { canOperate } = await this.tripAccess(auth, r.tripId);
    if (!canOperate) throw new ForbiddenException('Hanya pendamping perjalanan ini pada hari perjalanan, atau koordinator.');
    if (r.trip.status === 'COMPLETED' || r.trip.status === 'CANCELLED') throw conflict('Perjalanan sudah selesai atau dibatalkan.');
    const at = new Date(ev.occurredAt);
    const name = r.student.person.fullName;
    let data: Prisma.TransportTripRiderUpdateManyMutationInput & { status: RiderStatus };
    let from: RiderStatus;
    if (ev.kind === 'BOARDED') {
      if (r.status !== 'SCHEDULED' && r.status !== 'NOT_BOARDED' && r.status !== 'SKIPPED') throw conflict(`${name} sudah tercatat ${r.status === 'BOARDED' ? 'naik' : 'turun'}.`);
      from = r.status;
      data = { status: 'BOARDED', boardedAt: at, notBoardedReason: null };
    } else if (ev.kind === 'ALIGHTED') {
      if (r.status !== 'BOARDED') throw conflict(`${name} belum tercatat naik.`);
      if (r.handover && r.trip.direction === 'AFTERNOON' && !ev.handoverTo) throw validationFailed(`${name} wajib diserahkan ke penjemput berhak. Pilih penjemput.`, { handoverTo: ['Pilih penjemput.'] });
      from = 'BOARDED';
      data = { status: 'ALIGHTED', alightedAt: at, handoverTo: ev.handoverTo };
    } else {
      if (r.status !== 'SCHEDULED' && r.status !== 'SKIPPED') throw conflict(`${name} sudah tercatat naik/turun; gunakan koreksi.`);
      from = r.status;
      data = { status: 'NOT_BOARDED', notBoardedReason: ev.reason };
    }
    await this.prisma.$transaction(async (tx) => {
      const ok = await this.applyStatus(tx, r.id, from, data, auth.userId, ev.kind, ev.note ?? (ev.kind === 'NOT_BOARDED' ? NOT_BOARDED_REASON_LABELS[ev.reason!] : null), ev.clientKey, at, r.stopId);
      if (!ok) throw conflict('Data siswa ini baru saja berubah. Muat ulang manifest.');
      if (ev.kind === 'BOARDED') await tx.transportTrip.updateMany({ where: { id: r.tripId, status: 'SCHEDULED' }, data: { status: 'DEPARTED', departedAt: at, version: { increment: 1 } } });
      const guardians = await this.notifications.attendanceGuardianUserIds(tx, r.studentId);
      const dir = TRIP_DIRECTION_LABELS[r.trip.direction as TripDirection].toLowerCase();
      if (ev.kind !== 'NOT_BOARDED') {
        // FR-41.1: naik/turun ke wali, kecuali wali yang mematikan notifikasi rutin untuk anak ini.
        const muted = new Set((await tx.transportNoticeMute.findMany({ where: { studentId: r.studentId, userId: { in: guardians } }, select: { userId: true } })).map((m) => m.userId));
        const verb = ev.kind === 'BOARDED' ? 'naik' : r.trip.direction === 'MORNING' ? 'tiba di sekolah' : 'turun';
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `transport.${ev.kind.toLowerCase()}:${r.id}`, eventType: `transport.${ev.kind.toLowerCase()}` },
          guardians.filter((u) => !muted.has(u)).map((u) => ({ recipientId: u, title: `${name} ${verb} (antar-jemput ${dir})`, body: `${r.stop?.name ? `${r.stop.name} · ` : ''}rute ${r.trip.route.code}${ev.handoverTo ? ` · diserahkan ke ${ev.handoverTo}` : ''}`, link: '/guardian/transport' })));
      } else if (r.trip.direction === 'AFTERNOON' && ev.reason !== 'EXIT_PERMIT') {
        // FR-41.2: tidak naik pulang tanpa tanda tidak ikut atau izin keluar — wali dan koordinator, tidak dapat dimatikan.
        const coordinators = await this.coordinatorIds(tx, auth.schoolId);
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `transport.not_boarded:${r.id}`, eventType: 'transport.not_boarded' },
          [...guardians, ...coordinators].map((u) => ({ recipientId: u, title: `${name} tidak naik antar-jemput pulang`, body: `Rute ${r.trip.route.code}: ${NOT_BOARDED_REASON_LABELS[ev.reason!]}${ev.note ? ` (${ev.note})` : ''}. Pastikan anak sudah bersama penjemput.`, link: guardians.includes(u) ? '/guardian/transport' : `/transport/trips/${r.tripId}` })));
      }
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `transport.${ev.kind.toLowerCase()}`, entityType: 'transport_trip_rider', entityId: r.id, requestId: meta.requestId, metadata: { reason: ev.reason ?? null, occurredAt: ev.occurredAt } }, tx);
    });
    return data.status;
  }

  async correct(auth: AuthContext, riderId: string, input: z.infer<typeof RiderCorrectionSchema>, meta: RequestMeta) {
    const r = await this.prisma.transportTripRider.findFirst({ where: { id: riderId, trip: { schoolId: auth.schoolId } }, include: { trip: { select: { status: true } } } });
    if (!r) throw new NotFoundException('Siswa tidak ada di manifest.');
    const { canOperate } = await this.tripAccess(auth, r.tripId);
    if (!canOperate) throw new ForbiddenException('Hanya pendamping perjalanan ini pada hari perjalanan, atau koordinator.');
    if (r.trip.status === 'CANCELLED') throw conflict('Perjalanan dibatalkan.');
    if (r.trip.status === 'COMPLETED' && !this.isManager(auth)) throw conflict('Perjalanan sudah selesai; koreksi oleh koordinator.');
    if (r.version !== input.version) throw conflict('Data siswa ini baru saja berubah. Muat ulang manifest.');
    if (r.trip.status === 'COMPLETED' && input.toStatus === 'BOARDED') throw conflict('Perjalanan selesai tidak boleh menyisakan siswa berstatus naik.');
    const now = new Date();
    const data: Prisma.TransportTripRiderUpdateManyMutationInput & { status: RiderStatus } = {
      status: input.toStatus,
      notBoardedReason: input.toStatus === 'NOT_BOARDED' ? input.notBoardedReason : null,
      boardedAt: input.toStatus === 'BOARDED' || input.toStatus === 'ALIGHTED' ? (r.boardedAt ?? now) : null,
      alightedAt: input.toStatus === 'ALIGHTED' ? (r.alightedAt ?? now) : null,
    };
    await this.prisma.$transaction(async (tx) => {
      const ok = await this.applyStatus(tx, riderId, r.status, data, auth.userId, 'CORRECTED', `Koreksi: ${input.reason}`, `correct:${riderId}:${r.version}`);
      if (!ok) throw conflict('Data siswa ini baru saja berubah. Muat ulang manifest.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'transport.rider_correct', entityType: 'transport_trip_rider', entityId: riderId, requestId: meta.requestId, metadata: { from: r.status, to: input.toStatus, reason: input.reason } }, tx);
    });
  }

  /** Pencarian siswa aktif untuk menambah penumpang (koordinator tanpa izin data induk). */
  async studentSearch(auth: AuthContext, q: string) {
    this.requireManager(auth);
    const term = q.trim();
    if (term.length < 2) return [];
    const rows = await this.prisma.student.findMany({
      where: { schoolId: auth.schoolId, status: 'ACTIVE', OR: [{ person: { fullName: { contains: term, mode: 'insensitive' } } }, { nis: { startsWith: term } }] },
      select: { id: true, person: { select: { fullName: true } } },
      orderBy: { person: { fullName: 'asc' } },
      take: 20,
    });
    const { today } = await this.clock(auth.schoolId);
    const cls = await this.classes(rows.map((r) => r.id), today);
    return rows.map((r) => ({ id: r.id, fullName: r.person.fullName, classGroup: cls.get(r.id) ?? null }));
  }

  /** Pegawai aktif untuk penugasan pendamping. */
  async employeeOptions(auth: AuthContext) {
    this.requireManager(auth);
    const rows = await this.prisma.employee.findMany({ where: { schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true, person: { select: { fullName: true } } }, orderBy: { person: { fullName: 'asc' } } });
    return rows.map((e) => ({ id: e.id, fullName: e.person.fullName }));
  }

  // ───────────── Portal siswa/wali ─────────────

  async mine(auth: AuthContext, studentId?: string, now = new Date()): Promise<MyTransport> {
    const sid = await this.scope.portalStudentId(auth, 'attendance', studentId);
    const { tz, today, time } = await this.clock(auth.schoolId, now);
    const [student, enrollments, trips, skips] = await Promise.all([
      this.prisma.student.findUniqueOrThrow({ where: { id: sid }, select: { id: true, person: { select: { fullName: true } } } }),
      this.prisma.transportEnrollment.findMany({ where: { studentId: sid }, include: ENROLLMENT_INCLUDE, orderBy: { appliedAt: 'desc' }, take: 20 }),
      this.prisma.transportTripRider.findMany({
        where: { studentId: sid, status: { not: 'REMOVED' }, trip: { date: toDbDate(today) } },
        include: { stop: { select: { id: true, name: true } }, trip: { include: { routeVersion: { select: { stops: { select: { stopId: true, morningTime: true, afternoonTime: true } } } } } } },
      }),
      this.prisma.transportSkip.findMany({ where: { studentId: sid, date: { gte: toDbDate(today) } }, orderBy: [{ date: 'asc' }, { direction: 'asc' }] }),
    ]);
    const cls = await this.classes([sid], today);
    const view = (e: EnrollmentRow) => this.enrollmentView(e, cls);
    const current = enrollments.find((e) => e.status === 'ACCEPTED' && !e.replacesId) ?? enrollments.find((e) => e.status === 'ACCEPTED') ?? enrollments.find((e) => e.status === 'APPLIED' || e.status === 'WAITLISTED') ?? enrollments.find((e) => e.status === 'ENDED' && e.endDate && fromDbDate(e.endDate) >= today) ?? null;
    const pending = current?.status === 'ACCEPTED' ? (enrollments.find((e) => e.replacesId === current.id && (e.status === 'APPLIED' || e.status === 'WAITLISTED')) ?? null) : null;
    const hhmm = (d: Date | null) => (d ? localParts(d, tz).time : null);
    return {
      student: { id: student.id, fullName: student.person.fullName },
      enrollment: current ? view(current) : null,
      pendingChange: pending ? view(pending) : null,
      history: enrollments.filter((e) => e.id !== current?.id && e.id !== pending?.id).map(view),
      today: {
        date: today,
        trips: (['MORNING', 'AFTERNOON'] as const).flatMap((dir) => {
          const r = trips.find((x) => x.trip.direction === dir);
          if (!r) return [];
          const st = r.trip.routeVersion.stops.find((s) => s.stopId === r.stopId);
          return [{
            direction: dir, status: r.trip.status, riderStatus: r.status, stopName: r.stop?.name ?? null, time: st ? (dir === 'MORNING' ? st.morningTime : st.afternoonTime) : null,
            boardedAt: hhmm(r.boardedAt), alightedAt: hhmm(r.alightedAt), delayMinutes: r.trip.delayMinutes, skipped: r.status === 'SKIPPED',
          }];
        }),
      },
      skips: skips.map((s) => ({ id: s.id, date: fromDbDate(s.date), direction: s.direction as TripDirection, canUndo: auth.activeRole === 'GUARDIAN' && this.skipOpen(fromDbDate(s.date), s.direction as TripDirection, today, time) })),
      ...(await this.guardianExtras(auth, sid)),
    };
  }

  private async guardianExtras(auth: AuthContext, studentId: string): Promise<Pick<MyTransport, 'routineMuted' | 'stopProposals'>> {
    if (auth.activeRole !== 'GUARDIAN') return { routineMuted: null, stopProposals: null };
    const [mute, proposals] = await Promise.all([
      this.prisma.transportNoticeMute.findUnique({ where: { userId_studentId: { userId: auth.userId, studentId } } }),
      this.prisma.transportStopProposal.findMany({ where: { proposedById: auth.userId, studentId }, orderBy: { createdAt: 'desc' }, take: 10 }),
    ]);
    return { routineMuted: !!mute, stopProposals: await this.proposalViews(proposals) };
  }

  // ───────────── Notifikasi rutin dan usulan halte (FR-41.1, FR-39.5) ─────────────

  /** Wali terverifikasi mematikan/menyalakan notifikasi naik/turun untuk satu anak. Tidak naik pulang tetap dikirim. */
  async setMute(auth: AuthContext, studentId: string, muted: boolean, meta: RequestMeta) {
    await this.guardianChild(auth, studentId);
    if (muted) {
      await this.prisma.transportNoticeMute.upsert({ where: { userId_studentId: { userId: auth.userId, studentId } }, create: { userId: auth.userId, studentId, schoolId: auth.schoolId }, update: {} });
    } else {
      await this.prisma.transportNoticeMute.deleteMany({ where: { userId: auth.userId, studentId } });
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: muted ? 'transport.notice_mute' : 'transport.notice_unmute', entityType: 'student', entityId: studentId, requestId: meta.requestId });
  }

  private async proposalViews(rows: { id: string; studentId: string; proposedById: string; name: string; landmark: string | null; note: string | null; status: StopProposalView['status']; decisionNote: string | null; stopId: string | null; createdAt: Date; decidedAt: Date | null }[]): Promise<StopProposalView[]> {
    if (!rows.length) return [];
    const [students, users, stops] = await Promise.all([
      this.prisma.student.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.studentId))] } }, select: { id: true, person: { select: { fullName: true } } } }),
      this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.proposedById))] } }, select: { id: true, email: true, person: { select: { fullName: true } } } }),
      this.prisma.transportStop.findMany({ where: { id: { in: rows.map((r) => r.stopId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
    ]);
    return rows.map((r) => {
      const st = students.find((x) => x.id === r.studentId);
      const u = users.find((x) => x.id === r.proposedById);
      return {
        id: r.id, student: { id: r.studentId, fullName: st?.person.fullName ?? '—' }, proposedBy: u?.person?.fullName ?? u?.email ?? '—',
        name: r.name, landmark: r.landmark, note: r.note, status: r.status, decisionNote: r.decisionNote, stop: stops.find((x) => x.id === r.stopId) ?? null,
        createdAt: r.createdAt.toISOString(), decidedAt: r.decidedAt?.toISOString() ?? null,
      };
    });
  }

  /** Wali terverifikasi mengusulkan halte baru (nama dan penanda); koordinator diberi tahu. */
  async proposeStop(auth: AuthContext, input: z.infer<typeof StopProposalSchema>, meta: RequestMeta) {
    await this.guardianChild(auth, input.studentId);
    const pending = await this.prisma.transportStopProposal.count({ where: { proposedById: auth.userId, status: 'PENDING' } });
    if (pending >= STOP_PROPOSAL_MAX_PENDING) throw conflict(`Masih ada ${pending} usulan halte yang menunggu. Tunggu keputusan koordinator.`);
    const existing = await this.prisma.transportStop.findFirst({ where: { schoolId: auth.schoolId, name: { equals: input.name, mode: 'insensitive' }, isActive: true }, select: { id: true } });
    if (existing) throw conflict('Halte dengan nama ini sudah ada. Pilih halte itu di formulir pendaftaran.', { name: ['Sudah ada.'] });
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.transportStopProposal.create({ data: { schoolId: auth.schoolId, studentId: input.studentId, proposedById: auth.userId, name: input.name, landmark: input.landmark, note: input.note } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'transport.stop_propose', entityType: 'transport_stop_proposal', entityId: row.id, requestId: meta.requestId, metadata: { name: input.name } }, tx);
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `transport.stop_proposed:${row.id}`, eventType: 'transport.stop_proposed' },
        (await this.coordinatorIds(tx, auth.schoolId)).map((u) => ({ recipientId: u, title: `Usulan halte baru: ${input.name}`, body: input.landmark ?? 'Dari wali siswa.', link: '/transport/stops' })));
      return { id: row.id };
    });
  }

  async stopProposals(auth: AuthContext): Promise<StopProposalView[]> {
    if (!this.canRead(auth)) throw new ForbiddenException('Hanya koordinator transportasi.');
    const rows = await this.prisma.transportStopProposal.findMany({ where: { schoolId: auth.schoolId }, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], take: 100 });
    return (await this.proposalViews(rows)).sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING'));
  }

  /** Koordinator membuat halte dari usulan (nama/penanda boleh disunting) atau menolak dengan alasan; wali diberi tahu. */
  async decideStopProposal(auth: AuthContext, id: string, input: z.infer<typeof StopProposalDecisionSchema>, meta: RequestMeta) {
    this.requireManager(auth);
    const p = await this.prisma.transportStopProposal.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!p) throw new NotFoundException('Usulan tidak ditemukan.');
    if (p.status !== 'PENDING') throw conflict('Usulan ini sudah diputuskan.');
    try {
      return await this.prisma.$transaction(async (tx) => {
        let stopId: string | null = null;
        const name = input.name ?? p.name;
        if (input.approve) stopId = (await tx.transportStop.create({ data: { schoolId: auth.schoolId, name, landmark: input.landmark ?? p.landmark } })).id;
        const n = await tx.transportStopProposal.updateMany({ where: { id, status: 'PENDING' }, data: { status: input.approve ? 'APPROVED' : 'REJECTED', decisionNote: input.reason ?? null, stopId, decidedById: auth.userId, decidedAt: new Date() } });
        if (!n.count) throw conflict('Usulan ini sudah diputuskan.');
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: input.approve ? 'transport.stop_proposal_approve' : 'transport.stop_proposal_reject', entityType: 'transport_stop_proposal', entityId: id, requestId: meta.requestId, metadata: { stopId, reason: input.reason ?? null } }, tx);
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `transport.stop_proposal_decided:${id}`, eventType: 'transport.stop_proposal_decided' }, [{
          recipientId: p.proposedById,
          title: input.approve ? `Usulan halte disetujui: ${name}` : `Usulan halte ditolak: ${p.name}`,
          body: input.approve ? 'Halte sudah dibuat. Halte bisa dipilih di pendaftaran setelah koordinator menambahkannya ke rute.' : (input.reason ?? ''),
          link: '/guardian/transport',
        }]);
        return { stopId };
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Nama halte sudah dipakai. Ubah nama halte yang dibuat.', { name: ['Sudah ada.'] });
      throw err;
    }
  }

  // ───────────── Job dan beranda ─────────────

  /**
   * Pengingat dan pemeliharaan antar-jemput (tiap 5 menit): perjalanan hari ini dan, mulai 18:00, hari sekolah
   * berikutnya; izin keluar; perjalanan lewat batas (FR-40.7); naik pagi tetapi alpa (FR-40.8); daftar tunggu; retensi.
   */
  async sweep(schoolId: string, now = new Date()) {
    const { tz, today, time } = await this.clock(schoolId, now);
    let tripsCreated = await this.ensureTrips(schoolId, today);
    if (time >= MANIFEST_TIME) {
      for (let d = addDays(today, 1), i = 0; i < 7; i++, d = addDays(d, 1)) {
        if (await isSchoolDay(this.prisma, schoolId, d)) {
          tripsCreated += await this.ensureTrips(schoolId, d);
          break;
        }
      }
    }
    let exitPermitRiders = 0;
    for (const t of await this.prisma.transportTrip.findMany({ where: { schoolId, date: toDbDate(today), direction: 'AFTERNOON', status: { not: 'CANCELLED' } }, select: { id: true } })) exitPermitRiders += await this.syncExitPermits(t.id);

    // FR-40.7: perjalanan belum selesai 60 menit setelah perkiraan halte terakhir (+ keterlambatan).
    let overdue = 0;
    const open = await this.prisma.transportTrip.findMany({ where: { schoolId, status: { in: ['SCHEDULED', 'DEPARTED'] }, date: { lte: toDbDate(today) }, overdueNotifiedAt: null }, include: TRIP_INCLUDE });
    for (const t of open) {
      const { last } = this.tripTimes(t);
      if (!last) continue;
      const due = atTimeIn(fromDbDate(t.date), last, tz).getTime() + (OVERDUE_MINUTES + (t.delayMinutes ?? 0)) * 60_000;
      if (now.getTime() < due) continue;
      const onBoard = t.riders.filter((r) => r.status === 'BOARDED').length;
      const scheduled = t.riders.filter((r) => r.status === 'SCHEDULED').length;
      await this.prisma.transportTrip.update({ where: { id: t.id }, data: { overdueNotifiedAt: now } });
      const recipients = await this.coordinatorIds(this.prisma, schoolId);
      const escortUser = t.escort ? (await this.prisma.employee.findUnique({ where: { id: t.escort.id }, select: { person: { select: { user: { select: { id: true } } } } } }))?.person.user?.id : null;
      await this.notifications.emit(null, { schoolId, sourceEventId: `transport.trip_overdue:${t.id}`, eventType: 'transport.trip_overdue' },
        [...recipients, ...(escortUser ? [escortUser] : [])].map((u) => ({
          recipientId: u,
          title: `${onBoard ? `${onBoard} siswa belum turun` : 'Perjalanan belum ditutup'}: rute ${t.route.code} ${TRIP_DIRECTION_LABELS[t.direction as TripDirection].toLowerCase()}`,
          body: `${fromDbDate(t.date)}, perkiraan selesai ${last}.${scheduled ? ` ${scheduled} siswa belum dicatat.` : ''} Hubungi pendamping dan pastikan setiap siswa sudah turun.`,
          link: `/transport/trips/${t.id}`,
        })));
      overdue++;
    }

    // FR-40.8: naik pagi tetapi alpa di sesi absensi pertama hari itu.
    let absentAfterBoarding = 0;
    const boardedMorning = await this.prisma.transportTripRider.findMany({
      where: { status: { in: ['BOARDED', 'ALIGHTED'] }, trip: { schoolId, date: toDbDate(today), direction: 'MORNING' } },
      select: { studentId: true, student: { select: { person: { select: { fullName: true } } } }, trip: { select: { id: true, route: { select: { code: true } } } } },
    });
    for (const b of boardedMorning) {
      const firstRecord = await this.prisma.studentAttendanceRecord.findFirst({
        where: { studentId: b.studentId, status: { not: null }, session: { sessionDate: toDbDate(today), status: { not: 'CANCELLED' } } },
        orderBy: [{ session: { startsAt: 'asc' } }, { createdAt: 'asc' }],
        select: { status: true, session: { select: { classGroupId: true } } },
      });
      if (firstRecord?.status !== 'ABSENT') continue;
      const homeroom = await this.prisma.homeroomAssignment.findMany({ where: { classGroupId: firstRecord.session.classGroupId, validFrom: { lte: toDbDate(today) }, OR: [{ validTo: null }, { validTo: { gte: toDbDate(today) } }] }, select: { employee: { select: { person: { select: { user: { select: { id: true, status: true } } } } } } } });
      const homeroomUsers = homeroom.map((h) => h.employee.person.user).filter((u) => u?.status === 'ACTIVE').map((u) => u!.id);
      const n = await this.notifications.emit(null, { schoolId, sourceEventId: `transport.absent_after_boarding:${b.studentId}:${today}`, eventType: 'transport.absent_after_boarding' },
        [...(await this.coordinatorIds(this.prisma, schoolId)), ...homeroomUsers].map((u) => ({
          recipientId: u, title: `${b.student.person.fullName} naik antar-jemput pagi tetapi alpa di kelas`, body: `Rute ${b.trip.route.code}. Periksa keberadaan siswa di sekolah sekarang.`, link: `/transport/trips/${b.trip.id}`,
        })));
      if (n) absentAfterBoarding++;
    }

    let promoted = 0;
    for (const r of await this.prisma.transportRoute.findMany({ where: { schoolId, enrollments: { some: { status: 'WAITLISTED' } } }, select: { id: true } })) {
      promoted += await this.prisma.$transaction((tx) => this.promoteWaitlist(tx, r.id, '00000000-0000-0000-0000-000000000000', today), { timeout: 20000 });
    }

    // Retensi (ADR 0011): catatan perjalanan disimpan sampai akhir tahun ajaran berikutnya.
    let tripsPurged = 0;
    const years = await this.prisma.academicYear.findMany({ where: { schoolId, startDate: { lte: toDbDate(today) } }, orderBy: { startDate: 'desc' }, take: 2, select: { startDate: true } });
    if (years.length === 2) tripsPurged = await this.purgeOld(schoolId, fromDbDate(years[1].startDate));
    return { tripsCreated, exitPermitRiders, tripsOverdue: overdue, absentAfterBoarding, waitlistPromoted: promoted, tripsPurged };
  }

  /** Retensi: perjalanan sebelum `before` dihapus; rekap jumlah per perjalanan disimpan dulu di transaksi yang sama. */
  async purgeOld(schoolId: string, before: string) {
    return this.prisma.$transaction(async (tx) => {
      const where = { schoolId, date: { lt: toDbDate(before) } };
      const trips = await tx.transportTrip.findMany({ where, select: { routeId: true, date: true, direction: true, status: true, overdueNotifiedAt: true, route: { select: { code: true } }, riders: { select: { status: true } } } });
      if (!trips.length) return 0;
      await tx.transportDailyRecap.createMany({
        data: trips.map((t) => {
          const c = (s: RiderStatus[]) => t.riders.filter((r) => s.includes(r.status)).length;
          return {
            schoolId, routeId: t.routeId, routeCode: t.route.code, date: t.date, direction: t.direction, status: t.status, overdue: !!t.overdueNotifiedAt,
            riders: c(['SCHEDULED', 'BOARDED', 'ALIGHTED', 'NOT_BOARDED', 'SKIPPED']), boarded: c(['BOARDED', 'ALIGHTED']), alighted: c(['ALIGHTED']), notBoarded: c(['NOT_BOARDED']), skipped: c(['SKIPPED']),
          };
        }),
        skipDuplicates: true,
      });
      return (await tx.transportTrip.deleteMany({ where })).count;
    }, { timeout: 60000 });
  }

  /** Rekap antar-jemput per periode: perjalanan tersimpan ditambah rekap yang tetap setelah retensi. */
  async recap(auth: AuthContext, q: z.infer<typeof TransportRecapQuerySchema>): Promise<TransportPeriodRecap> {
    if (!this.canRead(auth)) throw new ForbiddenException('Hanya koordinator transportasi.');
    const { today } = await this.clock(auth.schoolId);
    const to = q.to ?? today;
    const from = q.from ?? addDays(to, -29);
    if (from > to) throw validationFailed('Tanggal awal setelah tanggal akhir.', { from: ['Periksa periode.'] });
    if (addDays(from, 366) < to) throw validationFailed('Periode maksimal 1 tahun.', { from: ['Persempit periode.'] });
    const where = { schoolId: auth.schoolId, date: { gte: toDbDate(from), lte: toDbDate(to) }, ...(q.routeId ? { routeId: q.routeId } : {}) };
    const [trips, kept] = await Promise.all([
      this.prisma.transportTrip.findMany({ where, select: { routeId: true, status: true, overdueNotifiedAt: true, route: { select: { code: true } }, riders: { select: { status: true } } } }),
      this.prisma.transportDailyRecap.findMany({ where }),
    ]);
    type Row = TransportPeriodRecap['routes'][number];
    const routes = new Map<string, Row>();
    const add = (routeId: string, code: string, cancelled: boolean, x: { riders: number; boarded: number; notBoarded: number; skipped: number; overdue: boolean }) => {
      const r = routes.get(routeId) ?? { routeId, code, trips: 0, cancelled: 0, riders: 0, boarded: 0, notBoarded: 0, skipped: 0, overdue: 0 };
      if (cancelled) r.cancelled++;
      else {
        r.trips++; r.riders += x.riders; r.boarded += x.boarded; r.notBoarded += x.notBoarded; r.skipped += x.skipped; r.overdue += x.overdue ? 1 : 0;
      }
      routes.set(routeId, r);
    };
    for (const t of trips) {
      const c = (s: RiderStatus[]) => t.riders.filter((r) => s.includes(r.status)).length;
      add(t.routeId, t.route.code, t.status === 'CANCELLED', { riders: c(['SCHEDULED', 'BOARDED', 'ALIGHTED', 'NOT_BOARDED', 'SKIPPED']), boarded: c(['BOARDED', 'ALIGHTED']), notBoarded: c(['NOT_BOARDED']), skipped: c(['SKIPPED']), overdue: !!t.overdueNotifiedAt });
    }
    for (const k of kept) add(k.routeId, k.routeCode, k.status === 'CANCELLED', k);
    const list = [...routes.values()].sort((a, b) => a.code.localeCompare(b.code));
    const sum = (k: keyof Omit<Row, 'routeId' | 'code'>) => list.reduce((s, r) => s + r[k], 0);
    return {
      from, to, generatedAt: new Date().toISOString(), routes: list,
      figures: [
        { key: 'trips', label: 'Perjalanan', value: sum('trips'), definition: 'Perjalanan pagi dan pulang yang tidak dibatalkan.' },
        { key: 'cancelled', label: 'Dibatalkan', value: sum('cancelled'), definition: 'Perjalanan yang dibatalkan koordinator.' },
        { key: 'boarded', label: 'Naik', value: sum('boarded'), definition: 'Siswa tercatat naik (termasuk yang sudah turun) pada perjalanan yang tidak dibatalkan.' },
        { key: 'not_boarded', label: 'Tidak naik', value: sum('notBoarded'), definition: 'Siswa di manifest yang dicatat tidak naik.' },
        { key: 'skipped', label: 'Tidak ikut', value: sum('skipped'), definition: 'Siswa yang diberitahukan wali tidak ikut.' },
        { key: 'overdue', label: 'Lewat batas', value: sum('overdue'), definition: 'Perjalanan yang belum ditutup 60 menit setelah perkiraan halte terakhir. Perjalanan yang sudah dihapus (retensi) dihitung dari rekap yang disimpan.' },
      ],
    };
  }

  /** Angka beranda koordinator dan pimpinan (FR-41.9, FR-41.13). */
  async summary(schoolId: string): Promise<TransportRecap & { running: number; overdue: number; applied: number; unfitVehicles: number }> {
    const { today } = await this.clock(schoolId);
    const since = toDbDate(addDays(today, -30));
    const [enrolled, tripsToday, running, onBoard, overdueToday, overdue30, applied, vehicles] = await Promise.all([
      this.prisma.transportEnrollment.count({ where: { schoolId, OR: [{ status: 'ACCEPTED' }, { status: 'ENDED', endDate: { gte: toDbDate(today) } }] } }),
      this.prisma.transportTrip.count({ where: { schoolId, date: toDbDate(today), status: { not: 'CANCELLED' } } }),
      this.prisma.transportTrip.count({ where: { schoolId, date: toDbDate(today), status: 'DEPARTED' } }),
      this.prisma.transportTripRider.count({ where: { status: 'BOARDED', trip: { schoolId, status: { in: ['SCHEDULED', 'DEPARTED'] } } } }),
      this.prisma.transportTrip.count({ where: { schoolId, status: { in: ['SCHEDULED', 'DEPARTED'] }, overdueNotifiedAt: { not: null } } }),
      this.prisma.transportTrip.count({ where: { schoolId, date: { gte: since }, overdueNotifiedAt: { not: null } } }),
      this.prisma.transportEnrollment.count({ where: { schoolId, status: 'APPLIED' } }),
      this.prisma.schoolVehicle.findMany({ where: { schoolId, isActive: true }, include: VEHICLE_INCLUDE }),
    ]);
    return {
      enrolled, tripsToday, runningToday: running, running, notAlightedToday: onBoard, notAlighted30d: overdue30, overdue: overdueToday, applied,
      unfitVehicles: vehicles.map((v) => this.vehicleView(v)).filter((v) => !v.fit).length,
    };
  }

  async escortTripsToday(auth: AuthContext) {
    const me = await this.myEmployeeId(auth);
    if (!me) return null;
    const { today } = await this.clock(auth.schoolId);
    const trips = await this.prisma.transportTrip.findMany({ where: { OR: [{ escortEmployeeId: me }, { driverEmployeeId: me }], date: toDbDate(today), status: { not: 'CANCELLED' } }, include: TRIP_INCLUDE });
    return trips.length ? trips.map((t) => this.tripView(t)) : null;
  }
}
