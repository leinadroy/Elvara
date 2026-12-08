import type { RoleKey } from '@smart-school/contracts';
import { AGGREGATE_MIN_COUNT, type MaskedCount } from '@smart-school/contracts';
import { validOn } from '../academics/classes.service.js';
import { todayIn } from '../common/school-time.js';
import type { Db } from '../services/service-helpers.js';
import { schoolTz, USER_NAME_SELECT, userName } from '../services/service-helpers.js';

/** Pengguna aktif dengan salah satu peran di sekolah (semua peran, termasuk COUNSELOR/HEALTH). */
export async function activeUsersWithRoles(db: Db, schoolId: string, roles: RoleKey[]) {
  const rows = await db.user.findMany({ where: { status: 'ACTIVE', roles: { some: { schoolId, role: { in: roles } } } }, select: USER_NAME_SELECT, orderBy: { email: 'asc' } });
  return rows.map((u) => ({ id: u.id, name: userName(u) }));
}

/** Akun pengguna milik pegawai yang disebut pelapor: dikecualikan dari notifikasi, antrean, dan tim. */
export async function mentionedUserIds(db: Db, reportId: string): Promise<Set<string>> {
  const rows = await db.safetyReportMention.findMany({ where: { reportId }, select: { employee: { select: { person: { select: { user: { select: { id: true } } } } } } } });
  return new Set(rows.map((r) => r.employee.person.user?.id).filter((x): x is string => !!x));
}

/** Nama tampilan beberapa akun sekaligus. */
export async function userNames(db: Db, ids: (string | null | undefined)[]) {
  const uniq = [...new Set(ids.filter((x): x is string => !!x))];
  const users = uniq.length ? await db.user.findMany({ where: { id: { in: uniq } }, select: USER_NAME_SELECT }) : [];
  const map = new Map(users.map((u) => [u.id, userName(u)]));
  return (id: string | null | undefined) => (id ? (map.get(id) ?? '—') : '—');
}

/** Kode rombel siswa hari ini. */
export async function classCodes(db: Db, schoolId: string, studentIds: string[]) {
  const uniq = [...new Set(studentIds)];
  if (!uniq.length) return new Map<string, string>();
  const today = todayIn(await schoolTz(db, schoolId));
  const rows = await db.enrollment.findMany({ where: { studentId: { in: uniq }, ...validOn(today) }, select: { studentId: true, classGroup: { select: { code: true } } } });
  return new Map(rows.map((r) => [r.studentId, r.classGroup.code]));
}

/** Angka agregat: 1–4 ditampilkan "< 5" (D18). */
export function mask(n: number): MaskedCount {
  return n > 0 && n < AGGREGATE_MIN_COUNT ? '< 5' : n;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** Peran yang boleh mengirim SOS latihan. */
export const DRILL_ROLES: readonly RoleKey[] = ['COUNSELOR', 'MANAGEMENT', 'ADMIN'];
