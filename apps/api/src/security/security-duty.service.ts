import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { GuardShift, MyDuty, SecurityPostView } from '@smart-school/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict } from '../common/api-exception.filter.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, localParts, todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type Db, isUniqueViolation, schoolTz, usersWithRoles } from '../services/service-helpers.js';

const POST_ROOM = { select: { id: true, code: true, name: true, buildingId: true, floor: { select: { building: { select: { id: true, name: true } } } } } } as const;

/** Nama pos untuk tampilan: "Pos Gerbang Utama (Gedung A)". */
export const postName = (room: { name: string; floor: { building: { name: string } } }) => `${room.name} (${room.floor.building.name})`;

/**
 * Pos jaga dan penugasan petugas (PRD R4a E26, ADR 0009). Petugas bertugas di pos selama ada work_shift berstatus
 * SCHEDULED di ruang pos yang sedang berlangsung. Koordinator (izin security:coordinate) boleh di semua pos.
 */
@Injectable()
export class SecurityDutyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  isCoordinator(auth: AuthContext) {
    return auth.permissions.has('security:coordinate');
  }

  private dayBounds(date: string, tz: string) {
    return { start: atTimeIn(date, '00:00', tz), end: atTimeIn(addDays(date, 1), '00:00', tz) };
  }

  // ───────────── Pos ─────────────

  async posts(auth: AuthContext, now = new Date()): Promise<SecurityPostView[]> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const { start, end } = this.dayBounds(todayIn(tz, now), tz);
    const rows = await this.prisma.securityPost.findMany({
      where: { schoolId: auth.schoolId },
      include: {
        room: {
          ...POST_ROOM,
          select: {
            ...POST_ROOM.select,
            workShifts: {
              where: { status: 'SCHEDULED', startsAt: { lt: end }, endsAt: { gt: start } },
              select: { employeeId: true, startsAt: true, endsAt: true, employee: { select: { person: { select: { fullName: true } } } } },
              orderBy: { startsAt: 'asc' },
            },
          },
        },
      },
    });
    return rows
      .map((p) => {
        const shiftsToday: GuardShift[] = p.room.workShifts.map((s) => ({
          employeeId: s.employeeId,
          name: s.employee.person.fullName,
          startTime: localParts(s.startsAt, tz).time,
          endTime: localParts(s.endsAt, tz).time,
          current: s.startsAt <= now && s.endsAt > now,
        }));
        return {
          id: p.id,
          name: postName(p.room),
          room: { id: p.room.id, code: p.room.code, name: p.room.name },
          building: p.room.floor.building,
          isActive: p.isActive,
          shiftsToday,
          staffedNow: shiftsToday.some((s) => s.current),
        };
      })
      .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name, 'id'));
  }

  async createPost(auth: AuthContext, roomId: string, meta: RequestMeta) {
    const room = await this.prisma.room.findFirst({ where: { id: roomId, floor: { building: { schoolId: auth.schoolId } } }, select: { id: true, isActive: true } });
    if (!room) throw new NotFoundException('Ruang tidak ditemukan.');
    if (!room.isActive) throw conflict('Ruang tidak aktif.', { roomId: ['Ruang tidak aktif.'] });
    try {
      const post = await this.prisma.securityPost.create({ data: { schoolId: auth.schoolId, roomId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_post.create', entityType: 'security_post', entityId: post.id, requestId: meta.requestId, metadata: { roomId } });
      return { id: post.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Ruang ini sudah menjadi pos jaga.', { roomId: ['Sudah menjadi pos.'] });
      throw err;
    }
  }

  async setPostActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    const n = await this.prisma.securityPost.updateMany({ where: { id, schoolId: auth.schoolId }, data: { isActive } });
    if (!n.count) throw new NotFoundException('Pos tidak ditemukan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_post.status', entityType: 'security_post', entityId: id, requestId: meta.requestId, metadata: { isActive } });
  }

  /** Pos aktif untuk pilihan di form (mis. pos keluar pada izin). */
  async activePostOptions(schoolId: string) {
    const rows = await this.prisma.securityPost.findMany({ where: { schoolId, isActive: true }, select: { id: true, room: POST_ROOM } });
    return rows.map((p) => ({ id: p.id, name: postName(p.room), buildingId: p.room.buildingId, buildingName: p.room.floor.building.name })).sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }

  // ───────────── Tugas saya ─────────────

  async myDuty(auth: AuthContext, now = new Date()): Promise<MyDuty> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const date = todayIn(tz, now);
    const { start, end } = this.dayBounds(date, tz);
    const coordinator = this.isCoordinator(auth);
    const emp = auth.personId ? await this.prisma.employee.findFirst({ where: { personId: auth.personId, schoolId: auth.schoolId }, select: { id: true } }) : null;
    const shifts = emp
      ? await this.prisma.workShift.findMany({
          where: { employeeId: emp.id, status: 'SCHEDULED', startsAt: { lt: end }, endsAt: { gt: start }, room: { securityPost: { isActive: true } } },
          select: { startsAt: true, endsAt: true, room: { select: { ...POST_ROOM.select, securityPost: { select: { id: true } } } } },
          orderBy: { startsAt: 'asc' },
        })
      : [];
    const posts = shifts.map((s) => ({
      id: s.room!.securityPost!.id,
      name: postName(s.room!),
      building: s.room!.floor.building,
      startTime: localParts(s.startsAt, tz).time,
      endTime: localParts(s.endsAt, tz).time,
      current: s.startsAt <= now && s.endsAt > now,
    }));
    const current = posts.filter((p) => p.current);
    if (coordinator) {
      const [buildings, allPosts] = await Promise.all([
        this.prisma.building.findMany({ where: { schoolId: auth.schoolId }, select: { id: true } }),
        this.prisma.securityPost.findMany({ where: { schoolId: auth.schoolId, isActive: true }, select: { id: true } }),
      ]);
      const ids = buildings.map((b) => b.id);
      return { date, posts, buildingIds: ids, activeBuildingIds: ids, activePostIds: allPosts.map((p) => p.id), coordinator };
    }
    return {
      date,
      posts,
      buildingIds: [...new Set(posts.map((p) => p.building.id))],
      activeBuildingIds: [...new Set(current.map((p) => p.building.id))],
      activePostIds: [...new Set(current.map((p) => p.id))],
      coordinator,
    };
  }

  /**
   * Pos tempat petugas mengubah data: harus aktif, dan petugas sedang bertugas di sana (koordinator: semua pos).
   * Mengembalikan gedung pos.
   */
  async assertOnPost(auth: AuthContext, postId: string, duty?: MyDuty) {
    const post = await this.prisma.securityPost.findFirst({ where: { id: postId, schoolId: auth.schoolId }, select: { id: true, isActive: true, room: POST_ROOM } });
    if (!post) throw new NotFoundException('Pos tidak ditemukan.');
    if (!post.isActive) throw conflict('Pos tidak aktif.', { postId: ['Pos tidak aktif.'] });
    const d = duty ?? (await this.myDuty(auth));
    if (!d.activePostIds.includes(postId)) throw new ForbiddenException('Anda tidak sedang bertugas di pos ini.');
    return { id: post.id, name: postName(post.room), buildingId: post.room.buildingId };
  }

  // ───────────── Penerima notifikasi (E29) ─────────────

  /** Pengguna yang sedang bertugas di pos tertentu atau di pos mana pun dalam gedung. */
  async guardsOnDuty(db: Db, schoolId: string, where: { postId?: string | null; buildingId?: string | null }, now = new Date()): Promise<string[]> {
    const shifts = await db.workShift.findMany({
      where: {
        schoolId,
        status: 'SCHEDULED',
        startsAt: { lte: now },
        endsAt: { gt: now },
        room: { securityPost: { isActive: true, ...(where.postId ? { id: where.postId } : {}) }, ...(where.buildingId ? { buildingId: where.buildingId } : {}) },
      },
      select: { employee: { select: { person: { select: { user: { select: { id: true, status: true } } } } } } },
    });
    return [...new Set(shifts.map((s) => s.employee.person.user).filter((u) => u && u.status === 'ACTIVE').map((u) => u!.id))];
  }

  /**
   * Pos tanpa petugas pada jam operasional (FR-29.7): pos aktif yang hari ini punya tugas jaga, sekarang di antara
   * mulai tugas pertama dan akhir tugas terakhir, tetapi tidak ada yang bertugas. Satu pemberitahuan per pos per hari.
   */
  async unstaffedPosts(schoolId: string, now = new Date()) {
    const tz = await schoolTz(this.prisma, schoolId);
    const date = todayIn(tz, now);
    const { start, end } = this.dayBounds(date, tz);
    const posts = await this.prisma.securityPost.findMany({
      where: { schoolId, isActive: true },
      select: { id: true, room: { select: { name: true, floor: { select: { building: { select: { name: true } } } }, workShifts: { where: { status: 'SCHEDULED', startsAt: { lt: end }, endsAt: { gt: start } }, select: { startsAt: true, endsAt: true } } } } },
    });
    const gaps = posts.filter((p) => {
      const s = p.room.workShifts;
      if (!s.length) return false;
      const first = Math.min(...s.map((x) => x.startsAt.getTime()));
      const last = Math.max(...s.map((x) => x.endsAt.getTime()));
      return now.getTime() >= first && now.getTime() < last && !s.some((x) => x.startsAt <= now && x.endsAt > now);
    });
    if (!gaps.length) return 0;
    const ids = await this.coordinators(this.prisma, schoolId);
    for (const p of gaps) {
      await this.notifications.emit(null, { schoolId, sourceEventId: `security_post.unstaffed:${p.id}:${date}`, eventType: 'security_post.unstaffed' },
        ids.map((recipientId) => ({ recipientId, title: `Pos tanpa petugas: ${postName(p.room)}`, body: 'Tidak ada petugas yang bertugas di pos ini sekarang, padahal masih dalam jam jaga hari ini. Periksa Jadwal tugas staf.', link: '/security/posts' })));
    }
    return gaps.length;
  }

  async coordinators(db: Db, schoolId: string) {
    return (await usersWithRoles(db, schoolId, ['ADMIN'])).map((u) => u.id);
  }

  /**
   * Penerima peristiwa pos: petugas bertugas di pos (bila ditentukan), lalu di gedung; tanpa petugas, koordinator
   * (kecuali fallback = false). `toCoordinator` menandai penerima adalah koordinator.
   */
  async dutyRecipients(db: Db, schoolId: string, where: { postId?: string | null; buildingId?: string | null }, fallback = true, now = new Date()) {
    let ids = where.postId ? await this.guardsOnDuty(db, schoolId, { postId: where.postId }, now) : [];
    if (!ids.length) ids = await this.guardsOnDuty(db, schoolId, { buildingId: where.buildingId ?? null }, now);
    if (ids.length) return { ids, toCoordinator: false };
    return { ids: fallback ? await this.coordinators(db, schoolId) : [], toCoordinator: true };
  }
}
