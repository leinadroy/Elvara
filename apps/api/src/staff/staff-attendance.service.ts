import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import type {
  CheckInOutSchema,
  CorrectionDecisionSchema,
  MyStaffAttendance,
  StaffAttendanceCorrectionSchema,
  StaffAttendanceCorrectionView,
  StaffAttendanceDay,
  StaffAttendanceStatus,
  StaffDailyRecap,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { ScopeService } from '../academics/scope.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate, longDate } from '../common/dates.js';
import { JobStatusService } from '../common/job-status.service.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, localParts, todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FINALIZE_INTERVAL_MS, FINALIZE_LOOKBACK_DAYS, LATE_GRACE_MINUTES, NIGHT_CHECKOUT_GRACE_MS } from './staff-attendance.rules.js';
import { datesBetween } from './staff-calendar.js';

type Db = PrismaService | Prisma.TransactionClient;
const FINALIZE_JOB = 'staff-attendance.finalize';
const emptyCounts = (): Record<StaffAttendanceStatus, number> => ({ PENDING: 0, PRESENT: 0, LATE: 0, LEAVE: 0, ABSENT: 0 });

/** Hasil hitung satu hari (belum tentu disimpan). */
interface DayResult {
  status: StaffAttendanceStatus;
  checkInAt: Date | null;
  checkOutAt: Date | null;
  expectedStartAt: Date | null;
  lateMinutes: number;
  leaveRequestId: string | null;
  leaveType: string | null;
  corrected: boolean;
  /** Ada sesuatu untuk dicatat (kejadian, tugas, cuti, atau koreksi). */
  relevant: boolean;
  hasRecord: boolean;
}

/**
 * Kehadiran pegawai (PRD R3 E18, ADR 0006). Kejadian masuk/pulang disimpan mentah dan tidak diubah; hasil harian
 * dihitung dari kejadian, tugas terjadwal, cuti disetujui, dan koreksi yang disetujui. Hari lewat dengan tugas,
 * tanpa masuk dan tanpa cuti difinalisasi menjadi alpa oleh job berkala.
 */
@Injectable()
export class StaffAttendanceService {
  private readonly logger = new Logger(StaffAttendanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly notifications: NotificationsService,
    private readonly jobs: JobStatusService,
  ) {
    this.jobs.register(FINALIZE_JOB, FINALIZE_INTERVAL_MS);
  }

  private async tz(schoolId: string) {
    return (await this.prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone;
  }

  private async me(auth: AuthContext) {
    const emp = await this.scope.employee(auth);
    if (!emp) throw new ForbiddenException('Akun ini tidak terhubung ke data pegawai.');
    return emp;
  }

  /** Hitung ulang satu hari sampai hari ini setelah tugas ditambah/dibatalkan (hari depan belum punya hasil). */
  async refreshDay(schoolId: string, employeeId: string, date: string) {
    const tz = await this.tz(schoolId);
    if (date > todayIn(tz)) return;
    await this.recompute(this.prisma, schoolId, employeeId, date, tz);
  }

  private dayRange(date: string, tz: string) {
    return { gte: atTimeIn(date, '00:00', tz), lt: atTimeIn(addDays(date, 1), '00:00', tz) };
  }

  /** Menghitung hasil satu hari dari sumbernya. */
  async compute(db: Db, employeeId: string, date: string, tz: string, today: string): Promise<DayResult> {
    const range = this.dayRange(date, tz);
    const [events, shifts, leave, record] = await Promise.all([
      db.staffAttendanceEvent.findMany({ where: { employeeId, workDate: toDbDate(date) }, orderBy: { eventAt: 'asc' }, select: { kind: true, eventAt: true } }),
      db.workShift.findMany({ where: { employeeId, status: 'SCHEDULED', startsAt: range }, orderBy: { startsAt: 'asc' }, select: { startsAt: true } }),
      db.leaveRequest.findFirst({ where: { employeeId, status: 'APPROVED', startDate: { lte: toDbDate(date) }, endDate: { gte: toDbDate(date) } }, select: { id: true, leaveType: { select: { name: true } } } }),
      db.staffAttendanceRecord.findUnique({ where: { employeeId_workDate: { employeeId, workDate: toDbDate(date) } } }),
    ]);
    let checkInAt: Date | null;
    let checkOutAt: Date | null;
    if (record?.corrected) {
      checkInAt = record.checkInAt;
      checkOutAt = record.checkOutAt;
    } else {
      checkInAt = events.find((e) => e.kind === 'CHECK_IN')?.eventAt ?? null;
      const outs = events.filter((e) => e.kind === 'CHECK_OUT' && (!checkInAt || e.eventAt > checkInAt));
      checkOutAt = outs.at(-1)?.eventAt ?? null;
    }
    const expectedStartAt = shifts[0]?.startsAt ?? null;
    let status: StaffAttendanceStatus = 'PENDING';
    let lateMinutes = 0;
    if (checkInAt) {
      lateMinutes = expectedStartAt ? Math.max(0, Math.floor((checkInAt.getTime() - expectedStartAt.getTime()) / 60000)) : 0;
      status = lateMinutes > LATE_GRACE_MINUTES ? 'LATE' : 'PRESENT';
      if (status === 'PRESENT') lateMinutes = 0;
    } else if (leave) status = 'LEAVE';
    else if (date < today && expectedStartAt) status = 'ABSENT';
    return {
      status, checkInAt, checkOutAt, expectedStartAt, lateMinutes, corrected: record?.corrected ?? false,
      leaveRequestId: leave?.id ?? null, leaveType: leave?.leaveType.name ?? null,
      relevant: !!record?.corrected || events.length > 0 || shifts.length > 0 || !!leave,
      hasRecord: !!record,
    };
  }

  /** Menghitung ulang dan menyimpan hasil satu hari (dipanggil setelah kejadian, cuti, koreksi, atau finalisasi). */
  async recompute(db: Db, schoolId: string, employeeId: string, date: string, tz: string) {
    const today = todayIn(tz);
    const r = await this.compute(db, employeeId, date, tz, today);
    if (!r.relevant) {
      // Tugas dibatalkan dan tidak ada catatan/cuti/koreksi: hari itu tidak lagi dihitung (bukan alpa).
      if (r.hasRecord) await db.staffAttendanceRecord.delete({ where: { employeeId_workDate: { employeeId, workDate: toDbDate(date) } } });
      return null;
    }
    const data = {
      status: r.status, checkInAt: r.checkInAt, checkOutAt: r.checkOutAt, expectedStartAt: r.expectedStartAt, lateMinutes: r.lateMinutes,
      leaveRequestId: r.leaveRequestId, finalizedAt: date < today ? new Date() : null,
    };
    return db.staffAttendanceRecord.upsert({
      where: { employeeId_workDate: { employeeId, workDate: toDbDate(date) } },
      create: { schoolId, employeeId, workDate: toDbDate(date), ...data },
      update: data,
    });
  }

  private dayView(date: string, r: DayResult, tz: string, pendingCorrection: boolean): StaffAttendanceDay {
    const t = (d: Date | null) => (d ? localParts(d, tz).time : null);
    return {
      date, status: r.status, checkIn: t(r.checkInAt), checkOut: t(r.checkOutAt), expectedStart: t(r.expectedStartAt),
      lateMinutes: r.lateMinutes, corrected: r.corrected, leave: r.leaveType ? { type: r.leaveType } : null, pendingCorrection,
    };
  }

  // ───────────── Pegawai ─────────────

  /** Catat masuk/pulang lewat web (FR-18.1). Kunci idempoten mencegah kejadian ganda saat kiriman diulang. */
  async checkInOut(auth: AuthContext, input: z.infer<typeof CheckInOutSchema>, meta: RequestMeta) {
    const emp = await this.me(auth);
    const tz = await this.tz(auth.schoolId);
    const today = todayIn(tz);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM employee WHERE id = ${emp.id}::uuid FOR UPDATE`;
      const existing = await tx.staffAttendanceEvent.findUnique({ where: { employeeId_idempotencyKey: { employeeId: emp.id, idempotencyKey: input.idempotencyKey } } });
      if (existing) return;
      const events = await tx.staffAttendanceEvent.findMany({ where: { employeeId: emp.id, workDate: toDbDate(today) }, select: { kind: true } });
      let workDate = today;
      if (input.kind === 'CHECK_IN' && events.some((e) => e.kind === 'CHECK_IN')) throw conflict('Anda sudah tercatat masuk hari ini.');
      if (input.kind === 'CHECK_OUT' && !events.some((e) => e.kind === 'CHECK_IN')) {
        // FR-35.1: pulang dari jaga malam setelah tengah malam dihitung pada hari mulai tugas.
        const night = await this.openNightShift(tx, emp.id, today, tz);
        if (!night) throw conflict('Catat masuk terlebih dahulu.');
        workDate = night.date;
      }
      const event = await tx.staffAttendanceEvent.create({ data: { schoolId: auth.schoolId, employeeId: emp.id, kind: input.kind, eventAt: new Date(), workDate: toDbDate(workDate), source: 'WEB', idempotencyKey: input.idempotencyKey, createdById: auth.userId } });
      await this.recompute(tx, auth.schoolId, emp.id, workDate, tz);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: input.kind === 'CHECK_IN' ? 'staff_attendance.check_in' : 'staff_attendance.check_out', entityType: 'staff_attendance_event', entityId: event.id, requestId: meta.requestId }, tx);
    }, { timeout: 20000 });
    return this.mine(auth, {});
  }

  /**
   * Tugas jaga malam kemarin yang masih bisa dicatat pulang (FR-35.1): tugas mulai kemarin dan berakhir hari ini,
   * sudah tercatat masuk, dan sekarang belum lewat 6 jam dari akhir tugas.
   */
  private async openNightShift(db: Db, employeeId: string, today: string, tz: string, now = new Date()) {
    const date = addDays(today, -1);
    const shift = await db.workShift.findFirst({
      where: { employeeId, status: 'SCHEDULED', startsAt: this.dayRange(date, tz), endsAt: { gt: atTimeIn(today, '00:00', tz), gte: new Date(now.getTime() - NIGHT_CHECKOUT_GRACE_MS) } },
      orderBy: { endsAt: 'desc' },
      select: { title: true, startsAt: true, endsAt: true },
    });
    if (!shift) return null;
    const events = await db.staffAttendanceEvent.findMany({ where: { employeeId, workDate: toDbDate(date) }, orderBy: { eventAt: 'asc' }, select: { kind: true, eventAt: true } });
    const checkIn = events.find((e) => e.kind === 'CHECK_IN');
    if (!checkIn) return null;
    const checkOut = events.filter((e) => e.kind === 'CHECK_OUT' && e.eventAt > checkIn.eventAt).at(-1) ?? null;
    return { date, shift, checkIn: checkIn.eventAt, checkOut: checkOut?.eventAt ?? null };
  }

  /** Kehadiran pribadi per bulan (default bulan ini) dan status hari ini. */
  async mine(auth: AuthContext, q: { month?: string }): Promise<MyStaffAttendance> {
    const tz = await this.tz(auth.schoolId);
    const today = todayIn(tz);
    const month = q.month ?? today.slice(0, 7);
    const emp = await this.scope.employee(auth);
    if (!emp) return { employee: false, today: null, shiftsToday: [], nightShift: null, month, days: [], counts: emptyCounts() };
    const night = await this.openNightShift(this.prisma, emp.id, today, tz);
    const t = (d: Date | null) => (d ? localParts(d, tz).time : null);
    return {
      employee: true,
      ...(await this.monthOf(emp.id, month, tz, today)),
      nightShift: night ? { date: night.date, title: night.shift.title, startTime: t(night.shift.startsAt)!, endTime: t(night.shift.endsAt)!, checkIn: t(night.checkIn)!, checkOut: t(night.checkOut) } : null,
    };
  }

  private async monthOf(employeeId: string, month: string, tz: string, today: string) {
    const from = `${month}-01`;
    const last = addDays(`${addDays(from, 32).slice(0, 7)}-01`, -1);
    const to = last > today ? today : last;
    const pending = await this.prisma.staffAttendanceCorrection.findMany({ where: { employeeId, decision: 'PENDING', workDate: { gte: toDbDate(from), lte: toDbDate(last) } }, select: { workDate: true } });
    const pendingDates = new Set(pending.map((p) => fromDbDate(p.workDate)));
    const days: StaffAttendanceDay[] = [];
    if (from <= to) {
      for (const date of datesBetween(from, to).reverse()) {
        const r = await this.compute(this.prisma, employeeId, date, tz, today);
        if (r.relevant || date === today) days.push(this.dayView(date, r, tz, pendingDates.has(date)));
      }
    }
    const counts = emptyCounts();
    for (const d of days) counts[d.status]++;
    const shifts = await this.prisma.workShift.findMany({ where: { employeeId, status: 'SCHEDULED', startsAt: this.dayRange(today, tz) }, orderBy: { startsAt: 'asc' }, select: { title: true, startsAt: true, endsAt: true } });
    const todayView = today.startsWith(month) ? (days.find((d) => d.date === today) ?? null) : this.dayView(today, await this.compute(this.prisma, employeeId, today, tz, today), tz, false);
    return {
      today: todayView,
      shiftsToday: shifts.map((s) => ({ title: s.title, startTime: localParts(s.startsAt, tz).time, endTime: localParts(s.endsAt, tz).time })),
      nightShift: null,
      month,
      days,
      counts,
    };
  }

  /** Kehadiran bulanan satu pegawai untuk admin/pimpinan. */
  async employeeMonth(auth: AuthContext, employeeId: string, q: { month?: string }) {
    const emp = await this.prisma.employee.findFirst({ where: { id: employeeId, schoolId: auth.schoolId }, select: { id: true, position: true, person: { select: { fullName: true } } } });
    if (!emp) throw new NotFoundException('Pegawai tidak ditemukan.');
    const tz = await this.tz(auth.schoolId);
    const today = todayIn(tz);
    const month = q.month ?? today.slice(0, 7);
    return { employee: { id: emp.id, fullName: emp.person.fullName, position: emp.position }, ...(await this.monthOf(emp.id, month, tz, today)) };
  }

  /** Rekap harian semua pegawai aktif (FR-18.5). */
  async daily(auth: AuthContext, q: { date?: string }): Promise<StaffDailyRecap> {
    const tz = await this.tz(auth.schoolId);
    const today = todayIn(tz);
    const date = q.date ?? today;
    if (date > today) throw validationFailed('Tanggal belum terjadi.', { date: ['Pilih hari ini atau sebelumnya.'] });
    const employees = await this.prisma.employee.findMany({ where: { schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true, position: true, person: { select: { fullName: true } } }, orderBy: { person: { fullName: 'asc' } } });
    const pending = await this.prisma.staffAttendanceCorrection.findMany({ where: { schoolId: auth.schoolId, decision: 'PENDING', workDate: toDbDate(date) }, select: { employeeId: true } });
    const pendingIds = new Set(pending.map((p) => p.employeeId));
    const counts = emptyCounts();
    const rows: StaffDailyRecap['rows'] = [];
    for (const e of employees) {
      const r = await this.compute(this.prisma, e.id, date, tz, today);
      counts[r.status]++;
      rows.push({ employee: { id: e.id, fullName: e.person.fullName, position: e.position }, ...this.dayView(date, r, tz, pendingIds.has(e.id)) });
    }
    return { date, counts, rows };
  }

  // ───────────── Finalisasi alpa (FR-18.3) ─────────────

  /** Menghitung ulang hari-hari yang sudah lewat (tanpa hari ini) dalam jendela finalisasi. Aman diulang. */
  async finalizeDue(): Promise<number> {
    const schools = await this.prisma.school.findMany({ select: { id: true, timezone: true } });
    let n = 0;
    for (const school of schools) {
      const today = todayIn(school.timezone);
      for (let back = 1; back <= FINALIZE_LOOKBACK_DAYS; back++) {
        const date = addDays(today, -back);
        const range = this.dayRange(date, school.timezone);
        const [shifts, open] = await Promise.all([
          this.prisma.workShift.findMany({ where: { schoolId: school.id, status: 'SCHEDULED', startsAt: range }, select: { employeeId: true } }),
          this.prisma.staffAttendanceRecord.findMany({ where: { schoolId: school.id, workDate: toDbDate(date), finalizedAt: null }, select: { employeeId: true } }),
        ]);
        const done = await this.prisma.staffAttendanceRecord.findMany({ where: { schoolId: school.id, workDate: toDbDate(date), finalizedAt: { not: null } }, select: { employeeId: true } });
        const finalized = new Set(done.map((d) => d.employeeId));
        for (const employeeId of new Set([...shifts, ...open].map((r) => r.employeeId))) {
          if (finalized.has(employeeId)) continue;
          await this.recompute(this.prisma, school.id, employeeId, date, school.timezone);
          n++;
        }
      }
    }
    return n;
  }

  @Interval(FINALIZE_JOB, FINALIZE_INTERVAL_MS)
  async finalizeJob() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      const n = await this.finalizeDue();
      this.jobs.succeeded(FINALIZE_JOB);
      if (n) this.logger.log({ job: FINALIZE_JOB, finalizedDays: n });
    } catch (err) {
      this.jobs.failed(FINALIZE_JOB);
      this.logger.error({ job: FINALIZE_JOB, message: 'Finalisasi kehadiran pegawai gagal', error: (err as Error).message }, (err as Error).stack);
    }
  }

  // ───────────── Koreksi (FR-18.4) ─────────────

  private correctionView(c: Prisma.StaffAttendanceCorrectionGetPayload<{ include: { employee: { select: { id: true; position: true; person: { select: { fullName: true } } } } } }>, tz: string): StaffAttendanceCorrectionView {
    const t = (d: Date | null) => (d ? localParts(d, tz).time : null);
    return {
      id: c.id,
      employee: { id: c.employee.id, fullName: c.employee.person.fullName, position: c.employee.position },
      date: fromDbDate(c.workDate),
      current: { status: c.oldStatus, checkIn: t(c.oldCheckIn), checkOut: t(c.oldCheckOut) },
      proposed: { checkIn: t(c.proposedCheckIn), checkOut: t(c.proposedCheckOut) },
      reason: c.reason,
      decision: c.decision,
      decisionNote: c.decisionNote,
      createdAt: c.createdAt.toISOString(),
    };
  }

  async requestCorrection(auth: AuthContext, input: z.infer<typeof StaffAttendanceCorrectionSchema>, meta: RequestMeta) {
    const emp = await this.me(auth);
    const tz = await this.tz(auth.schoolId);
    if (input.date > todayIn(tz)) throw validationFailed('Tanggal belum terjadi.', { date: ['Pilih hari ini atau sebelumnya.'] });
    const current = await this.compute(this.prisma, emp.id, input.date, tz, todayIn(tz));
    // Jaga malam (FR-35.1): jam pulang ≤ jam masuk berarti pulang keesokan harinya.
    const inTime = input.checkIn ?? (current.checkInAt ? localParts(current.checkInAt, tz).time : null);
    const outDate = input.checkOut && inTime && input.checkOut <= inTime ? addDays(input.date, 1) : input.date;
    try {
      const c = await this.prisma.$transaction(async (tx) => {
        const created = await tx.staffAttendanceCorrection.create({
          data: {
            schoolId: auth.schoolId, employeeId: emp.id, workDate: toDbDate(input.date), reason: input.reason, requestedById: auth.userId,
            proposedCheckIn: input.checkIn ? atTimeIn(input.date, input.checkIn, tz) : null,
            proposedCheckOut: input.checkOut ? atTimeIn(outDate, input.checkOut, tz) : null,
            oldStatus: current.relevant ? current.status : null, oldCheckIn: current.checkInAt, oldCheckOut: current.checkOutAt,
          },
        });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'staff_attendance.correction_request', entityType: 'staff_attendance_correction', entityId: created.id, requestId: meta.requestId, metadata: { date: input.date } }, tx);
        return created;
      });
      return { id: c.id };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict('Masih ada koreksi yang menunggu untuk tanggal ini.');
      throw err;
    }
  }

  async corrections(auth: AuthContext, q: { status?: 'PENDING' | 'APPROVED' | 'REJECTED'; mine?: boolean }): Promise<StaffAttendanceCorrectionView[]> {
    const tz = await this.tz(auth.schoolId);
    const emp = q.mine ? await this.me(auth) : null;
    const rows = await this.prisma.staffAttendanceCorrection.findMany({
      where: { schoolId: auth.schoolId, decision: q.status, employeeId: emp?.id },
      include: { employee: { select: { id: true, position: true, person: { select: { fullName: true } } } } },
      orderBy: [{ createdAt: q.status === 'PENDING' ? 'asc' : 'desc' }],
      take: 200,
    });
    return rows.map((r) => this.correctionView(r, tz));
  }

  async decideCorrection(auth: AuthContext, id: string, input: z.infer<typeof CorrectionDecisionSchema>, meta: RequestMeta) {
    const c = await this.prisma.staffAttendanceCorrection.findFirst({ where: { id, schoolId: auth.schoolId }, include: { employee: { select: { person: { select: { user: { select: { id: true } } } } } } } });
    if (!c) throw new NotFoundException('Koreksi tidak ditemukan.');
    if (c.requestedById === auth.userId) throw new ForbiddenException('Koreksi milik sendiri diputuskan oleh petugas lain.');
    const tz = await this.tz(auth.schoolId);
    const date = fromDbDate(c.workDate);
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.staffAttendanceCorrection.updateMany({ where: { id, decision: 'PENDING' }, data: { decision: input.approve ? 'APPROVED' : 'REJECTED', decidedById: auth.userId, decidedAt: new Date(), decisionNote: input.note ?? null } });
      if (!updated.count) throw conflict('Koreksi sudah diputuskan.');
      let newStatus: StaffAttendanceStatus | null = null;
      if (input.approve) {
        const current = await tx.staffAttendanceRecord.findUnique({ where: { employeeId_workDate: { employeeId: c.employeeId, workDate: c.workDate } } });
        const checkInAt = c.proposedCheckIn ?? current?.checkInAt ?? c.oldCheckIn;
        const checkOutAt = c.proposedCheckOut ?? current?.checkOutAt ?? c.oldCheckOut;
        await tx.staffAttendanceRecord.upsert({
          where: { employeeId_workDate: { employeeId: c.employeeId, workDate: c.workDate } },
          create: { schoolId: auth.schoolId, employeeId: c.employeeId, workDate: c.workDate, checkInAt, checkOutAt, corrected: true },
          update: { checkInAt, checkOutAt, corrected: true },
        });
        newStatus = (await this.recompute(tx, auth.schoolId, c.employeeId, date, tz))?.status ?? null;
        await tx.staffAttendanceCorrection.update({ where: { id }, data: { newStatus } });
      }
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: input.approve ? 'staff_attendance.correction_approve' : 'staff_attendance.correction_reject', entityType: 'staff_attendance_correction', entityId: id, requestId: meta.requestId, metadata: { date, oldStatus: c.oldStatus, newStatus, note: input.note } }, tx);
      const userId = c.employee.person.user?.id;
      if (userId) {
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `staff_attendance.correction_decided:${id}`, eventType: 'staff_attendance.correction_decided' }, [
          { recipientId: userId, title: input.approve ? 'Koreksi kehadiran disetujui' : 'Koreksi kehadiran ditolak', body: `Tanggal ${longDate(date)}.${input.note ? ` ${input.note}` : ''}`, link: '/staff/attendance' },
        ]);
      }
    }, { timeout: 20000 });
  }

  // ───────────── Angka beranda ─────────────

  /** Pegawai dengan tugas hari ini yang belum masuk (dan tidak cuti), serta yang terlambat. */
  async todaySummary(schoolId: string) {
    const tz = await this.tz(schoolId);
    const today = todayIn(tz);
    const shifts = await this.prisma.workShift.findMany({ where: { schoolId, status: 'SCHEDULED', startsAt: this.dayRange(today, tz) }, select: { employeeId: true } });
    let notIn = 0;
    let late = 0;
    for (const employeeId of new Set(shifts.map((s) => s.employeeId))) {
      const r = await this.compute(this.prisma, employeeId, today, tz, today);
      if (r.status === 'PENDING') notIn++;
      if (r.status === 'LATE') late++;
    }
    return { scheduled: new Set(shifts.map((s) => s.employeeId)).size, notIn, late };
  }
}
