import { Injectable, NotFoundException } from '@nestjs/common';
import type { GenerateShiftsResult, GenerateShiftsSchema, WorkScheduleSchema, WorkScheduleView } from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, isoDayOfWeek, todayIn, shiftEndAt } from '../common/school-time.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { datesBetween, holidayDates } from './staff-calendar.js';
import { StaffAttendanceService } from './staff-attendance.service.js';

const INCLUDE = {
  employee: { select: { id: true, position: true, person: { select: { fullName: true } } } },
  room: { select: { id: true, code: true, name: true } },
} satisfies Prisma.WorkScheduleInclude;
type Row = Prisma.WorkScheduleGetPayload<{ include: typeof INCLUDE }>;

/**
 * Pola kerja mingguan (PRD R3 E17, ADR 0006). Pola berversi; tugas harian (`work_shift`) dibuat dari pola
 * untuk rentang tanggal, melewati libur, cuti disetujui, tugas yang sudah ada, dan bentrok.
 */
@Injectable()
export class WorkSchedulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly attendance: StaffAttendanceService,
  ) {}

  private async tz(schoolId: string) {
    return (await this.prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone;
  }

  private view(r: Row, today: string): WorkScheduleView {
    const validTo = fromDbDate(r.validTo);
    return {
      id: r.id,
      employee: { id: r.employee.id, fullName: r.employee.person.fullName, position: r.employee.position },
      title: r.title,
      weekdays: [...r.weekdays].sort((a, b) => a - b),
      startTime: r.startTime,
      endTime: r.endTime,
      room: r.room,
      validFrom: fromDbDate(r.validFrom),
      validTo,
      active: !validTo || validTo >= today,
    };
  }

  async list(auth: AuthContext): Promise<WorkScheduleView[]> {
    const today = todayIn(await this.tz(auth.schoolId));
    const rows = await this.prisma.workSchedule.findMany({ where: { schoolId: auth.schoolId }, include: INCLUDE, orderBy: [{ employee: { person: { fullName: 'asc' } } }, { validFrom: 'desc' }] });
    return rows.map((r) => this.view(r, today)).sort((a, b) => Number(b.active) - Number(a.active));
  }

  async create(auth: AuthContext, input: z.infer<typeof WorkScheduleSchema>, meta: RequestMeta) {
    const fe: Record<string, string[]> = {};
    const emp = await this.prisma.employee.findFirst({ where: { id: input.employeeId, schoolId: auth.schoolId }, select: { status: true } });
    if (!emp || emp.status !== 'ACTIVE') fe.employeeId = ['Pegawai tidak ditemukan atau tidak aktif.'];
    if (input.roomId && !(await this.prisma.room.findFirst({ where: { id: input.roomId, floor: { building: { schoolId: auth.schoolId } } } }))) fe.roomId = ['Lokasi tidak ditemukan.'];
    if (Object.keys(fe).length) throw validationFailed('Periksa kembali isian yang ditandai.', fe);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.workSchedule.create({
        data: {
          schoolId: auth.schoolId, employeeId: input.employeeId, title: input.title, weekdays: [...new Set(input.weekdays)].sort((a, b) => a - b),
          startTime: input.startTime, endTime: input.endTime, roomId: input.roomId ?? null, validFrom: toDbDate(input.validFrom), createdById: auth.userId,
        },
      });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'work_schedule.create', entityType: 'work_schedule', entityId: created.id, requestId: meta.requestId, metadata: input }, tx);
      return created;
    });
    return { id: row.id };
  }

  /** Mengakhiri pola (pola tidak dihapus; tugas yang sudah dibuat tetap ada). */
  async end(auth: AuthContext, id: string, validTo: string, meta: RequestMeta) {
    const row = await this.prisma.workSchedule.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!row) throw new NotFoundException('Pola kerja tidak ditemukan.');
    if (validTo < fromDbDate(row.validFrom)) throw validationFailed('Tanggal akhir sebelum tanggal mulai pola.', { validTo: ['Tidak boleh sebelum tanggal mulai.'] });
    await this.prisma.$transaction(async (tx) => {
      await tx.workSchedule.update({ where: { id }, data: { validTo: toDbDate(validTo) } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'work_schedule.end', entityType: 'work_schedule', entityId: id, requestId: meta.requestId, metadata: { validTo } }, tx);
    });
  }

  /** Membuat tugas harian dari pola untuk rentang tanggal (FR-17.2). Aman diulang. */
  async generate(auth: AuthContext, input: z.infer<typeof GenerateShiftsSchema>, meta: RequestMeta): Promise<GenerateShiftsResult> {
    if (addDays(input.from, 62) < input.to) throw validationFailed('Rentang maksimal dua bulan.', { to: ['Terlalu panjang.'] });
    const tz = await this.tz(auth.schoolId);
    const schedules = await this.prisma.workSchedule.findMany({
      where: {
        schoolId: auth.schoolId, employeeId: input.employeeId, employee: { status: 'ACTIVE' },
        validFrom: { lte: toDbDate(input.to) }, OR: [{ validTo: null }, { validTo: { gte: toDbDate(input.from) } }],
      },
      include: INCLUDE,
    });
    if (!schedules.length) throw conflict('Tidak ada pola kerja yang berlaku pada rentang ini.');
    const holidays = await holidayDates(this.prisma, auth.schoolId, input.from, input.to);
    const leaves = await this.prisma.leaveRequest.findMany({
      where: { schoolId: auth.schoolId, status: 'APPROVED', employeeId: { in: schedules.map((s) => s.employeeId) }, startDate: { lte: toDbDate(input.to) }, endDate: { gte: toDbDate(input.from) } },
      select: { employeeId: true, startDate: true, endDate: true },
    });
    const onLeave = (employeeId: string, date: string) => leaves.some((l) => l.employeeId === employeeId && fromDbDate(l.startDate) <= date && fromDbDate(l.endDate) >= date);
    const result: GenerateShiftsResult = { created: 0, skipped: [] };
    const today = todayIn(tz);
    const pastDays: [string, string][] = [];
    await this.prisma.$transaction(async (tx) => {
      for (const s of schedules) {
        const name = s.employee.person.fullName;
        for (const date of datesBetween(input.from, input.to)) {
          if (date < fromDbDate(s.validFrom) || (s.validTo && date > fromDbDate(s.validTo)) || !s.weekdays.includes(isoDayOfWeek(date))) continue;
          if (holidays.has(date)) { result.skipped.push({ date, employee: name, reason: 'Hari libur sekolah.' }); continue; }
          if (onLeave(s.employeeId, date)) { result.skipped.push({ date, employee: name, reason: 'Cuti/izin disetujui.' }); continue; }
          const startsAt = atTimeIn(date, s.startTime, tz);
          const endsAt = shiftEndAt(date, s.startTime, s.endTime, tz);
          if (await tx.workShift.findUnique({ where: { scheduleId_startsAt: { scheduleId: s.id, startsAt } }, select: { id: true } })) continue;
          const clash = await tx.workShift.findFirst({ where: { employeeId: s.employeeId, status: 'SCHEDULED', startsAt: { lt: endsAt }, endsAt: { gt: startsAt } }, select: { title: true } });
          if (clash) { result.skipped.push({ date, employee: name, reason: `Bentrok dengan tugas "${clash.title}".` }); continue; }
          await tx.workShift.create({ data: { schoolId: auth.schoolId, employeeId: s.employeeId, scheduleId: s.id, title: s.title, startsAt, endsAt, roomId: s.roomId, createdById: auth.userId } });
          result.created++;
          if (date <= today) pastDays.push([s.employeeId, date]);
        }
      }
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'work_schedule.generate', entityType: 'work_schedule', requestId: meta.requestId, metadata: { ...input, created: result.created, skipped: result.skipped.length } }, tx);
    }, { timeout: 60000 });
    // Tugas untuk hari yang sudah lewat/hari ini langsung memengaruhi hasil kehadiran.
    for (const [employeeId, date] of pastDays) await this.attendance.refreshDay(auth.schoolId, employeeId, date);
    return result;
  }
}
