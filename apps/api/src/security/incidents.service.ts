import type { Readable } from 'node:stream';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  INCIDENT_ATTACHMENT_MAX_FILES,
  INCIDENT_ATTACHMENT_MAX_MB,
  INCIDENT_CATEGORY_LABELS,
  INCIDENT_LEVEL_LABELS,
  OPEN_INCIDENT_STATUSES,
  type IncidentDetail,
  type IncidentListItem,
  type IncidentLevel,
  type IncidentPartySchema,
  type IncidentQuerySchema,
  type IncidentReferralSchema,
  type IncidentStatus,
  type ReportIncidentSchema,
  type TriageIncidentSchema,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { validOn } from '../academics/classes.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, isoDayOfWeek, localParts, todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { UploadedFile } from '../documents/documents.service.js';
import { storePrivateUpload } from '../documents/private-upload.js';
import { StorageService } from '../documents/storage.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MaintenanceService } from '../services/maintenance.service.js';
import { type Db, schoolTz, USER_NAME_SELECT, userName, usersWithRoles } from '../services/service-helpers.js';
import { holidayDates } from '../staff/staff-calendar.js';
import { SecurityDutyService } from './security-duty.service.js';

const OPEN = OPEN_INCIDENT_STATUSES as IncidentStatus[];
const TRIAGE_FAST_MS = 15 * 60 * 1000;

const LIST_INCLUDE = {
  building: { select: { id: true, name: true } },
  room: { select: { id: true, code: true, name: true } },
} satisfies Prisma.SecurityIncidentInclude;
type IncidentRow = Prisma.SecurityIncidentGetPayload<{ include: typeof LIST_INCLUDE }>;

const STALE = 'Insiden ini baru saja diubah orang lain. Muat ulang halaman lalu coba lagi.';

interface Ctx {
  manage: boolean;
  readAll: boolean;
  /** Gedung tugas jaga hari ini (petugas). */
  guardBuildings: string[];
}

/** Lokasi untuk notifikasi dan daftar: ruang, gedung, atau keterangan area. */
export function incidentLocation(r: { room: { code: string; name: string } | null; building: { name: string } | null; locationNote: string | null }) {
  const parts = [r.room ? `${r.room.code} ${r.room.name}` : null, r.building?.name ?? null, r.locationNote].filter(Boolean);
  return parts.join(', ') || 'Lokasi belum diisi';
}

/**
 * Insiden keamanan (PRD R4b E31, ADR 0010). Pelapor: petugas/admin; koordinator (admin) mentriase dan menutup;
 * Manajemen membaca semua. Insiden bertanda rujukan keselamatan siswa membatasi uraian, pihak, dan bukti.
 */
@Injectable()
export class IncidentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
    private readonly duty: SecurityDutyService,
    private readonly maintenance: MaintenanceService,
  ) {}

  // ───────────── Akses ─────────────

  private async ctx(auth: AuthContext): Promise<Ctx> {
    const manage = auth.permissions.has('security-incidents:manage');
    const readAll = manage || auth.permissions.has('security-incidents:read');
    const guardBuildings = !readAll && auth.permissions.has('security:operate') ? (await this.duty.myDuty(auth)).buildingIds : [];
    return { manage, readAll, guardBuildings };
  }

  private canRead(r: { reportedById: string; handlerUserId: string | null; buildingId: string | null; status: IncidentStatus }, auth: AuthContext, c: Ctx) {
    return c.readAll || r.reportedById === auth.userId || r.handlerUserId === auth.userId || (!!r.buildingId && c.guardBuildings.includes(r.buildingId) && OPEN.includes(r.status));
  }

  /** Uraian, pihak, bukti, dan catatan hanya untuk pelapor, koordinator, dan Manajemen bila bertanda rujukan. */
  private restricted(r: { referral: boolean; reportedById: string }, auth: AuthContext, c: Ctx) {
    return r.referral && !(c.readAll || r.reportedById === auth.userId);
  }

  private async load(auth: AuthContext, id: string) {
    const r = await this.prisma.securityIncident.findFirst({ where: { id, schoolId: auth.schoolId }, include: LIST_INCLUDE });
    const c = await this.ctx(auth);
    if (!r || !this.canRead(r, auth, c)) throw new NotFoundException('Insiden tidak ditemukan.');
    return { r, c };
  }

  // ───────────── Target triase ─────────────

  /** Hari sekolah: Senin–Jumat di luar agenda libur yang terbit. */
  async triageDue(db: Db, schoolId: string, level: IncidentLevel, from: Date) {
    if (level === 'HIGH' || level === 'EMERGENCY') return new Date(from.getTime() + TRIAGE_FAST_MS);
    const tz = await schoolTz(db, schoolId);
    const { date, time } = localParts(from, tz);
    const n = level === 'MEDIUM' ? 1 : 3;
    const holidays = await holidayDates(db, schoolId, date, addDays(date, 60), ['ALL', 'STAFF']);
    let d = date;
    let left = n;
    while (left > 0) {
      d = addDays(d, 1);
      if (isoDayOfWeek(d) <= 5 && !holidays.has(d)) left--;
    }
    return atTimeIn(d, time, tz);
  }

  // ───────────── Lapor ─────────────

  async report(auth: AuthContext, input: z.infer<typeof ReportIncidentSchema>, meta: RequestMeta) {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const now = new Date();
    const occurredAt = input.occurredDate ? atTimeIn(input.occurredDate, input.occurredTime ?? localParts(now, tz).time, tz) : now;
    if (occurredAt.getTime() > now.getTime() + 5 * 60 * 1000) throw validationFailed('Waktu kejadian tidak boleh di masa depan.', { occurredDate: ['Waktu kejadian di masa depan.'] });
    if (occurredAt.getTime() < now.getTime() - 90 * 86_400_000) throw validationFailed('Kejadian lebih dari 90 hari lalu tidak dapat dilaporkan di sini.', { occurredDate: ['Maksimal 90 hari lalu.'] });
    if (input.buildingId) {
      const b = await this.prisma.building.findFirst({ where: { id: input.buildingId, schoolId: auth.schoolId }, select: { id: true } });
      if (!b) throw validationFailed('Gedung tidak ditemukan.', { buildingId: ['Gedung tidak ditemukan.'] });
      if (input.roomId && !(await this.prisma.room.findFirst({ where: { id: input.roomId, buildingId: input.buildingId }, select: { id: true } })))
        throw validationFailed('Ruang tidak ada di gedung ini.', { roomId: ['Ruang tidak ada di gedung ini.'] });
    }
    const year = todayIn(tz, now).slice(0, 4);
    const triageDueAt = await this.triageDue(this.prisma, auth.schoolId, input.level, now);
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM school WHERE id = ${auth.schoolId}::uuid FOR UPDATE`;
      const n = await tx.securityIncident.count({ where: { schoolId: auth.schoolId, incidentNo: { startsWith: `INS-${year}-` } } });
      const incidentNo = `INS-${year}-${String(n + 1).padStart(4, '0')}`;
      const r = await tx.securityIncident.create({
        data: {
          schoolId: auth.schoolId, incidentNo, category: input.category, level: input.level, occurredAt, buildingId: input.buildingId ?? null, roomId: input.roomId ?? null,
          locationNote: input.locationNote, title: input.title, description: input.description, initialAction: input.initialAction, reportedById: auth.userId, referral: input.referral, triageDueAt,
        },
        include: LIST_INCLUDE,
      });
      await tx.securityIncidentEvent.create({ data: { incidentId: r.id, actorId: auth.userId, action: 'REPORTED', toStatus: 'REPORTED', note: input.referral ? 'Ditandai perlu rujukan keselamatan siswa.' : null } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_incident.report', entityType: 'security_incident', entityId: r.id, requestId: meta.requestId, metadata: { incidentNo, category: input.category, level: input.level, referral: input.referral } }, tx);
      return r;
    }, { timeout: 20000 });
    await this.notifyReported(created, auth.userId, now);
    return { id: created.id, incidentNo: created.incidentNo };
  }

  // ───────────── Daftar dan rincian ─────────────

  async list(auth: AuthContext, q: z.infer<typeof IncidentQuerySchema>): Promise<IncidentListItem[]> {
    const c = await this.ctx(auth);
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const now = new Date();
    const scope: Prisma.SecurityIncidentWhereInput = c.readAll
      ? {}
      : { OR: [{ reportedById: auth.userId }, { handlerUserId: auth.userId }, ...(c.guardBuildings.length ? [{ buildingId: { in: c.guardBuildings }, status: { in: OPEN } }] : [])] };
    const where: Prisma.SecurityIncidentWhereInput = {
      schoolId: auth.schoolId,
      ...scope,
      ...(q.status === 'OPEN' ? { status: { in: OPEN } } : q.status ? { status: q.status } : {}),
      ...(q.level ? { level: q.level } : {}),
      ...(q.category ? { category: q.category } : {}),
      ...(q.buildingId ? { buildingId: q.buildingId } : {}),
      ...(q.referral ? { referral: true } : {}),
      ...(q.overdue ? { status: { in: ['REPORTED', 'REOPENED'] }, triageDueAt: { lt: now } } : {}),
      ...(q.from || q.to ? { occurredAt: { ...(q.from ? { gte: atTimeIn(q.from, '00:00', tz) } : {}), ...(q.to ? { lt: atTimeIn(addDays(q.to, 1), '00:00', tz) } : {}) } } : {}),
    };
    const rows = await this.prisma.securityIncident.findMany({ where, include: LIST_INCLUDE, orderBy: [{ occurredAt: 'desc' }], take: 300 });
    return this.items(rows, auth, c, now);
  }

  private async names(ids: (string | null)[]) {
    const uniq = [...new Set(ids.filter((x): x is string => !!x))];
    const users = uniq.length ? await this.prisma.user.findMany({ where: { id: { in: uniq } }, select: USER_NAME_SELECT }) : [];
    return (id: string | null) => {
      const u = id ? users.find((x) => x.id === id) : null;
      return u ? userName(u) : '—';
    };
  }

  private async items(rows: IncidentRow[], auth: AuthContext, c: Ctx, now = new Date()): Promise<IncidentListItem[]> {
    const name = await this.names(rows.flatMap((r) => [r.reportedById, r.handlerUserId]));
    return rows.map((r) => {
      const restricted = this.restricted(r, auth, c);
      return {
        id: r.id,
        incidentNo: r.incidentNo,
        category: r.category,
        level: r.level,
        status: r.status,
        occurredAt: r.occurredAt.toISOString(),
        reportedAt: r.createdAt.toISOString(),
        building: r.building,
        room: r.room,
        locationNote: r.locationNote,
        title: restricted ? null : r.title,
        referral: r.referral,
        reporter: name(r.reportedById),
        handler: r.handlerUserId ? { userId: r.handlerUserId, name: name(r.handlerUserId) } : null,
        triageDueAt: r.triageDueAt.toISOString(),
        overdue: (r.status === 'REPORTED' || r.status === 'REOPENED') && r.triageDueAt < now,
        restricted,
      };
    });
  }

  async detail(auth: AuthContext, id: string): Promise<IncidentDetail> {
    const { r, c } = await this.load(auth, id);
    const [item] = await this.items([r], auth, c);
    const restricted = item.restricted;
    const today = todayIn(await schoolTz(this.prisma, auth.schoolId));
    const [events, parties, attachments, ticket, alarm] = await Promise.all([
      this.prisma.securityIncidentEvent.findMany({ where: { incidentId: id }, orderBy: { occurredAt: 'asc' } }),
      restricted ? null : this.prisma.securityIncidentParty.findMany({
        where: { incidentId: id },
        orderBy: { createdAt: 'asc' },
        include: {
          student: { select: { person: { select: { fullName: true } }, enrollments: { where: validOn(today), select: { classGroup: { select: { code: true } } }, take: 1 } } },
          employee: { select: { position: true, person: { select: { fullName: true } } } },
          visit: { select: { visitor: { select: { fullName: true, organization: true } } } },
        },
      }),
      restricted ? null : this.prisma.securityIncidentAttachment.findMany({ where: { incidentId: id }, orderBy: { createdAt: 'asc' } }),
      r.maintenanceTicketId ? this.prisma.maintenanceTicket.findUnique({ where: { id: r.maintenanceTicketId }, select: { id: true, ticketNo: true, status: true } }) : null,
      this.prisma.securitySignal.findUnique({ where: { incidentId: id }, select: { id: true, kind: true, occurredAt: true } }),
    ]);
    const name = await this.names([...events.map((e) => e.actorId), ...(attachments ?? []).map((a) => a.uploadedById), ...(parties ?? []).map((p) => p.guardiansNotifiedById)]);
    const guardianCounts = new Map<string, number>();
    if (c.manage) for (const p of parties ?? []) if (p.studentId && !p.guardiansNotifiedAt) guardianCounts.set(p.id, (await this.notifications.attendanceGuardianUserIds(this.prisma, p.studentId)).length);
    const reporter = r.reportedById === auth.userId;
    const handler = r.handlerUserId === auth.userId;
    const open = r.status !== 'RESOLVED';
    const editor = c.manage || reporter || handler;
    return {
      ...item,
      version: r.version,
      description: restricted ? null : r.description,
      initialAction: restricted ? null : r.initialAction,
      resolutionSummary: restricted ? null : r.resolutionSummary,
      triagedAt: r.triagedAt?.toISOString() ?? null,
      resolvedAt: r.resolvedAt?.toISOString() ?? null,
      parties: parties
        ? parties.map((p) => ({
            id: p.id,
            kind: p.kind,
            role: p.role,
            name: p.student?.person.fullName ?? p.employee?.person.fullName ?? p.visit?.visitor.fullName ?? p.name ?? '—',
            detail: p.student ? (p.student.enrollments[0]?.classGroup.code ?? null) : p.employee ? p.employee.position : p.visit ? p.visit.visitor.organization : null,
            note: p.note,
            guardians: p.kind === 'STUDENT'
              ? {
                  notifiedAt: p.guardiansNotifiedAt?.toISOString() ?? null,
                  notifiedBy: p.guardiansNotifiedById ? name(p.guardiansNotifiedById) : null,
                  message: p.guardiansNotice,
                  canNotify: c.manage && !p.guardiansNotifiedAt && (guardianCounts.get(p.id) ?? 0) > 0,
                  recipients: c.manage && !p.guardiansNotifiedAt ? (guardianCounts.get(p.id) ?? 0) : null,
                }
              : null,
          }))
        : null,
      attachments: attachments ? attachments.map((a) => ({ id: a.id, fileName: a.fileName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, uploadedAt: a.createdAt.toISOString(), uploadedBy: name(a.uploadedById) })) : null,
      events: events.map((e) => ({
        id: e.id,
        action: e.action,
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        note: restricted ? null : e.note,
        actor: name(e.actorId),
        at: e.occurredAt.toISOString(),
      })),
      maintenanceTicket: ticket,
      alarm: alarm ? { id: alarm.id, kind: alarm.kind, occurredAt: alarm.occurredAt.toISOString() } : null,
      can: {
        note: open && (c.manage || handler || (reporter && auth.permissions.has('security-incidents:report'))),
        triage: c.manage && open,
        resolve: c.manage && (r.status === 'TRIAGED' || r.status === 'IN_PROGRESS'),
        reopen: c.manage && r.status === 'RESOLVED',
        referral: open && (c.manage || (reporter && !r.referral)),
        parties: open && !restricted && editor,
        attachments: open && !restricted && editor,
        ticket: open && !r.maintenanceTicketId && (c.manage || handler),
        footage: !restricted && (auth.permissions.has('footage:request') || handler),
      },
    };
  }

  // ───────────── Alur status (FR-31.5) ─────────────

  private async bump(tx: Db, id: string, version: number, data: Prisma.SecurityIncidentUncheckedUpdateManyInput) {
    const n = await tx.securityIncident.updateMany({ where: { id, version }, data: { ...data, version: { increment: 1 } } });
    if (!n.count) throw conflict(STALE);
  }

  private assertVersion(r: { version: number }, version: number) {
    if (r.version !== version) throw conflict(STALE);
  }

  async triage(auth: AuthContext, id: string, input: z.infer<typeof TriageIncidentSchema>, meta: RequestMeta) {
    const { r } = await this.load(auth, id);
    this.assertVersion(r, input.version);
    if (r.status === 'RESOLVED') throw conflict('Insiden sudah selesai. Buka kembali lebih dahulu.');
    const handler = await this.prisma.user.findFirst({
      where: { id: input.handlerUserId, status: 'ACTIVE', person: { employee: { schoolId: auth.schoolId, status: 'ACTIVE' } } },
      select: { id: true },
    });
    if (!handler) throw validationFailed('Penangan harus pegawai aktif yang punya akun.', { handlerUserId: ['Pilih penangan lain.'] });
    const now = new Date();
    const toStatus: IncidentStatus = r.status === 'REPORTED' || r.status === 'REOPENED' ? 'TRIAGED' : r.status;
    await this.prisma.$transaction(async (tx) => {
      await this.bump(tx, id, input.version, { status: toStatus, level: input.level, handlerUserId: handler.id, ...(r.triagedAt ? {} : { triagedAt: now }) });
      const changes = [input.level !== r.level ? `Tingkat: ${INCIDENT_LEVEL_LABELS[r.level]} → ${INCIDENT_LEVEL_LABELS[input.level]}.` : null, input.note].filter(Boolean).join(' ');
      await tx.securityIncidentEvent.create({ data: { incidentId: id, actorId: auth.userId, action: 'TRIAGED', fromStatus: r.status, toStatus, note: changes || null } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_incident.triage', entityType: 'security_incident', entityId: id, requestId: meta.requestId, metadata: { level: input.level, handlerUserId: handler.id } }, tx);
    });
    if (handler.id !== r.handlerUserId && handler.id !== auth.userId) {
      await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `security_incident.assigned:${id}:${handler.id}:${r.version + 1}`, eventType: 'security_incident.assigned' }, [
        { recipientId: handler.id, title: `Anda menangani insiden ${r.incidentNo}`, body: `${INCIDENT_CATEGORY_LABELS[r.category]} (${INCIDENT_LEVEL_LABELS[input.level]}), ${incidentLocation(r)}.`, link: `/security/incidents/${id}` },
      ]);
    }
  }

  /** Catatan tindakan. Catatan pertama penangan/koordinator memindahkan ditriase ke ditangani. */
  async note(auth: AuthContext, id: string, version: number, note: string, meta: RequestMeta) {
    const { r, c } = await this.load(auth, id);
    this.assertVersion(r, version);
    const handler = r.handlerUserId === auth.userId;
    const reporter = r.reportedById === auth.userId && auth.permissions.has('security-incidents:report');
    if (!c.manage && !handler && !reporter) throw new ForbiddenException('Hanya pelapor, penangan, atau koordinator yang dapat menambah catatan.');
    if (r.status === 'RESOLVED') throw conflict('Insiden sudah selesai. Buka kembali untuk menambah catatan.');
    const toStatus: IncidentStatus = r.status === 'TRIAGED' && (handler || c.manage) ? 'IN_PROGRESS' : r.status;
    await this.prisma.$transaction(async (tx) => {
      await this.bump(tx, id, version, { status: toStatus });
      await tx.securityIncidentEvent.create({ data: { incidentId: id, actorId: auth.userId, action: 'NOTE', fromStatus: toStatus !== r.status ? r.status : null, toStatus: toStatus !== r.status ? toStatus : null, note } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_incident.note', entityType: 'security_incident', entityId: id, requestId: meta.requestId, metadata: { status: toStatus } }, tx);
    });
  }

  async resolve(auth: AuthContext, id: string, version: number, summary: string, meta: RequestMeta) {
    const { r } = await this.load(auth, id);
    this.assertVersion(r, version);
    if (r.status !== 'TRIAGED' && r.status !== 'IN_PROGRESS') throw conflict('Hanya insiden yang sudah dipilah atau sedang ditangani yang dapat diselesaikan.');
    await this.prisma.$transaction(async (tx) => {
      await this.bump(tx, id, version, { status: 'RESOLVED', resolutionSummary: summary, resolvedAt: new Date() });
      await tx.securityIncidentEvent.create({ data: { incidentId: id, actorId: auth.userId, action: 'RESOLVED', fromStatus: r.status, toStatus: 'RESOLVED', note: summary } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_incident.resolve', entityType: 'security_incident', entityId: id, requestId: meta.requestId }, tx);
    });
    await this.notifyClosed(r, 'resolved', auth.userId, r.version + 1);
  }

  async reopen(auth: AuthContext, id: string, version: number, reason: string, meta: RequestMeta) {
    const { r } = await this.load(auth, id);
    this.assertVersion(r, version);
    if (r.status !== 'RESOLVED') throw conflict('Hanya insiden selesai yang dapat dibuka kembali.');
    const now = new Date();
    const triageDueAt = await this.triageDue(this.prisma, auth.schoolId, r.level, now);
    await this.prisma.$transaction(async (tx) => {
      await this.bump(tx, id, version, { status: 'REOPENED', triageDueAt, triageOverdueNotifiedAt: null });
      await tx.securityIncidentEvent.create({ data: { incidentId: id, actorId: auth.userId, action: 'REOPENED', fromStatus: 'RESOLVED', toStatus: 'REOPENED', note: reason } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_incident.reopen', entityType: 'security_incident', entityId: id, requestId: meta.requestId, metadata: { reason } }, tx);
    });
    await this.notifyClosed(r, 'reopened', auth.userId, r.version + 1);
  }

  /** Tanda rujukan (FR-31.6): pelapor atau koordinator memasang; hanya koordinator mencabut, dengan alasan. */
  async setReferral(auth: AuthContext, id: string, input: z.infer<typeof IncidentReferralSchema>, meta: RequestMeta) {
    const { r, c } = await this.load(auth, id);
    this.assertVersion(r, input.version);
    if (r.referral === input.referral) return;
    if (input.referral && !c.manage && r.reportedById !== auth.userId) throw new ForbiddenException('Hanya pelapor atau koordinator yang dapat menandai rujukan.');
    if (!input.referral && !c.manage) throw new ForbiddenException('Hanya koordinator yang dapat mencabut tanda rujukan.');
    await this.prisma.$transaction(async (tx) => {
      await this.bump(tx, id, input.version, { referral: input.referral });
      await tx.securityIncidentEvent.create({ data: { incidentId: id, actorId: auth.userId, action: input.referral ? 'REFERRAL_SET' : 'REFERRAL_CLEARED', note: input.reason } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: input.referral ? 'security_incident.referral_set' : 'security_incident.referral_clear', entityType: 'security_incident', entityId: id, requestId: meta.requestId, metadata: { reason: input.reason } }, tx);
    });
  }

  // ───────────── Pihak terlibat (FR-31.3) ─────────────

  private async assertEditor(auth: AuthContext, id: string) {
    const { r, c } = await this.load(auth, id);
    if (r.status === 'RESOLVED') throw conflict('Insiden sudah selesai.');
    if (this.restricted(r, auth, c)) throw new NotFoundException('Insiden tidak ditemukan.');
    if (!c.manage && r.reportedById !== auth.userId && r.handlerUserId !== auth.userId) throw new ForbiddenException('Hanya pelapor, penangan, atau koordinator yang dapat mengubah insiden ini.');
    return r;
  }

  async addParty(auth: AuthContext, id: string, input: z.infer<typeof IncidentPartySchema>, meta: RequestMeta) {
    await this.assertEditor(auth, id);
    const s = auth.schoolId;
    if (input.kind === 'STUDENT' && !(await this.prisma.student.findFirst({ where: { id: input.studentId!, schoolId: s }, select: { id: true } }))) throw validationFailed('Siswa tidak ditemukan.', { studentId: ['Siswa tidak ditemukan.'] });
    if (input.kind === 'EMPLOYEE' && !(await this.prisma.employee.findFirst({ where: { id: input.employeeId!, schoolId: s }, select: { id: true } }))) throw validationFailed('Pegawai tidak ditemukan.', { employeeId: ['Pegawai tidak ditemukan.'] });
    if (input.kind === 'VISITOR' && !(await this.prisma.visit.findFirst({ where: { id: input.visitId!, schoolId: s }, select: { id: true } }))) throw validationFailed('Kunjungan tidak ditemukan.', { visitId: ['Kunjungan tidak ditemukan.'] });
    const p = await this.prisma.$transaction(async (tx) => {
      const p = await tx.securityIncidentParty.create({
        data: {
          incidentId: id, kind: input.kind, role: input.role,
          studentId: input.kind === 'STUDENT' ? input.studentId : null,
          employeeId: input.kind === 'EMPLOYEE' ? input.employeeId : null,
          visitId: input.kind === 'VISITOR' ? input.visitId : null,
          name: input.kind === 'OTHER' ? input.name : null,
          note: input.note, createdById: auth.userId,
        },
      });
      await tx.securityIncidentEvent.create({ data: { incidentId: id, actorId: auth.userId, action: 'PARTY_ADDED' } });
      await this.audit.record({ schoolId: s, actorUserId: auth.userId, action: 'security_incident.party_add', entityType: 'security_incident', entityId: id, requestId: meta.requestId, metadata: { partyId: p.id, kind: input.kind, role: input.role } }, tx);
      return p;
    });
    return { id: p.id };
  }

  async removeParty(auth: AuthContext, id: string, partyId: string, meta: RequestMeta) {
    await this.assertEditor(auth, id);
    if (await this.prisma.securityIncidentParty.findFirst({ where: { id: partyId, incidentId: id, guardiansNotifiedAt: { not: null } }, select: { id: true } }))
      throw conflict('Wali siswa ini sudah diberi tahu, sehingga pihak ini tidak dapat dihapus. Tambahkan catatan bila ada kekeliruan.');
    const n = await this.prisma.securityIncidentParty.deleteMany({ where: { id: partyId, incidentId: id } });
    if (!n.count) throw new NotFoundException('Pihak tidak ditemukan.');
    await this.prisma.securityIncidentEvent.create({ data: { incidentId: id, actorId: auth.userId, action: 'PARTY_REMOVED' } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_incident.party_remove', entityType: 'security_incident', entityId: id, requestId: meta.requestId, metadata: { partyId } });
  }

  /** Pilihan pihak: siswa aktif, pegawai aktif, kunjungan 30 hari terakhir. Hanya nama dan kelas/jabatan/instansi. */
  async partyOptions(auth: AuthContext, kind: 'STUDENT' | 'EMPLOYEE' | 'VISITOR', q?: string) {
    if (!auth.permissions.has('security-incidents:report') && !auth.permissions.has('security-incidents:manage')) {
      const assigned = await this.prisma.securityIncident.count({ where: { schoolId: auth.schoolId, handlerUserId: auth.userId, status: { in: OPEN } } });
      if (!assigned) throw new ForbiddenException('Anda tidak berhak mencari pihak terlibat.');
    }
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz);
    if (kind === 'STUDENT') {
      const rows = await this.prisma.student.findMany({
        where: { schoolId: auth.schoolId, status: 'ACTIVE', ...(q ? { OR: [{ person: { fullName: { contains: q, mode: 'insensitive' } } }, { nis: { contains: q } }] } : {}) },
        select: { id: true, person: { select: { fullName: true } }, enrollments: { where: validOn(today), select: { classGroup: { select: { code: true } } }, take: 1 } },
        orderBy: { person: { fullName: 'asc' } },
        take: 30,
      });
      return rows.map((r) => ({ id: r.id, name: r.person.fullName, detail: r.enrollments[0]?.classGroup.code ?? null }));
    }
    if (kind === 'EMPLOYEE') {
      const rows = await this.prisma.employee.findMany({
        where: { schoolId: auth.schoolId, status: 'ACTIVE', ...(q ? { person: { fullName: { contains: q, mode: 'insensitive' } } } : {}) },
        select: { id: true, position: true, person: { select: { fullName: true } } },
        orderBy: { person: { fullName: 'asc' } },
        take: 30,
      });
      return rows.map((r) => ({ id: r.id, name: r.person.fullName, detail: r.position }));
    }
    const rows = await this.prisma.visit.findMany({
      where: { schoolId: auth.schoolId, status: { in: ['INSIDE', 'COMPLETED'] }, plannedStart: { gte: atTimeIn(addDays(today, -30), '00:00', tz) }, ...(q ? { visitor: { fullName: { contains: q, mode: 'insensitive' } } } : {}) },
      select: { id: true, plannedStart: true, visitor: { select: { fullName: true, organization: true } } },
      orderBy: { plannedStart: 'desc' },
      take: 30,
    });
    return rows.map((r) => ({ id: r.id, name: r.visitor.fullName, detail: [r.visitor.organization, localParts(r.plannedStart, tz).date].filter(Boolean).join(', ') }));
  }

  /** Penangan: pegawai aktif yang punya akun aktif. */
  async handlerOptions(auth: AuthContext) {
    const rows = await this.prisma.employee.findMany({
      where: { schoolId: auth.schoolId, status: 'ACTIVE', person: { user: { status: 'ACTIVE' } } },
      select: { position: true, person: { select: { fullName: true, user: { select: { id: true, roles: { select: { role: true } } } } } } },
      orderBy: { person: { fullName: 'asc' } },
    });
    return rows.map((r) => ({ userId: r.person.user!.id, name: r.person.fullName, position: r.position, security: r.person.user!.roles.some((x) => x.role === 'SECURITY') }));
  }

  // ───────────── Bukti (FR-31.4) ─────────────

  async uploadAttachment(auth: AuthContext, id: string, file: UploadedFile | undefined, meta: RequestMeta) {
    await this.assertEditor(auth, id);
    const count = await this.prisma.securityIncidentAttachment.count({ where: { incidentId: id } });
    if (count >= INCIDENT_ATTACHMENT_MAX_FILES) throw validationFailed(`Maksimal ${INCIDENT_ATTACHMENT_MAX_FILES} bukti per insiden.`, { file: ['Batas bukti tercapai.'] });
    const stored = await storePrivateUpload(this.storage, file, INCIDENT_ATTACHMENT_MAX_MB * 1024 * 1024);
    try {
      const a = await this.prisma.$transaction(async (tx) => {
        const a = await tx.securityIncidentAttachment.create({ data: { incidentId: id, ...stored, uploadedById: auth.userId } });
        await tx.securityIncidentEvent.create({ data: { incidentId: id, actorId: auth.userId, action: 'ATTACHMENT_ADDED' } });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_incident.attachment_add', entityType: 'security_incident', entityId: id, requestId: meta.requestId, metadata: { attachmentId: a.id, fileName: stored.fileName, sizeBytes: stored.sizeBytes } }, tx);
        return a;
      });
      return { id: a.id };
    } catch (err) {
      await this.storage.remove(stored.storageKey);
      throw err;
    }
  }

  async openAttachment(auth: AuthContext, attachmentId: string, meta: RequestMeta): Promise<{ stream: Readable; size: number; mimeType: string; fileName: string }> {
    const a = await this.prisma.securityIncidentAttachment.findFirst({ where: { id: attachmentId, incident: { schoolId: auth.schoolId } } });
    if (!a) throw new NotFoundException('Bukti tidak ditemukan.');
    const { r, c } = await this.load(auth, a.incidentId);
    if (this.restricted(r, auth, c)) throw new NotFoundException('Bukti tidak ditemukan.');
    const file = await this.storage.open(a.storageKey).catch(() => {
      throw new NotFoundException('File bukti tidak tersedia.');
    });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_incident.attachment_open', entityType: 'security_incident', entityId: a.incidentId, requestId: meta.requestId, metadata: { attachmentId } });
    return { ...file, mimeType: a.mimeType, fileName: a.fileName };
  }

  // ───────────── Pemberitahuan wali (D16) ─────────────

  /**
   * Koordinator memberi tahu wali (hak lihat kehadiran) siswa yang terlibat. Pesan ditulis koordinator sendiri dan
   * tidak memuat uraian insiden; satu kali per pihak, tercatat di riwayat dan audit.
   */
  async notifyGuardians(auth: AuthContext, id: string, partyId: string, message: string, meta: RequestMeta) {
    const { r, c } = await this.load(auth, id);
    if (!c.manage) throw new ForbiddenException('Hanya koordinator yang dapat memberi tahu wali.');
    const p = await this.prisma.securityIncidentParty.findFirst({ where: { id: partyId, incidentId: id }, include: { student: { select: { person: { select: { fullName: true } } } } } });
    if (!p) throw new NotFoundException('Pihak tidak ditemukan.');
    if (p.kind !== 'STUDENT' || !p.studentId || !p.student) throw conflict('Pemberitahuan wali hanya untuk pihak siswa.');
    if (p.guardiansNotifiedAt) throw conflict('Wali siswa ini sudah diberi tahu.');
    const recipients = await this.notifications.attendanceGuardianUserIds(this.prisma, p.studentId);
    if (!recipients.length) throw conflict('Siswa ini belum punya wali terverifikasi yang memiliki akun. Hubungi wali lewat telepon.');
    const student = p.student.person.fullName;
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.securityIncidentParty.updateMany({ where: { id: partyId, guardiansNotifiedAt: null }, data: { guardiansNotifiedAt: now, guardiansNotifiedById: auth.userId, guardiansNotice: message } });
      if (!n.count) throw conflict('Wali siswa ini sudah diberi tahu.');
      await tx.securityIncidentEvent.create({ data: { incidentId: id, actorId: auth.userId, action: 'NOTE', note: `Wali ${student} diberi tahu (${recipients.length} akun).` } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'security_incident.guardians_notified', entityType: 'security_incident', entityId: id, requestId: meta.requestId, metadata: { partyId, studentId: p.studentId, recipients: recipients.length } }, tx);
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `security_incident.guardians:${partyId}`, eventType: 'security_incident.guardians' },
        recipients.map((u) => ({ recipientId: u, title: `Pemberitahuan sekolah tentang ${student}`, body: message, link: null })));
    });
    return { recipients: recipients.length, incidentNo: r.incidentNo };
  }

  // ───────────── Tiket perbaikan (FR-31.7) ─────────────

  async createTicket(auth: AuthContext, id: string, version: number, roomId: string | null | undefined, meta: RequestMeta) {
    const { r, c } = await this.load(auth, id);
    this.assertVersion(r, version);
    if (!c.manage && r.handlerUserId !== auth.userId) throw new ForbiddenException('Hanya koordinator atau penangan yang dapat membuat tiket perbaikan.');
    if (r.status === 'RESOLVED') throw conflict('Insiden sudah selesai.');
    if (r.maintenanceTicketId) throw conflict('Insiden ini sudah punya tiket perbaikan.');
    const room = roomId ?? r.roomId;
    if (!room) throw validationFailed('Pilih ruang untuk tiket perbaikan.', { roomId: ['Pilih ruang.'] });
    const description = r.referral ? `Kerusakan terkait insiden ${r.incidentNo}. Rincian di insiden (dibatasi).` : `Dari insiden ${r.incidentNo}: ${r.description}`.slice(0, 2000);
    const t = await this.maintenance.report(auth, { roomId: room, assetId: null, title: `Insiden ${r.incidentNo}: ${r.title}`.slice(0, 120), description, roomUnsafe: false }, meta);
    await this.prisma.$transaction(async (tx) => {
      await this.bump(tx, id, version, { maintenanceTicketId: t.id });
      await tx.securityIncidentEvent.create({ data: { incidentId: id, actorId: auth.userId, action: 'TICKET_CREATED', note: `Tiket perbaikan ${t.ticketNo}.` } });
    });
    return t;
  }

  // ───────────── Notifikasi (E34) dan job ─────────────

  /** FR-34.1: koordinator; tinggi/darurat juga Manajemen dan petugas bertugas di gedung itu. Tanpa uraian/nama pihak. */
  private async notifyReported(r: IncidentRow, reporterId: string, now: Date) {
    const ids = new Set((await this.duty.coordinators(this.prisma, r.schoolId)));
    if (r.level === 'HIGH' || r.level === 'EMERGENCY') {
      for (const u of await usersWithRoles(this.prisma, r.schoolId, ['MANAGEMENT'])) ids.add(u.id);
      if (r.buildingId) for (const u of await this.duty.guardsOnDuty(this.prisma, r.schoolId, { buildingId: r.buildingId }, now)) ids.add(u);
    }
    ids.delete(reporterId);
    if (!ids.size) return;
    const urgent = r.level === 'HIGH' || r.level === 'EMERGENCY';
    await this.notifications.emit(null, { schoolId: r.schoolId, sourceEventId: `security_incident.reported:${r.id}`, eventType: 'security_incident.reported' },
      [...ids].map((recipientId) => ({
        recipientId,
        title: `${urgent ? 'Insiden ' + INCIDENT_LEVEL_LABELS[r.level].toLowerCase() : 'Insiden baru'} ${r.incidentNo}: ${INCIDENT_CATEGORY_LABELS[r.category]}`,
        body: `Tingkat ${INCIDENT_LEVEL_LABELS[r.level]}. Lokasi: ${incidentLocation(r)}.`,
        link: `/security/incidents/${r.id}`,
      })));
  }

  /** FR-34.4: pelapor dan penangan. */
  private async notifyClosed(r: IncidentRow, kind: 'resolved' | 'reopened', actorId: string, version: number) {
    const ids = [...new Set([r.reportedById, r.handlerUserId].filter((x): x is string => !!x && x !== actorId))];
    if (!ids.length) return;
    await this.notifications.emit(null, { schoolId: r.schoolId, sourceEventId: `security_incident.${kind}:${r.id}:${version}`, eventType: `security_incident.${kind}` },
      ids.map((recipientId) => ({
        recipientId,
        title: kind === 'resolved' ? `Insiden ${r.incidentNo} selesai` : `Insiden ${r.incidentNo} dibuka kembali`,
        body: `${INCIDENT_CATEGORY_LABELS[r.category]}, ${incidentLocation(r)}.`,
        link: `/security/incidents/${r.id}`,
      })));
  }

  /** FR-34.3: insiden belum ditriase melewati target → koordinator, sekali per target. */
  async sweep(schoolId: string, now = new Date()) {
    const rows = await this.prisma.securityIncident.findMany({
      where: { schoolId, status: { in: ['REPORTED', 'REOPENED'] }, triageDueAt: { lt: now }, triageOverdueNotifiedAt: null },
      include: LIST_INCLUDE,
    });
    if (!rows.length) return { triageOverdue: 0 };
    const ids = await this.duty.coordinators(this.prisma, schoolId);
    for (const r of rows) {
      await this.notifications.emit(null, { schoolId, sourceEventId: `security_incident.triage_overdue:${r.id}:${r.triageDueAt.getTime()}`, eventType: 'security_incident.triage_overdue' },
        ids.map((recipientId) => ({ recipientId, title: `Insiden ${r.incidentNo} belum dipilah`, body: `${INCIDENT_CATEGORY_LABELS[r.category]} (${INCIDENT_LEVEL_LABELS[r.level]}), ${incidentLocation(r)}. Target pemilahan sudah lewat.`, link: `/security/incidents/${r.id}` })));
      await this.prisma.securityIncident.update({ where: { id: r.id }, data: { triageOverdueNotifiedAt: now } });
    }
    return { triageOverdue: rows.length };
  }

  // ───────────── Angka beranda (FR-34.6–34.8) ─────────────

  async counts(auth: AuthContext, now = new Date()) {
    const c = await this.ctx(auth);
    const s = auth.schoolId;
    if (c.readAll) {
      const [byLevel, untriaged, overdue] = await Promise.all([
        this.prisma.securityIncident.groupBy({ by: ['level'], where: { schoolId: s, status: { in: OPEN } }, _count: true }),
        this.prisma.securityIncident.count({ where: { schoolId: s, status: { in: ['REPORTED', 'REOPENED'] } } }),
        this.prisma.securityIncident.count({ where: { schoolId: s, status: { in: ['REPORTED', 'REOPENED'] }, triageDueAt: { lt: now } } }),
      ]);
      const lv = (l: IncidentLevel) => byLevel.find((x) => x.level === l)?._count ?? 0;
      return { open: byLevel.reduce((a, x) => a + x._count, 0), untriaged, overdue, urgentOpen: lv('HIGH') + lv('EMERGENCY'), byLevel: { LOW: lv('LOW'), MEDIUM: lv('MEDIUM'), HIGH: lv('HIGH'), EMERGENCY: lv('EMERGENCY') }, assignedToMe: 0 };
    }
    const [open, assignedToMe] = await Promise.all([
      c.guardBuildings.length ? this.prisma.securityIncident.count({ where: { schoolId: s, status: { in: OPEN }, buildingId: { in: c.guardBuildings } } }) : 0,
      this.prisma.securityIncident.count({ where: { schoolId: s, status: { in: OPEN }, handlerUserId: auth.userId } }),
    ]);
    return { open, untriaged: 0, overdue: 0, urgentOpen: 0, byLevel: null, assignedToMe };
  }
}
