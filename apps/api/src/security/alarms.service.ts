import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  ALARM_ESCALATE_MINUTES,
  ALARM_KIND_LABELS,
  type AlarmIncidentSchema,
  type AlarmQuerySchema,
  type AlarmView,
  type CloseAlarmSchema,
  type DeviceAlarmResult,
  type DeviceAlarmSchema,
  type IncidentCategory,
  type RaiseAlarmSchema,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import type { RequestMeta } from '../common/request-meta.js';
import { localParts } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Prisma, SecuritySignalKind } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { isUniqueViolation, schoolTz, USER_NAME_SELECT, userName, usersWithRoles } from '../services/service-helpers.js';
import { IncidentsService } from './incidents.service.js';
import { SecurityDutyService } from './security-duty.service.js';

const ESCALATE_MS = ALARM_ESCALATE_MINUTES * 60_000;
const INCLUDE = {
  building: { select: { id: true, name: true } },
  accessPoint: { select: { id: true, code: true, name: true } },
  device: { select: { name: true } },
  incident: { select: { id: true, incidentNo: true } },
} as const;
type Row = Prisma.SecuritySignalGetPayload<{ include: typeof INCLUDE }>;
const CATEGORY: Record<SecuritySignalKind, IncidentCategory> = { FIRE: 'FIRE_HAZARD', FORCED_DOOR: 'INTRUDER', INTRUDER: 'INTRUDER', OTHER: 'OTHER' };
const title = (r: { kind: SecuritySignalKind; isTest: boolean }, building: string) => `${r.isTest ? '[UJI] ' : ''}Alarm ${ALARM_KIND_LABELS[r.kind].toLowerCase()}: ${building}`;

/**
 * Alarm R4c-2 (PRD R4c E53, ADR 0016). Petugas yang sedang bertugas di gedung itu dan admin menerima, mengakui, dan
 * menutup alarm. Belum diakui 2 menit → eskalasi ke kepala sekolah sekali. Alarm uji (admin) tidak dieskalasi.
 */
@Injectable()
export class AlarmsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly duty: SecurityDutyService,
    private readonly incidents: IncidentsService,
  ) {}

  private coordinator(auth: AuthContext) {
    return auth.permissions.has('security:coordinate');
  }

  /** Gedung yang boleh dibaca (null = semua) dan gedung tempat pengguna sedang bertugas. */
  private async scope(auth: AuthContext) {
    if (this.coordinator(auth) || auth.permissions.has('access-log:read')) return { read: null as string[] | null, act: this.coordinator(auth) ? null : ([] as string[]) };
    if (!auth.permissions.has('security:operate')) throw new NotFoundException('Halaman tidak ditemukan.');
    const d = await this.duty.myDuty(auth);
    return { read: d.buildingIds, act: d.activeBuildingIds };
  }

  private canAct(act: string[] | null, buildingId: string) {
    return act === null || act.includes(buildingId);
  }

  private async view(rows: Row[], auth: AuthContext, act: string[] | null): Promise<AlarmView[]> {
    const ids = [...new Set(rows.flatMap((r) => [r.reportedById, r.acknowledgedById, r.closedById]).filter((x): x is string => !!x))];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: USER_NAME_SELECT });
    const um = new Map(users.map((u) => [u.id, userName(u)]));
    const name = (id: string | null) => (id ? (um.get(id) ?? null) : null);
    const report = auth.permissions.has('security-incidents:report');
    return rows.map((r) => {
      const acting = this.canAct(act, r.buildingId) && r.status !== 'CLOSED';
      return {
        id: r.id,
        kind: r.kind,
        building: r.building,
        accessPoint: r.accessPoint,
        device: r.device?.name ?? null,
        source: r.source,
        isTest: r.isTest,
        note: r.note,
        occurredAt: r.occurredAt.toISOString(),
        receivedAt: r.receivedAt.toISOString(),
        reportedBy: name(r.reportedById),
        status: r.status,
        acknowledgedAt: r.acknowledgedAt?.toISOString() ?? null,
        acknowledgedBy: name(r.acknowledgedById),
        escalatedAt: r.escalatedAt?.toISOString() ?? null,
        closedAt: r.closedAt?.toISOString() ?? null,
        closedBy: name(r.closedById),
        outcome: r.outcome,
        closeNote: r.closeNote,
        incident: r.incident,
        can: { acknowledge: acting && r.status === 'OPEN', close: acting, incident: acting && report && !r.isTest },
      };
    });
  }

  async list(auth: AuthContext, q: z.infer<typeof AlarmQuerySchema>) {
    const { read, act } = await this.scope(auth);
    const where: Prisma.SecuritySignalWhereInput = {
      schoolId: auth.schoolId,
      status: q.status === 'ACTIVE' ? { in: ['OPEN', 'ACKNOWLEDGED'] } : 'CLOSED',
      ...(read ? { buildingId: { in: read } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.securitySignal.count({ where }),
      this.prisma.securitySignal.findMany({ where, include: INCLUDE, orderBy: [{ receivedAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return { items: await this.view(rows, auth, act), page: q.page, pageSize: q.pageSize, total };
  }

  private async load(auth: AuthContext, id: string) {
    const { read, act } = await this.scope(auth);
    const r = await this.prisma.securitySignal.findFirst({ where: { id, schoolId: auth.schoolId }, include: INCLUDE });
    if (!r || (read && !read.includes(r.buildingId))) throw new NotFoundException('Alarm tidak ditemukan.');
    return { r, act };
  }

  async detail(auth: AuthContext, id: string) {
    const { r, act } = await this.load(auth, id);
    return (await this.view([r], auth, act))[0]!;
  }

  // ───────────── Membuat alarm ─────────────

  async raise(auth: AuthContext, input: z.infer<typeof RaiseAlarmSchema>, meta: RequestMeta, now = new Date()) {
    if (input.isTest && !auth.permissions.has('access:manage')) throw new ForbiddenException('Hanya admin yang dapat mengirim alarm uji.');
    let buildingId = input.buildingId;
    if (input.accessPointId) {
      const p = await this.prisma.accessPoint.findFirst({ where: { id: input.accessPointId, schoolId: auth.schoolId }, select: { buildingId: true } });
      if (!p) throw validationFailed('Titik akses tidak ditemukan.', { accessPointId: ['Titik akses tidak ditemukan.'] });
      if (buildingId && buildingId !== p.buildingId) throw validationFailed('Titik akses tidak di gedung ini.', { accessPointId: ['Titik akses tidak di gedung ini.'] });
      buildingId = p.buildingId;
    }
    const b = await this.prisma.building.findFirst({ where: { id: buildingId!, schoolId: auth.schoolId }, select: { id: true } });
    if (!b) throw validationFailed('Gedung tidak ditemukan.', { buildingId: ['Gedung tidak ditemukan.'] });
    const { act } = await this.scope(auth);
    if (!this.canAct(act, b.id)) throw new ForbiddenException('Alarm hanya dapat dicatat untuk gedung tempat Anda sedang bertugas.');
    const r = await this.prisma.securitySignal.create({
      data: { schoolId: auth.schoolId, kind: input.kind, buildingId: b.id, accessPointId: input.accessPointId, source: 'GUARD', isTest: input.isTest, note: input.note, occurredAt: now, receivedAt: now, reportedById: auth.userId },
      include: INCLUDE,
    });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_signal.raise', entityType: 'security_signal', entityId: r.id, requestId: meta.requestId, metadata: { kind: r.kind, isTest: r.isTest, buildingId: b.id } });
    await this.notifyRaised(r, auth.userId, now);
    return { id: r.id };
  }

  async fromDevice(device: { id: string; schoolId: string; accessPoint: { id: string; buildingId: string } }, input: z.infer<typeof DeviceAlarmSchema>, now = new Date()): Promise<DeviceAlarmResult> {
    const key = { deviceId_externalEventId: { deviceId: device.id, externalEventId: input.externalEventId } };
    const existing = await this.prisma.securitySignal.findUnique({ where: key, select: { id: true } });
    if (existing) return { alarmId: existing.id, duplicate: true };
    await this.prisma.accessDevice.update({ where: { id: device.id }, data: { lastSeenAt: now } });
    try {
      const r = await this.prisma.securitySignal.create({
        data: {
          schoolId: device.schoolId, kind: input.kind, buildingId: device.accessPoint.buildingId, accessPointId: device.accessPoint.id, deviceId: device.id, externalEventId: input.externalEventId,
          source: 'DEVICE', isTest: input.isTest, note: input.note, occurredAt: new Date(input.occurredAt), receivedAt: now,
        },
        include: INCLUDE,
      });
      await this.notifyRaised(r, null, now);
      return { alarmId: r.id, duplicate: false };
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      return { alarmId: (await this.prisma.securitySignal.findUniqueOrThrow({ where: key, select: { id: true } })).id, duplicate: true };
    }
  }

  /** Petugas yang sedang bertugas di gedung itu dan semua admin (FR-53.2). */
  private async notifyRaised(r: Row, exceptUserId: string | null, now: Date) {
    const ids = new Set([...(await this.duty.guardsOnDuty(this.prisma, r.schoolId, { buildingId: r.buildingId }, now)), ...(await this.duty.coordinators(this.prisma, r.schoolId))]);
    if (exceptUserId) ids.delete(exceptUserId);
    const where = r.accessPoint ? `${r.accessPoint.code} ${r.accessPoint.name}` : r.building.name;
    await this.notifications.emit(null, { schoolId: r.schoolId, sourceEventId: `security_signal.raised:${r.id}`, eventType: 'security_signal.raised' },
      [...ids].map((recipientId) => ({ recipientId, title: title(r, r.building.name), body: `${where}${r.note ? ` · ${r.note}` : ''}. Akui alarm di menu Alarm${r.isTest ? '' : `; belum diakui ${ALARM_ESCALATE_MINUTES} menit akan diteruskan ke kepala sekolah`}.`, link: '/security/alarms' })));
  }

  // ───────────── Mengakui dan menutup ─────────────

  async acknowledge(auth: AuthContext, id: string, meta: RequestMeta) {
    const { r, act } = await this.load(auth, id);
    if (!this.canAct(act, r.buildingId)) throw new ForbiddenException('Hanya petugas yang sedang bertugas di gedung ini atau admin.');
    const n = await this.prisma.securitySignal.updateMany({ where: { id, status: 'OPEN' }, data: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date(), acknowledgedById: auth.userId } });
    if (!n.count) throw conflict('Alarm ini sudah diakui atau ditutup.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_signal.acknowledge', entityType: 'security_signal', entityId: id, requestId: meta.requestId });
    return this.detail(auth, id);
  }

  async close(auth: AuthContext, id: string, input: z.infer<typeof CloseAlarmSchema>, meta: RequestMeta) {
    const { r, act } = await this.load(auth, id);
    if (!this.canAct(act, r.buildingId)) throw new ForbiddenException('Hanya petugas yang sedang bertugas di gedung ini atau admin.');
    const now = new Date();
    const n = await this.prisma.securitySignal.updateMany({
      where: { id, status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
      data: { status: 'CLOSED', closedAt: now, closedById: auth.userId, outcome: input.outcome, closeNote: input.note, ...(r.acknowledgedAt ? {} : { acknowledgedAt: now, acknowledgedById: auth.userId }) },
    });
    if (!n.count) throw conflict('Alarm ini sudah ditutup.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_signal.close', entityType: 'security_signal', entityId: id, requestId: meta.requestId, metadata: { outcome: input.outcome } });
    return this.detail(auth, id);
  }

  /** Buat insiden R4b dari alarm (FR-53.3); alarm ditutup dengan hasil "jadi insiden" dan tertaut dua arah. */
  async toIncident(auth: AuthContext, id: string, input: z.infer<typeof AlarmIncidentSchema>, meta: RequestMeta) {
    const { r, act } = await this.load(auth, id);
    if (!this.canAct(act, r.buildingId) || !auth.permissions.has('security-incidents:report')) throw new ForbiddenException('Anda tidak dapat membuat insiden dari alarm ini.');
    if (r.isTest) throw conflict('Alarm uji tidak dapat dijadikan insiden.');
    if (r.status === 'CLOSED') throw conflict('Alarm ini sudah ditutup.');
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const at = localParts(r.occurredAt, tz);
    const created = await this.incidents.report(
      auth,
      {
        category: CATEGORY[r.kind], level: input.level, occurredDate: at.date, occurredTime: at.time, buildingId: r.buildingId, roomId: null,
        locationNote: r.accessPoint ? `${r.accessPoint.code} ${r.accessPoint.name}` : null, title: input.title, description: input.description,
        initialAction: `Dari alarm ${ALARM_KIND_LABELS[r.kind].toLowerCase()} (${r.source === 'DEVICE' ? `perangkat ${r.device?.name ?? ''}`.trim() : 'dicatat petugas'}).`, referral: false,
      },
      meta,
    );
    const now = new Date();
    const n = await this.prisma.securitySignal.updateMany({
      where: { id, status: { in: ['OPEN', 'ACKNOWLEDGED'] }, incidentId: null },
      data: { status: 'CLOSED', outcome: 'INCIDENT', incidentId: created.id, closedAt: now, closedById: auth.userId, closeNote: `Dibuat insiden ${created.incidentNo}.`, ...(r.acknowledgedAt ? {} : { acknowledgedAt: now, acknowledgedById: auth.userId }) },
    });
    if (!n.count) throw conflict('Alarm ini baru saja ditutup orang lain.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_signal.incident', entityType: 'security_signal', entityId: id, requestId: meta.requestId, metadata: { incidentId: created.id } });
    return created;
  }

  // ───────────── Eskalasi (job tiap 30 detik) ─────────────

  async escalate(schoolId: string, now = new Date()) {
    const due = await this.prisma.securitySignal.findMany({
      where: { schoolId, status: 'OPEN', isTest: false, escalatedAt: null, receivedAt: { lte: new Date(now.getTime() - ESCALATE_MS) } },
      include: INCLUDE,
    });
    let n = 0;
    for (const r of due) {
      const claimed = await this.prisma.securitySignal.updateMany({ where: { id: r.id, status: 'OPEN', escalatedAt: null }, data: { escalatedAt: now } });
      if (!claimed.count) continue;
      n++;
      const heads = await usersWithRoles(this.prisma, schoolId, ['MANAGEMENT']);
      await this.notifications.emit(null, { schoolId, sourceEventId: `security_signal.escalated:${r.id}`, eventType: 'security_signal.escalated' },
        heads.map((u) => ({ recipientId: u.id, title: `Belum diakui ${ALARM_ESCALATE_MINUTES} menit: ${title(r, r.building.name)}`, body: 'Belum ada petugas atau admin yang mengakui alarm ini. Hubungi pos jaga.', link: '/security/alarms' })));
    }
    return n;
  }

  /** Alarm bukan uji yang belum diakui, dalam cakupan pengguna. */
  async openCount(auth: AuthContext) {
    if (!(['security:operate', 'security:coordinate', 'access-log:read'] as const).some((p) => auth.permissions.has(p))) return 0;
    const { read } = await this.scope(auth);
    return this.prisma.securitySignal.count({ where: { schoolId: auth.schoolId, status: 'OPEN', isTest: false, ...(read ? { buildingId: { in: read } } : {}) } });
  }
}
