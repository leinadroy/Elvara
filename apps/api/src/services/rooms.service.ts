import { randomUUID } from 'node:crypto';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  BookableRoomView,
  BookingDecisionSchema,
  BookingRequestResult,
  RoomBookingCategory,
  RoomAgenda,
  RoomAgendaItem,
  RoomBlockSchema,
  RoomBlockView,
  RoomBookingSchema,
  RoomBookingStatus,
  RoomBookingView,
  SeriesDecisionResult,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { toDbDate, longDate, dateRange } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, isoDayOfWeek, localParts, todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type Db, schoolTz, USER_NAME_SELECT, userName, usersWithRoles } from './service-helpers.js';

const BOOKING_INCLUDE = {
  room: { select: { id: true, code: true, name: true } },
  requestedBy: { select: USER_NAME_SELECT },
} satisfies Prisma.RoomBookingInclude;
type BookingRow = Prisma.RoomBookingGetPayload<{ include: typeof BOOKING_INCLUDE }>;

const roomInSchool = (schoolId: string) => ({ floor: { building: { schoolId } } });
const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) => aStart < bEnd && bStart < aEnd;

/**
 * Peminjaman ruang (PRD R3 E22, ADR 0007). Benturan diperiksa saat pengajuan dan diperiksa ulang saat persetujuan
 * dengan kunci baris ruang, sehingga dua pemesanan bentrok tidak dapat sama-sama disetujui.
 */
@Injectable()
export class RoomsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private isManager(auth: AuthContext) {
    return auth.permissions.has('facilities:manage');
  }

  async rooms(auth: AuthContext): Promise<BookableRoomView[]> {
    const now = new Date();
    const rows = await this.prisma.room.findMany({
      where: { ...roomInSchool(auth.schoolId), isActive: true, ...(this.isManager(auth) ? {} : { bookable: true }) },
      select: {
        id: true, code: true, name: true, type: true, capacity: true, bookable: true,
        floor: { select: { building: { select: { name: true } } } },
        blocks: { where: { startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, select: { id: true }, take: 1 },
      },
      orderBy: [{ code: 'asc' }],
    });
    return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, building: r.floor.building.name, type: r.type, capacity: r.capacity, bookable: r.bookable, blockedNow: r.blocks.length > 0 }));
  }

  async setBookable(auth: AuthContext, roomId: string, bookable: boolean, meta: RequestMeta) {
    const n = await this.prisma.room.updateMany({ where: { id: roomId, ...roomInSchool(auth.schoolId) }, data: { bookable } });
    if (!n.count) throw new NotFoundException('Ruang tidak ditemukan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'room.bookable', entityType: 'room', entityId: roomId, requestId: meta.requestId, metadata: { bookable } });
  }

  /** Pelajaran terbit yang memakai ruang pada tanggal itu (ruang slot, atau ruang utama rombel), memperhitungkan perubahan jadwal. */
  private async lessons(db: Db, schoolId: string, roomIds: string[], date: string) {
    const d = toDbDate(date);
    const wd = isoDayOfWeek(date);
    const slots = await db.timetableSlot.findMany({
      where: {
        weekday: wd,
        version: { schoolId, status: 'PUBLISHED', term: { startDate: { lte: d }, endDate: { gte: d } }, OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: d } }] },
        OR: [
          { roomId: { in: roomIds } },
          { roomId: null, version: { classGroup: { mainRoomId: { in: roomIds } } } },
          { exceptions: { some: { exceptionDate: d, kind: 'SUBSTITUTED', roomId: { in: roomIds } } } },
        ],
      },
      select: {
        startTime: true, endTime: true, roomId: true,
        version: { select: { classGroup: { select: { code: true, mainRoomId: true } } } },
        teachingAssignment: { select: { subject: { select: { name: true } } } },
        exceptions: { where: { exceptionDate: d }, select: { kind: true, roomId: true } },
      },
    });
    const out: { roomId: string; startTime: string; endTime: string; label: string }[] = [];
    for (const s of slots) {
      const ex = s.exceptions[0];
      if (ex?.kind === 'CANCELLED') continue;
      const room = ex?.kind === 'SUBSTITUTED' && ex.roomId ? ex.roomId : (s.roomId ?? s.version.classGroup.mainRoomId);
      if (!room || !roomIds.includes(room)) continue;
      out.push({ roomId: room, startTime: s.startTime, endTime: s.endTime, label: `Pelajaran ${s.version.classGroup.code} · ${s.teachingAssignment.subject.name}` });
    }
    return out;
  }

  /**
   * Benturan untuk satu rentang waktu pada satu ruang. Pemesanan akademik tidak dihalangi pemesanan umum yang sudah
   * disetujui; pemesanan umum itu dikembalikan sebagai "akan digeser" (ADR 0007).
   */
  private async conflictInfo(db: Db, schoolId: string, roomId: string, date: string, startTime: string, endTime: string, tz: string, category: RoomBookingCategory, excludeId?: string) {
    const startsAt = atTimeIn(date, startTime, tz);
    const endsAt = atTimeIn(date, endTime, tz);
    const [bookings, blocks, lessons] = await Promise.all([
      db.roomBooking.findMany({ where: { roomId, status: 'APPROVED', startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true, title: true, category: true, requestedById: true, startsAt: true, endsAt: true } }),
      db.roomBlock.findMany({ where: { roomId, startsAt: { lt: endsAt }, OR: [{ endsAt: null }, { endsAt: { gt: startsAt } }] }, select: { reason: true } }),
      this.lessons(db, schoolId, [roomId], date),
    ]);
    const label = (b: { title: string; startsAt: Date; endsAt: Date }) => `Pemesanan "${b.title}" ${localParts(b.startsAt, tz).time}–${localParts(b.endsAt, tz).time}`;
    const displaceable = (b: { category: RoomBookingCategory }) => category === 'ACADEMIC' && b.category === 'GENERAL';
    return {
      blocking: [
        ...blocks.map((b) => `Ruang ditutup: ${b.reason}`),
        ...bookings.filter((b) => !displaceable(b)).map(label),
        ...lessons.filter((l) => overlaps(l.startTime, l.endTime, startTime, endTime)).map((l) => `${l.label} ${l.startTime}–${l.endTime}`),
      ],
      displace: bookings.filter(displaceable).map((b) => ({ id: b.id, title: b.title, requestedById: b.requestedById, label: label(b) })),
    };
  }

  private canAcademic(auth: AuthContext) {
    return auth.permissions.has('curriculum:manage') || this.isManager(auth);
  }

  private view(r: BookingRow, tz: string, seriesActive?: number): RoomBookingView {
    const s = localParts(r.startsAt, tz);
    return {
      id: r.id, room: r.room, requester: { id: r.requestedBy.id, name: userName(r.requestedBy) }, title: r.title, participants: r.participants, category: r.category,
      series: r.seriesId ? { id: r.seriesId, active: seriesActive ?? 0 } : null,
      date: s.date, startTime: s.time, endTime: localParts(r.endsAt, tz).time, status: r.status, decisionNote: r.decisionNote, createdAt: r.createdAt.toISOString(), conflicts: [], displaces: [],
    };
  }

  /**
   * Mengajukan pemesanan. Dengan repeatUntil dibuat satu kejadian per pekan pada hari yang sama (satu seri);
   * tanggal yang bentrok dilewati dan dilaporkan. Tanpa pengulangan, benturan langsung ditolak.
   */
  async request(auth: AuthContext, input: z.infer<typeof RoomBookingSchema>, meta: RequestMeta): Promise<BookingRequestResult> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    if (input.date < todayIn(tz)) throw validationFailed('Tanggal sudah lewat.', { date: ['Pilih hari ini atau sesudahnya.'] });
    if (input.category === 'ACADEMIC' && !this.canAcademic(auth)) throw new ForbiddenException('Kategori akademik diajukan kurikulum atau pengelola fasilitas.');
    const room = await this.prisma.room.findFirst({ where: { id: input.roomId, ...roomInSchool(auth.schoolId), isActive: true } });
    if (!room || !room.bookable) throw validationFailed('Ruang ini tidak dapat dipesan.', { roomId: ['Pilih ruang yang dapat dipesan.'] });
    if (room.capacity && input.participants && input.participants > room.capacity) throw validationFailed(`Peserta melebihi kapasitas ruang (${room.capacity} orang).`, { participants: ['Melebihi kapasitas.'] });
    const dates: string[] = [];
    for (let d = input.date; d <= (input.repeatUntil ?? input.date); d = addDays(d, 7)) dates.push(d);
    const ok: string[] = [];
    const skipped: BookingRequestResult['skipped'] = [];
    for (const date of dates) {
      const found = await this.conflictInfo(this.prisma, auth.schoolId, room.id, date, input.startTime, input.endTime, tz, input.category);
      if (found.blocking.length) skipped.push({ date, reason: found.blocking.join('; ') });
      else ok.push(date);
    }
    if (!ok.length) throw conflict(`Bentrok: ${skipped.map((x) => (dates.length > 1 ? `${longDate(x.date)}: ${x.reason}` : x.reason)).join('; ')}.`, { startTime: ['Waktu bentrok.'] });
    const seriesId = dates.length > 1 ? randomUUID() : null;
    const ids = await this.prisma.$transaction(async (tx) => {
      const out: string[] = [];
      for (const date of ok) {
        const row = await tx.roomBooking.create({
          data: { schoolId: auth.schoolId, roomId: room.id, requestedById: auth.userId, title: input.title, participants: input.participants, category: input.category, seriesId, startsAt: atTimeIn(date, input.startTime, tz), endsAt: atTimeIn(date, input.endTime, tz) },
        });
        out.push(row.id);
      }
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'room_booking.request', entityType: 'room_booking', entityId: out[0], requestId: meta.requestId, metadata: { ...input, seriesId, created: out.length, skipped: skipped.length } }, tx);
      const admins = await usersWithRoles(tx, auth.schoolId, ['ADMIN'], auth.userId);
      const when = seriesId ? `tiap pekan ${dateRange(input.date, input.repeatUntil!)} (${out.length} kali)` : longDate(input.date);
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `room_booking.requested:${out[0]}`, eventType: 'room_booking.requested' },
        admins.map((u) => ({ recipientId: u.id, title: input.category === 'ACADEMIC' ? 'Pemesanan ruang akademik baru' : 'Pemesanan ruang baru', body: `${room.code} ${when} ${input.startTime}–${input.endTime}: ${input.title}`, link: '/facilities/bookings?status=PENDING' })));
      return out;
    }, { timeout: 30000 });
    return { id: ids[0]!, ids, seriesId, created: ids.length, skipped };
  }

  async list(auth: AuthContext, q: { status?: RoomBookingStatus; mine?: '1' }): Promise<RoomBookingView[]> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const onlyMine = q.mine === '1' || !this.isManager(auth);
    const rows = await this.prisma.roomBooking.findMany({
      where: { schoolId: auth.schoolId, status: q.status, ...(onlyMine ? { requestedById: auth.userId } : {}) },
      include: BOOKING_INCLUDE,
      orderBy: q.status === 'PENDING' ? { startsAt: 'asc' } : { startsAt: 'desc' },
      take: 200,
    });
    const seriesIds = [...new Set(rows.map((r) => r.seriesId).filter((x): x is string => !!x))];
    const counts = seriesIds.length
      ? await this.prisma.roomBooking.groupBy({ by: ['seriesId'], where: { seriesId: { in: seriesIds }, status: { in: ['PENDING', 'APPROVED'] } }, _count: { _all: true } })
      : [];
    const out: RoomBookingView[] = [];
    for (const r of rows) {
      const v = this.view(r, tz, counts.find((c) => c.seriesId === r.seriesId)?._count._all);
      if (r.status === 'PENDING') {
        const info = await this.conflictInfo(this.prisma, auth.schoolId, r.roomId, v.date, v.startTime, v.endTime, tz, r.category, r.id);
        v.conflicts = info.blocking;
        v.displaces = info.displace.map((d) => d.label);
      }
      out.push(v);
    }
    return out;
  }

  /** Menyetujui satu kejadian di dalam transaksi: kunci ruang, periksa ulang, geser pemesanan umum bila akademik. */
  private async approveOne(tx: Db, auth: AuthContext, row: BookingRow, tz: string, note: string | null | undefined, requestId: string | null) {
    const v = this.view(row, tz);
    await tx.$queryRaw`SELECT id FROM room WHERE id = ${row.roomId}::uuid FOR UPDATE`;
    const found = await this.conflictInfo(tx, auth.schoolId, row.roomId, v.date, v.startTime, v.endTime, tz, row.category, row.id);
    if (found.blocking.length) throw conflict(`Tidak dapat disetujui, bentrok: ${found.blocking.join('; ')}.`);
    const n = await tx.roomBooking.updateMany({ where: { id: row.id, status: 'PENDING' }, data: { status: 'APPROVED', decidedById: auth.userId, decidedAt: new Date(), decisionNote: note } });
    if (!n.count) throw conflict('Pemesanan sudah diputuskan atau dibatalkan.');
    for (const d of found.displace) {
      await tx.roomBooking.update({ where: { id: d.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), decisionNote: `Digeser kegiatan akademik: ${row.title}` } });
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `room_booking.displaced:${d.id}`, eventType: 'room_booking.displaced' }, [
        { recipientId: d.requestedById, title: `Pemesanan ruang ${row.room.code} digeser`, body: `"${d.title}" ${longDate(v.date)} dibatalkan karena kegiatan akademik "${row.title}". Silakan pesan ruang/waktu lain.`, link: '/facilities/bookings?mine=1' },
      ]);
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'room_booking.approve', entityType: 'room_booking', entityId: row.id, requestId, metadata: { note, displaced: found.displace.map((d) => d.id) } }, tx);
  }

  async decide(auth: AuthContext, id: string, input: z.infer<typeof BookingDecisionSchema>, meta: RequestMeta) {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const row = await this.prisma.roomBooking.findFirst({ where: { id, schoolId: auth.schoolId }, include: BOOKING_INCLUDE });
    if (!row) throw new NotFoundException('Pemesanan tidak ditemukan.');
    const v = this.view(row, tz);
    await this.prisma.$transaction(async (tx) => {
      if (input.approve) await this.approveOne(tx, auth, row, tz, input.note, meta.requestId);
      else {
        const n = await tx.roomBooking.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED', decidedById: auth.userId, decidedAt: new Date(), decisionNote: input.note } });
        if (!n.count) throw conflict('Pemesanan sudah diputuskan atau dibatalkan.');
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'room_booking.reject', entityType: 'room_booking', entityId: id, requestId: meta.requestId, metadata: { note: input.note } }, tx);
      }
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `room_booking.decided:${id}`, eventType: 'room_booking.decided' }, [
        { recipientId: row.requestedById, title: `Pemesanan ruang ${input.approve ? 'disetujui' : 'ditolak'}`, body: `${row.room.code} ${longDate(v.date)} ${v.startTime}–${v.endTime}: ${row.title}.${input.note ? ` ${input.note}` : ''}`, link: '/facilities/bookings?mine=1' },
      ]);
    }, { timeout: 20000 });
  }

  /** Memutuskan semua kejadian menunggu dalam satu seri; kejadian yang bentrok tetap menunggu dan dilaporkan. */
  async decideSeries(auth: AuthContext, seriesId: string, input: z.infer<typeof BookingDecisionSchema>, meta: RequestMeta): Promise<SeriesDecisionResult> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const rows = await this.prisma.roomBooking.findMany({ where: { schoolId: auth.schoolId, seriesId, status: 'PENDING' }, include: BOOKING_INCLUDE, orderBy: { startsAt: 'asc' } });
    if (!rows.length) throw new NotFoundException('Tidak ada kejadian menunggu dalam seri ini.');
    const result: SeriesDecisionResult = { approved: 0, rejected: 0, skipped: [] };
    for (const row of rows) {
      try {
        await this.prisma.$transaction(async (tx) => {
          if (input.approve) await this.approveOne(tx, auth, row, tz, input.note, meta.requestId);
          else {
            await tx.roomBooking.updateMany({ where: { id: row.id, status: 'PENDING' }, data: { status: 'REJECTED', decidedById: auth.userId, decidedAt: new Date(), decisionNote: input.note } });
            await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'room_booking.reject', entityType: 'room_booking', entityId: row.id, requestId: meta.requestId, metadata: { note: input.note, seriesId } }, tx);
          }
        }, { timeout: 20000 });
        if (input.approve) result.approved++;
        else result.rejected++;
      } catch (err) {
        result.skipped.push({ date: localParts(row.startsAt, tz).date, reason: (err as Error).message });
      }
    }
    const first = rows[0]!;
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `room_booking.series_decided:${seriesId}:${Date.now()}`, eventType: 'room_booking.decided' }, [
      { recipientId: first.requestedById, title: `Pemesanan berulang ${input.approve ? 'disetujui' : 'ditolak'}`, body: `${first.room.code} "${first.title}": ${input.approve ? `${result.approved} disetujui` : `${result.rejected} ditolak`}${result.skipped.length ? `, ${result.skipped.length} tanggal bentrok` : ''}.`, link: '/facilities/bookings?mine=1' },
    ]);
    return result;
  }

  /** Membatalkan kejadian seri yang belum lewat (pemohon atau pengelola). */
  async cancelSeries(auth: AuthContext, seriesId: string, meta: RequestMeta) {
    const any = await this.prisma.roomBooking.findFirst({ where: { schoolId: auth.schoolId, seriesId } });
    if (!any) throw new NotFoundException('Seri tidak ditemukan.');
    if (any.requestedById !== auth.userId && !this.isManager(auth)) throw new ForbiddenException('Hanya pemohon atau pengelola yang dapat membatalkan.');
    const n = await this.prisma.roomBooking.updateMany({ where: { seriesId, status: { in: ['PENDING', 'APPROVED'] }, startsAt: { gte: new Date() } }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'room_booking.series_cancel', entityType: 'room_booking', entityId: any.id, requestId: meta.requestId, metadata: { seriesId, cancelled: n.count } });
    return { cancelled: n.count };
  }

  /** Pemohon mengubah satu kejadian pemesanannya yang masih menunggu; benturan diperiksa ulang. */
  async update(auth: AuthContext, id: string, input: z.infer<typeof RoomBookingSchema>, meta: RequestMeta) {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const row = await this.prisma.roomBooking.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!row) throw new NotFoundException('Pemesanan tidak ditemukan.');
    if (row.requestedById !== auth.userId) throw new ForbiddenException('Hanya pemohon yang dapat mengubah pemesanan.');
    if (row.status !== 'PENDING') throw conflict('Hanya pemesanan yang masih menunggu yang dapat diubah. Batalkan lalu ajukan baru bila perlu.');
    if (input.date < todayIn(tz)) throw validationFailed('Tanggal sudah lewat.', { date: ['Pilih hari ini atau sesudahnya.'] });
    if (input.category === 'ACADEMIC' && !this.canAcademic(auth)) throw new ForbiddenException('Kategori akademik diajukan kurikulum atau pengelola fasilitas.');
    const room = await this.prisma.room.findFirst({ where: { id: input.roomId, ...roomInSchool(auth.schoolId), isActive: true } });
    if (!room || !room.bookable) throw validationFailed('Ruang ini tidak dapat dipesan.', { roomId: ['Pilih ruang yang dapat dipesan.'] });
    if (room.capacity && input.participants && input.participants > room.capacity) throw validationFailed(`Peserta melebihi kapasitas ruang (${room.capacity} orang).`, { participants: ['Melebihi kapasitas.'] });
    const found = await this.conflictInfo(this.prisma, auth.schoolId, room.id, input.date, input.startTime, input.endTime, tz, input.category, id);
    if (found.blocking.length) throw conflict(`Bentrok: ${found.blocking.join('; ')}.`, { startTime: ['Waktu bentrok.'] });
    const n = await this.prisma.roomBooking.updateMany({
      where: { id, status: 'PENDING' },
      data: { roomId: room.id, title: input.title, participants: input.participants, category: input.category, startsAt: atTimeIn(input.date, input.startTime, tz), endsAt: atTimeIn(input.date, input.endTime, tz) },
    });
    if (!n.count) throw conflict('Pemesanan sudah diputuskan; muat ulang halaman.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'room_booking.update', entityType: 'room_booking', entityId: id, requestId: meta.requestId, metadata: input });
  }

  async cancel(auth: AuthContext, id: string, meta: RequestMeta) {
    const row = await this.prisma.roomBooking.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!row) throw new NotFoundException('Pemesanan tidak ditemukan.');
    if (row.requestedById !== auth.userId && !this.isManager(auth)) throw new ForbiddenException('Hanya pemohon atau pengelola yang dapat membatalkan.');
    const n = await this.prisma.roomBooking.updateMany({ where: { id, status: { in: ['PENDING', 'APPROVED'] } }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    if (!n.count) throw conflict('Pemesanan sudah ditolak atau dibatalkan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'room_booking.cancel', entityType: 'room_booking', entityId: id, requestId: meta.requestId });
  }

  // ───────────── Penutupan ruang (FR-22.1, FR-22.4) ─────────────

  async blocks(auth: AuthContext): Promise<RoomBlockView[]> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const now = new Date();
    const rows = await this.prisma.roomBlock.findMany({
      where: { schoolId: auth.schoolId, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      include: { room: { select: { id: true, code: true, name: true } }, ticket: { select: { id: true, ticketNo: true } } },
      orderBy: { startsAt: 'asc' },
    });
    const out: RoomBlockView[] = [];
    for (const b of rows) {
      const affected = await this.prisma.roomBooking.findMany({
        where: { roomId: b.roomId, status: 'APPROVED', endsAt: { gt: b.startsAt }, ...(b.endsAt ? { startsAt: { lt: b.endsAt } } : {}) },
        select: { id: true, title: true, startsAt: true },
        orderBy: { startsAt: 'asc' },
      });
      out.push({
        id: b.id, room: b.room, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt?.toISOString() ?? null, reason: b.reason, ticket: b.ticket,
        affectedBookings: affected.map((a) => ({ id: a.id, title: a.title, date: localParts(a.startsAt, tz).date, startTime: localParts(a.startsAt, tz).time })),
      });
    }
    return out;
  }

  async createBlock(auth: AuthContext, input: z.infer<typeof RoomBlockSchema>, meta: RequestMeta) {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const room = await this.prisma.room.findFirst({ where: { id: input.roomId, ...roomInSchool(auth.schoolId) } });
    if (!room) throw validationFailed('Ruang tidak ditemukan.', { roomId: ['Pilih ruang.'] });
    const startsAt = atTimeIn(input.startDate, input.startTime, tz);
    const endsAt = atTimeIn(input.endDate, input.endTime, tz);
    return this.prisma.$transaction(async (tx) => {
      const block = await tx.roomBlock.create({ data: { schoolId: auth.schoolId, roomId: room.id, startsAt, endsAt, reason: input.reason, createdById: auth.userId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'room_block.create', entityType: 'room_block', entityId: block.id, requestId: meta.requestId, metadata: input }, tx);
      await this.notifyAffected(tx, auth.schoolId, block.id, room.id, room.code, startsAt, endsAt, input.reason);
      return { id: block.id };
    });
  }

  /** Pemohon pemesanan disetujui yang terdampak penutupan diberi tahu (pemesanan tidak dibatalkan otomatis). */
  async notifyAffected(tx: Db, schoolId: string, blockId: string, roomId: string, roomCode: string, startsAt: Date, endsAt: Date | null, reason: string) {
    const affected = await tx.roomBooking.findMany({
      where: { roomId, status: 'APPROVED', endsAt: { gt: startsAt }, ...(endsAt ? { startsAt: { lt: endsAt } } : {}) },
      select: { requestedById: true, title: true },
    });
    if (!affected.length) return 0;
    await this.notifications.emit(tx, { schoolId, sourceEventId: `room_block.created:${blockId}`, eventType: 'room_block.created' },
      affected.map((a) => ({ recipientId: a.requestedById, title: `Ruang ${roomCode} ditutup`, body: `Pemesanan "${a.title}" terdampak: ${reason}. Hubungi pengelola fasilitas.`, link: '/facilities/bookings?mine=1' })));
    return affected.length;
  }

  /** Mengubah alasan dan akhir penutupan manual (penutupan dari tiket mengikuti tiket). */
  async updateBlock(auth: AuthContext, id: string, input: { reason: string; endDate: string; endTime: string }, meta: RequestMeta) {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const b = await this.prisma.roomBlock.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!b) throw new NotFoundException('Penutupan tidak ditemukan.');
    if (b.ticketId) throw conflict('Penutupan dari tiket perbaikan diubah lewat tiketnya.');
    const endsAt = atTimeIn(input.endDate, input.endTime, tz);
    if (endsAt <= b.startsAt) throw validationFailed('Akhir penutupan harus setelah awal.', { endTime: ['Terlalu awal.'] });
    await this.prisma.roomBlock.update({ where: { id }, data: { reason: input.reason, endsAt } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'room_block.update', entityType: 'room_block', entityId: id, requestId: meta.requestId, metadata: input });
  }

  async endBlock(auth: AuthContext, id: string, meta: RequestMeta) {
    const b = await this.prisma.roomBlock.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!b) throw new NotFoundException('Penutupan tidak ditemukan.');
    if (b.ticketId) throw conflict('Penutupan dari tiket perbaikan berakhir saat tiket ditutup.');
    const now = new Date();
    if (b.endsAt && b.endsAt <= now) throw conflict('Penutupan sudah berakhir.');
    await this.prisma.roomBlock.update({ where: { id }, data: { endsAt: b.startsAt > now ? new Date(b.startsAt.getTime() + 60_000) : now } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'room_block.end', entityType: 'room_block', entityId: id, requestId: meta.requestId });
  }

  // ───────────── Agenda (FR-22.4) ─────────────

  async agenda(auth: AuthContext, q: { from?: string; roomId?: string }): Promise<RoomAgenda> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const base = q.from ?? todayIn(tz);
    const from = addDays(base, 1 - isoDayOfWeek(base));
    const to = addDays(from, 6);
    const rooms = await this.prisma.room.findMany({
      where: { ...roomInSchool(auth.schoolId), isActive: true, ...(q.roomId ? { id: q.roomId } : { bookable: true }) },
      select: { id: true, code: true, name: true },
      orderBy: { code: 'asc' },
    });
    const ids = rooms.map((r) => r.id);
    const start = atTimeIn(from, '00:00', tz);
    const end = atTimeIn(addDays(to, 1), '00:00', tz);
    const [bookings, blocks] = await Promise.all([
      this.prisma.roomBooking.findMany({ where: { roomId: { in: ids }, status: 'APPROVED', startsAt: { lt: end }, endsAt: { gt: start } }, select: { roomId: true, title: true, startsAt: true, endsAt: true } }),
      this.prisma.roomBlock.findMany({ where: { roomId: { in: ids }, startsAt: { lt: end }, OR: [{ endsAt: null }, { endsAt: { gt: start } }] }, select: { roomId: true, reason: true, startsAt: true, endsAt: true } }),
    ]);
    const items: RoomAgendaItem[] = [];
    for (const b of bookings) {
      const s = localParts(b.startsAt, tz);
      items.push({ kind: 'BOOKING', roomId: b.roomId, date: s.date, startTime: s.time, endTime: localParts(b.endsAt, tz).time, label: b.title });
    }
    for (let date = from; date <= to; date = addDays(date, 1)) {
      const dayStart = atTimeIn(date, '00:00', tz);
      const dayEnd = atTimeIn(addDays(date, 1), '00:00', tz);
      for (const b of blocks) {
        if (b.startsAt >= dayEnd || (b.endsAt && b.endsAt <= dayStart)) continue;
        items.push({ kind: 'BLOCK', roomId: b.roomId, date, startTime: b.startsAt > dayStart ? localParts(b.startsAt, tz).time : '00:00', endTime: b.endsAt && b.endsAt < dayEnd ? localParts(b.endsAt, tz).time : '23:59', label: `Ditutup: ${b.reason}` });
      }
      if (ids.length) for (const l of await this.lessons(this.prisma, auth.schoolId, ids, date)) items.push({ kind: 'LESSON', roomId: l.roomId, date, startTime: l.startTime, endTime: l.endTime, label: l.label });
    }
    items.sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
    return { from, to, rooms, items };
  }

  async pendingCount(schoolId: string) {
    return this.prisma.roomBooking.count({ where: { schoolId, status: 'PENDING' } });
  }

  /** Pemesanan disetujui milik pengguna yang akan datang (untuk tampilan cepat). */
  async upcomingMine(auth: AuthContext) {
    return this.prisma.roomBooking.count({ where: { requestedById: auth.userId, status: 'APPROVED', startsAt: { gte: new Date() } } });
  }
}
