import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  SAFETY_ACCESS_GRANT_MINUTES,
  SAFETY_CASE_STATUS_LABELS,
  SAFETY_EVENT_KIND_LABELS,
  type SafetyCaseDetail,
  type SafetyCaseListItem,
  type SafetyCaseMemberSchema,
  type SafetyCaseNoteSchema,
  type SafetyCaseStatus,
  type SafetyCaseStatusSchema,
  type SafetyCaseTaskSchema,
  type SafetyChangeOwnerSchema,
  type SafetyReferCounselingSchema,
  type SafetyReporterMessageSchema,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type Db, schoolTz } from '../services/service-helpers.js';
import { activeUsersWithRoles, classCodes, mentionedUserIds, userNames } from './safety-helpers.js';
import { caseAccess, SafetyReportsService } from './safety-reports.service.js';

const NOT_FOUND = 'Kasus tidak ditemukan.';
const STALE = 'Kasus ini baru saja diubah orang lain. Muat ulang halaman lalu coba lagi.';

/**
 * Kasus keselamatan (PRD R4d E37, ADR 0012). Akses per catatan: penanggung jawab, anggota tim aktif, atau akses
 * darurat kepala sekolah yang masih berlaku; selain itu 404. Catatan tidak dapat diubah atau dihapus.
 */
@Injectable()
export class SafetyCasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly reports: SafetyReportsService,
  ) {}

  private async load(auth: AuthContext, id: string) {
    const c = await this.prisma.safetyCase.findFirst({ where: { id, schoolId: auth.schoolId }, include: { report: true } });
    const a = c ? await caseAccess(this.prisma, id, auth.userId) : null;
    if (!c || !a) throw new NotFoundException(NOT_FOUND);
    return { c, a };
  }

  private async owner(auth: AuthContext, id: string) {
    const x = await this.load(auth, id);
    if (x.a.access !== 'OWNER') throw new ForbiddenException('Hanya penanggung jawab kasus yang dapat melakukan ini.');
    return x;
  }

  private assertOpen(c: { status: SafetyCaseStatus }) {
    if (c.status === 'CLOSED') throw conflict('Kasus sudah selesai. Buka kembali kasus bila perlu menambah tindakan.');
  }

  private async event(tx: Db, caseId: string, actorId: string, content: string) {
    await tx.safetyCaseEvent.create({ data: { caseId, kind: 'SYSTEM', content, actorId } });
  }

  // ───────────── Daftar dan rincian (FR-37.3) ─────────────

  async list(auth: AuthContext, now = new Date()): Promise<SafetyCaseListItem[]> {
    const rows = await this.prisma.safetyCase.findMany({
      where: {
        schoolId: auth.schoolId,
        OR: [{ ownerUserId: auth.userId }, { members: { some: { userId: auth.userId, OR: [{ endAt: null }, { endAt: { gt: now } }] } } }, { grants: { some: { userId: auth.userId, expiresAt: { gt: now } } } }],
      },
      include: { report: { select: { reportNo: true, category: true, student: { select: { person: { select: { fullName: true } } } } } }, tasks: { where: { doneAt: null }, select: { dueDate: true } } },
      orderBy: [{ status: 'asc' }, { openedAt: 'desc' }],
    });
    const name = await userNames(this.prisma, rows.map((r) => r.ownerUserId));
    const today = todayIn(await schoolTz(this.prisma, auth.schoolId), now);
    const out: SafetyCaseListItem[] = [];
    for (const r of rows) {
      const a = await caseAccess(this.prisma, r.id, auth.userId, now);
      if (!a) continue;
      out.push({
        id: r.id, reportNo: r.report.reportNo, category: r.report.category, urgency: r.urgency, status: r.status, ownerName: name(r.ownerUserId), openedAt: r.openedAt.toISOString(), access: a.access,
        openTasks: r.tasks.length, overdueTasks: r.tasks.filter((t) => fromDbDate(t.dueDate) < today).length, student: r.report.student?.person.fullName ?? null,
      });
    }
    return out;
  }

  async detail(auth: AuthContext, id: string, meta: RequestMeta, now = new Date()): Promise<SafetyCaseDetail> {
    const { c, a } = await this.load(auth, id);
    const r = c.report;
    const [members, events, tasks, messages, attachments, mentions, student, referrals] = await Promise.all([
      this.prisma.safetyCaseMember.findMany({ where: { caseId: id }, orderBy: { startAt: 'asc' } }),
      this.prisma.safetyCaseEvent.findMany({ where: { caseId: id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.safetyCaseTask.findMany({ where: { caseId: id }, orderBy: [{ doneAt: { sort: 'asc', nulls: 'first' } }, { dueDate: 'asc' }] }),
      this.prisma.safetyMessage.findMany({ where: { reportId: r.id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.safetyAttachment.findMany({ where: { reportId: r.id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.safetyReportMention.findMany({ where: { reportId: r.id }, select: { employee: { select: { person: { select: { fullName: true } } } } } }),
      r.studentId ? this.prisma.student.findUnique({ where: { id: r.studentId }, select: { id: true, person: { select: { fullName: true } } } }) : null,
      this.prisma.counselingRequest.findMany({ where: { safetyCaseId: id }, select: { id: true, status: true, createdAt: true }, orderBy: { createdAt: 'asc' } }),
    ]);
    const name = await userNames(this.prisma, [c.ownerUserId, r.reporterUserId, ...members.map((m) => m.userId), ...events.map((e) => e.actorId), ...tasks.map((t) => t.assigneeUserId)]);
    const codes = await classCodes(this.prisma, auth.schoolId, student ? [student.id] : []);
    const incident = r.incidentId ? await this.prisma.securityIncident.findUnique({ where: { id: r.incidentId }, select: { incidentNo: true } }) : null;
    const today = todayIn(await schoolTz(this.prisma, auth.schoolId), now);
    const owner = a.access === 'OWNER';
    const reopen = c.status === 'CLOSED' && (owner || (a.access === 'GRANT' && auth.permissions.has('safety:oversee')));
    const open = c.status !== 'CLOSED';
    // Nama pelapor yang dirahasiakan hanya untuk penanggung jawab (D18).
    const showReporter = r.identityMode === 'SHOWN' || owner;
    const guardianRecipients = student ? (await this.notifications.attendanceGuardianUserIds(this.prisma, student.id)).length : 0;
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_case.open', entityType: 'safety_case', entityId: id, requestId: meta.requestId, metadata: { access: a.access } });
    return {
      id: c.id, reportId: r.id, reportNo: r.reportNo, category: r.category, urgency: c.urgency, status: c.status, version: c.version,
      owner: { userId: c.ownerUserId, name: name(c.ownerUserId) }, openedAt: c.openedAt.toISOString(), closedAt: c.closedAt?.toISOString() ?? null, closeSummary: c.closeSummary,
      access: a.access, grantExpiresAt: a.grantExpiresAt?.toISOString() ?? null,
      report: {
        narrative: r.narrative, whenText: r.whenText, placeText: r.placeText, dangerNow: r.dangerNow, createdAt: r.createdAt.toISOString(), contactMode: r.contactMode, identityMode: r.identityMode,
        reporter: showReporter ? { name: name(r.reporterUserId), role: r.reporterRole } : null,
        student: student ? { id: student.id, name: student.person.fullName, classCode: codes.get(student.id) ?? null } : null,
        mentions: mentions.map((m) => m.employee.person.fullName), incidentNo: incident?.incidentNo ?? null, triageNote: r.triageNote,
      },
      members: members.map((m) => ({ id: m.id, userId: m.userId, name: name(m.userId), roleLabel: m.roleLabel, startAt: m.startAt.toISOString(), endAt: m.endAt?.toISOString() ?? null })),
      events: events.map((e) => ({ id: e.id, kind: e.kind, content: e.content, correctsId: e.correctsId, actorName: name(e.actorId), createdAt: e.createdAt.toISOString() })),
      tasks: tasks.map((t) => ({ id: t.id, title: t.title, assigneeUserId: t.assigneeUserId, assigneeName: name(t.assigneeUserId), dueDate: fromDbDate(t.dueDate), doneAt: t.doneAt?.toISOString() ?? null, overdue: !t.doneAt && fromDbDate(t.dueDate) < today })),
      messages: messages.map((m) => ({ id: m.id, fromReporter: m.fromReporter, authorName: m.fromReporter ? (showReporter ? name(r.reporterUserId) : 'Pelapor') : name(m.authorId), body: m.body, requestsInfo: m.requestsInfo, createdAt: m.createdAt.toISOString() })),
      attachments: attachments.map((x) => ({ id: x.id, fileName: x.fileName, sizeBytes: x.sizeBytes, createdAt: x.createdAt.toISOString() })),
      infoRequested: !!r.infoRequestedAt,
      guardians: student ? { notifiedAt: c.guardiansNotifiedAt?.toISOString() ?? null, recipients: guardianRecipients } : null,
      counselingReferrals: referrals.map((x) => ({ id: x.id, status: x.status, createdAt: x.createdAt.toISOString() })),
      can: {
        owner,
        note: open && (owner || a.access === 'MEMBER'),
        team: open && owner,
        status: open && owner,
        reopen,
        message: open && owner,
        tasks: open && owner,
        notifyGuardians: open && owner && !!student && !c.guardiansNotifiedAt,
        refer: open && owner && !!student,
      },
    };
  }

  /** Rujukan laporan untuk calon penanggung jawab: penanggung jawab atau kepala sekolah dengan akses darurat. */
  async detailRef(auth: AuthContext, id: string) {
    const { c, a } = await this.load(auth, id);
    if (a.access !== 'OWNER' && !(a.access === 'GRANT' && auth.permissions.has('safety:oversee'))) throw new ForbiddenException('Hanya penanggung jawab atau kepala sekolah dengan akses darurat.');
    return { reportId: c.reportId };
  }

  // ───────────── Tim (FR-37.4) ─────────────

  /** Pegawai yang dapat ditambahkan: akun aktif milik pegawai, tidak disebut dalam laporan. */
  async memberOptions(auth: AuthContext, id: string, q?: string) {
    const { c } = await this.owner(auth, id);
    const excluded = await mentionedUserIds(this.prisma, c.reportId);
    const users = await this.prisma.user.findMany({
      where: { status: 'ACTIVE', person: { employee: { schoolId: auth.schoolId, status: 'ACTIVE' }, ...(q ? { fullName: { contains: q, mode: 'insensitive' } } : {}) } },
      select: { id: true, person: { select: { fullName: true, employee: { select: { position: true } } } } },
      orderBy: { person: { fullName: 'asc' } },
      take: 30,
    });
    return users.filter((u) => !excluded.has(u.id) && u.id !== c.ownerUserId).map((u) => ({ userId: u.id, name: u.person!.fullName, position: u.person!.employee?.position ?? null }));
  }

  async addMember(auth: AuthContext, id: string, input: z.infer<typeof SafetyCaseMemberSchema>, meta: RequestMeta) {
    const { c } = await this.owner(auth, id);
    this.assertOpen(c);
    const excluded = await mentionedUserIds(this.prisma, c.reportId);
    if (excluded.has(input.userId)) throw validationFailed('Pegawai ini disebut dalam laporan dan tidak dapat masuk tim kasus.', { userId: ['Disebut dalam laporan.'] });
    const u = await this.prisma.user.findFirst({ where: { id: input.userId, status: 'ACTIVE', person: { employee: { schoolId: auth.schoolId, status: 'ACTIVE' } } }, select: { id: true } });
    if (!u) throw validationFailed('Pilih pegawai dengan akun aktif.', { userId: ['Pegawai tidak ditemukan.'] });
    if (u.id === c.ownerUserId) throw conflict('Penanggung jawab sudah memegang kasus ini.');
    const active = await this.prisma.safetyCaseMember.findFirst({ where: { caseId: id, userId: u.id, endAt: null } });
    if (active) throw conflict('Pegawai ini sudah anggota tim.');
    const name = await userNames(this.prisma, [u.id]);
    const m = await this.prisma.$transaction(async (tx) => {
      const m = await tx.safetyCaseMember.create({ data: { caseId: id, userId: u.id, roleLabel: input.roleLabel, addedById: auth.userId } });
      await this.event(tx, id, auth.userId, `${name(u.id)} ditambahkan ke tim sebagai ${input.roleLabel}.`);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_case.member_add', entityType: 'safety_case', entityId: id, requestId: meta.requestId, metadata: { memberUserId: u.id, roleLabel: input.roleLabel } }, tx);
      return m;
    });
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `safety_case.member:${m.id}`, eventType: 'safety_case.member' }, [
      { recipientId: u.id, title: `Anda ditambahkan ke tim kasus ${c.report.reportNo}`, body: `Peran: ${input.roleLabel}. Isi kasus bersifat rahasia.`, link: `/safety/cases/${id}` },
    ]);
    return { id: m.id };
  }

  async endMember(auth: AuthContext, id: string, memberId: string, meta: RequestMeta) {
    await this.owner(auth, id);
    const m = await this.prisma.safetyCaseMember.findFirst({ where: { id: memberId, caseId: id, endAt: null } });
    if (!m) throw new NotFoundException('Anggota tim tidak ditemukan.');
    const name = await userNames(this.prisma, [m.userId]);
    await this.prisma.$transaction(async (tx) => {
      await tx.safetyCaseMember.update({ where: { id: memberId }, data: { endAt: new Date(), endedById: auth.userId } });
      await this.event(tx, id, auth.userId, `${name(m.userId)} tidak lagi di tim (${m.roleLabel}).`);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_case.member_end', entityType: 'safety_case', entityId: id, requestId: meta.requestId, metadata: { memberUserId: m.userId } }, tx);
    });
  }

  /** Ganti penanggung jawab: oleh penanggung jawab atau kepala sekolah dengan akses darurat. */
  async changeOwner(auth: AuthContext, id: string, input: z.infer<typeof SafetyChangeOwnerSchema>, meta: RequestMeta) {
    const { c, a } = await this.load(auth, id);
    if (a.access !== 'OWNER' && !(a.access === 'GRANT' && auth.permissions.has('safety:oversee'))) throw new ForbiddenException('Hanya penanggung jawab atau kepala sekolah dengan akses darurat.');
    this.assertOpen(c);
    if (c.version !== input.version) throw conflict(STALE);
    if (input.ownerUserId === c.ownerUserId) throw conflict('Pegawai ini sudah penanggung jawab.');
    const options = await this.reports.ownerOptions(auth.schoolId, c.reportId);
    const next = options.find((o) => o.userId === input.ownerUserId);
    if (!next) throw validationFailed('Penanggung jawab tidak dapat dipilih.', { ownerUserId: ['Pilih konselor yang tidak disebut dalam laporan.'] });
    const name = await userNames(this.prisma, [c.ownerUserId]);
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.safetyCase.updateMany({ where: { id, version: input.version }, data: { ownerUserId: next.userId, version: { increment: 1 } } });
      if (!n.count) throw conflict(STALE);
      // Penanggung jawab baru tidak sekaligus anggota.
      await tx.safetyCaseMember.updateMany({ where: { caseId: id, userId: next.userId, endAt: null }, data: { endAt: new Date(), endedById: auth.userId } });
      await this.event(tx, id, auth.userId, `Penanggung jawab diganti dari ${name(c.ownerUserId)} ke ${next.name}. Alasan: ${input.reason}`);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_case.owner_change', entityType: 'safety_case', entityId: id, requestId: meta.requestId, metadata: { from: c.ownerUserId, to: next.userId } }, tx);
    });
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `safety_case.assigned:${id}:${next.userId}:${c.version + 1}`, eventType: 'safety_case.assigned' }, [
      { recipientId: next.userId, title: `Anda penanggung jawab kasus ${c.report.reportNo}`, body: 'Penanggung jawab kasus ini diganti ke Anda. Buka kasus untuk melihat riwayatnya.', link: `/safety/cases/${id}` },
    ]);
  }

  // ───────────── Catatan dan tugas (FR-37.5–37.6) ─────────────

  async addNote(auth: AuthContext, id: string, input: z.infer<typeof SafetyCaseNoteSchema>, meta: RequestMeta) {
    const { c, a } = await this.load(auth, id);
    if (a.access === 'GRANT') throw new ForbiddenException('Akses darurat hanya untuk membaca.');
    this.assertOpen(c);
    if (input.correctsId) {
      const old = await this.prisma.safetyCaseEvent.findFirst({ where: { id: input.correctsId, caseId: id } });
      if (!old || old.kind === 'SYSTEM') throw validationFailed('Catatan yang dikoreksi tidak ditemukan.', { correctsId: ['Pilih catatan kasus ini.'] });
    }
    const e = await this.prisma.$transaction(async (tx) => {
      const e = await tx.safetyCaseEvent.create({ data: { caseId: id, kind: input.kind, content: input.content, correctsId: input.kind === 'CORRECTION' ? input.correctsId : null, actorId: auth.userId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_case.note', entityType: 'safety_case', entityId: id, requestId: meta.requestId, metadata: { eventId: e.id, kind: input.kind } }, tx);
      return e;
    });
    return { id: e.id, kindLabel: SAFETY_EVENT_KIND_LABELS[e.kind] };
  }

  async addTask(auth: AuthContext, id: string, input: z.infer<typeof SafetyCaseTaskSchema>, meta: RequestMeta) {
    const { c } = await this.owner(auth, id);
    this.assertOpen(c);
    const isMember = input.assigneeUserId === c.ownerUserId || !!(await this.prisma.safetyCaseMember.findFirst({ where: { caseId: id, userId: input.assigneeUserId, endAt: null } }));
    if (!isMember) throw validationFailed('Tugas hanya untuk penanggung jawab atau anggota tim aktif.', { assigneeUserId: ['Pilih anggota tim.'] });
    const name = await userNames(this.prisma, [input.assigneeUserId]);
    const t = await this.prisma.$transaction(async (tx) => {
      const t = await tx.safetyCaseTask.create({ data: { caseId: id, title: input.title, assigneeUserId: input.assigneeUserId, dueDate: toDbDate(input.dueDate), createdById: auth.userId } });
      await this.event(tx, id, auth.userId, `Tugas "${input.title}" untuk ${name(input.assigneeUserId)}, tenggat ${input.dueDate}.`);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_case.task_add', entityType: 'safety_case', entityId: id, requestId: meta.requestId, metadata: { taskId: t.id, assigneeUserId: input.assigneeUserId } }, tx);
      return t;
    });
    if (input.assigneeUserId !== auth.userId) {
      await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `safety_case.task:${t.id}`, eventType: 'safety_case.task' }, [
        { recipientId: input.assigneeUserId, title: `Tugas baru di kasus ${c.report.reportNo}`, body: `Tenggat ${input.dueDate}. Buka kasus untuk melihat tugasnya.`, link: `/safety/cases/${id}` },
      ]);
    }
    return { id: t.id };
  }

  async completeTask(auth: AuthContext, id: string, taskId: string, meta: RequestMeta) {
    const { c, a } = await this.load(auth, id);
    const t = await this.prisma.safetyCaseTask.findFirst({ where: { id: taskId, caseId: id } });
    if (!t) throw new NotFoundException('Tugas tidak ditemukan.');
    if (a.access !== 'OWNER' && t.assigneeUserId !== auth.userId) throw new ForbiddenException('Hanya penanggung jawab tugas atau kasus.');
    this.assertOpen(c);
    if (t.doneAt) throw conflict('Tugas sudah selesai.');
    await this.prisma.$transaction(async (tx) => {
      await tx.safetyCaseTask.update({ where: { id: taskId }, data: { doneAt: new Date(), doneById: auth.userId } });
      await this.event(tx, id, auth.userId, `Tugas "${t.title}" selesai.`);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_case.task_done', entityType: 'safety_case', entityId: id, requestId: meta.requestId, metadata: { taskId } }, tx);
    });
  }

  // ───────────── Pesan ke pelapor (FR-37.7) ─────────────

  async messageReporter(auth: AuthContext, id: string, input: z.infer<typeof SafetyReporterMessageSchema>, meta: RequestMeta) {
    const { c } = await this.owner(auth, id);
    this.assertOpen(c);
    const now = new Date();
    const m = await this.prisma.$transaction(async (tx) => {
      const m = await tx.safetyMessage.create({ data: { reportId: c.reportId, fromReporter: false, authorId: auth.userId, body: input.body, requestsInfo: input.requestsInfo } });
      if (input.requestsInfo) await tx.safetyReport.update({ where: { id: c.reportId }, data: { infoRequestedAt: now } });
      await this.event(tx, id, auth.userId, input.requestsInfo ? 'Meminta informasi tambahan dari pelapor.' : 'Mengirim pesan ke pelapor.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_case.message', entityType: 'safety_case', entityId: id, requestId: meta.requestId, metadata: { requestsInfo: input.requestsInfo } }, tx);
      return m;
    });
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `safety_report.message:${m.id}`, eventType: 'safety_report.message' }, [
      { recipientId: c.report.reporterUserId, title: input.requestsInfo ? `Konselor meminta informasi untuk laporan ${c.report.reportNo}` : `Pesan baru untuk laporan ${c.report.reportNo}`, body: 'Buka laporan Anda di aplikasi untuk membaca pesannya.', link: `/safety/reports/${c.reportId}` },
    ]);
    return { id: m.id };
  }

  // ───────────── Status (FR-37.8) ─────────────

  async setStatus(auth: AuthContext, id: string, input: z.infer<typeof SafetyCaseStatusSchema>, meta: RequestMeta) {
    const { c, a } = await this.load(auth, id);
    const owner = a.access === 'OWNER';
    if (input.action === 'REOPEN') {
      if (!owner && !(a.access === 'GRANT' && auth.permissions.has('safety:oversee'))) throw new ForbiddenException('Hanya penanggung jawab atau kepala sekolah yang dapat membuka kembali.');
      if (c.status !== 'CLOSED') throw conflict('Kasus belum selesai.');
    } else {
      if (!owner) throw new ForbiddenException('Hanya penanggung jawab kasus yang dapat mengubah status.');
      this.assertOpen(c);
    }
    if (c.version !== input.version) throw conflict(STALE);
    const to: SafetyCaseStatus = input.action === 'START' ? 'IN_PROGRESS' : input.action === 'MONITOR' ? 'MONITORING' : input.action === 'CLOSE' ? 'CLOSED' : 'IN_PROGRESS';
    if (input.action === 'START' && c.status !== 'ASSIGNED') throw conflict('Kasus sudah ditangani.');
    if (input.action === 'MONITOR' && c.status === 'MONITORING') throw conflict('Kasus sudah dalam pemantauan.');
    if (input.action === 'CLOSE') {
      const open = await this.prisma.safetyCaseTask.count({ where: { caseId: id, doneAt: null } });
      if (open) throw conflict(`Masih ada ${open} tugas yang belum selesai. Selesaikan dulu sebelum menutup kasus.`);
    }
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.safetyCase.updateMany({
        where: { id, version: input.version },
        data: { status: to, version: { increment: 1 }, ...(input.action === 'CLOSE' ? { closedAt: now, closeSummary: input.note } : {}), ...(input.action === 'REOPEN' ? { closedAt: null } : {}) },
      });
      if (!n.count) throw conflict(STALE);
      const label = SAFETY_CASE_STATUS_LABELS[to];
      await this.event(tx, id, auth.userId, input.action === 'REOPEN' ? `Kasus dibuka kembali. Alasan: ${input.note}` : input.action === 'CLOSE' ? `Kasus selesai. Ringkasan: ${input.note}` : `Status menjadi ${label.toLowerCase()}.${input.note ? ` ${input.note}` : ''}`);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `safety_case.${input.action.toLowerCase()}`, entityType: 'safety_case', entityId: id, requestId: meta.requestId, metadata: { from: c.status, to } }, tx);
    });
    if (input.action === 'CLOSE' || input.action === 'REOPEN') {
      const excluded = await mentionedUserIds(this.prisma, c.reportId);
      const mgmt = (await activeUsersWithRoles(this.prisma, auth.schoolId, ['MANAGEMENT'])).filter((u) => !excluded.has(u.id) && u.id !== auth.userId);
      const drafts = mgmt.map((u) => ({ recipientId: u.id, title: input.action === 'CLOSE' ? `Kasus ${c.report.reportNo} selesai` : `Kasus ${c.report.reportNo} dibuka kembali`, body: 'Ringkasan tersimpan di kasus. Isi kasus hanya terbuka lewat akses darurat.', link: '/safety/oversight' }));
      if (input.action === 'REOPEN' && !owner) drafts.push({ recipientId: c.ownerUserId, title: `Kasus ${c.report.reportNo} dibuka kembali`, body: 'Kepala sekolah membuka kembali kasus ini.', link: `/safety/cases/${id}` });
      await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `safety_case.${input.action.toLowerCase()}:${id}:${c.version + 1}`, eventType: `safety_case.${input.action.toLowerCase()}` }, drafts);
    }
  }

  // ───────────── Akses darurat (FR-37.9) ─────────────

  /** Daftar kasus tanpa isi untuk kepala sekolah: nomor, status, urgensi, penanggung jawab. */
  async oversight(auth: AuthContext, now = new Date()) {
    const excludedFor = await this.prisma.safetyReportMention.findMany({ where: { employee: { person: { user: { id: auth.userId } } } }, select: { reportId: true } });
    const skip = new Set(excludedFor.map((x) => x.reportId));
    const rows = await this.prisma.safetyCase.findMany({
      where: { schoolId: auth.schoolId },
      select: { id: true, reportId: true, status: true, urgency: true, ownerUserId: true, openedAt: true, closedAt: true, report: { select: { reportNo: true } }, grants: { where: { userId: auth.userId, expiresAt: { gt: now } }, select: { expiresAt: true } } },
      orderBy: [{ status: 'asc' }, { openedAt: 'desc' }],
      take: 200,
    });
    const name = await userNames(this.prisma, rows.map((r) => r.ownerUserId));
    return rows.filter((r) => !skip.has(r.reportId)).map((r) => ({
      id: r.id, reportNo: r.report.reportNo, status: r.status, urgency: r.urgency, ownerName: name(r.ownerUserId), openedAt: r.openedAt.toISOString(), closedAt: r.closedAt?.toISOString() ?? null,
      grantExpiresAt: r.grants[0]?.expiresAt.toISOString() ?? null,
    }));
  }

  async grant(auth: AuthContext, id: string, reason: string, meta: RequestMeta) {
    const c = await this.prisma.safetyCase.findFirst({ where: { id, schoolId: auth.schoolId }, include: { report: { select: { reportNo: true } } } });
    if (!c) throw new NotFoundException(NOT_FOUND);
    const excluded = await mentionedUserIds(this.prisma, c.reportId);
    if (excluded.has(auth.userId)) throw new NotFoundException(NOT_FOUND);
    const existing = await caseAccess(this.prisma, id, auth.userId);
    if (existing && existing.access !== 'GRANT') throw conflict('Anda sudah memiliki akses ke kasus ini.');
    const expiresAt = new Date(Date.now() + SAFETY_ACCESS_GRANT_MINUTES * 60_000);
    const name = await userNames(this.prisma, [auth.userId]);
    const g = await this.prisma.$transaction(async (tx) => {
      const g = await tx.safetyAccessGrant.create({ data: { caseId: id, userId: auth.userId, reason, expiresAt } });
      await this.event(tx, id, auth.userId, `Akses darurat oleh ${name(auth.userId)} selama ${SAFETY_ACCESS_GRANT_MINUTES} menit. Alasan: ${reason}`);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_case.access_grant', entityType: 'safety_case', entityId: id, requestId: meta.requestId, metadata: { reason, expiresAt: expiresAt.toISOString() } }, tx);
      return g;
    });
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `safety_case.grant:${g.id}`, eventType: 'safety_case.grant' }, [
      { recipientId: c.ownerUserId, title: `Akses darurat ke kasus ${c.report.reportNo}`, body: `${name(auth.userId)} membuka kasus ini lewat akses darurat. Alasan tercatat di riwayat kasus.`, link: `/safety/cases/${id}` },
    ]);
    return { expiresAt: expiresAt.toISOString() };
  }

  // ───────────── Wali dan rujukan konseling (FR-37.10, FR-40.6) ─────────────

  async notifyGuardians(auth: AuthContext, id: string, message: string, meta: RequestMeta) {
    const { c } = await this.owner(auth, id);
    this.assertOpen(c);
    if (!c.report.studentId) throw conflict('Kasus ini tidak terkait siswa tertentu.');
    if (c.guardiansNotifiedAt) throw conflict('Wali siswa ini sudah diberi tahu.');
    const recipients = await this.notifications.attendanceGuardianUserIds(this.prisma, c.report.studentId);
    if (!recipients.length) throw conflict('Siswa ini belum punya wali terverifikasi yang memiliki akun. Hubungi wali lewat telepon.');
    const student = await this.prisma.student.findUniqueOrThrow({ where: { id: c.report.studentId }, select: { person: { select: { fullName: true } } } });
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.safetyCase.updateMany({ where: { id, guardiansNotifiedAt: null }, data: { guardiansNotifiedAt: new Date() } });
      if (!n.count) throw conflict('Wali siswa ini sudah diberi tahu.');
      await this.event(tx, id, auth.userId, `Wali ${student.person.fullName} diberi tahu (${recipients.length} akun). Pesan: ${message}`);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_case.guardians_notified', entityType: 'safety_case', entityId: id, requestId: meta.requestId, metadata: { recipients: recipients.length } }, tx);
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `safety_case.guardians:${id}`, eventType: 'safety_case.guardians' },
        recipients.map((u) => ({ recipientId: u, title: `Pemberitahuan dari guru bimbingan konseling tentang ${student.person.fullName}`, body: message, link: null })));
    });
    return { recipients: recipients.length };
  }

  async referCounseling(auth: AuthContext, id: string, input: z.infer<typeof SafetyReferCounselingSchema>, meta: RequestMeta) {
    const { c } = await this.owner(auth, id);
    this.assertOpen(c);
    if (!c.report.studentId) throw conflict('Kasus ini tidak terkait siswa tertentu.');
    const pending = await this.prisma.counselingRequest.findFirst({ where: { safetyCaseId: id, status: { in: ['REQUESTED', 'SCHEDULED'] } } });
    if (pending) throw conflict('Sudah ada rujukan konseling yang belum selesai untuk kasus ini.');
    const r = await this.prisma.$transaction(async (tx) => {
      const r = await tx.counselingRequest.create({ data: { schoolId: auth.schoolId, studentId: c.report.studentId!, requesterUserId: auth.userId, requesterRole: auth.activeRole, topic: input.topic, preferredText: input.preferredText, safetyCaseId: id } });
      await this.event(tx, id, auth.userId, 'Siswa dirujuk ke layanan konseling.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'safety_case.refer_counseling', entityType: 'safety_case', entityId: id, requestId: meta.requestId, metadata: { counselingRequestId: r.id } }, tx);
      return r;
    });
    return { id: r.id };
  }

  // ───────────── Angka beranda ─────────────

  async counts(auth: AuthContext, now = new Date()) {
    const today = toDbDate(todayIn(await schoolTz(this.prisma, auth.schoolId), now));
    const [mine, overdueTasks] = await Promise.all([
      this.prisma.safetyCase.count({ where: { schoolId: auth.schoolId, ownerUserId: auth.userId, status: { not: 'CLOSED' } } }),
      this.prisma.safetyCaseTask.count({ where: { assigneeUserId: auth.userId, doneAt: null, dueDate: { lt: today }, case: { schoolId: auth.schoolId, status: { not: 'CLOSED' } } } }),
    ]);
    return { mine, overdueTasks };
  }
}
