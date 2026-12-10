import { Injectable, NotFoundException } from '@nestjs/common';
import { HEALTH_NOTIFY_OUTCOMES, HEALTH_OUTCOME_LABELS, type HealthCloseSchema, type HealthStudentOption, type HealthVisitSchema, type HealthVisitUpdateSchema, type HealthVisitView } from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, localParts, todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { schoolTz } from '../services/service-helpers.js';
import { classCodes, userNames } from './safety-helpers.js';

const STALE = 'Kunjungan ini baru saja diubah. Muat ulang halaman lalu coba lagi.';
const INCLUDE = { student: { select: { id: true, person: { select: { fullName: true } } } } } satisfies Prisma.HealthVisitInclude;
type Row = Prisma.HealthVisitGetPayload<{ include: typeof INCLUDE }>;

/**
 * Kunjungan UKS (PRD R4d E39, ADR 0012). Hanya petugas UKS yang membaca keluhan dan tindakan. Wali otomatis diberi
 * tahu bila siswa dipulangkan atau dirujuk, tanpa keluhan atau tindakan di notifikasi.
 */
@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private async views(auth: AuthContext, rows: Row[]): Promise<HealthVisitView[]> {
    const codes = await classCodes(this.prisma, auth.schoolId, rows.map((r) => r.studentId));
    const name = await userNames(this.prisma, rows.map((r) => r.recordedById));
    const guardians = new Map<string, number>();
    for (const id of new Set(rows.map((r) => r.studentId))) guardians.set(id, (await this.notifications.attendanceGuardianUserIds(this.prisma, id)).length);
    return rows.map((r) => ({
      id: r.id, student: { id: r.student.id, name: r.student.person.fullName, classCode: codes.get(r.studentId) ?? null }, arrivedAt: r.arrivedAt.toISOString(), complaint: r.complaint,
      complaintNote: r.complaintNote, actionNote: r.actionNote, outcome: r.outcome, referralTarget: r.referralTarget, leftAt: r.leftAt?.toISOString() ?? null, recordedBy: name(r.recordedById),
      guardianNotifiedAt: r.guardianNotifiedAt?.toISOString() ?? null, guardianAccounts: guardians.get(r.studentId) ?? 0, version: r.version,
    }));
  }

  /** Kunjungan pada tanggal (default hari ini) ditambah siswa yang masih di UKS (FR-39.3). */
  async list(auth: AuthContext, date?: string, studentId?: string, now = new Date()) {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    if (studentId) {
      const rows = await this.prisma.healthVisit.findMany({ where: { schoolId: auth.schoolId, studentId }, include: INCLUDE, orderBy: { arrivedAt: 'desc' }, take: 50 });
      return { date: null, inUks: [], visits: await this.views(auth, rows) };
    }
    const d = date ?? todayIn(tz, now);
    const start = atTimeIn(d, '00:00', tz);
    const end = atTimeIn(addDays(d, 1), '00:00', tz);
    const [inUks, visits] = await Promise.all([
      this.prisma.healthVisit.findMany({ where: { schoolId: auth.schoolId, leftAt: null }, include: INCLUDE, orderBy: { arrivedAt: 'asc' } }),
      this.prisma.healthVisit.findMany({ where: { schoolId: auth.schoolId, arrivedAt: { gte: start, lt: end }, leftAt: { not: null } }, include: INCLUDE, orderBy: { arrivedAt: 'desc' } }),
    ]);
    return { date: d, inUks: await this.views(auth, inUks), visits: await this.views(auth, visits) };
  }

  async studentOptions(auth: AuthContext, q?: string): Promise<HealthStudentOption[]> {
    const term = q?.trim();
    if (!term || term.length < 2) return [];
    const rows = await this.prisma.student.findMany({
      where: { schoolId: auth.schoolId, status: 'ACTIVE', OR: [{ person: { fullName: { contains: term, mode: 'insensitive' } } }, { nis: { startsWith: term } }] },
      select: { id: true, nis: true, person: { select: { fullName: true } } },
      orderBy: { person: { fullName: 'asc' } },
      take: 20,
    });
    const codes = await classCodes(this.prisma, auth.schoolId, rows.map((r) => r.id));
    return rows.map((r) => ({ id: r.id, name: r.person.fullName, nis: r.nis, classCode: codes.get(r.id) ?? null }));
  }

  /** Rincian kunjungan: pembukaan diaudit (D18). */
  async detail(auth: AuthContext, id: string, meta: RequestMeta) {
    const r = await this.prisma.healthVisit.findFirst({ where: { id, schoolId: auth.schoolId }, include: INCLUDE });
    if (!r) throw new NotFoundException('Kunjungan tidak ditemukan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'health_visit.open', entityType: 'health_visit', entityId: id, requestId: meta.requestId });
    const [view] = await this.views(auth, [r]);
    const history = await this.prisma.healthVisit.findMany({ where: { studentId: r.studentId, id: { not: id } }, select: { id: true, arrivedAt: true, complaint: true, outcome: true }, orderBy: { arrivedAt: 'desc' }, take: 10 });
    return { ...view, history: history.map((h) => ({ id: h.id, arrivedAt: h.arrivedAt.toISOString(), complaint: h.complaint, outcome: h.outcome })) };
  }

  async create(auth: AuthContext, input: z.infer<typeof HealthVisitSchema>, meta: RequestMeta) {
    const s = await this.prisma.student.findFirst({ where: { id: input.studentId, schoolId: auth.schoolId }, select: { id: true } });
    if (!s) throw validationFailed('Siswa tidak ditemukan.', { studentId: ['Pilih siswa dari daftar.'] });
    const open = await this.prisma.healthVisit.findFirst({ where: { studentId: s.id, leftAt: null }, select: { id: true } });
    if (open) throw conflict('Siswa ini masih tercatat di ruang kesehatan. Selesaikan kunjungan sebelumnya dulu.');
    const now = new Date();
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const arrivedAt = input.arrivedTime ? atTimeIn(localParts(now, tz).date, input.arrivedTime, tz) : now;
    if (arrivedAt.getTime() > now.getTime() + 60_000) throw validationFailed('Waktu datang tidak boleh di masa depan.', { arrivedTime: ['Isi jam yang sudah lewat.'] });
    const v = await this.prisma.$transaction(async (tx) => {
      const v = await tx.healthVisit.create({ data: { schoolId: auth.schoolId, studentId: s.id, arrivedAt, complaint: input.complaint, complaintNote: input.complaintNote, actionNote: input.actionNote, recordedById: auth.userId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'health_visit.create', entityType: 'health_visit', entityId: v.id, requestId: meta.requestId, metadata: { studentId: s.id, complaint: input.complaint } }, tx);
      return v;
    });
    return { id: v.id };
  }

  async update(auth: AuthContext, id: string, input: z.infer<typeof HealthVisitUpdateSchema>, meta: RequestMeta) {
    const r = await this.prisma.healthVisit.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!r) throw new NotFoundException('Kunjungan tidak ditemukan.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.healthVisit.updateMany({ where: { id, version: input.version }, data: { complaintNote: input.complaintNote, actionNote: input.actionNote, version: { increment: 1 } } });
      if (!n.count) throw conflict(STALE);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'health_visit.update', entityType: 'health_visit', entityId: id, requestId: meta.requestId }, tx);
    });
  }

  /** Selesaikan kunjungan (FR-39.2). Dipulangkan/dirujuk → wali otomatis diberi tahu; hasil lain bila diminta. */
  async close(auth: AuthContext, id: string, input: z.infer<typeof HealthCloseSchema>, meta: RequestMeta) {
    const r = await this.prisma.healthVisit.findFirst({ where: { id, schoolId: auth.schoolId }, include: INCLUDE });
    if (!r) throw new NotFoundException('Kunjungan tidak ditemukan.');
    if (r.leftAt) throw conflict('Kunjungan ini sudah selesai.');
    const notify = HEALTH_NOTIFY_OUTCOMES.includes(input.outcome) || input.notifyGuardian;
    const recipients = notify ? await this.notifications.attendanceGuardianUserIds(this.prisma, r.studentId) : [];
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.healthVisit.updateMany({
        where: { id, version: input.version, leftAt: null },
        data: { outcome: input.outcome, referralTarget: input.outcome === 'REFERRED' ? input.referralTarget : null, ...(input.actionNote ? { actionNote: input.actionNote } : {}), leftAt: now, closedById: auth.userId, guardianNotifiedAt: recipients.length ? now : null, version: { increment: 1 } },
      });
      if (!n.count) throw conflict(STALE);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'health_visit.close', entityType: 'health_visit', entityId: id, requestId: meta.requestId, metadata: { outcome: input.outcome, guardianRecipients: recipients.length } }, tx);
      if (recipients.length) {
        const name = r.student.person.fullName;
        const body =
          input.outcome === 'SENT_HOME' ? `${name} perlu dijemput dari sekolah. Silakan hubungi sekolah untuk mengatur penjemputan.`
          : input.outcome === 'REFERRED' ? `${name} dirujuk ke ${input.referralTarget}. Silakan hubungi sekolah untuk informasi lebih lanjut.`
          : `${name} berkunjung ke ruang kesehatan hari ini; hasil: ${HEALTH_OUTCOME_LABELS[input.outcome].toLowerCase()}.`;
        // Tanpa keluhan atau tindakan (D18).
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `health_visit.guardians:${id}`, eventType: 'health_visit.guardians' },
          recipients.map((recipientId) => ({ recipientId, title: `Ruang kesehatan: ${name} ${HEALTH_OUTCOME_LABELS[input.outcome].toLowerCase()}`, body, link: null })));
      }
    });
    return { guardianRecipients: recipients.length };
  }

  async counts(auth: AuthContext, now = new Date()) {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const d = todayIn(tz, now);
    const [inUks, today] = await Promise.all([
      this.prisma.healthVisit.count({ where: { schoolId: auth.schoolId, leftAt: null } }),
      this.prisma.healthVisit.count({ where: { schoolId: auth.schoolId, arrivedAt: { gte: atTimeIn(d, '00:00', tz), lt: atTimeIn(addDays(d, 1), '00:00', tz) } } }),
    ]);
    return { inUks, today };
  }
}
