import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EMERGENCY_KIND_LABELS, SOS_ACK_SECONDS, type CreateEmergencySchema, type EmergencyActionSchema, type EmergencyStatus, type EmergencyView } from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import type { RequestMeta } from '../common/request-meta.js';
import { localParts } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SecurityDutyService } from '../security/security-duty.service.js';
import { type Db, isUniqueViolation, schoolTz } from '../services/service-helpers.js';
import { activeUsersWithRoles, classCodes, DRILL_ROLES, userNames } from './safety-helpers.js';
import { SafetyReportsService } from './safety-reports.service.js';

const OPEN: EmergencyStatus[] = ['SENT', 'ACKNOWLEDGED', 'RESPONDING'];
const STALE = 'SOS ini baru saja diubah petugas lain. Muat ulang halaman.';
const INCLUDE = { building: { select: { name: true } }, events: { orderBy: { createdAt: 'asc' as const } } };

/**
 * SOS (PRD R4d E38, ADR 0012). Nonaktif sampai admin menyalakannya. Penerima: konselor, petugas keamanan yang
 * sedang bertugas, dan kepala sekolah. Belum diakui dalam 2 menit → eskalasi ke kepala sekolah dan admin.
 */
@Injectable()
export class EmergencyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly duty: SecurityDutyService,
    private readonly reports: SafetyReportsService,
  ) {}

  /** Penerima SOS: konselor, petugas keamanan bertugas, kepala sekolah (tanpa pengirim). */
  async responders(db: Db, schoolId: string, exceptUserId: string, now = new Date()) {
    const [counselors, mgmt, guards] = await Promise.all([
      activeUsersWithRoles(db, schoolId, ['COUNSELOR']),
      activeUsersWithRoles(db, schoolId, ['MANAGEMENT']),
      this.duty.guardsOnDuty(db, schoolId, {}, now),
    ]);
    return [...new Set([...counselors.map((u) => u.id), ...mgmt.map((u) => u.id), ...guards])].filter((id) => id !== exceptUserId);
  }

  async send(auth: AuthContext, input: z.infer<typeof CreateEmergencySchema>, meta: RequestMeta) {
    if (input.drill) {
      if (!DRILL_ROLES.includes(auth.activeRole)) throw new ForbiddenException('SOS latihan hanya untuk konselor, kepala sekolah, dan admin.');
    } else {
      if (!auth.permissions.has('sos:send')) throw new ForbiddenException('Peran Anda tidak dapat mengirim SOS.');
      const s = await this.reports.setting(auth.schoolId);
      if (!s.sosEnabled) throw conflict('SOS belum diaktifkan sekolah. Hubungi petugas terdekat atau nomor bantuan sekolah.');
    }
    const byKey = await this.prisma.emergencyRequest.findUnique({ where: { requesterUserId_idempotencyKey: { requesterUserId: auth.userId, idempotencyKey: input.idempotencyKey } } });
    if (byKey) return { id: byKey.id, requestNo: byKey.requestNo };
    // Satu SOS aktif per pengirim: ketukan ulang dari form baru mengarah ke SOS yang sama.
    const active = await this.prisma.emergencyRequest.findFirst({ where: { schoolId: auth.schoolId, requesterUserId: auth.userId, drill: input.drill, status: { in: OPEN } }, orderBy: { createdAt: 'desc' } });
    if (active) return { id: active.id, requestNo: active.requestNo };
    if (input.buildingId) {
      const b = await this.prisma.building.findFirst({ where: { id: input.buildingId, schoolId: auth.schoolId }, select: { id: true } });
      if (!b) throw validationFailed('Gedung tidak ditemukan.', { buildingId: ['Pilih gedung dari daftar.'] });
    }
    const now = new Date();
    const year = localParts(now, await schoolTz(this.prisma, auth.schoolId)).date.slice(0, 4);
    let r;
    try {
      r = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM school WHERE id = ${auth.schoolId}::uuid FOR UPDATE`;
        const n = await tx.emergencyRequest.count({ where: { schoolId: auth.schoolId, requestNo: { startsWith: `SOS-${year}-` } } });
        const requestNo = `SOS-${year}-${String(n + 1).padStart(4, '0')}`;
        const r = await tx.emergencyRequest.create({
          data: { schoolId: auth.schoolId, requestNo, requesterUserId: auth.userId, kind: input.kind, buildingId: input.buildingId ?? null, placeText: input.placeText, note: input.note, drill: input.drill, idempotencyKey: input.idempotencyKey, events: { create: { action: 'SENT', actorId: auth.userId } } },
          include: { building: { select: { name: true } } },
        });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'emergency.send', entityType: 'emergency_request', entityId: r.id, requestId: meta.requestId, metadata: { requestNo, kind: input.kind, drill: input.drill } }, tx);
        return r;
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const again = await this.prisma.emergencyRequest.findUnique({ where: { requesterUserId_idempotencyKey: { requesterUserId: auth.userId, idempotencyKey: input.idempotencyKey } } });
      if (!again) throw err;
      return { id: again.id, requestNo: again.requestNo };
    }
    const who = await this.requesterLabel(auth.schoolId, auth.userId, auth.activeRole);
    const place = [r.building?.name, r.placeText].filter(Boolean).join(', ');
    const ids = await this.responders(this.prisma, auth.schoolId, auth.userId, now);
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `emergency.sent:${r.id}`, eventType: 'emergency.sent' },
      ids.map((recipientId) => ({ recipientId, title: `${r.drill ? 'LATIHAN ' : ''}SOS ${r.requestNo}: ${EMERGENCY_KIND_LABELS[r.kind]}`, body: `${who} di ${place}. Buka antrean SOS dan akui segera.`, link: `/safety/emergencies/${r.id}` })));
    return { id: r.id, requestNo: r.requestNo };
  }

  private async requesterLabel(schoolId: string, userId: string, role: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, person: { select: { fullName: true, student: { select: { id: true } } } } } });
    const studentId = u?.person?.student?.id;
    const code = studentId && role === 'STUDENT' ? (await classCodes(this.prisma, schoolId, [studentId])).get(studentId) : null;
    return `${u?.person?.fullName ?? u?.email ?? 'Pengguna'}${code ? ` (${code})` : ''}`;
  }

  private async load(auth: AuthContext, id: string) {
    const r = await this.prisma.emergencyRequest.findFirst({ where: { id, schoolId: auth.schoolId }, include: INCLUDE });
    if (!r) throw new NotFoundException('SOS tidak ditemukan.');
    const responder = auth.permissions.has('sos:respond');
    if (r.requesterUserId !== auth.userId && !responder) throw new NotFoundException('SOS tidak ditemukan.');
    return { r, responder };
  }

  async view(auth: AuthContext, id: string, now = new Date()): Promise<EmergencyView> {
    const { r, responder } = await this.load(auth, id);
    return (await this.views([r], auth, responder, now))[0];
  }

  private async views(rows: Awaited<ReturnType<EmergencyService['load']>>['r'][], auth: AuthContext, responder: boolean, now: Date): Promise<EmergencyView[]> {
    const name = await userNames(this.prisma, rows.flatMap((r) => [r.requesterUserId, r.acknowledgedById, r.closedById, ...r.events.map((e) => e.actorId)]));
    const setting = await this.reports.setting(auth.schoolId);
    const requesters = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.requesterUserId) } }, select: { id: true, person: { select: { student: { select: { id: true } } } }, roles: { where: { schoolId: auth.schoolId }, select: { role: true } } } });
    const studentIds = requesters.map((u) => u.person?.student?.id).filter((x): x is string => !!x);
    const codes = await classCodes(this.prisma, auth.schoolId, studentIds);
    return rows.map((r) => {
      const mine = r.requesterUserId === auth.userId;
      const req = requesters.find((u) => u.id === r.requesterUserId);
      const sid = req?.person?.student?.id;
      const late = r.status === 'SENT' && now.getTime() - r.createdAt.getTime() >= SOS_ACK_SECONDS * 1000;
      return {
        id: r.id, requestNo: r.requestNo, kind: r.kind, status: r.status, drill: r.drill, building: r.building?.name ?? null, placeText: r.placeText, note: r.note, createdAt: r.createdAt.toISOString(),
        acknowledgedAt: r.acknowledgedAt?.toISOString() ?? null, acknowledgedBy: r.acknowledgedById ? name(r.acknowledgedById) : null, respondingAt: r.respondingAt?.toISOString() ?? null,
        closedAt: r.closedAt?.toISOString() ?? null, closedBy: r.closedById ? name(r.closedById) : null, outcome: r.outcome, cancelRequestedAt: r.cancelRequestedAt?.toISOString() ?? null,
        escalated: !!r.escalatedAt, version: r.version,
        requester: responder ? { name: name(r.requesterUserId), role: sid ? 'STUDENT' : (req?.roles[0]?.role ?? 'STAFF'), classCode: sid ? (codes.get(sid) ?? null) : null } : null,
        events: r.events.map((e) => ({ action: e.action, note: e.note, actorName: e.actorId ? name(e.actorId) : null, createdAt: e.createdAt.toISOString() })),
        showFallback: mine && (late || !!r.escalatedAt) && r.status === 'SENT',
        helpContacts: setting.helpContacts,
        canRespond: responder && !mine && OPEN.includes(r.status),
        mine,
      };
    });
  }

  /** SOS saya: yang masih aktif dan 10 terakhir. */
  async mine(auth: AuthContext, now = new Date()) {
    const rows = await this.prisma.emergencyRequest.findMany({ where: { schoolId: auth.schoolId, requesterUserId: auth.userId }, include: INCLUDE, orderBy: { createdAt: 'desc' }, take: 10 });
    return this.views(rows, auth, false, now);
  }

  /** Antrean penerima: SOS aktif dan yang ditutup dalam 24 jam terakhir. */
  async queue(auth: AuthContext, now = new Date()) {
    const since = new Date(now.getTime() - 24 * 3600_000);
    const rows = await this.prisma.emergencyRequest.findMany({
      where: { schoolId: auth.schoolId, OR: [{ status: { in: OPEN } }, { closedAt: { gte: since } }] },
      include: INCLUDE,
      orderBy: [{ createdAt: 'desc' }],
      take: 50,
    });
    const views = await this.views(rows, auth, true, now);
    const rank = (s: EmergencyStatus) => (s === 'SENT' ? 0 : s === 'ACKNOWLEDGED' ? 1 : s === 'RESPONDING' ? 2 : 3);
    return views.sort((a, b) => rank(a.status) - rank(b.status));
  }

  async act(auth: AuthContext, id: string, input: z.infer<typeof EmergencyActionSchema>, meta: RequestMeta) {
    const { r, responder } = await this.load(auth, id);
    if (!responder) throw new ForbiddenException('Hanya petugas penerima SOS.');
    if (r.requesterUserId === auth.userId) throw new ForbiddenException('Pengirim tidak dapat menangani SOS-nya sendiri.');
    if (!OPEN.includes(r.status)) throw conflict('SOS ini sudah ditutup.');
    if (r.version !== input.version) throw conflict(STALE);
    if (input.action === 'ACK' && r.status !== 'SENT') throw conflict('SOS ini sudah diakui petugas lain.');
    if (input.action === 'RESPOND' && r.status === 'RESPONDING') throw conflict('Sudah ada petugas yang menuju lokasi.');
    const now = new Date();
    const data =
      input.action === 'ACK'
        ? { status: 'ACKNOWLEDGED' as const, acknowledgedAt: now, acknowledgedById: auth.userId }
        : input.action === 'RESPOND'
          ? { status: 'RESPONDING' as const, respondingAt: now, ...(r.acknowledgedAt ? {} : { acknowledgedAt: now, acknowledgedById: auth.userId }) }
          : { status: 'RESOLVED' as const, closedAt: now, closedById: auth.userId, outcome: input.outcome, ...(r.acknowledgedAt ? {} : { acknowledgedAt: now, acknowledgedById: auth.userId }) };
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.emergencyRequest.updateMany({ where: { id, version: input.version }, data: { ...data, version: { increment: 1 } } });
      if (!n.count) throw conflict(STALE);
      await tx.emergencyEvent.create({ data: { requestId: id, action: input.action, note: input.action === 'RESOLVE' ? input.outcome : null, actorId: auth.userId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `emergency.${input.action.toLowerCase()}`, entityType: 'emergency_request', entityId: id, requestId: meta.requestId, metadata: { secondsSinceSent: Math.round((now.getTime() - r.createdAt.getTime()) / 1000) } }, tx);
    });
    const name = await userNames(this.prisma, [auth.userId]);
    const title = input.action === 'ACK' ? `SOS ${r.requestNo} diterima ${name(auth.userId)}` : input.action === 'RESPOND' ? `Petugas menuju lokasi Anda` : `SOS ${r.requestNo} selesai`;
    const body = input.action === 'RESOLVE' ? 'Petugas menutup permintaan bantuan Anda.' : 'Tetap di tempat yang aman bila memungkinkan.';
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `emergency.${input.action.toLowerCase()}:${id}`, eventType: `emergency.${input.action.toLowerCase()}` }, [
      { recipientId: r.requesterUserId, title: `${r.drill ? 'LATIHAN: ' : ''}${title}`, body, link: `/safety/emergencies/${id}` },
    ]);
  }

  /** Pengirim meminta batal; SOS tetap di antrean sampai petugas menutupnya (FR-38.5). */
  async cancel(auth: AuthContext, id: string, meta: RequestMeta) {
    const r = await this.prisma.emergencyRequest.findFirst({ where: { id, schoolId: auth.schoolId, requesterUserId: auth.userId } });
    if (!r) throw new NotFoundException('SOS tidak ditemukan.');
    if (!OPEN.includes(r.status)) throw conflict('SOS ini sudah ditutup.');
    if (r.cancelRequestedAt) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.emergencyRequest.update({ where: { id }, data: { cancelRequestedAt: new Date(), version: { increment: 1 } } });
      await tx.emergencyEvent.create({ data: { requestId: id, action: 'CANCEL_REQUESTED', actorId: auth.userId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'emergency.cancel_request', entityType: 'emergency_request', entityId: id, requestId: meta.requestId }, tx);
    });
    const ids = r.acknowledgedById ? [r.acknowledgedById] : await this.responders(this.prisma, auth.schoolId, auth.userId);
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `emergency.cancel:${id}`, eventType: 'emergency.cancel' },
      ids.map((recipientId) => ({ recipientId, title: `Pengirim ${r.requestNo} meminta batal`, body: 'Pastikan kondisi pengirim aman sebelum menutup SOS.', link: `/safety/emergencies/${id}` })));
  }

  /** Belum diakui dalam SOS_ACK_SECONDS → eskalasi ke kepala sekolah dan admin, sekali per SOS. */
  async sweep(schoolId: string, now = new Date()) {
    const rows = await this.prisma.emergencyRequest.findMany({ where: { schoolId, status: 'SENT', escalatedAt: null, createdAt: { lte: new Date(now.getTime() - SOS_ACK_SECONDS * 1000) } }, include: { building: { select: { name: true } } } });
    if (!rows.length) return { sosEscalated: 0 };
    const users = await activeUsersWithRoles(this.prisma, schoolId, ['MANAGEMENT', 'ADMIN']);
    let n = 0;
    for (const r of rows) {
      const claimed = await this.prisma.emergencyRequest.updateMany({ where: { id: r.id, escalatedAt: null, status: 'SENT' }, data: { escalatedAt: now } });
      if (!claimed.count) continue;
      n++;
      await this.prisma.emergencyEvent.create({ data: { requestId: r.id, action: 'ESCALATED', note: `Belum diakui dalam ${SOS_ACK_SECONDS / 60} menit.` } });
      const place = [r.building?.name, r.placeText].filter(Boolean).join(', ');
      await this.notifications.emit(null, { schoolId, sourceEventId: `emergency.escalated:${r.id}`, eventType: 'emergency.escalated' },
        users.filter((u) => u.id !== r.requesterUserId).map((u) => ({ recipientId: u.id, title: `${r.drill ? 'LATIHAN: ' : ''}SOS ${r.requestNo} belum diakui`, body: `${EMERGENCY_KIND_LABELS[r.kind]} di ${place}. Belum ada petugas yang mengakui dalam ${SOS_ACK_SECONDS / 60} menit.`, link: `/safety/emergencies/${r.id}` })));
    }
    return { sosEscalated: n };
  }

  async counts(auth: AuthContext) {
    const [active, unacknowledged] = await Promise.all([
      this.prisma.emergencyRequest.count({ where: { schoolId: auth.schoolId, status: { in: OPEN } } }),
      this.prisma.emergencyRequest.count({ where: { schoolId: auth.schoolId, status: 'SENT' } }),
    ]);
    return { active, unacknowledged };
  }
}
