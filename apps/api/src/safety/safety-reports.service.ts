import type { Readable } from 'node:stream';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  SAFETY_ATTACHMENT_MAX_FILES,
  SAFETY_ATTACHMENT_MAX_MB,
  SAFETY_CATEGORY_LABELS,
  SAFETY_TRIAGE_FAST_MINUTES,
  SAFETY_URGENCY_LABELS,
  type CreateSafetyReportSchema,
  type MySafetyReportDetail,
  type MySafetyReportItem,
  type ReporterStatus,
  type SafetyEmployeeOption,
  type SafetyHelp,
  type SafetyReportForTriage,
  type SafetySettingSchema,
  type SafetySettingView,
  type SafetyTriageItem,
  type SafetyTriageSchema,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { ScopeService } from '../academics/scope.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, isoDayOfWeek, localParts } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { UploadedFile } from '../documents/documents.service.js';
import { storePrivateUpload } from '../documents/private-upload.js';
import { StorageService } from '../documents/storage.service.js';
import type { SafetyCaseStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type Db, isUniqueViolation, schoolTz } from '../services/service-helpers.js';
import { holidayDates } from '../staff/staff-calendar.js';
import { activeUsersWithRoles, classCodes, DRILL_ROLES, mentionedUserIds, userNames } from './safety-helpers.js';

const NOT_FOUND = 'Laporan tidak ditemukan.';
const STALE = 'Laporan ini baru saja diubah orang lain. Muat ulang halaman lalu coba lagi.';

/** Hak akses kasus untuk pengguna: penanggung jawab, anggota aktif, atau akses darurat yang masih berlaku. */
export async function caseAccess(db: Db, caseId: string, userId: string, now = new Date()): Promise<{ access: 'OWNER' | 'MEMBER' | 'GRANT'; grantExpiresAt: Date | null } | null> {
  const c = await db.safetyCase.findUnique({ where: { id: caseId }, select: { ownerUserId: true } });
  if (!c) return null;
  if (c.ownerUserId === userId) return { access: 'OWNER', grantExpiresAt: null };
  const m = await db.safetyCaseMember.findFirst({ where: { caseId, userId, OR: [{ endAt: null }, { endAt: { gt: now } }] }, select: { id: true } });
  if (m) return { access: 'MEMBER', grantExpiresAt: null };
  const g = await db.safetyAccessGrant.findFirst({ where: { caseId, userId, expiresAt: { gt: now } }, orderBy: { expiresAt: 'desc' }, select: { expiresAt: true } });
  return g ? { access: 'GRANT', grantExpiresAt: g.expiresAt } : null;
}

/** Status aman untuk pelapor (D18). */
export function reporterStatus(r: { status: 'RECEIVED' | 'CASE_OPENED' | 'OUT_OF_SCOPE'; infoRequestedAt: Date | null; case: { status: SafetyCaseStatus } | null }): ReporterStatus {
  if (r.status === 'OUT_OF_SCOPE') return 'DONE';
  if (r.status === 'RECEIVED') return 'RECEIVED';
  if (r.case?.status === 'CLOSED') return 'DONE';
  return r.infoRequestedAt ? 'NEED_INFO' : 'HANDLING';
}

/**
 * Laporan keselamatan dan triase (PRD R4d E36–E37, ADR 0012). Isi laporan hanya terbaca pelapor, konselor penerima
 * (sebelum triase), dan tim kasus; pegawai yang disebut dikecualikan dari notifikasi, antrean, dan tim.
 */
@Injectable()
export class SafetyReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
    private readonly scope: ScopeService,
  ) {}

  // ───────────── Pengaturan dan Bantuan ─────────────

  async setting(schoolId: string): Promise<SafetySettingView> {
    const s = await this.prisma.safetySetting.findUnique({ where: { schoolId } });
    return { sosEnabled: s?.sosEnabled ?? false, helpContacts: s?.helpContacts ?? null, updatedAt: s?.updatedAt.toISOString() ?? null };
  }

  async saveSetting(auth: AuthContext, input: z.infer<typeof SafetySettingSchema>, meta: RequestMeta) {
    const before = await this.setting(auth.schoolId);
    await this.prisma.$transaction(async (tx) => {
      await tx.safetySetting.upsert({ where: { schoolId: auth.schoolId }, create: { schoolId: auth.schoolId, sosEnabled: input.sosEnabled, helpContacts: input.helpContacts, updatedById: auth.userId }, update: { sosEnabled: input.sosEnabled, helpContacts: input.helpContacts, updatedById: auth.userId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_setting.update', entityType: 'safety_setting', entityId: auth.schoolId, requestId: meta.requestId, metadata: { sosEnabled: { from: before.sosEnabled, to: input.sosEnabled }, helpContactsChanged: before.helpContacts !== input.helpContacts } }, tx);
    });
    return this.setting(auth.schoolId);
  }

  async help(auth: AuthContext): Promise<SafetyHelp> {
    const s = await this.setting(auth.schoolId);
    const counselors = await activeUsersWithRoles(this.prisma, auth.schoolId, ['COUNSELOR']);
    let studentIds: string[] = [];
    if (auth.activeRole === 'STUDENT') {
      const me = await this.scope.student(auth);
      studentIds = me ? [me.id] : [];
    } else if (auth.activeRole === 'GUARDIAN') {
      studentIds = await this.scope.guardianChildIds(auth, 'attendance');
    }
    const [students, codes, buildings] = await Promise.all([
      studentIds.length ? this.prisma.student.findMany({ where: { id: { in: studentIds } }, select: { id: true, person: { select: { fullName: true } } } }) : [],
      classCodes(this.prisma, auth.schoolId, studentIds),
      this.prisma.building.findMany({ where: { schoolId: auth.schoolId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    return {
      sosEnabled: s.sosEnabled,
      helpContacts: s.helpContacts,
      canSendSos: s.sosEnabled && auth.permissions.has('sos:send'),
      canSendDrill: DRILL_ROLES.includes(auth.activeRole),
      canReport: auth.permissions.has('safety:report'),
      counselors: counselors.map((c) => c.name),
      students: students.map((x) => ({ id: x.id, name: x.person.fullName, classCode: codes.get(x.id) ?? null })),
      buildings,
    };
  }

  /** Pegawai yang dapat disebut pelapor (opsional). */
  async employeeOptions(auth: AuthContext, q?: string): Promise<SafetyEmployeeOption[]> {
    const rows = await this.prisma.employee.findMany({
      where: { schoolId: auth.schoolId, status: 'ACTIVE', ...(q ? { person: { fullName: { contains: q, mode: 'insensitive' } } } : {}) },
      select: { id: true, position: true, person: { select: { fullName: true } } },
      orderBy: { person: { fullName: 'asc' } },
      take: 30,
    });
    return rows.map((e) => ({ id: e.id, name: e.person.fullName, position: e.position || null }));
  }

  /** Siswa yang dapat dipilih pegawai pelapor. */
  async studentOptions(auth: AuthContext, q?: string) {
    if (auth.activeRole === 'STUDENT' || auth.activeRole === 'GUARDIAN') throw new ForbiddenException('Pilihan siswa hanya untuk pegawai.');
    const term = q?.trim();
    const rows = await this.prisma.student.findMany({
      where: { schoolId: auth.schoolId, status: 'ACTIVE', ...(term ? { OR: [{ person: { fullName: { contains: term, mode: 'insensitive' } } }, { nis: { startsWith: term } }] } : {}) },
      select: { id: true, nis: true, person: { select: { fullName: true } } },
      orderBy: { person: { fullName: 'asc' } },
      take: 20,
    });
    const codes = await classCodes(this.prisma, auth.schoolId, rows.map((r) => r.id));
    return rows.map((r) => ({ id: r.id, name: r.person.fullName, nis: r.nis, classCode: codes.get(r.id) ?? null }));
  }

  // ───────────── Target triase ─────────────

  /** 15 menit bila ada bahaya sekarang, selain itu 1 hari sekolah (Senin–Jumat di luar libur). */
  async triageDue(db: Db, schoolId: string, dangerNow: boolean, from: Date) {
    if (dangerNow) return new Date(from.getTime() + SAFETY_TRIAGE_FAST_MINUTES * 60_000);
    const tz = await schoolTz(db, schoolId);
    const { date, time } = localParts(from, tz);
    const holidays = await holidayDates(db, schoolId, date, addDays(date, 60), ['ALL', 'STAFF']);
    let d = addDays(date, 1);
    while (isoDayOfWeek(d) > 5 || holidays.has(d)) d = addDays(d, 1);
    return atTimeIn(d, time, tz);
  }

  // ───────────── Buat laporan (FR-36.2–36.3) ─────────────

  private async resolveStudent(auth: AuthContext, studentId: string | null | undefined) {
    if (!studentId) return null;
    if (auth.activeRole === 'STUDENT') {
      const me = await this.scope.student(auth);
      if (!me || me.id !== studentId) throw validationFailed('Siswa tidak valid.', { studentId: ['Siswa hanya dapat memilih dirinya sendiri.'] });
      return studentId;
    }
    if (auth.activeRole === 'GUARDIAN') {
      const ids = await this.scope.guardianChildIds(auth, 'attendance');
      if (!ids.includes(studentId)) throw validationFailed('Siswa tidak valid.', { studentId: ['Pilih anak Anda.'] });
      return studentId;
    }
    const s = await this.prisma.student.findFirst({ where: { id: studentId, schoolId: auth.schoolId }, select: { id: true } });
    if (!s) throw validationFailed('Siswa tidak ditemukan.', { studentId: ['Siswa tidak ditemukan.'] });
    return s.id;
  }

  async create(auth: AuthContext, input: z.infer<typeof CreateSafetyReportSchema>, meta: RequestMeta) {
    const existing = await this.prisma.safetyReport.findUnique({ where: { reporterUserId_idempotencyKey: { reporterUserId: auth.userId, idempotencyKey: input.idempotencyKey } } });
    if (existing) return this.receipt(existing);
    const studentId = await this.resolveStudent(auth, input.studentId);
    const mentionIds = [...new Set(input.mentionEmployeeIds)];
    if (mentionIds.length) {
      const n = await this.prisma.employee.count({ where: { id: { in: mentionIds }, schoolId: auth.schoolId } });
      if (n !== mentionIds.length) throw validationFailed('Pegawai yang disebut tidak ditemukan.', { mentionEmployeeIds: ['Pilih dari daftar pegawai.'] });
    }
    const now = new Date();
    const year = localParts(now, await schoolTz(this.prisma, auth.schoolId)).date.slice(0, 4);
    const triageDueAt = await this.triageDue(this.prisma, auth.schoolId, input.dangerNow, now);
    let created;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM school WHERE id = ${auth.schoolId}::uuid FOR UPDATE`;
        const n = await tx.safetyReport.count({ where: { schoolId: auth.schoolId, reportNo: { startsWith: `LK-${year}-` } } });
        const reportNo = `LK-${year}-${String(n + 1).padStart(4, '0')}`;
        const r = await tx.safetyReport.create({
          data: {
            schoolId: auth.schoolId, reportNo, category: input.category, narrative: input.narrative, whenText: input.whenText, placeText: input.placeText, dangerNow: input.dangerNow,
            identityMode: input.identityMode, contactMode: input.contactMode, reporterUserId: auth.userId, reporterRole: auth.activeRole, studentId, triageDueAt, idempotencyKey: input.idempotencyKey,
            mentions: { create: mentionIds.map((employeeId) => ({ employeeId })) },
          },
        });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_report.create', entityType: 'safety_report', entityId: r.id, requestId: meta.requestId, metadata: { reportNo, dangerNow: input.dangerNow, mentions: mentionIds.length } }, tx);
        return r;
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const again = await this.prisma.safetyReport.findUnique({ where: { reporterUserId_idempotencyKey: { reporterUserId: auth.userId, idempotencyKey: input.idempotencyKey } } });
      if (!again) throw err;
      return this.receipt(again);
    }
    await this.notifyNew(created);
    return this.receipt(created);
  }

  private async receipt(r: { id: string; reportNo: string; createdAt: Date; dangerNow: boolean; schoolId: string }) {
    const s = await this.setting(r.schoolId);
    return { id: r.id, reportNo: r.reportNo, createdAt: r.createdAt.toISOString(), dangerNow: r.dangerNow, helpContacts: s.helpContacts };
  }

  /** Penerima laporan: konselor yang tidak disebut; bila semua disebut, kepala sekolah yang tidak disebut. */
  async recipients(db: Db, schoolId: string, reportId: string) {
    const excluded = await mentionedUserIds(db, reportId);
    const counselors = (await activeUsersWithRoles(db, schoolId, ['COUNSELOR'])).filter((u) => !excluded.has(u.id));
    if (counselors.length) return { ids: counselors.map((u) => u.id), toManagement: false, excluded };
    const mgmt = (await activeUsersWithRoles(db, schoolId, ['MANAGEMENT'])).filter((u) => !excluded.has(u.id));
    return { ids: mgmt.map((u) => u.id), toManagement: true, excluded };
  }

  private async notifyNew(r: { id: string; schoolId: string; reportNo: string; category: keyof typeof SAFETY_CATEGORY_LABELS; dangerNow: boolean; reporterUserId: string }) {
    const { ids, toManagement } = await this.recipients(this.prisma, r.schoolId, r.id);
    await this.notifications.emit(null, { schoolId: r.schoolId, sourceEventId: `safety_report.created:${r.id}`, eventType: 'safety_report.created' },
      ids.filter((u) => u !== r.reporterUserId).map((recipientId) => ({
        recipientId,
        title: `${r.dangerNow ? 'MENDESAK: laporan keselamatan' : 'Laporan keselamatan baru'} ${r.reportNo}`,
        body: `${SAFETY_CATEGORY_LABELS[r.category]}.${r.dangerNow ? ` Pelapor menyatakan ada bahaya sekarang; target pemilahan ${SAFETY_TRIAGE_FAST_MINUTES} menit.` : ''}${toManagement ? ' Diteruskan ke kepala sekolah karena semua konselor disebut dalam laporan.' : ''} Buka antrean pemilahan.`,
        link: `/safety/triage/${r.id}`,
      })));
  }

  // ───────────── Laporan saya (FR-36.4) ─────────────

  async mine(auth: AuthContext): Promise<MySafetyReportItem[]> {
    const rows = await this.prisma.safetyReport.findMany({ where: { schoolId: auth.schoolId, reporterUserId: auth.userId }, select: { id: true, reportNo: true, category: true, status: true, infoRequestedAt: true, createdAt: true, case: { select: { status: true } } }, orderBy: { createdAt: 'desc' } });
    return rows.map((r) => ({ id: r.id, reportNo: r.reportNo, category: r.category, status: reporterStatus(r), createdAt: r.createdAt.toISOString() }));
  }

  private async loadMine(auth: AuthContext, id: string) {
    const r = await this.prisma.safetyReport.findFirst({ where: { id, schoolId: auth.schoolId, reporterUserId: auth.userId }, include: { case: { select: { id: true, status: true, ownerUserId: true } } } });
    if (!r) throw new NotFoundException(NOT_FOUND);
    return r;
  }

  async myDetail(auth: AuthContext, id: string): Promise<MySafetyReportDetail> {
    const r = await this.loadMine(auth, id);
    const [messages, attachments, student, setting] = await Promise.all([
      this.prisma.safetyMessage.findMany({ where: { reportId: id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.safetyAttachment.findMany({ where: { reportId: id }, orderBy: { createdAt: 'asc' } }),
      r.studentId ? this.prisma.student.findUnique({ where: { id: r.studentId }, select: { person: { select: { fullName: true } } } }) : null,
      this.setting(auth.schoolId),
    ]);
    const name = await userNames(this.prisma, [r.case?.ownerUserId]);
    const status = reporterStatus(r);
    return {
      id: r.id, reportNo: r.reportNo, category: r.category, status, createdAt: r.createdAt.toISOString(), narrative: r.narrative, whenText: r.whenText, placeText: r.placeText, dangerNow: r.dangerNow,
      identityMode: r.identityMode, contactMode: r.contactMode, student: student?.person.fullName ?? null, handlerName: r.case ? name(r.case.ownerUserId) : null,
      outOfScopeReason: r.status === 'OUT_OF_SCOPE' ? r.outOfScopeReason : null,
      // Pelapor hanya melihat nama penanggung jawab, bukan petugas lain (D18).
      messages: messages.map((m) => ({ id: m.id, fromReporter: m.fromReporter, authorName: m.fromReporter ? 'Anda' : r.case ? name(r.case.ownerUserId) : 'Konselor', body: m.body, requestsInfo: m.requestsInfo, createdAt: m.createdAt.toISOString() })),
      attachments: attachments.map((a) => ({ id: a.id, fileName: a.fileName, sizeBytes: a.sizeBytes, createdAt: a.createdAt.toISOString() })),
      canAttach: status !== 'DONE' && attachments.length < SAFETY_ATTACHMENT_MAX_FILES,
      canReply: status !== 'DONE',
      helpContacts: setting.helpContacts,
    };
  }

  async reply(auth: AuthContext, id: string, body: string, meta: RequestMeta) {
    const r = await this.loadMine(auth, id);
    if (reporterStatus(r) === 'DONE') throw conflict('Laporan ini sudah selesai. Buat laporan baru bila ada kejadian lain.');
    await this.prisma.$transaction(async (tx) => {
      await tx.safetyMessage.create({ data: { reportId: id, fromReporter: true, authorId: auth.userId, body } });
      await tx.safetyReport.update({ where: { id }, data: { infoRequestedAt: null } });
      if (r.case) await tx.safetyCaseEvent.create({ data: { caseId: r.case.id, kind: 'SYSTEM', content: 'Pelapor menambahkan informasi.', actorId: auth.userId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_report.reply', entityType: 'safety_report', entityId: id, requestId: meta.requestId }, tx);
    });
    if (r.case) {
      await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `safety_report.reply:${id}:${Date.now()}`, eventType: 'safety_report.reply' }, [
        { recipientId: r.case.ownerUserId, title: `Pelapor ${r.reportNo} membalas`, body: 'Ada informasi tambahan dari pelapor. Buka kasus untuk membacanya.', link: `/safety/cases/${r.case.id}` },
      ]);
    }
  }

  // ───────────── Lampiran (FR-36.5) ─────────────

  async upload(auth: AuthContext, id: string, file: UploadedFile | undefined, meta: RequestMeta) {
    const r = await this.loadMine(auth, id);
    if (reporterStatus(r) === 'DONE') throw conflict('Laporan ini sudah selesai.');
    const count = await this.prisma.safetyAttachment.count({ where: { reportId: id } });
    if (count >= SAFETY_ATTACHMENT_MAX_FILES) throw validationFailed(`Maksimal ${SAFETY_ATTACHMENT_MAX_FILES} lampiran per laporan.`, { file: ['Batas lampiran tercapai.'] });
    const stored = await storePrivateUpload(this.storage, file, SAFETY_ATTACHMENT_MAX_MB * 1024 * 1024);
    try {
      const a = await this.prisma.$transaction(async (tx) => {
        const a = await tx.safetyAttachment.create({ data: { reportId: id, ...stored, uploadedById: auth.userId } });
        if (r.case) await tx.safetyCaseEvent.create({ data: { caseId: r.case.id, kind: 'SYSTEM', content: `Pelapor menambahkan lampiran ${stored.fileName}.`, actorId: auth.userId } });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_report.attachment_add', entityType: 'safety_report', entityId: id, requestId: meta.requestId, metadata: { attachmentId: a.id, sizeBytes: stored.sizeBytes } }, tx);
        return a;
      });
      return { id: a.id };
    } catch (err) {
      await this.storage.remove(stored.storageKey);
      throw err;
    }
  }

  /** Pelapor, penerima triase (laporan belum ditriase), atau tim kasus; selain itu 404. Setiap unduhan diaudit. */
  async openAttachment(auth: AuthContext, attachmentId: string, meta: RequestMeta): Promise<{ stream: Readable; size: number; mimeType: string; fileName: string }> {
    const a = await this.prisma.safetyAttachment.findFirst({ where: { id: attachmentId, report: { schoolId: auth.schoolId } }, include: { report: { select: { id: true, reporterUserId: true, status: true, case: { select: { id: true } } } } } });
    if (!a) throw new NotFoundException('Lampiran tidak ditemukan.');
    let ok = a.report.reporterUserId === auth.userId;
    if (!ok && a.report.status === 'RECEIVED') ok = await this.canTriage(auth, a.report.id);
    if (!ok && a.report.case) ok = !!(await caseAccess(this.prisma, a.report.case.id, auth.userId));
    if (!ok) throw new NotFoundException('Lampiran tidak ditemukan.');
    const file = await this.storage.open(a.storageKey).catch(() => {
      throw new NotFoundException('File lampiran tidak tersedia.');
    });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_report.attachment_open', entityType: 'safety_report', entityId: a.reportId, requestId: meta.requestId, metadata: { attachmentId } });
    return { ...file, mimeType: a.mimeType, fileName: a.fileName };
  }

  // ───────────── Antrean triase (FR-37.1–37.2) ─────────────

  /** Konselor yang tidak disebut; kepala sekolah hanya untuk laporan yang diteruskan karena semua konselor disebut. */
  async canTriage(auth: AuthContext, reportId: string) {
    const triage = auth.permissions.has('safety:triage');
    const oversee = auth.permissions.has('safety:oversee');
    if (!triage && !oversee) return false;
    const r = await this.recipients(this.prisma, auth.schoolId, reportId);
    if (r.excluded.has(auth.userId)) return false;
    if (triage) return !r.toManagement || r.ids.includes(auth.userId);
    return r.toManagement && r.ids.includes(auth.userId);
  }

  async queue(auth: AuthContext, now = new Date()): Promise<SafetyTriageItem[]> {
    const rows = await this.prisma.safetyReport.findMany({
      where: { schoolId: auth.schoolId, status: 'RECEIVED', reporterUserId: { not: auth.userId } },
      select: { id: true, reportNo: true, category: true, dangerNow: true, createdAt: true, triageDueAt: true, reporterRole: true, studentId: true, student: { select: { person: { select: { fullName: true } } } } },
      orderBy: [{ dangerNow: 'desc' }, { triageDueAt: 'asc' }],
    });
    const codes = await classCodes(this.prisma, auth.schoolId, rows.map((r) => r.studentId).filter((x): x is string => !!x));
    const out: SafetyTriageItem[] = [];
    for (const r of rows) {
      const rec = await this.recipients(this.prisma, auth.schoolId, r.id);
      if (!(await this.canTriage(auth, r.id))) continue;
      out.push({
        id: r.id, reportNo: r.reportNo, category: r.category, dangerNow: r.dangerNow, createdAt: r.createdAt.toISOString(), triageDueAt: r.triageDueAt.toISOString(), overdue: r.triageDueAt < now, reporterRole: r.reporterRole,
        student: r.student ? { name: r.student.person.fullName, classCode: codes.get(r.studentId!) ?? null } : null, escalatedToManagement: rec.toManagement,
      });
    }
    return out;
  }

  /** Rincian untuk triase; setelah ditriase, isi hanya lewat kasus. Pembukaan diaudit. */
  async triageDetail(auth: AuthContext, id: string, meta: RequestMeta, now = new Date()): Promise<SafetyReportForTriage> {
    const r = await this.prisma.safetyReport.findFirst({
      where: { id, schoolId: auth.schoolId },
      include: { student: { select: { person: { select: { fullName: true } } } }, mentions: { select: { employee: { select: { person: { select: { fullName: true } } } } } }, attachments: { orderBy: { createdAt: 'asc' } }, case: { select: { id: true } } },
    });
    if (!r || r.reporterUserId === auth.userId || !(await this.canTriage(auth, id))) throw new NotFoundException(NOT_FOUND);
    if (r.status === 'CASE_OPENED' && r.case && !(await caseAccess(this.prisma, r.case.id, auth.userId))) throw new NotFoundException(NOT_FOUND);
    const rec = await this.recipients(this.prisma, auth.schoolId, id);
    const owners = await this.ownerOptions(auth.schoolId, id);
    const name = await userNames(this.prisma, [r.reporterUserId]);
    const codes = await classCodes(this.prisma, auth.schoolId, r.studentId ? [r.studentId] : []);
    const incident = r.incidentId ? await this.prisma.securityIncident.findUnique({ where: { id: r.incidentId }, select: { incidentNo: true } }) : null;
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_report.open', entityType: 'safety_report', entityId: id, requestId: meta.requestId });
    return {
      id: r.id, reportNo: r.reportNo, category: r.category, dangerNow: r.dangerNow, createdAt: r.createdAt.toISOString(), triageDueAt: r.triageDueAt.toISOString(), overdue: r.status === 'RECEIVED' && r.triageDueAt < now,
      reporterRole: r.reporterRole, student: r.student ? { name: r.student.person.fullName, classCode: codes.get(r.studentId!) ?? null } : null, escalatedToManagement: rec.toManagement,
      version: r.version, narrative: r.narrative, whenText: r.whenText, placeText: r.placeText, identityMode: r.identityMode, contactMode: r.contactMode,
      // Konselor penerima selalu melihat pelapor (D18), juga bila nama dirahasiakan dari tim.
      reporter: { name: name(r.reporterUserId), role: r.reporterRole },
      mentions: r.mentions.map((m) => m.employee.person.fullName), incidentNo: incident?.incidentNo ?? null,
      attachments: r.attachments.map((a) => ({ id: a.id, fileName: a.fileName, sizeBytes: a.sizeBytes, createdAt: a.createdAt.toISOString() })),
      status: r.status, caseId: r.case?.id ?? null, ownerOptions: owners,
    };
  }

  /** Calon penanggung jawab: konselor (dan kepala sekolah bila laporan diteruskan) yang tidak disebut. */
  async ownerOptions(schoolId: string, reportId: string) {
    const rec = await this.recipients(this.prisma, schoolId, reportId);
    const roles = rec.toManagement ? (['COUNSELOR', 'MANAGEMENT'] as const) : (['COUNSELOR'] as const);
    const users = await activeUsersWithRoles(this.prisma, schoolId, [...roles]);
    return users.filter((u) => !rec.excluded.has(u.id)).map((u) => ({ userId: u.id, name: u.name }));
  }

  async triage(auth: AuthContext, id: string, input: z.infer<typeof SafetyTriageSchema>, meta: RequestMeta) {
    const r = await this.prisma.safetyReport.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!r || r.reporterUserId === auth.userId || !(await this.canTriage(auth, id))) throw new NotFoundException(NOT_FOUND);
    if (r.status !== 'RECEIVED') throw conflict('Laporan ini sudah dipilah.');
    if (r.version !== input.version) throw conflict(STALE);
    const now = new Date();
    if (input.decision === 'OPEN_CASE') {
      const owners = await this.ownerOptions(auth.schoolId, id);
      const owner = owners.find((o) => o.userId === input.ownerUserId);
      if (!owner) throw validationFailed('Penanggung jawab tidak dapat dipilih.', { ownerUserId: ['Pilih konselor yang tidak disebut dalam laporan.'] });
      const c = await this.prisma.$transaction(async (tx) => {
        const n = await tx.safetyReport.updateMany({ where: { id, version: input.version }, data: { status: 'CASE_OPENED', urgency: input.urgency, triageNote: input.triageNote, triagedById: auth.userId, triagedAt: now, version: { increment: 1 } } });
        if (!n.count) throw conflict(STALE);
        const c = await tx.safetyCase.create({ data: { schoolId: auth.schoolId, reportId: id, urgency: input.urgency, ownerUserId: owner.userId } });
        const by = await userNames(tx, [auth.userId]);
        await tx.safetyCaseEvent.create({ data: { caseId: c.id, kind: 'SYSTEM', content: `Kasus dibuka oleh ${by(auth.userId)}. Urgensi ${SAFETY_URGENCY_LABELS[input.urgency].toLowerCase()}, penanggung jawab ${owner.name}.${input.triageNote ? ` Catatan pemilahan: ${input.triageNote}` : ''}`, actorId: auth.userId } });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_report.triage', entityType: 'safety_report', entityId: id, requestId: meta.requestId, metadata: { decision: 'OPEN_CASE', urgency: input.urgency, caseId: c.id, ownerUserId: owner.userId, minutesToTriage: Math.round((now.getTime() - r.createdAt.getTime()) / 60000) } }, tx);
        return c;
      });
      if (owner.userId !== auth.userId) {
        await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `safety_case.assigned:${c.id}:${owner.userId}`, eventType: 'safety_case.assigned' }, [
          { recipientId: owner.userId, title: `Anda penanggung jawab kasus ${r.reportNo}`, body: `Urgensi ${SAFETY_URGENCY_LABELS[input.urgency].toLowerCase()}. Buka kasus untuk menindaklanjuti.`, link: `/safety/cases/${c.id}` },
        ]);
      }
      return { caseId: c.id };
    }
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.safetyReport.updateMany({ where: { id, version: input.version }, data: { status: 'OUT_OF_SCOPE', urgency: input.urgency, triageNote: input.triageNote, outOfScopeReason: input.outOfScopeReason, triagedById: auth.userId, triagedAt: now, version: { increment: 1 } } });
      if (!n.count) throw conflict(STALE);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_report.triage', entityType: 'safety_report', entityId: id, requestId: meta.requestId, metadata: { decision: 'OUT_OF_SCOPE', urgency: input.urgency, minutesToTriage: Math.round((now.getTime() - r.createdAt.getTime()) / 60000) } }, tx);
    });
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `safety_report.reviewed:${id}`, eventType: 'safety_report.reviewed' }, [
      { recipientId: r.reporterUserId, title: `Laporan ${r.reportNo} sudah ditinjau`, body: 'Konselor sudah membaca laporan Anda dan menuliskan saran tindak lanjut. Buka laporan untuk membacanya.', link: `/safety/reports/${id}` },
    ]);
    return { caseId: null };
  }

  // ───────────── Pengingat (FR-41.3) ─────────────

  /** Laporan lewat target triase → semua konselor (tidak disebut) dan kepala sekolah, sekali per laporan. */
  async sweep(schoolId: string, now = new Date()) {
    const rows = await this.prisma.safetyReport.findMany({ where: { schoolId, status: 'RECEIVED', triageDueAt: { lt: now }, overdueNotifiedAt: null }, select: { id: true, reportNo: true, dangerNow: true } });
    for (const r of rows) {
      const excluded = await mentionedUserIds(this.prisma, r.id);
      const counselors = (await activeUsersWithRoles(this.prisma, schoolId, ['COUNSELOR'])).filter((u) => !excluded.has(u.id)).map((u) => u.id);
      const mgmt = (await activeUsersWithRoles(this.prisma, schoolId, ['MANAGEMENT'])).filter((u) => !excluded.has(u.id) && !counselors.includes(u.id)).map((u) => u.id);
      const claimed = await this.prisma.safetyReport.updateMany({ where: { id: r.id, overdueNotifiedAt: null }, data: { overdueNotifiedAt: now } });
      if (!claimed.count) continue;
      const title = `Laporan ${r.reportNo} belum dipilah`;
      const body = `Target pemilahan${r.dangerNow ? ' (bahaya sekarang)' : ''} sudah lewat. Pastikan ada konselor yang menanganinya.`;
      // Kepala sekolah tidak membaca isi laporan kecuali laporan diteruskan kepadanya: tautan ke ringkasan.
      const toMgmtQueue = !counselors.length;
      await this.notifications.emit(null, { schoolId, sourceEventId: `safety_report.overdue:${r.id}`, eventType: 'safety_report.overdue' }, [
        ...counselors.map((recipientId) => ({ recipientId, title, body, link: `/safety/triage/${r.id}` })),
        ...mgmt.map((recipientId) => ({ recipientId, title, body, link: toMgmtQueue ? `/safety/triage/${r.id}` : '/safety/oversight' })),
      ]);
    }
    return { safetyOverdue: rows.length };
  }
}
