import { fromDbDate, toDbDate } from '../common/dates.js';
import { addDays, isoDayOfWeek } from '../common/school-time.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_WORKDAYS } from './staff-attendance.rules.js';

type Db = PrismaService | Prisma.TransactionClient;

/** Tanggal ISO dari from sampai to (inklusif). */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Hari libur sekolah (agenda kalender terbit kategori libur, audiens semua atau guru & staf) dalam rentang. */
export async function holidayDates(db: Db, schoolId: string, from: string, to: string, audiences: ('ALL' | 'STAFF' | 'STUDENTS_GUARDIANS')[] = ['ALL', 'STAFF']): Promise<Set<string>> {
  const events = await db.academicCalendarEvent.findMany({
    where: { schoolId, status: 'PUBLISHED', category: 'HOLIDAY', audience: { in: audiences }, startsOn: { lte: toDbDate(to) }, endsOn: { gte: toDbDate(from) } },
    select: { startsOn: true, endsOn: true },
  });
  const out = new Set<string>();
  for (const e of events) {
    const start = fromDbDate(e.startsOn) < from ? from : fromDbDate(e.startsOn);
    const end = fromDbDate(e.endsOn) > to ? to : fromDbDate(e.endsOn);
    for (const d of datesBetween(start, end)) out.add(d);
  }
  return out;
}

/** Hari kerja pegawai per tanggal: hari pada pola kerja yang berlaku, atau Senin–Jumat bila tidak ada pola. */
export async function workdayChecker(db: Db, employeeId: string, from: string, to: string) {
  const schedules = await db.workSchedule.findMany({
    where: { employeeId, validFrom: { lte: toDbDate(to) }, OR: [{ validTo: null }, { validTo: { gte: toDbDate(from) } }] },
    select: { weekdays: true, validFrom: true, validTo: true },
  });
  return (date: string) => {
    const active = schedules.filter((s) => fromDbDate(s.validFrom) <= date && (!s.validTo || fromDbDate(s.validTo) >= date));
    const days = active.length ? new Set(active.flatMap((s) => s.weekdays)) : new Set(DEFAULT_WORKDAYS);
    return days.has(isoDayOfWeek(date));
  };
}

/** Jumlah hari kerja pegawai dalam rentang, di luar hari libur sekolah. */
export async function countWorkingDays(db: Db, schoolId: string, employeeId: string, from: string, to: string): Promise<number> {
  const [isWorkday, holidays] = await Promise.all([workdayChecker(db, employeeId, from, to), holidayDates(db, schoolId, from, to)]);
  return datesBetween(from, to).filter((d) => isWorkday(d) && !holidays.has(d)).length;
}
