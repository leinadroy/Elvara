import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { CheckInSchema, MyDuty, PreregisterVisitSchema, VisitorMatch, VisitQuerySchema, VisitView, WalkInVisitSchema } from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, localParts, todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type Db, schoolTz, USER_NAME_SELECT, userName } from '../services/service-helpers.js';
import { postName, SecurityDutyService } from './security-duty.service.js';
import { VehiclesService } from './vehicles.service.js';

/** Tamu dianggap terlambat check-out 30 menit setelah jam rencana selesai (ADR 0009). */
export const OVERDUE_GRACE_MS = 30 * 60 * 1000;

const POST_SELECT = { select: { room: { select: { name: true, floor: { select: { building: { select: { name: true } } } } } } } } as const;
export const VISIT_INCLUDE = {
  visitor: { select: { id: true, fullName: true, organization: true, phone: true } },
  host: { select: { id: true, person: { select: { fullName: true } } } },
  building: { select: { id: true, name: true } },
  room: { select: { id: true, code: true, name: true } },
  checkInPost: POST_SELECT,
  checkOutPost: POST_SELECT,
  vehicleVisits: { select: { id: true, status: true, vehicle: { select: { plate: true, type: true } } }, orderBy: { entryAt: 'desc' }, take: 1 },
} satisfies Prisma.VisitInclude;
type VisitRow = Prisma.VisitGetPayload<{ include: typeof VISIT_INCLUDE }>;

/** Masih di dalam lewat jam rencana selesai + 30 menit, atau sejak hari sebelumnya. */
export function isOverdue(v: { status: string; plannedStart: Date; plannedEnd: Date | null }, tz: string, now = new Date()) {
  if (v.status !== 'INSIDE') return false;
  if (v.plannedEnd && now.getTime() > v.plannedEnd.getTime() + OVERDUE_GRACE_MS) return true;
  return localParts(v.plannedStart, tz).date < todayIn(tz, now);
}

/**
 * Tamu dan kunjungan (PRD R4a E27). Pegawai mendaftarkan tamunya sendiri (host); petugas mendaftarkan tamu di pos,
 * check-in, dan check-out. Kunjungan tidak dihapus: hanya berganti status, dengan petugas dan waktu tercatat.
 */
@Injectable()
export class VisitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly duty: SecurityDutyService,
    private readonly vehicles: VehiclesService,
  ) {}

  async views(db: Db, rows: VisitRow[], tz: string, now = new Date()): Promise<VisitView[]> {
    const ids = [...new Set(rows.flatMap((r) => [r.checkInById, r.checkOutById]).filter((x): x is string => !!x))];
    const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: USER_NAME_SELECT }) : [];
    const name = (id: string | null) => {
      const u = id ? users.find((x) => x.id === id) : null;
      return u ? userName(u) : null;
    };
    const pn = (p: VisitRow['checkInPost']) => (p ? postName(p.room) : null);
    return rows.map((r) => {
      const s = localParts(r.plannedStart, tz);
      return {
        id: r.id,
        visitor: r.visitor,
        host: { id: r.host.id, name: r.host.person.fullName },
        purpose: r.purpose,
        building: r.building,
        room: r.room,
        date: s.date,
        startTime: s.time,
        endTime: r.plannedEnd ? localParts(r.plannedEnd, tz).time : null,
        status: r.status,
        badgeNo: r.badgeNo,
        idChecked: r.idChecked,
        checkIn: r.checkInAt ? { at: r.checkInAt.toISOString(), post: pn(r.checkInPost), by: name(r.checkInById) } : null,
        checkOut: r.checkOutAt ? { at: r.checkOutAt.toISOString(), post: pn(r.checkOutPost), by: name(r.checkOutById) } : null,
        overdue: isOverdue(r, tz, now),
        cancelReason: r.cancelReason,
        vehicle: r.vehicleVisits[0] ? { id: r.vehicleVisits[0].id, plate: r.vehicleVisits[0].vehicle.plate, type: r.vehicleVisits[0].vehicle.type, status: r.vehicleVisits[0].status } : null,
      };
    });
  }

  private async myEmployee(auth: AuthContext) {
    const emp = auth.personId ? await this.prisma.employee.findFirst({ where: { personId: auth.personId, schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true } }) : null;
    if (!emp) throw new ForbiddenException('Hanya pegawai yang dapat mendaftarkan tamu.');
    return emp.id;
  }

  private async destination(schoolId: string, buildingId: string, roomId?: string | null) {
    const building = await this.prisma.building.findFirst({ where: { id: buildingId, schoolId }, select: { id: true } });
    if (!building) throw validationFailed('Gedung tidak ditemukan.', { buildingId: ['Gedung tidak ditemukan.'] });
    if (roomId) {
      const room = await this.prisma.room.findFirst({ where: { id: roomId, buildingId }, select: { id: true } });
      if (!room) throw validationFailed('Ruang tidak ada di gedung tujuan.', { roomId: ['Ruang tidak ada di gedung ini.'] });
    }
  }

  /** Tamu berulang dipakai bila dipilih; data kontak diperbarui bila diisi. Selain itu dibuat baru. */
  private async visitor(tx: Db, schoolId: string, input: { visitorId?: string | null; fullName?: string | null; organization?: string | null; phone?: string | null }) {
    if (input.visitorId) {
      const v = await tx.visitor.findFirst({ where: { id: input.visitorId, schoolId, anonymizedAt: null }, select: { id: true } });
      if (!v) throw validationFailed('Data tamu tidak ditemukan.', { visitorId: ['Data tamu tidak ditemukan.'] });
      const data = { ...(input.organization ? { organization: input.organization } : {}), ...(input.phone ? { phone: input.phone } : {}) };
      if (Object.keys(data).length) await tx.visitor.update({ where: { id: v.id }, data });
      return v.id;
    }
    const v = await tx.visitor.create({ data: { schoolId, fullName: input.fullName!.trim(), organization: input.organization ?? null, phone: input.phone ?? null } });
    return v.id;
  }

  // ───────────── Pegawai (host) ─────────────

  async preregister(auth: AuthContext, input: z.infer<typeof PreregisterVisitSchema>, meta: RequestMeta) {
    const hostId = await this.myEmployee(auth);
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz);
    if (input.date < today) throw validationFailed('Tanggal kunjungan sudah lewat.', { date: ['Pilih hari ini atau setelahnya.'] });
    if (input.date > addDays(today, 90)) throw validationFailed('Praregistrasi paling lama 90 hari ke depan.', { date: ['Maksimal 90 hari ke depan.'] });
    await this.destination(auth.schoolId, input.buildingId, input.roomId);
    const id = await this.prisma.$transaction(async (tx) => {
      const visitorId = await this.visitor(tx, auth.schoolId, input);
      const v = await tx.visit.create({
        data: {
          schoolId: auth.schoolId, visitorId, hostEmployeeId: hostId, purpose: input.purpose, buildingId: input.buildingId, roomId: input.roomId ?? null,
          plannedStart: atTimeIn(input.date, input.startTime, tz), plannedEnd: input.endTime ? atTimeIn(input.date, input.endTime, tz) : null, createdById: auth.userId,
        },
      });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'visit.preregister', entityType: 'visit', entityId: v.id, requestId: meta.requestId, metadata: { buildingId: input.buildingId, date: input.date } }, tx);
      return v.id;
    });
    if (input.date === today) await this.notifyExpected(id);
    return { id };
  }

  async mine(auth: AuthContext): Promise<VisitView[]> {
    const hostId = await this.myEmployee(auth);
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const from = atTimeIn(addDays(todayIn(tz), -30), '00:00', tz);
    const rows = await this.prisma.visit.findMany({ where: { hostEmployeeId: hostId, plannedStart: { gte: from } }, include: VISIT_INCLUDE, orderBy: { plannedStart: 'desc' }, take: 100 });
    return this.views(this.prisma, rows, tz);
  }

  async cancel(auth: AuthContext, id: string, reason: string, meta: RequestMeta) {
    const v = await this.prisma.visit.findFirst({ where: { id, schoolId: auth.schoolId }, select: { id: true, status: true, host: { select: { personId: true } } } });
    if (!v) throw new NotFoundException('Kunjungan tidak ditemukan.');
    if (v.host.personId !== auth.personId && !this.duty.isCoordinator(auth)) throw new ForbiddenException('Hanya host atau koordinator yang dapat membatalkan kunjungan.');
    const n = await this.prisma.visit.updateMany({ where: { id, status: 'SCHEDULED' }, data: { status: 'CANCELLED', cancelReason: reason } });
    if (!n.count) throw conflict('Hanya kunjungan yang masih dijadwalkan yang dapat dibatalkan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'visit.cancel', entityType: 'visit', entityId: id, requestId: meta.requestId, metadata: { reason } });
  }

  async todayCountForHost(auth: AuthContext) {
    const emp = auth.personId ? await this.prisma.employee.findFirst({ where: { personId: auth.personId, schoolId: auth.schoolId }, select: { id: true } }) : null;
    if (!emp) return 0;
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz);
    return this.prisma.visit.count({ where: { hostEmployeeId: emp.id, status: { in: ['SCHEDULED', 'INSIDE'] }, plannedStart: { gte: atTimeIn(today, '00:00', tz), lt: atTimeIn(addDays(today, 1), '00:00', tz) } } });
  }

  insideCount(schoolId: string) {
    return this.prisma.visit.count({ where: { schoolId, status: 'INSIDE' } });
  }

  // ───────────── Petugas ─────────────

  private async assertOperateBuilding(auth: AuthContext, buildingId: string, duty: MyDuty) {
    if (!duty.activeBuildingIds.includes(buildingId)) throw new ForbiddenException('Anda tidak sedang bertugas di gedung tujuan tamu ini.');
  }

  async walkIn(auth: AuthContext, input: z.infer<typeof WalkInVisitSchema>, meta: RequestMeta) {
    const duty = await this.duty.myDuty(auth);
    const post = await this.duty.assertOnPost(auth, input.postId, duty);
    await this.assertOperateBuilding(auth, input.buildingId, duty);
    await this.destination(auth.schoolId, input.buildingId, input.roomId);
    const host = await this.prisma.employee.findFirst({ where: { id: input.hostEmployeeId, schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true } });
    if (!host) throw validationFailed('Pegawai yang dituju tidak ditemukan.', { hostEmployeeId: ['Pegawai tidak ditemukan.'] });
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const now = new Date();
    const today = todayIn(tz, now);
    const id = await this.prisma.$transaction(async (tx) => {
      const visitorId = await this.visitor(tx, auth.schoolId, input);
      const v = await tx.visit.create({
        data: {
          schoolId: auth.schoolId, visitorId, hostEmployeeId: host.id, purpose: input.purpose, buildingId: input.buildingId, roomId: input.roomId ?? null,
          plannedStart: now, plannedEnd: input.endTime ? atTimeIn(today, input.endTime, tz) : null, status: 'INSIDE', badgeNo: input.badgeNo ?? null, idChecked: true,
          checkInAt: now, checkInById: auth.userId, checkInPostId: post.id, arrivalNotifiedAt: now, createdById: auth.userId,
        },
      });
      if (input.vehicle) await this.vehicles.enterInTx(tx, { schoolId: auth.schoolId, userId: auth.userId, postId: post.id, buildingId: input.buildingId, visitId: v.id, category: 'GUEST', purpose: input.purpose }, input.vehicle);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'visit.walk_in', entityType: 'visit', entityId: v.id, requestId: meta.requestId, metadata: { postId: post.id, buildingId: input.buildingId, vehicle: !!input.vehicle } }, tx);
      return v.id;
    });
    await this.notifyHost(id);
    return { id };
  }

  async checkIn(auth: AuthContext, id: string, input: z.infer<typeof CheckInSchema>, meta: RequestMeta) {
    const v = await this.prisma.visit.findFirst({ where: { id, schoolId: auth.schoolId }, select: { id: true, status: true, buildingId: true, plannedStart: true, purpose: true } });
    if (!v) throw new NotFoundException('Kunjungan tidak ditemukan.');
    const duty = await this.duty.myDuty(auth);
    const post = await this.duty.assertOnPost(auth, input.postId, duty);
    await this.assertOperateBuilding(auth, v.buildingId, duty);
    if (v.status !== 'SCHEDULED') throw conflict('Kunjungan ini tidak menunggu check-in.');
    const tz = await schoolTz(this.prisma, auth.schoolId);
    if (localParts(v.plannedStart, tz).date !== todayIn(tz)) throw conflict('Kunjungan ini dijadwalkan untuk hari lain. Daftarkan sebagai tamu datang langsung bila tamu sudah tiba.');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.visit.updateMany({
        where: { id, status: 'SCHEDULED' },
        data: { status: 'INSIDE', idChecked: true, badgeNo: input.badgeNo ?? null, checkInAt: now, checkInById: auth.userId, checkInPostId: post.id },
      });
      if (!n.count) throw conflict('Kunjungan ini sudah diproses petugas lain.');
      if (input.vehicle) await this.vehicles.enterInTx(tx, { schoolId: auth.schoolId, userId: auth.userId, postId: post.id, buildingId: v.buildingId, visitId: id, category: 'GUEST', purpose: v.purpose }, input.vehicle);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'visit.check_in', entityType: 'visit', entityId: id, requestId: meta.requestId, metadata: { postId: post.id, badgeNo: input.badgeNo ?? null, vehicle: !!input.vehicle } }, tx);
    });
    await this.notifyHost(id);
  }

  /** Check-out boleh di pos mana pun yang sedang dijaga petugas (ADR 0009). */
  async checkOut(auth: AuthContext, id: string, postId: string, meta: RequestMeta, vehicleExit = false) {
    const v = await this.prisma.visit.findFirst({ where: { id, schoolId: auth.schoolId }, select: { id: true, status: true } });
    if (!v) throw new NotFoundException('Kunjungan tidak ditemukan.');
    const post = await this.duty.assertOnPost(auth, postId);
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.visit.updateMany({ where: { id, status: 'INSIDE' }, data: { status: 'COMPLETED', checkOutAt: new Date(), checkOutById: auth.userId, checkOutPostId: post.id } });
      if (!n.count) throw conflict('Tamu ini tidak tercatat di dalam.');
      const vehicles = vehicleExit ? await this.vehicles.exitForVisit(tx, id, auth.userId, post.id) : 0;
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'visit.check_out', entityType: 'visit', entityId: id, requestId: meta.requestId, metadata: { postId: post.id, vehicles } }, tx);
    });
  }

  /** Daftar untuk petugas: dibatasi ke gedung tempat ia bertugas hari ini. "Di dalam" tidak dibatasi tanggal. */
  async list(auth: AuthContext, q: z.infer<typeof VisitQuerySchema>, duty?: MyDuty): Promise<VisitView[]> {
    const d = duty ?? (await this.duty.myDuty(auth));
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const buildingIds = q.buildingId ? d.buildingIds.filter((b) => b === q.buildingId) : d.buildingIds;
    if (!buildingIds.length) return [];
    const date = q.date ?? todayIn(tz);
    const inDay = { gte: atTimeIn(date, '00:00', tz), lt: atTimeIn(addDays(date, 1), '00:00', tz) };
    const where: Prisma.VisitWhereInput = {
      schoolId: auth.schoolId,
      buildingId: { in: buildingIds },
      ...(q.status ? { status: q.status } : {}),
      ...(q.status === 'INSIDE' ? {} : { plannedStart: inDay }),
    };
    const rows = await this.prisma.visit.findMany({ where, include: VISIT_INCLUDE, orderBy: { plannedStart: 'asc' }, take: 300 });
    return this.views(this.prisma, rows, tz);
  }

  async searchVisitors(auth: AuthContext, q: string): Promise<VisitorMatch[]> {
    const rows = await this.prisma.visitor.findMany({
      where: { schoolId: auth.schoolId, anonymizedAt: null, OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }] },
      select: { id: true, fullName: true, organization: true, phone: true, visits: { select: { plannedStart: true }, orderBy: { plannedStart: 'desc' }, take: 1 } },
      take: 10,
      orderBy: { updatedAt: 'desc' },
    });
    const tz = await schoolTz(this.prisma, auth.schoolId);
    return rows.map((r) => ({ id: r.id, fullName: r.fullName, organization: r.organization, phone: r.phone, lastVisitDate: r.visits[0] ? localParts(r.visits[0].plannedStart, tz).date : null }));
  }

  /** Pegawai aktif untuk pilihan host di pos. */
  async hostOptions(auth: AuthContext) {
    const rows = await this.prisma.employee.findMany({
      where: { schoolId: auth.schoolId, status: 'ACTIVE' },
      select: { id: true, position: true, person: { select: { fullName: true } } },
      orderBy: { person: { fullName: 'asc' } },
    });
    return rows.map((r) => ({ id: r.id, name: r.person.fullName, position: r.position }));
  }

  /**
   * Job: kunjungan terjadwal yang lewat hari menjadi tidak datang; pemberitahuan tamu hari ini ke petugas yang mulai
   * bertugas; pengingat belum check-out; penyamaran data tamu setelah 12 bulan (ADR 0009).
   */
  async sweep(schoolId: string, now = new Date()) {
    const tz = await schoolTz(this.prisma, schoolId);
    const today = todayIn(tz, now);
    const dayStart = atTimeIn(today, '00:00', tz);
    const noShow = await this.prisma.visit.updateMany({ where: { schoolId, status: 'SCHEDULED', plannedStart: { lt: dayStart } }, data: { status: 'NO_SHOW' } });
    const expected = await this.prisma.visit.findMany({ where: { schoolId, status: 'SCHEDULED', arrivalNotifiedAt: null, plannedStart: { gte: dayStart, lt: atTimeIn(addDays(today, 1), '00:00', tz) } }, select: { id: true } });
    let arrivals = 0;
    for (const v of expected) if (await this.notifyExpected(v.id, now)) arrivals++;
    const inside = await this.prisma.visit.findMany({ where: { schoolId, status: 'INSIDE', overdueNotifiedAt: null }, select: { id: true, status: true, plannedStart: true, plannedEnd: true } });
    let overdue = 0;
    for (const v of inside) if (isOverdue(v, tz, now) && (await this.notifyOverdue(v.id, now))) overdue++;
    const cutoff = new Date(now.getTime() - 365 * 86_400_000);
    const anonymized = await this.prisma.visitor.updateMany({
      where: { schoolId, anonymizedAt: null, createdAt: { lt: cutoff }, visits: { none: { plannedStart: { gte: cutoff } } } },
      data: { fullName: 'Tamu (disamarkan)', organization: null, phone: null, anonymizedAt: now },
    });
    return { noShow: noShow.count, arrivals, overdue, anonymized: anonymized.count };
  }

  // ───────────── Notifikasi (E29) ─────────────

  private async notifyHost(visitId: string) {
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id: visitId }, include: { visitor: true, host: { select: { person: { select: { user: { select: { id: true } } } } } }, checkInPost: POST_SELECT } });
    const uid = v.host.person.user?.id;
    if (!uid) return;
    const where = v.checkInPost ? ` di ${postName(v.checkInPost.room)}` : '';
    await this.notifications.emit(null, { schoolId: v.schoolId, sourceEventId: `visit.arrived:${v.id}`, eventType: 'visit.arrived' }, [
      { recipientId: uid, title: `Tamu Anda tiba: ${v.visitor.fullName}`, body: `Sudah check-in${where}. Tujuan: ${v.purpose}.`, link: '/visits' },
    ]);
  }

  /**
   * Tamu dijadwalkan hari ini: diberitahukan ke petugas yang sedang bertugas di gedung tujuan (FR-29.2). Bila belum ada
   * petugas, ditunda sampai tugas dimulai (job). Mengembalikan true bila terkirim.
   */
  async notifyExpected(visitId: string, now = new Date()) {
    const db = this.prisma;
    const v = await db.visit.findUniqueOrThrow({ where: { id: visitId }, include: { visitor: true, host: { select: { person: { select: { fullName: true } } } }, building: { select: { name: true } } } });
    if (v.status !== 'SCHEDULED' || v.arrivalNotifiedAt) return false;
    const { ids } = await this.duty.dutyRecipients(db, v.schoolId, { buildingId: v.buildingId }, false, now);
    if (!ids.length) return false;
    const tz = await schoolTz(db, v.schoolId);
    await this.notifications.emit(null, { schoolId: v.schoolId, sourceEventId: `visit.expected:${v.id}`, eventType: 'visit.expected' },
      ids.map((recipientId) => ({ recipientId, title: `Tamu hari ini ${localParts(v.plannedStart, tz).time}: ${v.visitor.fullName}`, body: `Menemui ${v.host.person.fullName} di ${v.building.name}. Tujuan: ${v.purpose}.`, link: '/security/visits' })));
    await db.visit.update({ where: { id: v.id }, data: { arrivalNotifiedAt: now } });
    return true;
  }

  /** Belum check-out (FR-29.3): petugas bertugas di gedung tujuan; tanpa petugas, koordinator. Satu kali per kunjungan. */
  async notifyOverdue(visitId: string, now = new Date()) {
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id: visitId }, include: { visitor: true, building: { select: { name: true } }, host: { select: { person: { select: { fullName: true } } } } } });
    if (v.status !== 'INSIDE' || v.overdueNotifiedAt) return false;
    const { ids } = await this.duty.dutyRecipients(this.prisma, v.schoolId, { buildingId: v.buildingId }, true, now);
    await this.notifications.emit(null, { schoolId: v.schoolId, sourceEventId: `visit.overdue:${v.id}`, eventType: 'visit.overdue' },
      ids.map((recipientId) => ({ recipientId, title: `Tamu belum check-out: ${v.visitor.fullName}`, body: `${v.building.name}, menemui ${v.host.person.fullName}. Pastikan tamu sudah keluar lalu catat check-out.`, link: '/security/visits' })));
    await this.prisma.visit.update({ where: { id: v.id }, data: { overdueNotifiedAt: now } });
    return true;
  }
}
