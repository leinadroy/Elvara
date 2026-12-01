import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';

export type Db = PrismaService | Prisma.TransactionClient;

export async function schoolTz(db: Db, schoolId: string) {
  return (await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone;
}

/** Selisih hari kalender b − a (tanggal YYYY-MM-DD). */
export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

/** Nama tampilan akun: nama orang bila terhubung, selain itu email. */
export const userName = (u: { email: string; person: { fullName: string } | null }) => u.person?.fullName ?? u.email;

export const USER_NAME_SELECT = { id: true, email: true, person: { select: { fullName: true } } } as const;

/** Pengguna aktif dengan peran tertentu di sekolah, untuk notifikasi. */
export async function usersWithRoles(db: Db, schoolId: string, roles: ('ADMIN' | 'STAFF' | 'CURRICULUM' | 'MANAGEMENT')[], exceptUserId?: string) {
  return db.user.findMany({
    where: { status: 'ACTIVE', ...(exceptUserId ? { id: { not: exceptUserId } } : {}), roles: { some: { schoolId, role: { in: roles } } } },
    select: { id: true },
  });
}
