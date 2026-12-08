import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  COUNSELING_TOPIC_LABELS,
  type CounselingAppointmentActionSchema,
  type CounselingAppointmentDetail,
  type CounselingDeclineSchema,
  type CounselingOptions,
  type CounselingRequestSchema,
  type CounselingRequestView,
  type CounselingScheduleSchema,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { ScopeService } from '../academics/scope.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, localParts, todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { schoolTz } from '../services/service-helpers.js';
import { activeUsersWithRoles, classCodes, userNames } from './safety-helpers.js';

const STALE = 'Permintaan ini baru saja diubah. Muat ulang halaman lalu coba lagi.';
const INCLUDE = {
  student: { select: { id: true, person: { select: { fullName: true, user: { select: { id: true } } } } } },
  appointments: { orderBy: { startsAt: 'desc' as const }, take: 1, include: { room: { select: { id: true, code: true, name: true } } } },
} satisfies Prisma.CounselingRequestInclude;
type Row = Prisma.CounselingRequestGetPayload<{ include: typeof INCLUDE }>;

const roomLabel = (r: { code: string; name: string } | null) => (r ? `${r.code} ${r.name}` : null);

/**
 * Konseling (PRD R4d E40, ADR 0012). Siswa (untuk diri), wali (untuk anak), dan guru/kurikulum meminta; konselor
 * menjadwalkan tanpa bentrok atau menolak dengan alasan. Catatan sesi berversi dan hanya terbaca konselor penulis.
 */
@Injectable()
export class CounselingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly scope: ScopeService,
  ) {}

  private async views(auth: AuthContext, rows: Row[]): Promise<CounselingRequestView[]> {
    const manage = auth.permissions.has('counseling:manage');
    const codes = await classCodes(this.prisma, auth.schoolId, rows.map((r) => r.studentId));
    const name = await userNames(this.prisma, rows.flatMap((r) => [r.requesterUserId, r.counselorUserId]));
    return rows.map((r) => {
      const a = r.appointments[0] ?? null;
      return {
        id: r.id, student: { id: r.student.id, name: r.student.person.fullName, classCode: codes.get(r.studentId) ?? null }, requesterName: name(r.requesterUserId), requesterRole: r.requesterRole,
        topic: r.topic, note: manage ? r.note : r.requesterUserId === auth.userId ? r.note : null, preferredText: r.preferredText, status: r.status,
        counselorName: r.counselorUserId ? name(r.counselorUserId) : null, declineReason: r.declineReason, fromCase: !!r.safetyCaseId, createdAt: r.createdAt.toISOString(), version: r.version,
        appointment: a ? { id: a.id, startsAt: a.startsAt.toISOString(), endsAt: a.endsAt.toISOString(), room: roomLabel(a.room), status: a.status, cancelReason: a.cancelReason } : null,
        can: { cancel: r.requesterUserId === auth.userId && r.status === 'REQUESTED', schedule: manage && (r.status === 'REQUESTED' || r.status === 'SCHEDULED') },
      };
    });
  }

  // ───────────── Pengaju (FR-40.1–40.2) ─────────────

  async options(auth: AuthContext, q?: string): Promise<CounselingOptions> {
    let ids: string[] | null = null;
    if (auth.activeRole === 'STUDENT') ids = [(await this.scope.student(auth))?.id].filter((x): x is string => !!x);
    else if (auth.activeRole === 'GUARDIAN') ids = await this.scope.guardianChildIds(auth, 'attendance');
    const term = q?.trim();
    const students = ids !== null
      ? await this.prisma.student.findMany({ where: { id: { in: ids } }, select: { id: true, nis: true, person: { select: { fullName: true } } } })
      : term && term.length >= 2
        ? await this.prisma.student.findMany({ where: { schoolId: auth.schoolId, status: 'ACTIVE', OR: [{ person: { fullName: { contains: term, mode: 'insensitive' } } }, { nis: { startsWith: term } }] }, select: { id: true, nis: true, person: { select: { fullName: true } } }, orderBy: { person: { fullName: 'asc' } }, take: 20 })
        : [];
    const codes = await classCodes(this.prisma, auth.schoolId, students.map((s) => s.id));
    const rooms = auth.permissions.has('counseling:manage')
      ? await this.prisma.room.findMany({ where: { isActive: true, floor: { building: { schoolId: auth.schoolId } } }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } })
      : [];
    return { students: students.map((s) => ({ id: s.id, name: s.person.fullName, nis: s.nis, classCode: codes.get(s.id) ?? null })), rooms: rooms.map((r) => ({ id: r.id, label: `${r.code} ${r.name}` })) };
  }

  async request(auth: AuthContext, input: z.infer<typeof CounselingRequestSchema>, meta: RequestMeta) {
    let studentId: string | null = null;
    if (auth.activeRole === 'STUDENT') {
      studentId = (await this.scope.student(auth))?.id ?? null;
      if (!studentId || (input.studentId && input.studentId !== studentId)) throw new ForbiddenException('Siswa hanya dapat meminta konseling untuk dirinya.');
    } else if (auth.activeRole === 'GUARDIAN') {
      const ids = await this.scope.guardianChildIds(auth, 'attendance');
      studentId = input.studentId ?? (ids.length === 1 ? ids[0] : null);
      if (!studentId || !ids.includes(studentId)) throw validationFailed('Pilih anak Anda.', { studentId: ['Pilih anak Anda.'] });
    } else {
      if (!input.studentId) throw validationFailed('Pilih siswa.', { studentId: ['Pilih siswa.'] });
      const s = await this.prisma.student.findFirst({ where: { id: input.studentId, schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true } });
      if (!s) throw validationFailed('Siswa tidak ditemukan.', { studentId: ['Pilih siswa dari daftar.'] });
      studentId = s.id;
    }
    const dup = await this.prisma.counselingRequest.findFirst({ where: { studentId, requesterUserId: auth.userId, status: 'REQUESTED' }, select: { id: true } });
    if (dup) throw conflict('Masih ada permintaan Anda untuk siswa ini yang menunggu jadwal.');
    const r = await this.prisma.$transaction(async (tx) => {
      const r = await tx.counselingRequest.create({ data: { schoolId: auth.schoolId, studentId: studentId!, requesterUserId: auth.userId, requesterRole: auth.activeRole, topic: input.topic, note: input.note, preferredText: input.preferredText } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'counseling.request', entityType: 'counseling_request', entityId: r.id, requestId: meta.requestId, metadata: { topic: input.topic } }, tx);
      return r;
    });
    const counselors = await activeUsersWithRoles(this.prisma, auth.schoolId, ['COUNSELOR']);
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `counseling.requested:${r.id}`, eventType: 'counseling.requested' },
      counselors.filter((u) => u.id !== auth.userId).map((u) => ({ recipientId: u.id, title: 'Permintaan konseling baru', body: `Topik: ${COUNSELING_TOPIC_LABELS[input.topic].toLowerCase()}. Buka antrean konseling untuk menjadwalkan.`, link: '/safety/counseling' })));
    return { id: r.id };
  }

  /** Permintaan saya, dan untuk siswa juga permintaan tentang dirinya. */
  async mine(auth: AuthContext) {
    const me = auth.activeRole === 'STUDENT' ? await this.scope.student(auth) : null;
    const rows = await this.prisma.counselingRequest.findMany({ where: { schoolId: auth.schoolId, OR: [{ requesterUserId: auth.userId }, ...(me ? [{ studentId: me.id, safetyCaseId: null }] : [])] }, include: INCLUDE, orderBy: { createdAt: 'desc' } });
    return this.views(auth, rows);
  }

  async cancel(auth: AuthContext, id: string, meta: RequestMeta) {
    const r = await this.prisma.counselingRequest.findFirst({ where: { id, schoolId: auth.schoolId, requesterUserId: auth.userId } });
    if (!r) throw new NotFoundException('Permintaan tidak ditemukan.');
    if (r.status !== 'REQUESTED') throw conflict('Permintaan yang sudah dijadwalkan hanya dapat dibatalkan konselor. Hubungi konselor.');
    await this.prisma.$transaction(async (tx) => {
      await tx.counselingRequest.update({ where: { id }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'counseling.cancel', entityType: 'counseling_request', entityId: id, requestId: meta.requestId }, tx);
    });
  }

  // ───────────── Konselor (FR-40.3–40.5) ─────────────

  async queue(auth: AuthContext) {
    const rows = await this.prisma.counselingRequest.findMany({ where: { schoolId: auth.schoolId, OR: [{ status: 'REQUESTED' }, { status: 'SCHEDULED', counselorUserId: auth.userId }] }, include: INCLUDE, orderBy: { createdAt: 'asc' } });
    return this.views(auth, rows);
  }

  /** Janji konselor ini dari tanggal (default hari ini) sampai 14 hari ke depan. */
  async appointments(auth: AuthContext, from?: string, now = new Date()) {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const d = from ?? todayIn(tz, now);
    const rows = await this.prisma.counselingAppointment.findMany({
      where: { counselorUserId: auth.userId, startsAt: { gte: atTimeIn(d, '00:00', tz), lt: atTimeIn(addDays(d, 14), '00:00', tz) }, request: { schoolId: auth.schoolId } },
      include: { room: { select: { code: true, name: true } }, request: { select: { id: true, topic: true, status: true, student: { select: { id: true, person: { select: { fullName: true } } } } } } },
      orderBy: { startsAt: 'asc' },
    });
    const codes = await classCodes(this.prisma, auth.schoolId, rows.map((r) => r.request.student.id));
    return rows.map((a) => ({ id: a.id, requestId: a.request.id, startsAt: a.startsAt.toISOString(), endsAt: a.endsAt.toISOString(), room: roomLabel(a.room), status: a.status, topic: a.request.topic, student: { name: a.request.student.person.fullName, classCode: codes.get(a.request.student.id) ?? null } }));
  }

  private async recipientsFor(r: { requesterUserId: string; student: { person: { user: { id: string } | null } } }, exceptUserId: string) {
    return [...new Set([r.requesterUserId, r.student.person.user?.id].filter((x): x is string => !!x && x !== exceptUserId))];
  }

  async schedule(auth: AuthContext, id: string, input: z.infer<typeof CounselingScheduleSchema>, meta: RequestMeta) {
    const r = await this.prisma.counselingRequest.findFirst({ where: { id, schoolId: auth.schoolId }, include: INCLUDE });
    if (!r) throw new NotFoundException('Permintaan tidak ditemukan.');
    if (r.status !== 'REQUESTED' && !(r.status === 'SCHEDULED' && r.counselorUserId === auth.userId)) throw conflict('Permintaan ini tidak dapat dijadwalkan.');
    if (r.version !== input.version) throw conflict(STALE);
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const startsAt = atTimeIn(input.date, input.startTime, tz);
    const endsAt = atTimeIn(input.date, input.endTime, tz);
    if (startsAt.getTime() < Date.now() - 5 * 60_000) throw validationFailed('Jadwal sudah lewat.', { date: ['Pilih waktu yang akan datang.'] });
    if (input.roomId) {
      const room = await this.prisma.room.findFirst({ where: { id: input.roomId, isActive: true, floor: { building: { schoolId: auth.schoolId } } }, select: { id: true } });
      if (!room) throw validationFailed('Ruang tidak ditemukan.', { roomId: ['Pilih ruang dari daftar.'] });
    }
    const prev = r.appointments[0]?.status === 'SCHEDULED' ? r.appointments[0] : null;
    const clash = await this.prisma.counselingAppointment.findFirst({
      where: { status: 'SCHEDULED', startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, ...(prev ? { id: { not: prev.id } } : {}), OR: [{ counselorUserId: auth.userId }, ...(input.roomId ? [{ roomId: input.roomId }] : [])] },
      select: { counselorUserId: true, startsAt: true, endsAt: true },
    });
    if (clash) {
      const t = (d: Date) => localParts(d, tz).time;
      const who = clash.counselorUserId === auth.userId ? 'Anda sudah punya janji' : 'Ruang sudah dipakai janji konseling lain';
      throw validationFailed(`${who} pada ${t(clash.startsAt)}–${t(clash.endsAt)}.`, { startTime: ['Bentrok dengan janji lain.'] });
    }
    const a = await this.prisma.$transaction(async (tx) => {
      const n = await tx.counselingRequest.updateMany({ where: { id, version: input.version }, data: { status: 'SCHEDULED', counselorUserId: auth.userId, version: { increment: 1 } } });
      if (!n.count) throw conflict(STALE);
      if (prev) await tx.counselingAppointment.update({ where: { id: prev.id }, data: { status: 'CANCELLED', cancelReason: 'Dijadwal ulang.' } });
      const a = await tx.counselingAppointment.create({ data: { requestId: id, counselorUserId: auth.userId, startsAt, endsAt, roomId: input.roomId ?? null } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: prev ? 'counseling.reschedule' : 'counseling.schedule', entityType: 'counseling_request', entityId: id, requestId: meta.requestId, metadata: { appointmentId: a.id, startsAt: startsAt.toISOString() } }, tx);
      return a;
    });
    const room = input.roomId ? await this.prisma.room.findUnique({ where: { id: input.roomId }, select: { code: true, name: true } }) : null;
    const name = await userNames(this.prisma, [auth.userId]);
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `counseling.scheduled:${a.id}`, eventType: 'counseling.scheduled' },
      (await this.recipientsFor(r, auth.userId)).map((recipientId) => ({ recipientId, title: prev ? 'Jadwal konseling diubah' : 'Konseling dijadwalkan', body: `${input.date} pukul ${input.startTime}–${input.endTime}${room ? ` di ${roomLabel(room)}` : ''} bersama ${name(auth.userId)}.`, link: '/safety/counseling/mine' })));
    return { appointmentId: a.id };
  }

  async decline(auth: AuthContext, id: string, input: z.infer<typeof CounselingDeclineSchema>, meta: RequestMeta) {
    const r = await this.prisma.counselingRequest.findFirst({ where: { id, schoolId: auth.schoolId }, include: INCLUDE });
    if (!r) throw new NotFoundException('Permintaan tidak ditemukan.');
    if (r.status !== 'REQUESTED') throw conflict('Hanya permintaan yang menunggu jadwal yang dapat ditolak.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.counselingRequest.updateMany({ where: { id, version: input.version }, data: { status: 'DECLINED', declineReason: input.reason, counselorUserId: auth.userId, version: { increment: 1 } } });
      if (!n.count) throw conflict(STALE);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'counseling.decline', entityType: 'counseling_request', entityId: id, requestId: meta.requestId }, tx);
    });
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `counseling.declined:${id}`, eventType: 'counseling.declined' }, [
      { recipientId: r.requesterUserId, title: 'Permintaan konseling tidak dapat dijadwalkan', body: `Alasan: ${input.reason}`, link: '/safety/counseling/mine' },
    ]);
  }

  private async myAppointment(auth: AuthContext, id: string) {
    const a = await this.prisma.counselingAppointment.findFirst({ where: { id, counselorUserId: auth.userId, request: { schoolId: auth.schoolId } }, include: { room: { select: { id: true, code: true, name: true } }, request: { include: INCLUDE } } });
    if (!a) throw new NotFoundException('Janji tidak ditemukan.');
    return a;
  }

  async appointmentAction(auth: AuthContext, id: string, input: z.infer<typeof CounselingAppointmentActionSchema>, meta: RequestMeta) {
    const a = await this.myAppointment(auth, id);
    if (a.status !== 'SCHEDULED') throw conflict('Janji ini sudah ditutup.');
    const status = input.action === 'DONE' ? 'DONE' : input.action === 'NO_SHOW' ? 'NO_SHOW' : 'CANCELLED';
    // Tidak hadir atau dibatalkan → permintaan kembali menunggu jadwal ulang.
    const requestStatus = input.action === 'DONE' ? 'DONE' : 'REQUESTED';
    await this.prisma.$transaction(async (tx) => {
      await tx.counselingAppointment.update({ where: { id }, data: { status, cancelReason: input.action === 'CANCEL' ? input.reason : null } });
      await tx.counselingRequest.update({ where: { id: a.requestId }, data: { status: requestStatus, version: { increment: 1 } } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `counseling.appointment_${input.action.toLowerCase()}`, entityType: 'counseling_appointment', entityId: id, requestId: meta.requestId }, tx);
    });
    if (input.action !== 'DONE') {
      await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `counseling.${input.action.toLowerCase()}:${id}`, eventType: `counseling.${input.action.toLowerCase()}` },
        (await this.recipientsFor(a.request, auth.userId)).map((recipientId) => ({ recipientId, title: input.action === 'CANCEL' ? 'Janji konseling dibatalkan' : 'Janji konseling tercatat tidak hadir', body: input.action === 'CANCEL' ? `Alasan: ${input.reason}. Konselor akan menjadwalkan ulang.` : 'Konselor akan menjadwalkan ulang.', link: '/safety/counseling/mine' })));
    }
  }

  /** Rincian janji untuk konselornya; catatan sesi hanya terbaca penulis dan pembukaannya diaudit. */
  async appointment(auth: AuthContext, id: string, meta: RequestMeta): Promise<CounselingAppointmentDetail> {
    const a = await this.myAppointment(auth, id);
    const notes = await this.prisma.counselingNote.findMany({ where: { appointmentId: id, authorId: auth.userId }, orderBy: { versionNo: 'desc' } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'counseling_note.open', entityType: 'counseling_appointment', entityId: id, requestId: meta.requestId, metadata: { versions: notes.length } });
    const [request] = await this.views(auth, [{ ...a.request, appointments: [a] }]);
    return {
      id: a.id, request, startsAt: a.startsAt.toISOString(), endsAt: a.endsAt.toISOString(), room: a.room ? { id: a.room.id, label: `${a.room.code} ${a.room.name}` } : null, status: a.status, cancelReason: a.cancelReason,
      notes: notes.map((n) => ({ versionNo: n.versionNo, content: n.content, createdAt: n.createdAt.toISOString() })), isAuthor: true,
    };
  }

  async addNote(auth: AuthContext, id: string, content: string, meta: RequestMeta) {
    const a = await this.myAppointment(auth, id);
    if (a.status === 'CANCELLED') throw conflict('Janji ini dibatalkan.');
    const last = await this.prisma.counselingNote.findFirst({ where: { appointmentId: id }, orderBy: { versionNo: 'desc' }, select: { versionNo: true } });
    const n = await this.prisma.$transaction(async (tx) => {
      const n = await tx.counselingNote.create({ data: { appointmentId: id, versionNo: (last?.versionNo ?? 0) + 1, content, authorId: auth.userId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'counseling_note.save', entityType: 'counseling_appointment', entityId: id, requestId: meta.requestId, metadata: { versionNo: n.versionNo } }, tx);
      return n;
    });
    return { versionNo: n.versionNo };
  }

  async counts(auth: AuthContext, now = new Date()) {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const d = todayIn(tz, now);
    const [requested, today] = await Promise.all([
      this.prisma.counselingRequest.count({ where: { schoolId: auth.schoolId, status: 'REQUESTED' } }),
      this.prisma.counselingAppointment.count({ where: { counselorUserId: auth.userId, status: 'SCHEDULED', startsAt: { gte: atTimeIn(d, '00:00', tz), lt: atTimeIn(addDays(d, 1), '00:00', tz) } } }),
    ]);
    return { requested, today };
  }
}
