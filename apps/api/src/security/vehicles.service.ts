import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  normalizePlate,
  type EmployeeVehicleSchema,
  type MyDuty,
  type OwnVehicleSchema,
  type OwnVehicleView,
  type ParkingAreaSchema,
  type ParkingAreaUpdateSchema,
  type ParkingAreaView,
  type PlateLookupResult,
  type VehicleBoard,
  type VehicleCategory,
  type VehicleEntrySchema,
  type VehicleType,
  type VehicleVisitView,
  type VisitVehicleSchema,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, localParts, todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type Db, isUniqueViolation, schoolTz, USER_NAME_SELECT, userName } from '../services/service-helpers.js';
import { postName, SecurityDutyService } from './security-duty.service.js';

const POST_SELECT = { select: { room: { select: { name: true, floor: { select: { building: { select: { name: true } } } } } } } } as const;
const VV_INCLUDE = {
  vehicle: { select: { plate: true, type: true } },
  building: { select: { id: true, name: true } },
  parkingArea: { select: { id: true, name: true } },
  visit: { select: { id: true, visitor: { select: { fullName: true } } } },
  entryPost: POST_SELECT,
  exitPost: POST_SELECT,
} satisfies Prisma.VehicleVisitInclude;
type VvRow = Prisma.VehicleVisitGetPayload<{ include: typeof VV_INCLUDE }>;

/** Data kendaraan tamu/vendor disamarkan 12 bulan setelah kunjungan kendaraan terakhir (ADR 0010). */
const RETENTION_MS = 365 * 86_400_000;

/**
 * Kendaraan dan parkir (PRD R4b E32, ADR 0010). Kendaraan tamu/vendor dicatat masuk/keluar oleh petugas bertugas;
 * kendaraan pegawai didaftarkan sekali dan tidak dicatat harian.
 */
@Injectable()
export class VehiclesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly duty: SecurityDutyService,
  ) {}

  // ───────────── Area parkir (FR-32.1) ─────────────

  async areas(auth: AuthContext, buildingIds?: string[]): Promise<ParkingAreaView[]> {
    const manage = auth.permissions.has('parking:manage');
    const rows = await this.prisma.parkingArea.findMany({
      where: { schoolId: auth.schoolId, ...(manage ? {} : { isActive: true }), ...(buildingIds ? { buildingId: { in: buildingIds } } : {}) },
      include: { building: { select: { id: true, name: true } }, _count: { select: { vehicleVisits: { where: { status: 'INSIDE' } } } } },
    });
    return rows
      .map((a) => ({ id: a.id, name: a.name, building: a.building, capacity: a.capacity, isActive: a.isActive, occupied: a._count.vehicleVisits }))
      .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.building.name.localeCompare(b.building.name, 'id') || a.name.localeCompare(b.name, 'id'));
  }

  async createArea(auth: AuthContext, input: z.infer<typeof ParkingAreaSchema>, meta: RequestMeta) {
    const b = await this.prisma.building.findFirst({ where: { id: input.buildingId, schoolId: auth.schoolId }, select: { id: true } });
    if (!b) throw validationFailed('Gedung tidak ditemukan.', { buildingId: ['Gedung tidak ditemukan.'] });
    try {
      const a = await this.prisma.parkingArea.create({ data: { schoolId: auth.schoolId, buildingId: b.id, name: input.name, capacity: input.capacity ?? null } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'parking_area.create', entityType: 'parking_area', entityId: a.id, requestId: meta.requestId, metadata: { name: input.name } });
      return { id: a.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Nama area sudah dipakai di gedung ini.', { name: ['Nama sudah dipakai.'] });
      throw err;
    }
  }

  async updateArea(auth: AuthContext, id: string, input: z.infer<typeof ParkingAreaUpdateSchema>, meta: RequestMeta) {
    const a = await this.prisma.parkingArea.findFirst({ where: { id, schoolId: auth.schoolId }, select: { id: true } });
    if (!a) throw new NotFoundException('Area parkir tidak ditemukan.');
    try {
      await this.prisma.parkingArea.update({
        where: { id },
        data: { ...(input.name !== undefined ? { name: input.name } : {}), ...(input.capacity !== undefined ? { capacity: input.capacity } : {}), ...(input.isActive !== undefined ? { isActive: input.isActive } : {}) },
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Nama area sudah dipakai di gedung ini.', { name: ['Nama sudah dipakai.'] });
      throw err;
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'parking_area.update', entityType: 'parking_area', entityId: id, requestId: meta.requestId, metadata: input });
  }

  // ───────────── Tampilan ─────────────

  private async views(rows: VvRow[]): Promise<VehicleVisitView[]> {
    const ids = [...new Set(rows.flatMap((r) => [r.entryById, r.exitById]).filter((x): x is string => !!x))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: USER_NAME_SELECT }) : [];
    const name = (id: string | null) => {
      const u = id ? users.find((x) => x.id === id) : null;
      return u ? userName(u) : null;
    };
    return rows.map((r) => ({
      id: r.id,
      plate: r.vehicle.plate,
      type: r.vehicle.type,
      category: r.category,
      driverName: r.driverName,
      purpose: r.purpose,
      building: r.building,
      parkingArea: r.parkingArea,
      visit: r.visit ? { id: r.visit.id, visitorName: r.visit.visitor.fullName } : null,
      status: r.status,
      entry: { at: r.entryAt.toISOString(), post: postName(r.entryPost.room), by: name(r.entryById) },
      exit: r.exitAt ? { at: r.exitAt.toISOString(), post: r.exitPost ? postName(r.exitPost.room) : null, by: name(r.exitById) } : null,
      notExited: r.status === 'INSIDE' && !!r.notExitedAt,
    }));
  }

  /** Kendaraan di dalam pada gedung yang boleh dilihat petugas hari ini (FR-32.4). */
  async board(auth: AuthContext, buildingId?: string, duty?: MyDuty): Promise<VehicleBoard> {
    const d = duty ?? (await this.duty.myDuty(auth));
    const buildingIds = buildingId ? d.buildingIds.filter((b) => b === buildingId) : d.buildingIds;
    if (!buildingIds.length) return { inside: [], notExited: [], areas: [] };
    const [rows, areas] = await Promise.all([
      this.prisma.vehicleVisit.findMany({ where: { schoolId: auth.schoolId, status: 'INSIDE', buildingId: { in: buildingIds } }, include: VV_INCLUDE, orderBy: { entryAt: 'asc' }, take: 300 }),
      this.areas(auth, buildingIds),
    ]);
    const inside = await this.views(rows);
    return { inside, notExited: inside.filter((v) => v.notExited), areas: areas.filter((a) => a.isActive) };
  }

  /** Riwayat hari ini (keluar) untuk pos, terbatas gedung tugas. */
  async todayExited(auth: AuthContext, duty?: MyDuty) {
    const d = duty ?? (await this.duty.myDuty(auth));
    if (!d.buildingIds.length) return [];
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const start = atTimeIn(todayIn(tz), '00:00', tz);
    const rows = await this.prisma.vehicleVisit.findMany({ where: { schoolId: auth.schoolId, status: 'EXITED', buildingId: { in: d.buildingIds }, exitAt: { gte: start } }, include: VV_INCLUDE, orderBy: { exitAt: 'desc' }, take: 100 });
    return this.views(rows);
  }

  // ───────────── Masuk dan keluar (FR-32.2, FR-32.3) ─────────────

  /**
   * Catat kendaraan masuk di dalam transaksi pemanggil (dipakai juga oleh check-in tamu). Kendaraan pegawai terdaftar
   * tidak dicatat harian; kendaraan yang masih di dalam tidak dapat masuk lagi.
   */
  async enterInTx(
    tx: Db,
    a: { schoolId: string; userId: string; postId: string; buildingId: string; visitId: string | null; category: VehicleCategory; purpose: string | null },
    v: z.infer<typeof VisitVehicleSchema>,
  ) {
    if (v.parkingAreaId) {
      const area = await tx.parkingArea.findFirst({ where: { id: v.parkingAreaId, schoolId: a.schoolId, isActive: true }, select: { buildingId: true } });
      if (!area) throw validationFailed('Area parkir tidak ditemukan.', { parkingAreaId: ['Area parkir tidak ditemukan.'] });
      if (area.buildingId !== a.buildingId) throw validationFailed('Area parkir tidak ada di gedung ini.', { parkingAreaId: ['Pilih area di gedung ini.'] });
    }
    const plateNormalized = normalizePlate(v.plate);
    const vehicle = await tx.vehicle.upsert({
      where: { schoolId_plateNormalized: { schoolId: a.schoolId, plateNormalized } },
      create: { schoolId: a.schoolId, plate: v.plate, plateNormalized, type: v.type },
      update: {},
      select: { id: true, type: true, ownerEmployeeId: true, owner: { select: { status: true } } },
    });
    if (vehicle.ownerEmployeeId && vehicle.owner?.status === 'ACTIVE') throw conflict('Nomor polisi ini terdaftar sebagai kendaraan pegawai dan tidak perlu dicatat.', { plate: ['Kendaraan pegawai terdaftar.'] });
    if (!vehicle.ownerEmployeeId && vehicle.type !== v.type) await tx.vehicle.update({ where: { id: vehicle.id }, data: { type: v.type, plate: v.plate } });
    if (await tx.vehicleVisit.findFirst({ where: { vehicleId: vehicle.id, status: 'INSIDE' }, select: { id: true } })) throw conflict('Kendaraan ini masih tercatat di dalam. Catat keluar lebih dahulu.', { plate: ['Masih di dalam.'] });
    const vv = await tx.vehicleVisit.create({
      data: {
        schoolId: a.schoolId, vehicleId: vehicle.id, visitId: a.visitId, category: a.category, purpose: a.purpose, driverName: v.driverName ?? null,
        buildingId: a.buildingId, parkingAreaId: v.parkingAreaId ?? null, entryAt: new Date(), entryById: a.userId, entryPostId: a.postId,
      },
    });
    return vv.id;
  }

  async enter(auth: AuthContext, input: z.infer<typeof VehicleEntrySchema>, meta: RequestMeta) {
    const duty = await this.duty.myDuty(auth);
    const post = await this.duty.assertOnPost(auth, input.postId, duty);
    let buildingId = post.buildingId;
    if (input.parkingAreaId) {
      const area = await this.prisma.parkingArea.findFirst({ where: { id: input.parkingAreaId, schoolId: auth.schoolId }, select: { buildingId: true } });
      if (area) buildingId = area.buildingId;
    }
    if (!duty.activeBuildingIds.includes(buildingId)) throw new ForbiddenException('Anda tidak sedang bertugas di gedung area parkir ini.');
    let visitId: string | null = null;
    if (input.visitId) {
      const v = await this.prisma.visit.findFirst({ where: { id: input.visitId, schoolId: auth.schoolId, status: { in: ['SCHEDULED', 'INSIDE'] } }, select: { id: true } });
      if (!v) throw validationFailed('Kunjungan tidak ditemukan.', { visitId: ['Kunjungan tidak ditemukan.'] });
      visitId = v.id;
    }
    const id = await this.prisma.$transaction(async (tx) => {
      const id = await this.enterInTx(tx, { schoolId: auth.schoolId, userId: auth.userId, postId: post.id, buildingId, visitId, category: input.category, purpose: input.purpose }, input);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'vehicle.enter', entityType: 'vehicle_visit', entityId: id, requestId: meta.requestId, metadata: { postId: post.id, category: input.category } }, tx);
      return id;
    });
    return { id };
  }

  /** Keluar boleh di pos mana pun yang sedang dijaga petugas. */
  async exit(auth: AuthContext, id: string, postId: string, meta: RequestMeta) {
    const vv = await this.prisma.vehicleVisit.findFirst({ where: { id, schoolId: auth.schoolId }, select: { id: true } });
    if (!vv) throw new NotFoundException('Catatan kendaraan tidak ditemukan.');
    const post = await this.duty.assertOnPost(auth, postId);
    const n = await this.prisma.vehicleVisit.updateMany({ where: { id, status: 'INSIDE' }, data: { status: 'EXITED', exitAt: new Date(), exitById: auth.userId, exitPostId: post.id } });
    if (!n.count) throw conflict('Kendaraan ini tidak tercatat di dalam.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'vehicle.exit', entityType: 'vehicle_visit', entityId: id, requestId: meta.requestId, metadata: { postId: post.id } });
  }

  /** Check-out tamu: kendaraannya yang masih di dalam ikut keluar (FR-32.3). */
  async exitForVisit(tx: Db, visitId: string, userId: string, postId: string) {
    const n = await tx.vehicleVisit.updateMany({ where: { visitId, status: 'INSIDE' }, data: { status: 'EXITED', exitAt: new Date(), exitById: userId, exitPostId: postId } });
    return n.count;
  }

  // ───────────── Pencarian nomor polisi (FR-32.5) ─────────────

  async lookup(auth: AuthContext, plate: string): Promise<PlateLookupResult> {
    const norm = normalizePlate(plate);
    const v = await this.prisma.vehicle.findUnique({
      where: { schoolId_plateNormalized: { schoolId: auth.schoolId, plateNormalized: norm } },
      select: {
        id: true, plate: true, type: true, owner: { select: { status: true, person: { select: { fullName: true } } } },
        schoolVehicle: { select: { label: true, isActive: true } },
        visits: { orderBy: { entryAt: 'desc' }, take: 1, select: { category: true, driverName: true, entryAt: true, status: true } },
      },
    });
    if (!v) return { plate: norm, employee: null, schoolVehicle: null, lastVisit: null, inside: false };
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const last = v.visits[0];
    return {
      plate: v.plate,
      employee: v.owner && v.owner.status === 'ACTIVE' ? { ownerName: v.owner.person.fullName, type: v.type } : null,
      schoolVehicle: v.schoolVehicle?.isActive ? { label: v.schoolVehicle.label, type: v.type } : null,
      lastVisit: last ? { plate: v.plate, type: v.type, category: last.category, driverName: last.driverName, date: localParts(last.entryAt, tz).date } : null,
      inside: last?.status === 'INSIDE',
    };
  }

  // ───────────── Kendaraan pegawai (FR-32.6) ─────────────

  private async myEmployeeId(auth: AuthContext) {
    const emp = auth.personId ? await this.prisma.employee.findFirst({ where: { personId: auth.personId, schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true } }) : null;
    if (!emp) throw new ForbiddenException('Hanya pegawai yang dapat mendaftarkan kendaraan.');
    return emp.id;
  }

  private ownView(r: { id: string; plate: string; type: VehicleType; createdAt: Date; owner: { id: string; person: { fullName: string } } | null }): OwnVehicleView {
    return { id: r.id, plate: r.plate, type: r.type, owner: r.owner ? { employeeId: r.owner.id, name: r.owner.person.fullName } : null, createdAt: r.createdAt.toISOString() };
  }

  private readonly ownSelect = { id: true, plate: true, type: true, createdAt: true, owner: { select: { id: true, person: { select: { fullName: true } } } } } as const;

  async mine(auth: AuthContext) {
    const empId = await this.myEmployeeId(auth);
    const rows = await this.prisma.vehicle.findMany({ where: { ownerEmployeeId: empId }, select: this.ownSelect, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => this.ownView(r));
  }

  async employeeVehicles(auth: AuthContext) {
    const rows = await this.prisma.vehicle.findMany({ where: { schoolId: auth.schoolId, ownerEmployeeId: { not: null } }, select: this.ownSelect, orderBy: { owner: { person: { fullName: 'asc' } } } });
    return rows.map((r) => this.ownView(r));
  }

  async register(auth: AuthContext, employeeId: string | null, input: z.infer<typeof OwnVehicleSchema> | z.infer<typeof EmployeeVehicleSchema>, meta: RequestMeta) {
    let empId: string;
    if (employeeId) {
      const emp = await this.prisma.employee.findFirst({ where: { id: employeeId, schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true } });
      if (!emp) throw validationFailed('Pegawai tidak ditemukan.', { employeeId: ['Pegawai tidak ditemukan.'] });
      empId = emp.id;
    } else {
      empId = await this.myEmployeeId(auth);
    }
    if ((await this.prisma.vehicle.count({ where: { ownerEmployeeId: empId } })) >= 5) throw validationFailed('Maksimal 5 kendaraan per pegawai.', { plate: ['Batas kendaraan tercapai.'] });
    const plateNormalized = normalizePlate(input.plate);
    const id = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.vehicle.findUnique({ where: { schoolId_plateNormalized: { schoolId: auth.schoolId, plateNormalized } }, select: { id: true, ownerEmployeeId: true, owner: { select: { status: true } } } });
      if (existing?.ownerEmployeeId === empId) throw conflict('Kendaraan ini sudah terdaftar.', { plate: ['Sudah terdaftar.'] });
      if (existing?.ownerEmployeeId && existing.owner?.status === 'ACTIVE') throw conflict('Nomor polisi ini sudah terdaftar atas pegawai lain. Hubungi admin.', { plate: ['Terdaftar atas pegawai lain.'] });
      const v = existing
        ? await tx.vehicle.update({ where: { id: existing.id }, data: { plate: input.plate, type: input.type, ownerEmployeeId: empId, anonymizedAt: null } })
        : await tx.vehicle.create({ data: { schoolId: auth.schoolId, plate: input.plate, plateNormalized, type: input.type, ownerEmployeeId: empId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'vehicle.register', entityType: 'vehicle', entityId: v.id, requestId: meta.requestId, metadata: { employeeId: empId, type: input.type } }, tx);
      return v.id;
    });
    return { id };
  }

  /** Pegawai melepas kendaraannya sendiri; admin (parking:manage) kendaraan siapa pun. */
  async unregister(auth: AuthContext, id: string, meta: RequestMeta) {
    const v = await this.prisma.vehicle.findFirst({ where: { id, schoolId: auth.schoolId, ownerEmployeeId: { not: null } }, select: { id: true, owner: { select: { personId: true } } } });
    if (!v) throw new NotFoundException('Kendaraan tidak ditemukan.');
    if (v.owner?.personId !== auth.personId && !auth.permissions.has('parking:manage')) throw new NotFoundException('Kendaraan tidak ditemukan.');
    const visits = await this.prisma.vehicleVisit.count({ where: { vehicleId: id } });
    if (visits) await this.prisma.vehicle.update({ where: { id }, data: { ownerEmployeeId: null } });
    else await this.prisma.vehicle.delete({ where: { id } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'vehicle.unregister', entityType: 'vehicle', entityId: id, requestId: meta.requestId });
  }

  // ───────────── Job (FR-32.4, FR-34.5, FR-32.7) ─────────────

  async sweep(schoolId: string, now = new Date()) {
    const tz = await schoolTz(this.prisma, schoolId);
    const today = todayIn(tz, now);
    const dayStart = atTimeIn(today, '00:00', tz);
    const dayEnd = atTimeIn(addDays(today, 1), '00:00', tz);
    const inside = await this.prisma.vehicleVisit.findMany({ where: { schoolId, status: 'INSIDE', notExitedAt: null }, select: { id: true, buildingId: true, entryAt: true, vehicle: { select: { plate: true } }, building: { select: { name: true } } } });
    let notExited = 0;
    const byBuilding = new Map<string, typeof inside>();
    for (const v of inside) byBuilding.set(v.buildingId, [...(byBuilding.get(v.buildingId) ?? []), v]);
    for (const [buildingId, list] of byBuilding) {
      // Pos tutup = akhir tugas jaga terakhir hari ini di pos gedung ini.
      const last = await this.prisma.workShift.findFirst({
        where: { schoolId, status: 'SCHEDULED', startsAt: { lt: dayEnd }, endsAt: { gt: dayStart }, room: { buildingId, securityPost: { isActive: true } } },
        orderBy: { endsAt: 'desc' },
        select: { endsAt: true },
      });
      const flagged = list.filter((v) => v.entryAt < dayStart || (!!last && now >= last.endsAt));
      if (!flagged.length) continue;
      await this.prisma.vehicleVisit.updateMany({ where: { id: { in: flagged.map((v) => v.id) } }, data: { notExitedAt: now } });
      notExited += flagged.length;
      const { ids } = await this.duty.dutyRecipients(this.prisma, schoolId, { buildingId }, true, now);
      const plates = flagged.slice(0, 5).map((v) => v.vehicle.plate).join(', ') + (flagged.length > 5 ? `, dan ${flagged.length - 5} lainnya` : '');
      await this.notifications.emit(null, { schoolId, sourceEventId: `vehicle.not_exited:${buildingId}:${flagged[0].id}`, eventType: 'vehicle.not_exited' },
        ids.map((recipientId) => ({ recipientId, title: `${flagged.length} kendaraan belum keluar: ${flagged[0].building.name}`, body: `${plates}. Pastikan kendaraan sudah keluar lalu catat keluar, atau periksa ke area parkir.`, link: '/security/vehicles' })));
    }
    // Penyamaran (FR-32.7): nama pengemudi pada kunjungan lama; nomor polisi kendaraan tanpa pemilik yang tidak datang 12 bulan.
    const cutoff = new Date(now.getTime() - RETENTION_MS);
    const drivers = await this.prisma.vehicleVisit.updateMany({ where: { schoolId, entryAt: { lt: cutoff }, driverName: { not: null } }, data: { driverName: null } });
    const plates = await this.prisma.$executeRaw`
      UPDATE vehicle SET plate = '(disamarkan)', "plateNormalized" = 'ANON-' || id::text, "anonymizedAt" = ${now}, "updatedAt" = ${now}
      WHERE "schoolId" = ${schoolId}::uuid AND "ownerEmployeeId" IS NULL AND "anonymizedAt" IS NULL AND "createdAt" < ${cutoff}
        AND NOT EXISTS (SELECT 1 FROM vehicle_visit vv WHERE vv."vehicleId" = vehicle.id AND (vv."entryAt" >= ${cutoff} OR vv.status = 'INSIDE'))
        AND NOT EXISTS (SELECT 1 FROM school_vehicle sv WHERE sv."vehicleId" = vehicle.id)`;
    // Kendaraan pegawai nonaktif dilepas dari pemiliknya (ADR 0010).
    const released = await this.prisma.vehicle.updateMany({ where: { schoolId, owner: { status: 'INACTIVE' } }, data: { ownerEmployeeId: null } });
    return { notExited, anonymizedDrivers: drivers.count, anonymizedPlates: plates, releasedVehicles: released.count };
  }

  async counts(auth: AuthContext, duty?: MyDuty) {
    const all = auth.permissions.has('security:coordinate');
    const d = all ? null : (duty ?? (auth.permissions.has('security:operate') ? await this.duty.myDuty(auth) : null));
    const where: Prisma.VehicleVisitWhereInput = { schoolId: auth.schoolId, status: 'INSIDE', ...(d ? { buildingId: { in: d.buildingIds } } : {}) };
    if (!all && !d) return { inside: 0, notExited: 0 };
    const [inside, notExited] = await Promise.all([this.prisma.vehicleVisit.count({ where }), this.prisma.vehicleVisit.count({ where: { ...where, notExitedAt: { not: null } } })]);
    return { inside, notExited };
  }
}
