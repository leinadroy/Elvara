import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { LeaveBalance, LeaveDecisionSchema, LeaveRequestSchema, LeaveRequestView, LeaveTypeSchema, LeaveTypeView, MyLeave } from '@smart-school/contracts';
import type { z } from 'zod';
import { ScopeService } from '../academics/scope.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { isoDayOfWeek, todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StaffAttendanceService } from './staff-attendance.service.js';
import { countWorkingDays, datesBetween } from './staff-calendar.js';

const INCLUDE = {
  employee: { select: { id: true, position: true, isTeacher: true, personId: true, person: { select: { fullName: true, user: { select: { id: true } } } } } },
  leaveType: { select: { id: true, code: true, name: true, annualQuotaDays: true } },
} satisfies Prisma.LeaveRequestInclude;
type Row = Prisma.LeaveRequestGetPayload<{ include: typeof INCLUDE }>;

/**
 * Cuti dan izin pegawai (PRD R3 E19, ADR 0006). Hari dihitung dari hari kerja pegawai di luar libur sekolah;
 * kuota per tahun ajaran; tidak boleh tumpang tindih; satu tingkat persetujuan, tidak memutuskan milik sendiri.
 * Cuti disetujui mengubah kehadiran hari-hari itu menjadi cuti/izin.
 */
@Injectable()
export class LeaveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly notifications: NotificationsService,
    private readonly attendance: StaffAttendanceService,
  ) {}

  private async tz(schoolId: string) {
    return (await this.prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone;
  }

  private typeView(t: { id: string; code: string; name: string; annualQuotaDays: number | null; isActive: boolean }): LeaveTypeView {
    return { id: t.id, code: t.code, name: t.name, annualQuotaDays: t.annualQuotaDays, isActive: t.isActive };
  }

  // ───────────── Jenis cuti (FR-19.1) ─────────────

  async types(auth: AuthContext, all: boolean): Promise<LeaveTypeView[]> {
    const rows = await this.prisma.leaveType.findMany({ where: { schoolId: auth.schoolId, ...(all ? {} : { isActive: true }) }, orderBy: { name: 'asc' } });
    return rows.map((t) => this.typeView(t));
  }

  async saveType(auth: AuthContext, id: string | null, input: z.infer<typeof LeaveTypeSchema>, meta: RequestMeta) {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        if (id && !(await tx.leaveType.findFirst({ where: { id, schoolId: auth.schoolId } }))) throw new NotFoundException('Jenis cuti tidak ditemukan.');
        const saved = id ? await tx.leaveType.update({ where: { id }, data: input }) : await tx.leaveType.create({ data: { ...input, schoolId: auth.schoolId } });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: id ? 'leave_type.update' : 'leave_type.create', entityType: 'leave_type', entityId: saved.id, requestId: meta.requestId, metadata: input }, tx);
        return saved;
      });
      return { id: row.id };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict('Kode jenis cuti sudah dipakai.', { code: ['Kode sudah ada.'] });
      throw err;
    }
  }

  // ───────────── Saldo dan tampilan ─────────────

  private async yearOf(schoolId: string, date: string) {
    return this.prisma.academicYear.findFirst({ where: { schoolId, status: 'ACTIVE', startDate: { lte: toDbDate(date) }, endDate: { gte: toDbDate(date) } }, select: { id: true, name: true, startDate: true, endDate: true } });
  }

  private async balances(schoolId: string, employeeId: string, academicYearId: string, db: PrismaService | Prisma.TransactionClient = this.prisma): Promise<LeaveBalance[]> {
    const [types, sums] = await Promise.all([
      db.leaveType.findMany({ where: { schoolId, isActive: true }, orderBy: { name: 'asc' } }),
      db.leaveRequest.groupBy({ by: ['leaveTypeId', 'status'], where: { employeeId, academicYearId, status: { in: ['APPROVED', 'PENDING'] } }, _sum: { days: true } }),
    ]);
    return types.map((t) => {
      const used = sums.find((s) => s.leaveTypeId === t.id && s.status === 'APPROVED')?._sum.days ?? 0;
      const pending = sums.find((s) => s.leaveTypeId === t.id && s.status === 'PENDING')?._sum.days ?? 0;
      return { type: this.typeView(t), used, pending, remaining: t.annualQuotaDays === null ? null : Math.max(0, t.annualQuotaDays - used) };
    });
  }

  /** Jumlah pertemuan mengajar terjadwal guru dalam rentang cuti (FR-19.6). */
  private async affectedLessons(employeeId: string, isTeacher: boolean, from: string, to: string): Promise<number> {
    if (!isTeacher) return 0;
    const slots = await this.prisma.timetableSlot.findMany({
      where: { teachingAssignment: { employeeId }, version: { status: 'PUBLISHED', term: { startDate: { lte: toDbDate(to) }, endDate: { gte: toDbDate(from) } } } },
      select: { weekday: true, version: { select: { term: { select: { startDate: true, endDate: true } } } } },
    });
    let n = 0;
    for (const date of datesBetween(from, to)) {
      const wd = isoDayOfWeek(date);
      n += slots.filter((s) => s.weekday === wd && fromDbDate(s.version.term.startDate) <= date && fromDbDate(s.version.term.endDate) >= date).length;
    }
    return n;
  }

  private async view(r: Row): Promise<LeaveRequestView> {
    const startDate = fromDbDate(r.startDate);
    const endDate = fromDbDate(r.endDate);
    return {
      id: r.id,
      employee: { id: r.employee.id, fullName: r.employee.person.fullName, position: r.employee.position, isTeacher: r.employee.isTeacher },
      type: { id: r.leaveType.id, code: r.leaveType.code, name: r.leaveType.name },
      startDate, endDate, days: r.days, reason: r.reason, status: r.status,
      decisionNote: r.decisionNote, decidedAt: r.decidedAt?.toISOString() ?? null, cancelReason: r.cancelReason, createdAt: r.createdAt.toISOString(),
      affectedLessons: r.status === 'REJECTED' || r.status === 'CANCELLED' ? 0 : await this.affectedLessons(r.employee.id, r.employee.isTeacher, startDate, endDate),
    };
  }

  async mine(auth: AuthContext): Promise<MyLeave> {
    const emp = await this.scope.employee(auth);
    const today = todayIn(await this.tz(auth.schoolId));
    const year = await this.yearOf(auth.schoolId, today);
    if (!emp) return { employee: false, academicYear: year && { id: year.id, name: year.name }, balances: [], requests: [] };
    const rows = await this.prisma.leaveRequest.findMany({ where: { employeeId: emp.id }, include: INCLUDE, orderBy: { startDate: 'desc' }, take: 100 });
    return {
      employee: true,
      academicYear: year && { id: year.id, name: year.name },
      balances: year ? await this.balances(auth.schoolId, emp.id, year.id) : [],
      requests: await Promise.all(rows.map((r) => this.view(r))),
    };
  }

  async list(auth: AuthContext, q: { status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' }): Promise<LeaveRequestView[]> {
    const rows = await this.prisma.leaveRequest.findMany({ where: { schoolId: auth.schoolId, status: q.status }, include: INCLUDE, orderBy: [{ startDate: q.status === 'PENDING' ? 'asc' : 'desc' }], take: 200 });
    return Promise.all(rows.map((r) => this.view(r)));
  }

  // ───────────── Pengajuan (FR-19.2) ─────────────

  async request(auth: AuthContext, input: z.infer<typeof LeaveRequestSchema>, meta: RequestMeta) {
    const emp = await this.scope.employee(auth);
    if (!emp) throw new ForbiddenException('Akun ini tidak terhubung ke data pegawai.');
    const type = await this.prisma.leaveType.findFirst({ where: { id: input.leaveTypeId, schoolId: auth.schoolId, isActive: true } });
    if (!type) throw validationFailed('Jenis cuti/izin tidak tersedia.', { leaveTypeId: ['Pilih jenis yang aktif.'] });
    const year = await this.yearOf(auth.schoolId, input.startDate);
    if (!year || fromDbDate(year.endDate) < input.endDate) throw validationFailed('Rentang cuti harus berada dalam tahun ajaran aktif.', { endDate: ['Di luar tahun ajaran aktif.'] });
    const days = await countWorkingDays(this.prisma, auth.schoolId, emp.id, input.startDate, input.endDate);
    if (!days) throw validationFailed('Tidak ada hari kerja dalam rentang ini (libur atau di luar hari kerja).', { startDate: ['Pilih rentang yang memuat hari kerja.'] });
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM employee WHERE id = ${emp.id}::uuid FOR UPDATE`;
      const overlap = await tx.leaveRequest.findFirst({ where: { employeeId: emp.id, status: { in: ['PENDING', 'APPROVED'] }, startDate: { lte: toDbDate(input.endDate) }, endDate: { gte: toDbDate(input.startDate) } }, select: { startDate: true, endDate: true } });
      if (overlap) throw conflict(`Tumpang tindih dengan pengajuan ${fromDbDate(overlap.startDate)} s.d. ${fromDbDate(overlap.endDate)} yang masih menunggu atau sudah disetujui.`, { startDate: ['Tanggal tumpang tindih.'] });
      if (type.annualQuotaDays !== null) {
        const balance = (await this.balances(auth.schoolId, emp.id, year.id, tx)).find((b) => b.type.id === type.id)!;
        const left = type.annualQuotaDays - balance.used - balance.pending;
        if (days > left) throw validationFailed(`Melebihi sisa kuota ${type.name}: tersisa ${Math.max(0, left)} hari (termasuk pengajuan yang menunggu), diajukan ${days} hari.`, { endDate: ['Melebihi sisa kuota.'] });
      }
      const row = await tx.leaveRequest.create({
        data: { schoolId: auth.schoolId, employeeId: emp.id, leaveTypeId: type.id, academicYearId: year.id, startDate: toDbDate(input.startDate), endDate: toDbDate(input.endDate), days, reason: input.reason, requestedById: auth.userId },
        include: INCLUDE,
      });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'leave.request', entityType: 'leave_request', entityId: row.id, requestId: meta.requestId, metadata: { type: type.code, startDate: input.startDate, endDate: input.endDate, days } }, tx);
      // FR-19.7: beri tahu pemberi persetujuan (pimpinan dan admin), kecuali diri sendiri.
      const approvers = await tx.user.findMany({ where: { status: 'ACTIVE', id: { not: auth.userId }, roles: { some: { schoolId: auth.schoolId, role: { in: ['MANAGEMENT', 'ADMIN'] } } } }, select: { id: true } });
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `leave.requested:${row.id}`, eventType: 'leave.requested' },
        approvers.map((u) => ({ recipientId: u.id, title: `Pengajuan ${type.name} baru`, body: `${row.employee.person.fullName}, ${input.startDate} s.d. ${input.endDate} (${days} hari).`, link: '/management/leave' })));
      return row;
    }, { timeout: 30000 });
    return { id: created.id, days };
  }

  // ───────────── Keputusan dan pembatalan (FR-19.3–19.5) ─────────────

  private async loadRow(auth: AuthContext, id: string) {
    const row = await this.prisma.leaveRequest.findFirst({ where: { id, schoolId: auth.schoolId }, include: INCLUDE });
    if (!row) throw new NotFoundException('Pengajuan tidak ditemukan.');
    return row;
  }

  /** Hitung ulang kehadiran hari-hari cuti yang sudah lewat atau hari ini. */
  private async refreshAttendance(tx: Prisma.TransactionClient, schoolId: string, row: Row, tz: string) {
    const today = todayIn(tz);
    for (const date of datesBetween(fromDbDate(row.startDate), fromDbDate(row.endDate))) {
      if (date > today) break;
      await this.attendance.recompute(tx, schoolId, row.employeeId, date, tz);
    }
  }

  async decide(auth: AuthContext, id: string, input: z.infer<typeof LeaveDecisionSchema>, meta: RequestMeta) {
    const row = await this.loadRow(auth, id);
    if (row.employee.personId === auth.personId) throw new ForbiddenException('Pengajuan milik sendiri diputuskan oleh pimpinan lain.');
    const tz = await this.tz(auth.schoolId);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM employee WHERE id = ${row.employeeId}::uuid FOR UPDATE`;
      if (input.approve && row.leaveType.annualQuotaDays !== null) {
        const balance = (await this.balances(auth.schoolId, row.employeeId, row.academicYearId, tx)).find((b) => b.type.id === row.leaveTypeId);
        const used = balance?.used ?? 0;
        if (used + row.days > row.leaveType.annualQuotaDays) throw conflict(`Melebihi kuota ${row.leaveType.name}: sudah terpakai ${used} dari ${row.leaveType.annualQuotaDays} hari.`);
      }
      const updated = await tx.leaveRequest.updateMany({ where: { id, status: 'PENDING' }, data: { status: input.approve ? 'APPROVED' : 'REJECTED', decidedById: auth.userId, decidedAt: new Date(), decisionNote: input.note ?? null } });
      if (!updated.count) throw conflict('Pengajuan sudah diputuskan atau dibatalkan.');
      if (input.approve) await this.refreshAttendance(tx, auth.schoolId, row, tz);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: input.approve ? 'leave.approve' : 'leave.reject', entityType: 'leave_request', entityId: id, requestId: meta.requestId, metadata: { note: input.note, days: row.days } }, tx);
      const userId = row.employee.person.user?.id;
      if (userId) {
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `leave.decided:${id}`, eventType: 'leave.decided' }, [
          { recipientId: userId, title: `${row.leaveType.name} ${input.approve ? 'disetujui' : 'ditolak'}`, body: `${fromDbDate(row.startDate)} s.d. ${fromDbDate(row.endDate)}.${input.note ? ` ${input.note}` : ''}`, link: '/staff/leave' },
        ]);
      }
    }, { timeout: 30000 });
  }

  /** Pegawai membatalkan pengajuan yang menunggu; pemberi persetujuan membatalkan cuti yang disetujui dengan alasan. */
  async cancel(auth: AuthContext, id: string, reason: string | undefined, meta: RequestMeta) {
    const row = await this.loadRow(auth, id);
    const own = row.employee.personId === auth.personId;
    if (row.status === 'PENDING' && !own) throw new ForbiddenException('Pengajuan yang menunggu dibatalkan oleh pegawai sendiri; pimpinan dapat menolaknya.');
    if (row.status === 'APPROVED') {
      if (!auth.permissions.has('leave:approve') || own) throw new ForbiddenException('Cuti yang sudah disetujui dibatalkan oleh pimpinan/admin.');
      if (!reason) throw validationFailed('Tulis alasan pembatalan.', { reason: ['Wajib untuk cuti yang sudah disetujui.'] });
    }
    if (row.status !== 'PENDING' && row.status !== 'APPROVED') throw conflict('Pengajuan sudah ditolak atau dibatalkan.');
    const tz = await this.tz(auth.schoolId);
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.leaveRequest.updateMany({ where: { id, status: row.status }, data: { status: 'CANCELLED', cancelledById: auth.userId, cancelledAt: new Date(), cancelReason: reason ?? null } });
      if (!updated.count) throw conflict('Status pengajuan baru saja berubah. Muat ulang halaman.');
      if (row.status === 'APPROVED') await this.refreshAttendance(tx, auth.schoolId, row, tz);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'leave.cancel', entityType: 'leave_request', entityId: id, requestId: meta.requestId, metadata: { from: row.status, reason } }, tx);
    }, { timeout: 30000 });
  }

  /** Angka beranda: pengajuan menunggu di sekolah. */
  pendingCount(schoolId: string) {
    return this.prisma.leaveRequest.count({ where: { schoolId, status: 'PENDING' } });
  }

  /** Angka beranda pegawai: sisa cuti tahunan dan pengajuan menunggu. */
  async myQuick(auth: AuthContext) {
    const emp = await this.scope.employee(auth);
    if (!emp) return null;
    const today = todayIn(await this.tz(auth.schoolId));
    const year = await this.yearOf(auth.schoolId, today);
    const balances = year ? await this.balances(auth.schoolId, emp.id, year.id) : [];
    const pending = await this.prisma.leaveRequest.count({ where: { employeeId: emp.id, status: 'PENDING' } });
    return { balances, pending };
  }
}
