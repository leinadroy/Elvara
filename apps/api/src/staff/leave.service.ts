import type { Readable } from 'node:stream';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { LeaveBalance, LeaveCoverage, LeaveCoverageLesson, LeaveDecisionSchema, LeaveRequestSchema, LeaveRequestView, LeaveTypeSchema, LeaveTypeView, MyLeave } from '@smart-school/contracts';
import type { z } from 'zod';
import { ScopeService } from '../academics/scope.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, isoDayOfWeek, todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Env } from '../config/env.js';
import type { UploadedFile } from '../documents/documents.service.js';
import { storePrivateUpload } from '../documents/private-upload.js';
import { StorageService } from '../documents/storage.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StaffAttendanceService } from './staff-attendance.service.js';
import { countWorkingDays, datesBetween, holidayDates } from './staff-calendar.js';

const INCLUDE = {
  employee: { select: { id: true, position: true, isTeacher: true, personId: true, person: { select: { fullName: true, user: { select: { id: true } } } } } },
  leaveType: { select: { id: true, code: true, name: true, annualQuotaDays: true, requiresAttachment: true } },
  attachments: { select: { id: true, fileName: true, mimeType: true, sizeBytes: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.LeaveRequestInclude;
type Row = Prisma.LeaveRequestGetPayload<{ include: typeof INCLUDE }>;

/**
 * Cuti dan izin pegawai (PRD R3 E19, ADR 0006). Hari dihitung dari hari kerja pegawai di luar libur sekolah;
 * kuota per tahun ajaran; tidak boleh tumpang tindih; satu tingkat persetujuan, tidak memutuskan milik sendiri.
 * Cuti disetujui mengubah kehadiran hari-hari itu menjadi cuti/izin.
 */
@Injectable()
export class LeaveService {
  private readonly maxBytes: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly notifications: NotificationsService,
    private readonly attendance: StaffAttendanceService,
    private readonly storage: StorageService,
    config: ConfigService<Env, true>,
  ) {
    this.maxBytes = config.get('MAX_UPLOAD_MB', { infer: true }) * 1024 * 1024;
  }

  private async tz(schoolId: string) {
    return (await this.prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone;
  }

  private typeView(t: { id: string; code: string; name: string; annualQuotaDays: number | null; isActive: boolean; requiresAttachment: boolean }): LeaveTypeView {
    return { id: t.id, code: t.code, name: t.name, annualQuotaDays: t.annualQuotaDays, isActive: t.isActive, requiresAttachment: t.requiresAttachment };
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

  /**
   * Pertemuan mengajar guru pada rentang tanggal: slot jadwal terbit yang harinya cocok dan sudah berlaku,
   * di luar hari libur sekolah (untuk siswa maupun pegawai, karena pada hari itu tidak ada pelajaran).
   */
  private async lessonsFor(schoolId: string, employeeId: string, from: string, to: string) {
    const [slots, holidays] = await Promise.all([
      this.prisma.timetableSlot.findMany({
        where: { teachingAssignment: { employeeId }, version: { status: 'PUBLISHED', term: { startDate: { lte: toDbDate(to) }, endDate: { gte: toDbDate(from) } } } },
        select: {
          id: true, weekday: true, startTime: true, endTime: true,
          version: { select: { effectiveFrom: true, term: { select: { startDate: true, endDate: true } }, classGroup: { select: { id: true, code: true } } } },
          teachingAssignment: { select: { subject: { select: { code: true, name: true } } } },
        },
        orderBy: { startTime: 'asc' },
      }),
      holidayDates(this.prisma, schoolId, from, to, ['ALL', 'STAFF', 'STUDENTS_GUARDIANS']),
    ]);
    const out: { date: string; slot: (typeof slots)[number] }[] = [];
    for (const date of datesBetween(from, to)) {
      if (holidays.has(date)) continue;
      const wd = isoDayOfWeek(date);
      for (const s of slots) {
        const v = s.version;
        if (s.weekday !== wd || fromDbDate(v.term.startDate) > date || fromDbDate(v.term.endDate) < date) continue;
        if (v.effectiveFrom && fromDbDate(v.effectiveFrom) > date) continue;
        out.push({ date, slot: s });
      }
    }
    return out;
  }

  private async affectedLessons(schoolId: string, employeeId: string, isTeacher: boolean, from: string, to: string): Promise<number> {
    if (!isTeacher) return 0;
    return (await this.lessonsFor(schoolId, employeeId, from, to)).length;
  }

  /**
   * FR-19.6: cuti guru yang menunggu/disetujui dan belum selesai, dengan setiap pertemuan yang terdampak mulai hari ini
   * serta perubahan jadwal (guru pengganti / ditiadakan) yang sudah ditetapkan kurikulum.
   */
  async coverage(auth: AuthContext): Promise<LeaveCoverage[]> {
    const today = todayIn(await this.tz(auth.schoolId));
    const rows = await this.prisma.leaveRequest.findMany({
      where: { schoolId: auth.schoolId, status: { in: ['PENDING', 'APPROVED'] }, endDate: { gte: toDbDate(today) }, employee: { isTeacher: true } },
      include: INCLUDE,
      orderBy: { startDate: 'asc' },
      take: 50,
    });
    const out: LeaveCoverage[] = [];
    for (const r of rows) {
      const from = fromDbDate(r.startDate) < today ? today : fromDbDate(r.startDate);
      const to = fromDbDate(r.endDate);
      const found = await this.lessonsFor(auth.schoolId, r.employeeId, from, to);
      const changes = found.length
        ? await this.prisma.scheduleException.findMany({
            where: { timetableSlotId: { in: [...new Set(found.map((f) => f.slot.id))] }, exceptionDate: { gte: toDbDate(from), lte: toDbDate(to) } },
            select: { id: true, kind: true, timetableSlotId: true, exceptionDate: true, substituteEmployee: { select: { id: true, person: { select: { fullName: true } } } } },
          })
        : [];
      const byKey = new Map(changes.map((c) => [`${c.timetableSlotId}|${fromDbDate(c.exceptionDate)}`, c]));
      const lessons: LeaveCoverageLesson[] = found.map(({ date, slot }) => {
        const c = byKey.get(`${slot.id}|${date}`);
        return {
          date, slotId: slot.id, startTime: slot.startTime, endTime: slot.endTime,
          classGroup: slot.version.classGroup, subject: slot.teachingAssignment.subject,
          change: c ? { id: c.id, kind: c.kind, substitute: c.substituteEmployee ? { id: c.substituteEmployee.id, fullName: c.substituteEmployee.person.fullName } : null } : null,
        };
      });
      out.push({ leave: await this.view(r), lessons, open: lessons.filter((l) => !l.change).length });
    }
    return out;
  }

  /** Jumlah pertemuan 14 hari ke depan pada cuti guru yang disetujui tetapi belum punya perubahan jadwal (beranda kurikulum). */
  async openCoverage(auth: AuthContext): Promise<number> {
    const today = todayIn(await this.tz(auth.schoolId));
    const limit = addDays(today, 14);
    return (await this.coverage(auth))
      .filter((c) => c.leave.status === 'APPROVED')
      .reduce((n, c) => n + c.lessons.filter((l) => !l.change && l.date <= limit).length, 0);
  }

  private async view(r: Row): Promise<LeaveRequestView> {
    const startDate = fromDbDate(r.startDate);
    const endDate = fromDbDate(r.endDate);
    return {
      id: r.id,
      employee: { id: r.employee.id, fullName: r.employee.person.fullName, position: r.employee.position, isTeacher: r.employee.isTeacher },
      type: { id: r.leaveType.id, code: r.leaveType.code, name: r.leaveType.name, requiresAttachment: r.leaveType.requiresAttachment },
      startDate, endDate, days: r.days, reason: r.reason, status: r.status,
      decisionNote: r.decisionNote, decidedAt: r.decidedAt?.toISOString() ?? null, cancelReason: r.cancelReason, createdAt: r.createdAt.toISOString(),
      attachments: r.attachments.map((a) => ({ id: a.id, fileName: a.fileName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, createdAt: a.createdAt.toISOString() })),
      affectedLessons: r.status === 'REJECTED' || r.status === 'CANCELLED' ? 0 : await this.affectedLessons(r.schoolId, r.employee.id, r.employee.isTeacher, startDate, endDate),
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

  /** Pegawai mengubah pengajuannya yang masih menunggu (jenis, tanggal, alasan); aturan sama dengan pengajuan baru. */
  async updateRequest(auth: AuthContext, id: string, input: z.infer<typeof LeaveRequestSchema>, meta: RequestMeta) {
    const emp = await this.scope.employee(auth);
    const own = await this.prisma.leaveRequest.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!own || !emp || own.employeeId !== emp.id) throw new NotFoundException('Pengajuan tidak ditemukan.');
    if (own.status !== 'PENDING') throw conflict('Hanya pengajuan yang masih menunggu yang dapat diubah.');
    const type = await this.prisma.leaveType.findFirst({ where: { id: input.leaveTypeId, schoolId: auth.schoolId, isActive: true } });
    if (!type) throw validationFailed('Jenis cuti/izin tidak tersedia.', { leaveTypeId: ['Pilih jenis yang aktif.'] });
    const year = await this.yearOf(auth.schoolId, input.startDate);
    if (!year || fromDbDate(year.endDate) < input.endDate) throw validationFailed('Rentang cuti harus berada dalam tahun ajaran aktif.', { endDate: ['Di luar tahun ajaran aktif.'] });
    const days = await countWorkingDays(this.prisma, auth.schoolId, emp.id, input.startDate, input.endDate);
    if (!days) throw validationFailed('Tidak ada hari kerja dalam rentang ini (libur atau di luar hari kerja).', { startDate: ['Pilih rentang yang memuat hari kerja.'] });
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM employee WHERE id = ${emp.id}::uuid FOR UPDATE`;
      const overlap = await tx.leaveRequest.findFirst({ where: { employeeId: emp.id, id: { not: id }, status: { in: ['PENDING', 'APPROVED'] }, startDate: { lte: toDbDate(input.endDate) }, endDate: { gte: toDbDate(input.startDate) } }, select: { startDate: true, endDate: true } });
      if (overlap) throw conflict(`Tumpang tindih dengan pengajuan ${fromDbDate(overlap.startDate)} s.d. ${fromDbDate(overlap.endDate)} yang masih menunggu atau sudah disetujui.`, { startDate: ['Tanggal tumpang tindih.'] });
      if (type.annualQuotaDays !== null) {
        const balance = (await this.balances(auth.schoolId, emp.id, year.id, tx)).find((b) => b.type.id === type.id)!;
        const pendingOthers = balance.pending - (own.leaveTypeId === type.id && own.academicYearId === year.id ? own.days : 0);
        const left = type.annualQuotaDays - balance.used - pendingOthers;
        if (days > left) throw validationFailed(`Melebihi sisa kuota ${type.name}: tersisa ${Math.max(0, left)} hari, diajukan ${days} hari.`, { endDate: ['Melebihi sisa kuota.'] });
      }
      const n = await tx.leaveRequest.updateMany({ where: { id, status: 'PENDING' }, data: { leaveTypeId: type.id, academicYearId: year.id, startDate: toDbDate(input.startDate), endDate: toDbDate(input.endDate), days, reason: input.reason } });
      if (!n.count) throw conflict('Pengajuan sudah diputuskan; muat ulang halaman.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'leave.update', entityType: 'leave_request', entityId: id, requestId: meta.requestId, metadata: { type: type.code, startDate: input.startDate, endDate: input.endDate, days } }, tx);
    }, { timeout: 30000 });
    return { days };
  }

  // ───────────── Lampiran bukti (ADR 0006) ─────────────

  /** Pegawai menambah lampiran pada pengajuannya yang masih menunggu (maks. 3 file). */
  async uploadAttachment(auth: AuthContext, requestId: string, file: UploadedFile | undefined, meta: RequestMeta) {
    const emp = await this.scope.employee(auth);
    const req = await this.prisma.leaveRequest.findFirst({ where: { id: requestId, schoolId: auth.schoolId }, include: { _count: { select: { attachments: true } } } });
    if (!req || !emp || req.employeeId !== emp.id) throw new NotFoundException('Pengajuan tidak ditemukan.');
    if (req.status !== 'PENDING') throw conflict('Lampiran hanya ditambah selama pengajuan masih menunggu.');
    if (req._count.attachments >= 3) throw validationFailed('Maksimal 3 lampiran per pengajuan.', { file: ['Batas lampiran tercapai.'] });
    const stored = await storePrivateUpload(this.storage, file, this.maxBytes);
    try {
      const a = await this.prisma.leaveAttachment.create({ data: { leaveRequestId: requestId, ...stored, uploadedById: auth.userId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'leave.attachment_add', entityType: 'leave_request', entityId: requestId, requestId: meta.requestId, metadata: { attachmentId: a.id, fileName: stored.fileName, sizeBytes: stored.sizeBytes } });
      return { id: a.id };
    } catch (err) {
      await this.storage.remove(stored.storageKey);
      throw err;
    }
  }

  private async attachmentOf(auth: AuthContext, id: string) {
    const a = await this.prisma.leaveAttachment.findFirst({ where: { id, leaveRequest: { schoolId: auth.schoolId } }, include: { leaveRequest: { select: { id: true, status: true, employee: { select: { personId: true } } } } } });
    if (!a) throw new NotFoundException('Lampiran tidak ditemukan.');
    return { a, own: a.leaveRequest.employee.personId === auth.personId };
  }

  async removeAttachment(auth: AuthContext, id: string, meta: RequestMeta) {
    const { a, own } = await this.attachmentOf(auth, id);
    if (!own) throw new NotFoundException('Lampiran tidak ditemukan.');
    if (a.leaveRequest.status !== 'PENDING') throw conflict('Lampiran pengajuan yang sudah diputuskan tidak dapat dihapus.');
    await this.prisma.leaveAttachment.delete({ where: { id } });
    await this.storage.remove(a.storageKey);
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'leave.attachment_remove', entityType: 'leave_request', entityId: a.leaveRequest.id, requestId: meta.requestId, metadata: { fileName: a.fileName } });
  }

  /** Lampiran dibuka pemilik pengajuan atau pemberi persetujuan; setiap pembukaan dicatat. */
  async openAttachment(auth: AuthContext, id: string, meta: RequestMeta): Promise<{ stream: Readable; size: number; mimeType: string; fileName: string }> {
    const { a, own } = await this.attachmentOf(auth, id);
    if (!own && !auth.permissions.has('leave:approve')) throw new NotFoundException('Lampiran tidak ditemukan.');
    const file = await this.storage.open(a.storageKey).catch(() => {
      throw new NotFoundException('File lampiran tidak tersedia.');
    });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'leave.attachment_open', entityType: 'leave_request', entityId: a.leaveRequest.id, requestId: meta.requestId, metadata: { attachmentId: id } });
    return { ...file, mimeType: a.mimeType, fileName: a.fileName };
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
    if (input.approve && row.leaveType.requiresAttachment && !row.attachments.length) throw validationFailed(`${row.leaveType.name} wajib berlampiran bukti sebelum disetujui. Minta pegawai mengunggahnya, atau tolak dengan catatan.`);
    const tz = await this.tz(auth.schoolId);
    // Dihitung sebelum transaksi (pool koneksi tunggal): pertemuan yang perlu guru pengganti.
    const today = todayIn(tz);
    const lessonCount = input.approve && row.employee.isTeacher && fromDbDate(row.endDate) >= today
      ? await this.affectedLessons(auth.schoolId, row.employeeId, true, fromDbDate(row.startDate) < today ? today : fromDbDate(row.startDate), fromDbDate(row.endDate))
      : 0;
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
      // FR-19.6: kurikulum menetapkan guru pengganti untuk pertemuan yang terdampak.
      if (lessonCount > 0) {
        const curriculum = await tx.user.findMany({ where: { status: 'ACTIVE', id: { not: userId ?? undefined }, roles: { some: { schoolId: auth.schoolId, role: 'CURRICULUM' } } }, select: { id: true } });
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `leave.coverage:${id}`, eventType: 'leave.coverage_needed' },
          curriculum.map((u) => ({ recipientId: u.id, title: 'Perlu guru pengganti', body: `${row.employee.person.fullName} cuti ${fromDbDate(row.startDate)} s.d. ${fromDbDate(row.endDate)}: ${lessonCount} pertemuan.`, link: '/academics/substitutes' })));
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
