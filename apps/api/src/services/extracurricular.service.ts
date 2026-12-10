import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  ConsentDecisionSchema,
  ExAttendanceSchema,
  ExSessionDetail,
  ExSessionSchema,
  ExSessionView,
  ExtracurricularDetail,
  ExtracurricularOptions,
  ExtracurricularSchema,
  ExtracurricularStatus,
  ExtracurricularView,
  MemberDecisionSchema,
  MemberStatus,
  MyExtracurriculars,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { activeOn } from '../academics/classes.service.js';
import { AchievementsService } from './achievements.service.js';
import { ScopeService } from '../academics/scope.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { isoDayOfWeek, todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type Db, isUniqueViolation, schoolTz } from './service-helpers.js';

const ACTIVE_MEMBER: MemberStatus[] = ['APPLIED', 'ACCEPTED', 'WAITLISTED'];

const EX_INCLUDE = {
  academicYear: { select: { id: true, name: true } },
  room: { select: { id: true, code: true, name: true } },
  coaches: { select: { employeeId: true, employee: { select: { id: true, person: { select: { fullName: true } } } } } },
} satisfies Prisma.ExtracurricularInclude;
type ExRow = Prisma.ExtracurricularGetPayload<{ include: typeof EX_INCLUDE }>;

/**
 * Ekstrakurikuler (PRD R3 E24, ADR 0007). Koordinator (izin extracurricular:manage) mengelola semua ekskul;
 * pembina hanya ekskul yang ditugaskan. Kapasitas dijaga dengan kunci baris ekskul; daftar tunggu naik otomatis.
 */
@Injectable()
export class ExtracurricularService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly notifications: NotificationsService,
    private readonly achievements: AchievementsService,
  ) {}

  private isCoordinator(auth: AuthContext) {
    return auth.permissions.has('extracurricular:manage');
  }

  private async myEmployeeId(auth: AuthContext) {
    return (await this.scope.employee(auth))?.id ?? null;
  }

  private async yearOf(schoolId: string) {
    const today = todayIn(await schoolTz(this.prisma, schoolId));
    return this.prisma.academicYear.findFirst({ where: { schoolId, status: 'ACTIVE', startDate: { lte: toDbDate(today) }, endDate: { gte: toDbDate(today) } }, select: { id: true, name: true } });
  }

  private async counts(ids: string[]) {
    const rows = await this.prisma.extracurricularMember.groupBy({ by: ['extracurricularId', 'status'], where: { extracurricularId: { in: ids }, status: { in: ACTIVE_MEMBER } }, _count: { _all: true } });
    const get = (id: string, s: MemberStatus) => rows.find((r) => r.extracurricularId === id && r.status === s)?._count._all ?? 0;
    return (id: string) => ({ accepted: get(id, 'ACCEPTED'), applied: get(id, 'APPLIED'), waitlisted: get(id, 'WAITLISTED') });
  }

  private view(r: ExRow, counts: ExtracurricularView['counts'], auth: AuthContext, me: string | null): ExtracurricularView {
    return {
      id: r.id, code: r.code, name: r.name, category: r.category, description: r.description, scheduleText: r.scheduleText, room: r.room, capacity: r.capacity, requiresConsent: r.requiresConsent, status: r.status,
      academicYear: r.academicYear, coaches: r.coaches.map((c) => ({ id: c.employee.id, fullName: c.employee.person.fullName })), counts,
      myRole: this.isCoordinator(auth) ? 'COORDINATOR' : me && r.coaches.some((c) => c.employeeId === me) ? 'COACH' : null,
    };
  }

  async options(auth: AuthContext): Promise<ExtracurricularOptions> {
    const [employees, rooms] = await Promise.all([
      this.prisma.employee.findMany({ where: { schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true, position: true, person: { select: { fullName: true } } }, orderBy: { person: { fullName: 'asc' } } }),
      this.prisma.room.findMany({ where: { isActive: true, floor: { building: { schoolId: auth.schoolId } } }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
    ]);
    return { employees: employees.map((e) => ({ id: e.id, fullName: e.person.fullName, position: e.position })), rooms };
  }

  /** Daftar untuk koordinator (semua pada tahun ajaran aktif) atau pembina (yang ditugaskan). */
  async list(auth: AuthContext): Promise<ExtracurricularView[]> {
    const me = await this.myEmployeeId(auth);
    const year = await this.yearOf(auth.schoolId);
    if (!this.isCoordinator(auth) && !me) return [];
    const rows = await this.prisma.extracurricular.findMany({
      where: { schoolId: auth.schoolId, ...(year ? { academicYearId: year.id } : {}), ...(this.isCoordinator(auth) ? {} : { coaches: { some: { employeeId: me! } } }) },
      include: EX_INCLUDE,
      orderBy: { name: 'asc' },
    });
    const c = await this.counts(rows.map((r) => r.id));
    return rows.map((r) => this.view(r, c(r.id), auth, me));
  }

  /** Memastikan pengguna koordinator atau pembina ekskul ini. */
  private async manageable(auth: AuthContext, id: string) {
    const row = await this.prisma.extracurricular.findFirst({ where: { id, schoolId: auth.schoolId }, include: EX_INCLUDE });
    if (!row) throw new NotFoundException('Ekstrakurikuler tidak ditemukan.');
    const me = await this.myEmployeeId(auth);
    if (!this.isCoordinator(auth) && !(me && row.coaches.some((c) => c.employeeId === me))) throw new NotFoundException('Ekstrakurikuler tidak ditemukan.');
    return { row, me };
  }

  async detail(auth: AuthContext, id: string): Promise<ExtracurricularDetail> {
    const { row, me } = await this.manageable(auth, id);
    const today = todayIn(await schoolTz(this.prisma, auth.schoolId));
    const [members, sessions, c] = await Promise.all([
      this.prisma.extracurricularMember.findMany({
        where: { extracurricularId: id },
        include: { student: { select: { id: true, nis: true, person: { select: { fullName: true } }, enrollments: { where: activeOn(today), select: { classGroup: { select: { code: true } } }, take: 1 } } } },
        orderBy: [{ appliedAt: 'asc' }],
      }),
      this.prisma.extracurricularSession.findMany({ where: { extracurricularId: id }, include: { attendance: { select: { studentId: true, status: true } } }, orderBy: [{ date: 'desc' }, { startTime: 'desc' }] }),
      this.counts([id]),
    ]);
    const att = sessions.flatMap((s) => s.attendance);
    const order: Record<MemberStatus, number> = { ACCEPTED: 0, APPLIED: 1, WAITLISTED: 2, REJECTED: 3, WITHDRAWN: 4 };
    return {
      extracurricular: this.view(row, c(id), auth, me),
      members: members
        .map((m) => ({
          id: m.id,
          student: { id: m.student.id, fullName: m.student.person.fullName, nis: m.student.nis, classGroup: m.student.enrollments[0]?.classGroup.code ?? null },
          status: m.status, consentStatus: m.consentStatus, appliedAt: m.appliedAt.toISOString(), decisionNote: m.decisionNote,
          attendance: { present: att.filter((a) => a.studentId === m.studentId && a.status === 'PRESENT').length, total: att.filter((a) => a.studentId === m.studentId).length },
        }))
        .sort((a, b) => order[a.status] - order[b.status]),
      sessions: sessions.map((s) => this.sessionView(s)),
    };
  }

  private sessionView(s: { id: string; date: Date; startTime: string; endTime: string; topic: string | null; attendance: { status: string }[] }): ExSessionView {
    return { id: s.id, date: fromDbDate(s.date), startTime: s.startTime, endTime: s.endTime, topic: s.topic, recorded: s.attendance.length, present: s.attendance.filter((a) => a.status === 'PRESENT').length };
  }

  async create(auth: AuthContext, input: z.infer<typeof ExtracurricularSchema>, meta: RequestMeta) {
    const year = await this.yearOf(auth.schoolId);
    if (!year) throw validationFailed('Belum ada tahun ajaran aktif.');
    if (input.roomId && !(await this.prisma.room.findFirst({ where: { id: input.roomId, floor: { building: { schoolId: auth.schoolId } } } }))) throw validationFailed('Lokasi tidak ditemukan.', { roomId: ['Pilih ruang.'] });
    try {
      const row = await this.prisma.extracurricular.create({ data: { schoolId: auth.schoolId, academicYearId: year.id, ...input, roomId: input.roomId ?? null, createdById: auth.userId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'extracurricular.create', entityType: 'extracurricular', entityId: row.id, requestId: meta.requestId, metadata: { code: input.code } });
      return { id: row.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Kode ekstrakurikuler sudah dipakai tahun ajaran ini.', { code: ['Kode sudah ada.'] });
      throw err;
    }
  }

  async update(auth: AuthContext, id: string, input: z.infer<typeof ExtracurricularSchema>, meta: RequestMeta) {
    const { row } = await this.manageable(auth, id);
    if (!this.isCoordinator(auth)) throw new ForbiddenException('Hanya koordinator yang mengubah data ekstrakurikuler.');
    const accepted = (await this.counts([id]))(id).accepted;
    if (input.capacity < accepted) throw validationFailed(`Kapasitas tidak boleh di bawah jumlah peserta diterima (${accepted}).`, { capacity: ['Terlalu kecil.'] });
    try {
      await this.prisma.extracurricular.update({ where: { id: row.id }, data: { ...input, roomId: input.roomId ?? null } });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Kode ekstrakurikuler sudah dipakai tahun ajaran ini.', { code: ['Kode sudah ada.'] });
      throw err;
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'extracurricular.update', entityType: 'extracurricular', entityId: id, requestId: meta.requestId, metadata: input });
    if (input.capacity > row.capacity) await this.prisma.$transaction((tx) => this.promoteWaitlist(tx, id, auth.userId));
  }

  async setStatus(auth: AuthContext, id: string, status: ExtracurricularStatus, meta: RequestMeta) {
    if (!this.isCoordinator(auth)) throw new ForbiddenException('Hanya koordinator yang membuka atau menutup ekstrakurikuler.');
    const n = await this.prisma.extracurricular.updateMany({ where: { id, schoolId: auth.schoolId }, data: { status } });
    if (!n.count) throw new NotFoundException('Ekstrakurikuler tidak ditemukan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'extracurricular.status', entityType: 'extracurricular', entityId: id, requestId: meta.requestId, metadata: { status } });
  }

  async addCoach(auth: AuthContext, id: string, employeeId: string, meta: RequestMeta) {
    if (!this.isCoordinator(auth)) throw new ForbiddenException('Hanya koordinator yang menugaskan pembina.');
    if (!(await this.prisma.extracurricular.findFirst({ where: { id, schoolId: auth.schoolId } }))) throw new NotFoundException('Ekstrakurikuler tidak ditemukan.');
    if (!(await this.prisma.employee.findFirst({ where: { id: employeeId, schoolId: auth.schoolId, status: 'ACTIVE' } }))) throw validationFailed('Pembina harus pegawai aktif.', { employeeId: ['Pilih pegawai aktif.'] });
    try {
      await this.prisma.extracurricularCoach.create({ data: { extracurricularId: id, employeeId } });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Pegawai ini sudah menjadi pembina ekstrakurikuler ini.');
      throw err;
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'extracurricular.coach_add', entityType: 'extracurricular', entityId: id, requestId: meta.requestId, metadata: { employeeId } });
  }

  async removeCoach(auth: AuthContext, id: string, employeeId: string, meta: RequestMeta) {
    if (!this.isCoordinator(auth)) throw new ForbiddenException('Hanya koordinator yang mengubah pembina.');
    const n = await this.prisma.extracurricularCoach.deleteMany({ where: { extracurricularId: id, employeeId, extracurricular: { schoolId: auth.schoolId } } });
    if (!n.count) throw new NotFoundException('Pembina tidak ditemukan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'extracurricular.coach_remove', entityType: 'extracurricular', entityId: id, requestId: meta.requestId, metadata: { employeeId } });
  }

  // ───────────── Pendaftaran (FR-24.2, FR-24.3) ─────────────

  /** Menaikkan daftar tunggu tertua selama kapasitas masih ada. Aman diulang. */
  private async promoteWaitlist(tx: Db, extracurricularId: string, actorId: string) {
    await tx.$queryRaw`SELECT id FROM extracurricular WHERE id = ${extracurricularId}::uuid FOR UPDATE`;
    const ex = await tx.extracurricular.findUniqueOrThrow({ where: { id: extracurricularId }, select: { capacity: true, name: true } });
    let accepted = await tx.extracurricularMember.count({ where: { extracurricularId, status: 'ACCEPTED' } });
    const waiting = await tx.extracurricularMember.findMany({ where: { extracurricularId, status: 'WAITLISTED' }, orderBy: { appliedAt: 'asc' }, select: { id: true, student: { select: { person: { select: { user: { select: { id: true } } } } } } } });
    for (const w of waiting) {
      if (accepted >= ex.capacity) break;
      await tx.extracurricularMember.update({ where: { id: w.id }, data: { status: 'ACCEPTED', decidedAt: new Date(), decidedById: actorId, decisionNote: 'Naik dari daftar tunggu.' } });
      accepted++;
      const uid = w.student.person.user?.id;
      if (uid) {
        await this.notifications.emit(tx, { schoolId: (await tx.extracurricular.findUniqueOrThrow({ where: { id: extracurricularId }, select: { schoolId: true } })).schoolId, sourceEventId: `extracurricular.promoted:${w.id}`, eventType: 'extracurricular.decided' }, [
          { recipientId: uid, title: `Diterima di ${ex.name}`, body: 'Anda naik dari daftar tunggu.', link: '/student/extracurriculars' },
        ]);
      }
    }
  }

  async apply(auth: AuthContext, id: string, meta: RequestMeta) {
    const student = await this.scope.student(auth);
    if (!student || auth.activeRole !== 'STUDENT') throw new ForbiddenException('Pendaftaran ekstrakurikuler dilakukan siswa.');
    const ex = await this.prisma.extracurricular.findFirst({ where: { id, schoolId: auth.schoolId }, include: { coaches: { select: { employee: { select: { person: { select: { user: { select: { id: true } } } } } } } } } });
    if (!ex) throw new NotFoundException('Ekstrakurikuler tidak ditemukan.');
    if (ex.status !== 'OPEN') throw conflict('Pendaftaran ekstrakurikuler ini tidak dibuka.');
    const year = await this.yearOf(auth.schoolId);
    if (!year || year.id !== ex.academicYearId) throw conflict('Ekstrakurikuler ini bukan untuk tahun ajaran berjalan.');
    try {
      const m = await this.prisma.$transaction(async (tx) => {
        const row = await tx.extracurricularMember.create({ data: { extracurricularId: id, studentId: student.id, consentStatus: ex.requiresConsent ? 'PENDING' : 'NOT_REQUIRED' } });
        if (ex.requiresConsent) {
          const now = new Date();
          const guardians = await tx.studentGuardian.findMany({
            where: { studentId: student.id, status: 'VERIFIED', validFrom: { lte: now }, OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
            select: { guardian: { select: { person: { select: { user: { select: { id: true } } } } } } },
          });
          const uids = guardians.map((g) => g.guardian.person.user?.id).filter((u): u is string => !!u);
          await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `extracurricular.consent_needed:${row.id}`, eventType: 'extracurricular.consent_needed' },
            uids.map((u) => ({ recipientId: u, title: `Persetujuan ekstrakurikuler ${ex.name}`, body: 'Anak Anda mendaftar ekstrakurikuler yang memerlukan persetujuan wali.', link: '/guardian/extracurriculars' })));
        }
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'extracurricular.apply', entityType: 'extracurricular_member', entityId: row.id, requestId: meta.requestId, metadata: { extracurricularId: id } }, tx);
        const coachUsers = ex.coaches.map((c) => c.employee.person.user?.id).filter((u): u is string => !!u);
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `extracurricular.applied:${row.id}`, eventType: 'extracurricular.applied' },
          coachUsers.map((u) => ({ recipientId: u, title: `Pendaftar baru ${ex.name}`, body: 'Tinjau pendaftaran siswa.', link: `/extracurriculars/${id}` })));
        return row;
      });
      return { id: m.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Anda sudah terdaftar di ekstrakurikuler ini.');
      throw err;
    }
  }

  async withdraw(auth: AuthContext, memberId: string, meta: RequestMeta) {
    const student = await this.scope.student(auth);
    const m = await this.prisma.extracurricularMember.findFirst({ where: { id: memberId, extracurricular: { schoolId: auth.schoolId } } });
    if (!m || !student || m.studentId !== student.id) throw new NotFoundException('Pendaftaran tidak ditemukan.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.extracurricularMember.updateMany({ where: { id: memberId, status: { in: ACTIVE_MEMBER } }, data: { status: 'WITHDRAWN', withdrawnAt: new Date() } });
      if (!n.count) throw conflict('Pendaftaran sudah tidak aktif.');
      if (m.status === 'ACCEPTED') await this.promoteWaitlist(tx, m.extracurricularId, auth.userId);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'extracurricular.withdraw', entityType: 'extracurricular_member', entityId: memberId, requestId: meta.requestId }, tx);
    }, { timeout: 20000 });
  }

  async decide(auth: AuthContext, memberId: string, input: z.infer<typeof MemberDecisionSchema>, meta: RequestMeta) {
    const m = await this.prisma.extracurricularMember.findFirst({ where: { id: memberId, extracurricular: { schoolId: auth.schoolId } }, include: { student: { select: { person: { select: { user: { select: { id: true } } } } } } } });
    if (!m) throw new NotFoundException('Pendaftaran tidak ditemukan.');
    const { row } = await this.manageable(auth, m.extracurricularId);
    if (m.status !== 'APPLIED' && m.status !== 'WAITLISTED') throw conflict('Pendaftaran sudah diputuskan.');
    if (input.accept && m.consentStatus === 'PENDING') throw validationFailed('Menunggu persetujuan wali; pendaftar belum dapat diterima.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM extracurricular WHERE id = ${row.id}::uuid FOR UPDATE`;
      let to: MemberStatus = 'REJECTED';
      if (input.accept) {
        const accepted = await tx.extracurricularMember.count({ where: { extracurricularId: row.id, status: 'ACCEPTED' } });
        to = accepted < row.capacity ? 'ACCEPTED' : 'WAITLISTED';
        if (to === 'WAITLISTED' && m.status === 'WAITLISTED') throw conflict(`Kapasitas penuh (${row.capacity}); pendaftar tetap di daftar tunggu.`);
      }
      const n = await tx.extracurricularMember.updateMany({ where: { id: memberId, status: m.status }, data: { status: to, decidedAt: new Date(), decidedById: auth.userId, decisionNote: to === 'WAITLISTED' ? (input.note ?? 'Kapasitas penuh.') : input.note } });
      if (!n.count) throw conflict('Pendaftaran berubah; muat ulang halaman.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `extracurricular.${to.toLowerCase()}`, entityType: 'extracurricular_member', entityId: memberId, requestId: meta.requestId, metadata: { note: input.note } }, tx);
      const uid = m.student.person.user?.id;
      if (uid) {
        const title = to === 'ACCEPTED' ? `Diterima di ${row.name}` : to === 'WAITLISTED' ? `Daftar tunggu ${row.name}` : `Pendaftaran ${row.name} ditolak`;
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `extracurricular.decided:${memberId}:${to}`, eventType: 'extracurricular.decided' }, [
          { recipientId: uid, title, body: input.note ?? (to === 'WAITLISTED' ? 'Kapasitas penuh; Anda akan naik otomatis bila ada tempat.' : ''), link: '/student/extracurriculars' },
        ]);
      }
      return { status: to };
    }, { timeout: 20000 });
  }

  // ───────────── Persetujuan wali (ADR 0007) ─────────────

  /**
   * Wali (hubungan terverifikasi) memutuskan pendaftaran anaknya: setuju, tolak (pendaftaran ditolak), atau cabut
   * persetujuan yang sudah diberikan (keanggotaan berakhir; daftar tunggu naik). Setiap keputusan disimpan sebagai riwayat.
   */
  async consent(auth: AuthContext, memberId: string, input: z.infer<typeof ConsentDecisionSchema>, meta: RequestMeta) {
    if (auth.activeRole !== 'GUARDIAN' || !auth.personId) throw new ForbiddenException('Persetujuan diberikan orang tua/wali.');
    const m = await this.prisma.extracurricularMember.findFirst({
      where: { id: memberId, extracurricular: { schoolId: auth.schoolId } },
      include: { extracurricular: { select: { id: true, name: true, coaches: { select: { employee: { select: { person: { select: { user: { select: { id: true } } } } } } } } } }, student: { select: { person: { select: { fullName: true } } } } },
    });
    if (!m || !(await this.scope.guardianChildIds(auth, 'academic')).includes(m.studentId)) throw new NotFoundException('Pendaftaran tidak ditemukan.');
    const guardian = await this.prisma.guardian.findFirst({ where: { personId: auth.personId, schoolId: auth.schoolId }, select: { id: true } });
    if (!guardian) throw new ForbiddenException('Akun ini tidak terhubung ke data wali.');
    const active = m.status === 'APPLIED' || m.status === 'ACCEPTED' || m.status === 'WAITLISTED';
    if (input.decision === 'REVOKED' ? m.consentStatus !== 'GIVEN' || !active : m.consentStatus !== 'PENDING' || !active) {
      throw conflict(input.decision === 'REVOKED' ? 'Hanya persetujuan yang sudah diberikan dan masih berlaku yang dapat dicabut.' : 'Pendaftaran ini tidak sedang menunggu persetujuan wali.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.guardianConsent.create({ data: { memberId, guardianId: guardian.id, decision: input.decision, note: input.note } });
      if (input.decision === 'GIVEN') {
        await tx.extracurricularMember.update({ where: { id: memberId }, data: { consentStatus: 'GIVEN' } });
      } else if (input.decision === 'DECLINED') {
        await tx.extracurricularMember.update({ where: { id: memberId }, data: { consentStatus: 'DECLINED', status: 'REJECTED', decidedAt: new Date(), decisionNote: `Wali tidak menyetujui: ${input.note}` } });
      } else {
        await tx.extracurricularMember.update({ where: { id: memberId }, data: { consentStatus: 'REVOKED', status: 'WITHDRAWN', withdrawnAt: new Date(), decisionNote: `Persetujuan wali dicabut: ${input.note}` } });
        if (m.status === 'ACCEPTED') await this.promoteWaitlist(tx, m.extracurricularId, auth.userId);
      }
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `extracurricular.consent_${input.decision.toLowerCase()}`, entityType: 'extracurricular_member', entityId: memberId, requestId: meta.requestId, metadata: { note: input.note } }, tx);
      const coachUsers = m.extracurricular.coaches.map((c) => c.employee.person.user?.id).filter((u): u is string => !!u);
      const verb = input.decision === 'GIVEN' ? 'menyetujui' : input.decision === 'DECLINED' ? 'menolak' : 'mencabut persetujuan';
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `extracurricular.consent:${memberId}:${input.decision}`, eventType: 'extracurricular.consent' },
        coachUsers.map((u) => ({ recipientId: u, title: `Wali ${verb}: ${m.extracurricular.name}`, body: m.student.person.fullName, link: `/extracurriculars/${m.extracurricularId}` })));
    }, { timeout: 20000 });
  }

  // ───────────── Sesi dan kehadiran (FR-24.4) ─────────────

  async createSession(auth: AuthContext, id: string, input: z.infer<typeof ExSessionSchema>, meta: RequestMeta) {
    const { row } = await this.manageable(auth, id);
    try {
      const s = await this.prisma.extracurricularSession.create({ data: { extracurricularId: row.id, date: toDbDate(input.date), startTime: input.startTime, endTime: input.endTime, topic: input.topic, createdById: auth.userId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'extracurricular.session_create', entityType: 'extracurricular_session', entityId: s.id, requestId: meta.requestId, metadata: input });
      return { id: s.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Sesi pada tanggal dan jam itu sudah ada.', { startTime: ['Sesi sudah ada.'] });
      throw err;
    }
  }

  async updateSession(auth: AuthContext, sessionId: string, input: z.infer<typeof ExSessionSchema>, meta: RequestMeta) {
    const { s } = await this.sessionOf(auth, sessionId);
    if (s.attendance.length && input.date > todayIn(await schoolTz(this.prisma, auth.schoolId))) {
      throw validationFailed('Sesi yang sudah ada catatan kehadirannya tidak bisa dipindah ke tanggal mendatang.', { date: ['Kehadiran sudah dicatat.'] });
    }
    try {
      await this.prisma.extracurricularSession.update({ where: { id: s.id }, data: { date: toDbDate(input.date), startTime: input.startTime, endTime: input.endTime, topic: input.topic } });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Sesi pada tanggal dan jam itu sudah ada.', { startTime: ['Sesi sudah ada.'] });
      throw err;
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'extracurricular.session_update', entityType: 'extracurricular_session', entityId: sessionId, requestId: meta.requestId, metadata: input });
  }

  private async sessionOf(auth: AuthContext, sessionId: string) {
    const s = await this.prisma.extracurricularSession.findFirst({ where: { id: sessionId, extracurricular: { schoolId: auth.schoolId } }, include: { attendance: true } });
    if (!s) throw new NotFoundException('Sesi tidak ditemukan.');
    const { row } = await this.manageable(auth, s.extracurricularId);
    return { s, row };
  }

  async session(auth: AuthContext, sessionId: string): Promise<ExSessionDetail> {
    const { s, row } = await this.sessionOf(auth, sessionId);
    const members = await this.prisma.extracurricularMember.findMany({
      where: { extracurricularId: row.id, OR: [{ status: 'ACCEPTED' }, { studentId: { in: s.attendance.map((a) => a.studentId) } }] },
      select: { studentId: true, student: { select: { nis: true, person: { select: { fullName: true } } } } },
      distinct: ['studentId'],
    });
    return {
      session: this.sessionView(s),
      extracurricular: { id: row.id, name: row.name },
      clashes: await this.clashes(row.schoolId, s, members.map((m) => ({ studentId: m.studentId, name: m.student.person.fullName }))),
      roster: members
        .map((m) => ({ studentId: m.studentId, fullName: m.student.person.fullName, nis: m.student.nis, status: s.attendance.find((a) => a.studentId === m.studentId)?.status ?? null }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
      canRecord: fromDbDate(s.date) <= todayIn(await schoolTz(this.prisma, auth.schoolId)),
    };
  }

  /** Peserta yang punya pelajaran terbit pada jam sesi (memperhitungkan pelajaran yang ditiadakan). */
  private async clashes(schoolId: string, s: { date: Date; startTime: string; endTime: string }, members: { studentId: string; name: string }[]) {
    const date = fromDbDate(s.date);
    const d = s.date;
    const out: string[] = [];
    for (const m of members) {
      const cls = await this.scope.classOf(m.studentId, date);
      if (!cls) continue;
      const slots = await this.prisma.timetableSlot.findMany({
        where: {
          weekday: isoDayOfWeek(date), startTime: { lt: s.endTime }, endTime: { gt: s.startTime },
          version: { schoolId, classGroupId: cls.id, status: 'PUBLISHED', term: { startDate: { lte: d }, endDate: { gte: d } }, OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: d } }] },
          NOT: { exceptions: { some: { exceptionDate: d, kind: 'CANCELLED' } } },
        },
        select: { startTime: true, endTime: true, teachingAssignment: { select: { subject: { select: { name: true } } } } },
        orderBy: { startTime: 'asc' },
      });
      for (const sl of slots) out.push(`${m.name} (${cls.code}): ${sl.teachingAssignment.subject.name} ${sl.startTime}–${sl.endTime}`);
    }
    return out;
  }

  async saveAttendance(auth: AuthContext, sessionId: string, input: z.infer<typeof ExAttendanceSchema>, meta: RequestMeta) {
    const { s, row } = await this.sessionOf(auth, sessionId);
    if (fromDbDate(s.date) > todayIn(await schoolTz(this.prisma, auth.schoolId))) {
      throw validationFailed('Kehadiran baru bisa dicatat pada hari latihan.', { entries: ['Sesi belum berlangsung.'] });
    }
    const allowed = new Set((await this.prisma.extracurricularMember.findMany({ where: { extracurricularId: row.id, status: 'ACCEPTED' }, select: { studentId: true } })).map((m) => m.studentId));
    for (const a of s.attendance) allowed.add(a.studentId);
    const bad = input.entries.filter((e) => !allowed.has(e.studentId));
    if (bad.length) throw validationFailed('Hanya peserta yang diterima yang dicatat kehadirannya.');
    await this.prisma.$transaction(async (tx) => {
      for (const e of input.entries) {
        await tx.extracurricularAttendance.upsert({
          where: { sessionId_studentId: { sessionId, studentId: e.studentId } },
          create: { sessionId, studentId: e.studentId, status: e.status, recordedById: auth.userId },
          update: { status: e.status, recordedById: auth.userId, recordedAt: new Date() },
        });
      }
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'extracurricular.attendance', entityType: 'extracurricular_session', entityId: sessionId, requestId: meta.requestId, metadata: { count: input.entries.length } }, tx);
    }, { timeout: 20000 });
  }

  // ───────────── Portal siswa/wali (FR-24.2, FR-24.5) ─────────────

  async mine(auth: AuthContext, studentId?: string): Promise<MyExtracurriculars> {
    const sid = await this.scope.portalStudentId(auth, 'academic', studentId);
    const year = await this.yearOf(auth.schoolId);
    const [open, memberships] = await Promise.all([
      auth.activeRole === 'STUDENT' && year
        ? this.prisma.extracurricular.findMany({ where: { schoolId: auth.schoolId, academicYearId: year.id, status: 'OPEN' }, include: EX_INCLUDE, orderBy: { name: 'asc' } })
        : Promise.resolve([]),
      this.prisma.extracurricularMember.findMany({
        where: { studentId: sid, ...(year ? { extracurricular: { academicYearId: year.id } } : {}) },
        include: { extracurricular: { include: EX_INCLUDE } },
        orderBy: { appliedAt: 'desc' },
      }),
    ]);
    const c = await this.counts([...open.map((o) => o.id), ...memberships.map((m) => m.extracurricularId)]);
    const att = await this.prisma.extracurricularAttendance.findMany({ where: { studentId: sid, session: { extracurricularId: { in: memberships.map((m) => m.extracurricularId) } } }, select: { status: true, session: { select: { extracurricularId: true } } } });
    const activeByEx = new Map(memberships.filter((m) => ACTIVE_MEMBER.includes(m.status) || m.status === 'REJECTED').map((m) => [m.extracurricularId, m] as const));
    return {
      open: open.map((o) => {
        const mm = memberships.find((m) => m.extracurricularId === o.id && ACTIVE_MEMBER.includes(m.status)) ?? activeByEx.get(o.id);
        return { ...this.view(o, c(o.id), auth, null), myStatus: mm?.status ?? null, memberId: mm && ACTIVE_MEMBER.includes(mm.status) ? mm.id : null };
      }),
      mine: memberships
        .filter((m) => m.status !== 'WITHDRAWN')
        .map((m) => {
          const mine = att.filter((a) => a.session.extracurricularId === m.extracurricularId);
          return { memberId: m.id, extracurricular: this.view(m.extracurricular, c(m.extracurricularId), auth, null), status: m.status, consentStatus: m.consentStatus, attendance: { present: mine.filter((a) => a.status === 'PRESENT').length, total: mine.length } };
        }),
      achievements: await this.achievements.forStudent(auth, sid, auth.activeRole !== 'STUDENT'),
    };
  }

  /** Pendaftar menunggu keputusan pada ekskul yang dikelola pengguna. */
  async pendingForMe(auth: AuthContext) {
    const me = await this.myEmployeeId(auth);
    if (!this.isCoordinator(auth) && !me) return 0;
    return this.prisma.extracurricularMember.count({
      where: { status: 'APPLIED', extracurricular: { schoolId: auth.schoolId, ...(this.isCoordinator(auth) ? {} : { coaches: { some: { employeeId: me! } } }) } },
    });
  }
}
