import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { ExitDecisionSchema, ExitPermitQuerySchema, ExitPermitSchema, ExitPermitStatus, ExitPermitView, MyDuty, PickupOption, ReleaseSchema } from '@smart-school/contracts';
import { GUARDIAN_RELATIONSHIP_LABELS } from '@smart-school/contracts';
import type { z } from 'zod';
import { validOn } from '../academics/classes.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, longDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type Db, schoolTz, USER_NAME_SELECT, userName } from '../services/service-helpers.js';
import { postName, SecurityDutyService } from './security-duty.service.js';

const OPEN: ExitPermitStatus[] = ['SUBMITTED', 'APPROVED', 'NEEDS_REVIEW'];
const POST_SELECT = { select: { id: true, room: { select: { name: true, buildingId: true, floor: { select: { building: { select: { name: true } } } } } } } } as const;

const PERMIT_INCLUDE = {
  student: { select: { id: true, nis: true, person: { select: { fullName: true } } } },
  pickupGuardian: { select: { id: true, person: { select: { fullName: true } } } },
  exitPost: POST_SELECT,
  release: { include: { post: POST_SELECT } },
} satisfies Prisma.StudentExitPermitInclude;
type PermitRow = Prisma.StudentExitPermitGetPayload<{ include: typeof PERMIT_INCLUDE }>;

/** Bentuk tampilan untuk siapa: staf melihat catatan internal; wali dan siswa tidak (FR-28.7). */
type Audience = 'staff' | 'portal';

/**
 * Izin keluar siswa dan penjemputan (PRD R4a E28, ADR 0009). Diajukan wali (portal) atau wali kelas/admin; diputuskan
 * wali kelas rombel siswa atau admin, bukan oleh pengaju. Pelepasan di pos hanya untuk izin disetujui hari itu, oleh
 * petugas yang sedang bertugas. Penjemput tidak sesuai menghentikan pelepasan dan meminta tinjauan.
 */
@Injectable()
export class ExitPermitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly duty: SecurityDutyService,
  ) {}

  private isAdmin(auth: AuthContext) {
    return auth.permissions.has('security:coordinate');
  }

  // ───────────── Cakupan ─────────────

  /** Tautan wali aktif dan terverifikasi milik pengguna (portal wali). */
  private async myGuardianLinks(auth: AuthContext) {
    if (auth.activeRole !== 'GUARDIAN' || !auth.personId) return [];
    const now = new Date();
    return this.prisma.studentGuardian.findMany({
      where: { status: 'VERIFIED', validFrom: { lte: now }, OR: [{ validUntil: null }, { validUntil: { gt: now } }], guardian: { personId: auth.personId, schoolId: auth.schoolId } },
      select: { studentId: true, guardianId: true },
    });
  }

  private async myEmployeeId(auth: AuthContext) {
    if (!auth.personId) return null;
    return (await this.prisma.employee.findFirst({ where: { personId: auth.personId, schoolId: auth.schoolId }, select: { id: true } }))?.id ?? null;
  }

  /** Rombel siswa pada tanggal itu, beserta gedung ruang utamanya. */
  private async classOf(db: Db, studentId: string, date: string) {
    const e = await db.enrollment.findFirst({ where: { studentId, ...validOn(date) }, select: { classGroup: { select: { id: true, code: true, mainRoom: { select: { buildingId: true } } } } } });
    return e ? { id: e.classGroup.id, code: e.classGroup.code, buildingId: e.classGroup.mainRoom?.buildingId ?? null } : null;
  }

  /** Pengguna wali kelas rombel siswa pada tanggal itu. */
  private async homeroomUserIds(db: Db, studentId: string, date: string) {
    const cls = await this.classOf(db, studentId, date);
    if (!cls) return [];
    const rows = await db.homeroomAssignment.findMany({
      where: { classGroupId: cls.id, ...validOn(date) },
      select: { employee: { select: { person: { select: { user: { select: { id: true, status: true } } } } } } },
    });
    return rows.map((r) => r.employee.person.user).filter((u) => u && u.status === 'ACTIVE').map((u) => u!.id);
  }

  private async isHomeroomOf(auth: AuthContext, studentId: string, date: string) {
    const emp = await this.myEmployeeId(auth);
    if (!emp) return false;
    const cls = await this.classOf(this.prisma, studentId, date);
    if (!cls) return false;
    return !!(await this.prisma.homeroomAssignment.findFirst({ where: { classGroupId: cls.id, employeeId: emp, ...validOn(date) }, select: { id: true } }));
  }

  /** Siswa rombel binaan saya hari ini (wali kelas). */
  private async homeroomStudentIds(auth: AuthContext, today: string) {
    const emp = await this.myEmployeeId(auth);
    if (!emp) return [];
    const classes = await this.prisma.homeroomAssignment.findMany({ where: { employeeId: emp, ...validOn(today) }, select: { classGroupId: true } });
    if (!classes.length) return [];
    const rows = await this.prisma.enrollment.findMany({ where: { classGroupId: { in: classes.map((c) => c.classGroupId) }, ...validOn(today) }, select: { studentId: true } });
    return [...new Set(rows.map((r) => r.studentId))];
  }

  /** Boleh mengajukan untuk siswa ini: wali terverifikasi, atau wali kelas/admin. */
  private async assertCanRequest(auth: AuthContext, studentId: string, date: string) {
    if (auth.activeRole === 'GUARDIAN') {
      const links = await this.myGuardianLinks(auth);
      if (!links.some((l) => l.studentId === studentId)) throw new ForbiddenException('Data siswa ini tidak tersedia untuk Anda.');
      return;
    }
    if (!auth.permissions.has('exit-permits:request')) throw new ForbiddenException('Anda tidak berhak mengajukan izin keluar.');
    if (this.isAdmin(auth)) return;
    if (!(await this.isHomeroomOf(auth, studentId, date))) throw new ForbiddenException('Izin keluar hanya dapat diajukan wali kelas siswa ini atau admin.');
  }

  private async canDecide(auth: AuthContext, p: { studentId: string; permitDate: Date; requestedById: string; status: ExitPermitStatus }) {
    if (!auth.permissions.has('exit-permits:approve')) return false;
    if (p.status !== 'SUBMITTED' && p.status !== 'NEEDS_REVIEW') return false;
    if (p.requestedById === auth.userId) return false;
    return this.isAdmin(auth) || this.isHomeroomOf(auth, p.studentId, fromDbDate(p.permitDate));
  }

  // ───────────── Penjemput ─────────────

  private async pickupLinks(db: Db, studentId: string) {
    const now = new Date();
    return db.studentGuardian.findMany({
      where: { studentId, status: 'VERIFIED', canPickUp: true, validFrom: { lte: now }, OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
      select: { guardianId: true, relationship: true, guardian: { select: { person: { select: { fullName: true } } } } },
    });
  }

  async pickupOptions(auth: AuthContext, studentId: string): Promise<PickupOption[]> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    await this.assertCanRequest(auth, studentId, todayIn(tz));
    const links = await this.pickupLinks(this.prisma, studentId);
    return links.map((l) => ({ guardianId: l.guardianId, name: l.guardian.person.fullName, relationship: GUARDIAN_RELATIONSHIP_LABELS[l.relationship] }));
  }

  /** Penjemput wali harus tertaut, terverifikasi, dan berhak jemput (FR-28.6). */
  private async resolvePickup(db: Db, studentId: string, input: { pickupGuardianId?: string | null; pickupName?: string | null; pickupRelation?: string | null }) {
    if (input.pickupGuardianId) {
      const ok = (await this.pickupLinks(db, studentId)).some((l) => l.guardianId === input.pickupGuardianId);
      if (!ok) throw validationFailed('Wali ini tidak berhak menjemput siswa.', { pickupGuardianId: ['Tidak berhak menjemput. Hak jemput diatur admin pada data siswa.'] });
      return { pickupGuardianId: input.pickupGuardianId, pickupName: null, pickupRelation: null };
    }
    return { pickupGuardianId: null, pickupName: input.pickupName!.trim(), pickupRelation: input.pickupRelation!.trim() };
  }

  // ───────────── Tampilan ─────────────

  private async views(rows: PermitRow[], auth: AuthContext, audience: Audience): Promise<ExitPermitView[]> {
    const userIds = [...new Set(rows.flatMap((r) => [r.requestedById, r.decidedById, r.release?.guardUserId]).filter((x): x is string => !!x))];
    const users = userIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { ...USER_NAME_SELECT, roles: { select: { role: true } } } })
      : [];
    const user = (id: string | null | undefined) => (id ? users.find((u) => u.id === id) : undefined);
    const classes = new Map<string, string | null>();
    for (const r of rows) {
      const k = `${r.studentId}:${fromDbDate(r.permitDate)}`;
      if (!classes.has(k)) classes.set(k, (await this.classOf(this.prisma, r.studentId, fromDbDate(r.permitDate)))?.code ?? null);
    }
    const out: ExitPermitView[] = [];
    for (const r of rows) {
      const requester = user(r.requestedById);
      const decider = user(r.decidedById);
      out.push({
        id: r.id,
        student: { id: r.student.id, fullName: r.student.person.fullName, nis: r.student.nis, classCode: classes.get(`${r.studentId}:${fromDbDate(r.permitDate)}`) ?? null },
        date: fromDbDate(r.permitDate),
        plannedTime: r.plannedTime,
        reasonCategory: r.reasonCategory,
        reasonNote: r.reasonNote,
        requestedBy: { name: requester ? userName(requester) : '—', byGuardian: !!requester?.roles.some((x) => x.role === 'GUARDIAN') && !requester.roles.some((x) => x.role !== 'GUARDIAN' && x.role !== 'STUDENT') },
        pickup: r.pickupGuardian
          ? { guardianId: r.pickupGuardian.id, name: r.pickupGuardian.person.fullName, relation: 'Wali tertaut', viaGuardianLink: true }
          : { guardianId: null, name: r.pickupName ?? '—', relation: r.pickupRelation ?? '—', viaGuardianLink: false },
        exitPost: r.exitPost ? { id: r.exitPost.id, name: postName(r.exitPost.room) } : null,
        status: r.status,
        decision: r.decidedAt ? { by: decider ? userName(decider) : '—', at: r.decidedAt.toISOString(), note: r.decisionNote } : null,
        reviewNote: audience === 'staff' ? r.reviewNote : null,
        cancelReason: r.cancelReason,
        release: r.release
          ? { at: r.release.releasedAt.toISOString(), post: postName(r.release.post.room), by: audience === 'staff' ? (user(r.release.guardUserId) ? userName(user(r.release.guardUserId)!) : null) : null, pickupDescription: audience === 'staff' ? r.release.pickupDescription : null }
          : null,
        version: r.version,
        canDecide: audience === 'staff' ? await this.canDecide(auth, r) : false,
        canCancel: OPEN.includes(r.status) && (r.requestedById === auth.userId || (audience === 'staff' && auth.permissions.has('exit-permits:approve') && (this.isAdmin(auth) || (await this.isHomeroomOf(auth, r.studentId, fromDbDate(r.permitDate)))))),
        createdAt: r.createdAt.toISOString(),
      });
    }
    return out;
  }

  // ───────────── Pengajuan dan keputusan ─────────────

  async create(auth: AuthContext, input: z.infer<typeof ExitPermitSchema>, meta: RequestMeta) {
    const student = await this.prisma.student.findFirst({ where: { id: input.studentId, schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true, person: { select: { fullName: true } } } });
    if (!student) throw validationFailed('Siswa tidak ditemukan.', { studentId: ['Siswa tidak ditemukan.'] });
    await this.assertCanRequest(auth, student.id, input.date);
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz);
    if (input.date < today) throw validationFailed('Tanggal izin sudah lewat.', { date: ['Pilih hari ini atau setelahnya.'] });
    if (input.date > addDays(today, 14)) throw validationFailed('Izin keluar paling lama diajukan 14 hari sebelumnya.', { date: ['Maksimal 14 hari ke depan.'] });
    if (input.date === today && atTimeIn(input.date, input.plannedTime, tz) < new Date(Date.now() - 15 * 60 * 1000)) {
      throw validationFailed('Jam keluar sudah lewat.', { plannedTime: ['Jam keluar sudah lewat.'] });
    }
    if (input.exitPostId && !(await this.prisma.securityPost.findFirst({ where: { id: input.exitPostId, schoolId: auth.schoolId, isActive: true }, select: { id: true } }))) {
      throw validationFailed('Pos keluar tidak ditemukan.', { exitPostId: ['Pos tidak ditemukan.'] });
    }
    const pickup = await this.resolvePickup(this.prisma, student.id, input);
    const open = await this.prisma.studentExitPermit.findFirst({ where: { studentId: student.id, permitDate: toDbDate(input.date), status: { in: OPEN } }, select: { id: true } });
    if (open) throw conflict('Siswa ini sudah punya izin keluar yang masih berjalan pada tanggal itu.');
    const permit = await this.prisma.$transaction(async (tx) => {
      const p = await tx.studentExitPermit.create({
        data: {
          schoolId: auth.schoolId, studentId: student.id, permitDate: toDbDate(input.date), plannedTime: input.plannedTime, reasonCategory: input.reasonCategory,
          reasonNote: input.reasonNote ?? null, requestedById: auth.userId, exitPostId: input.exitPostId ?? null, ...pickup,
        },
      });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'exit_permit.create', entityType: 'student_exit_permit', entityId: p.id, requestId: meta.requestId, metadata: { studentId: student.id, date: input.date } }, tx);
      // Penyetuju: wali kelas (selain pengaju); tanpa wali kelas, admin.
      let approvers = (await this.homeroomUserIds(tx, student.id, input.date)).filter((u) => u !== auth.userId);
      if (!approvers.length) approvers = (await this.duty.coordinators(tx, auth.schoolId)).filter((u) => u !== auth.userId);
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `exit_permit.submitted:${p.id}`, eventType: 'exit_permit.submitted' },
        approvers.map((recipientId) => ({ recipientId, title: `Izin keluar menunggu persetujuan: ${student.person.fullName}`, body: `${longDate(input.date)} pukul ${input.plannedTime}.`, link: '/exit-permits' })));
      return p;
    });
    return { id: permit.id };
  }

  async decide(auth: AuthContext, id: string, input: z.infer<typeof ExitDecisionSchema>, meta: RequestMeta) {
    const p = await this.prisma.studentExitPermit.findFirst({ where: { id, schoolId: auth.schoolId }, include: { student: { select: { person: { select: { fullName: true } } } } } });
    if (!p) throw new NotFoundException('Izin keluar tidak ditemukan.');
    if (p.requestedById === auth.userId) throw new ForbiddenException('Anda tidak dapat memutuskan pengajuan Anda sendiri.');
    if (!(await this.canDecide(auth, p))) {
      if (p.status !== 'SUBMITTED' && p.status !== 'NEEDS_REVIEW') throw conflict('Izin ini sudah diputuskan.');
      throw new ForbiddenException('Izin keluar hanya diputuskan wali kelas siswa ini atau admin.');
    }
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const date = fromDbDate(p.permitDate);
    if (date < todayIn(tz)) throw conflict('Tanggal izin sudah lewat.');
    const approve = input.decision === 'APPROVE';
    const changePickup = approve && (input.pickupGuardianId || input.pickupName);
    const pickup = changePickup ? await this.resolvePickup(this.prisma, p.studentId, input) : {};
    if (approve && !changePickup && p.pickupGuardianId) await this.resolvePickup(this.prisma, p.studentId, { pickupGuardianId: p.pickupGuardianId });
    const status: ExitPermitStatus = approve ? 'APPROVED' : 'REJECTED';
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.studentExitPermit.updateMany({
        where: { id, version: input.version, status: { in: ['SUBMITTED', 'NEEDS_REVIEW'] } },
        data: { status, decidedById: auth.userId, decidedAt: new Date(), decisionNote: input.note ?? null, version: { increment: 1 }, ...pickup },
      });
      if (!n.count) throw conflict('Izin ini baru saja diubah pengguna lain. Muat ulang halaman.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'exit_permit.decide', entityType: 'student_exit_permit', entityId: id, requestId: meta.requestId, metadata: { decision: input.decision, previousStatus: p.status, pickupChanged: !!changePickup } }, tx);
      const guardians = await this.guardianRecipients(tx, p.studentId, p.requestedById);
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `exit_permit.decided:${id}:${input.version}`, eventType: 'exit_permit.decided' },
        guardians.map((recipientId) => ({
          recipientId,
          title: `Izin keluar ${approve ? 'disetujui' : 'ditolak'}: ${p.student.person.fullName}`,
          body: approve ? `${longDate(date)} pukul ${p.plannedTime}. Penjemput menunjukkan identitas di pos.` : `Alasan: ${input.note}`,
          link: '/guardian/exit-permits',
        })));
    });
    if (approve && date === todayIn(tz)) await this.notifyGuards(id);
  }

  async cancel(auth: AuthContext, id: string, reason: string, meta: RequestMeta) {
    const p = await this.prisma.studentExitPermit.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!p) throw new NotFoundException('Izin keluar tidak ditemukan.');
    const own = p.requestedById === auth.userId;
    const guardianOfChild = auth.activeRole === 'GUARDIAN' && (await this.myGuardianLinks(auth)).some((l) => l.studentId === p.studentId);
    const approver = auth.activeRole !== 'GUARDIAN' && auth.permissions.has('exit-permits:approve') && (this.isAdmin(auth) || (await this.isHomeroomOf(auth, p.studentId, fromDbDate(p.permitDate))));
    if (!own && !guardianOfChild && !approver) throw new ForbiddenException('Anda tidak dapat membatalkan izin ini.');
    const n = await this.prisma.studentExitPermit.updateMany({ where: { id, status: { in: OPEN } }, data: { status: 'CANCELLED', cancelReason: reason, version: { increment: 1 } } });
    if (!n.count) throw conflict('Izin ini tidak dapat dibatalkan lagi.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'exit_permit.cancel', entityType: 'student_exit_permit', entityId: id, requestId: meta.requestId, metadata: { reason, previousStatus: p.status } });
  }

  // ───────────── Daftar ─────────────

  async list(auth: AuthContext, q: z.infer<typeof ExitPermitQuerySchema>): Promise<ExitPermitView[]> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz);
    let studentIds: string[] | null = null;
    let audience: Audience = 'staff';
    if (auth.activeRole === 'GUARDIAN') {
      studentIds = [...new Set((await this.myGuardianLinks(auth)).map((l) => l.studentId))];
      audience = 'portal';
    } else if (auth.activeRole === 'STUDENT') {
      const s = auth.personId ? await this.prisma.student.findFirst({ where: { personId: auth.personId, schoolId: auth.schoolId }, select: { id: true } }) : null;
      studentIds = s ? [s.id] : [];
      audience = 'portal';
    } else if (!auth.permissions.has('exit-permits:approve')) {
      throw new ForbiddenException('Anda tidak berhak melihat izin keluar.');
    } else if (!this.isAdmin(auth)) {
      studentIds = await this.homeroomStudentIds(auth, today);
    }
    if (studentIds && q.studentId) studentIds = studentIds.filter((s) => s === q.studentId);
    if (studentIds && !studentIds.length) return [];
    const where: Prisma.StudentExitPermitWhereInput = {
      schoolId: auth.schoolId,
      ...(studentIds ? { studentId: { in: studentIds } } : q.studentId ? { studentId: q.studentId } : {}),
      ...(q.status ? { status: q.status } : {}),
      permitDate: q.date ? toDbDate(q.date) : { gte: toDbDate(addDays(today, -30)) },
    };
    const rows = await this.prisma.studentExitPermit.findMany({ where, include: PERMIT_INCLUDE, orderBy: [{ permitDate: 'desc' }, { plannedTime: 'asc' }], take: 200 });
    return this.views(rows, auth, audience);
  }

  async pendingCount(auth: AuthContext) {
    if (!auth.permissions.has('exit-permits:approve')) return 0;
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz);
    const studentIds = this.isAdmin(auth) ? null : await this.homeroomStudentIds(auth, today);
    if (studentIds && !studentIds.length) return 0;
    return this.prisma.studentExitPermit.count({
      where: { schoolId: auth.schoolId, status: { in: ['SUBMITTED', 'NEEDS_REVIEW'] }, permitDate: { gte: toDbDate(today) }, requestedById: { not: auth.userId }, ...(studentIds ? { studentId: { in: studentIds } } : {}) },
    });
  }

  // ───────────── Pos ─────────────

  /** Gedung izin: gedung pos keluar, selain itu gedung ruang utama rombel siswa; null = tidak diketahui (semua pos). */
  private async permitBuilding(p: { studentId: string; permitDate: Date; exitPost: { room: { buildingId: string } } | null }) {
    return p.exitPost?.room.buildingId ?? (await this.classOf(this.prisma, p.studentId, fromDbDate(p.permitDate)))?.buildingId ?? null;
  }

  /** Izin disetujui hari ini yang belum dilepas, untuk gedung yang boleh dilihat petugas (FR-28.4). */
  async forGuards(auth: AuthContext, duty: MyDuty): Promise<ExitPermitView[]> {
    if (!duty.buildingIds.length) return [];
    const rows = await this.prisma.studentExitPermit.findMany({
      where: { schoolId: auth.schoolId, permitDate: toDbDate(duty.date), status: { in: ['APPROVED', 'NEEDS_REVIEW', 'RELEASED'] } },
      include: PERMIT_INCLUDE,
      orderBy: { plannedTime: 'asc' },
    });
    const visible: PermitRow[] = [];
    for (const r of rows) {
      const b = await this.permitBuilding(r);
      if (!b || duty.buildingIds.includes(b)) visible.push(r);
    }
    return this.views(visible, auth, 'staff');
  }

  private async guardPermit(auth: AuthContext, id: string, postId: string) {
    const p = await this.prisma.studentExitPermit.findFirst({ where: { id, schoolId: auth.schoolId }, include: { ...PERMIT_INCLUDE, student: { select: { id: true, nis: true, person: { select: { fullName: true } } } } } });
    if (!p) throw new NotFoundException('Izin keluar tidak ditemukan.');
    const duty = await this.duty.myDuty(auth);
    const post = await this.duty.assertOnPost(auth, postId, duty);
    const b = await this.permitBuilding(p);
    if (b && !duty.activeBuildingIds.includes(b)) throw new ForbiddenException('Izin ini untuk pos di gedung lain.');
    const tz = await schoolTz(this.prisma, auth.schoolId);
    if (fromDbDate(p.permitDate) !== todayIn(tz)) throw conflict('Izin ini bukan untuk hari ini.');
    return { p, post };
  }

  /** Pelepasan (FR-28.4): izin harus disetujui, untuk hari ini, belum dilepas, dan penjemput wali masih berhak jemput. */
  async release(auth: AuthContext, id: string, input: z.infer<typeof ReleaseSchema>, meta: RequestMeta) {
    const { p, post } = await this.guardPermit(auth, id, input.postId);
    if (p.status === 'RELEASED') throw conflict('Siswa ini sudah dilepas.');
    if (p.status !== 'APPROVED') throw conflict('Izin belum disetujui. Siswa tidak dapat dilepas.');
    if (p.pickupGuardianId) {
      const ok = (await this.pickupLinks(this.prisma, p.studentId)).some((l) => l.guardianId === p.pickupGuardianId);
      if (!ok) throw conflict('Penjemput pada izin ini tidak lagi berhak menjemput. Pilih "Penjemput tidak sesuai".');
    }
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.studentExitPermit.updateMany({ where: { id, status: 'APPROVED', version: p.version }, data: { status: 'RELEASED', version: { increment: 1 } } });
      if (!n.count) throw conflict('Izin ini baru saja diubah. Muat ulang halaman.');
      await tx.studentReleaseEvent.create({ data: { permitId: id, guardUserId: auth.userId, postId: post.id, pickupDescription: input.pickupDescription } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'exit_permit.release', entityType: 'student_exit_permit', entityId: id, requestId: meta.requestId, metadata: { postId: post.id } }, tx);
      const guardians = await this.guardianRecipients(tx, p.studentId, p.requestedById);
      const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: await schoolTz(tx, auth.schoolId) }).format(new Date());
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `exit_permit.released:${id}`, eventType: 'exit_permit.released' },
        guardians.map((recipientId) => ({ recipientId, title: `${p.student.person.fullName} sudah dilepas`, body: `Pukul ${time} di ${post.name}.`, link: '/guardian/exit-permits' })));
    });
  }

  /** Penjemput tidak sesuai (FR-28.5): pelepasan berhenti; koordinator dan wali kelas diberi tahu. */
  async mismatch(auth: AuthContext, id: string, postId: string, note: string, meta: RequestMeta) {
    const { p, post } = await this.guardPermit(auth, id, postId);
    if (p.status !== 'APPROVED') throw conflict('Hanya izin yang disetujui dan belum dilepas yang dapat ditandai.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.studentExitPermit.updateMany({ where: { id, status: 'APPROVED', version: p.version }, data: { status: 'NEEDS_REVIEW', reviewNote: `${post.name}: ${note}`, version: { increment: 1 } } });
      if (!n.count) throw conflict('Izin ini baru saja diubah. Muat ulang halaman.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'exit_permit.mismatch', entityType: 'student_exit_permit', entityId: id, requestId: meta.requestId, metadata: { postId: post.id, note } }, tx);
      const recipients = [...new Set([...(await this.duty.coordinators(tx, auth.schoolId)), ...(await this.homeroomUserIds(tx, p.studentId, fromDbDate(p.permitDate)))])].filter((u) => u !== auth.userId);
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `exit_permit.mismatch:${id}:${p.version}`, eventType: 'exit_permit.mismatch' },
        recipients.map((recipientId) => ({ recipientId, title: `Penjemput tidak sesuai: ${p.student.person.fullName}`, body: `${post.name}: ${note}. Siswa belum dilepas; tinjau izinnya.`, link: '/exit-permits' })));
    });
  }

  // ───────────── Notifikasi (E29) ─────────────

  /** Wali pengaju dan wali lain yang berhak melihat kehadiran (FR-29.6). */
  private async guardianRecipients(db: Db, studentId: string, requestedById: string) {
    const now = new Date();
    const links = await db.studentGuardian.findMany({
      where: { studentId, status: 'VERIFIED', canViewAttendance: true, validFrom: { lte: now }, OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
      select: { guardian: { select: { person: { select: { user: { select: { id: true, status: true } } } } } } },
    });
    const ids = links.map((l) => l.guardian.person.user).filter((u) => u && u.status === 'ACTIVE').map((u) => u!.id);
    const requester = await db.user.findUnique({ where: { id: requestedById }, select: { id: true, roles: { select: { role: true } } } });
    if (requester?.roles.some((r) => r.role === 'GUARDIAN')) ids.push(requester.id);
    return [...new Set(ids)];
  }

  /**
   * Izin disetujui untuk hari ini → petugas bertugas di pos keluar (atau gedung siswa) (FR-29.1). Tanpa petugas, ke
   * koordinator hanya bila jam keluar tinggal ≤ 60 menit; selain itu menunggu petugas mulai bertugas (job).
   */
  async notifyGuards(id: string, now = new Date()) {
    const p = await this.prisma.studentExitPermit.findUniqueOrThrow({ where: { id }, include: PERMIT_INCLUDE });
    if (p.status !== 'APPROVED') return false;
    const tz = await schoolTz(this.prisma, p.schoolId);
    const date = fromDbDate(p.permitDate);
    if (date !== todayIn(tz, now)) return false;
    const buildingId = await this.permitBuilding(p);
    const soon = atTimeIn(date, p.plannedTime, tz).getTime() - now.getTime() <= 60 * 60 * 1000;
    const { ids } = await this.duty.dutyRecipients(this.prisma, p.schoolId, { postId: p.exitPostId, buildingId }, soon, now);
    if (!ids.length) return false;
    const pickup = p.pickupGuardian ? p.pickupGuardian.person.fullName : `${p.pickupName} (${p.pickupRelation})`;
    const sent = await this.notifications.emit(null, { schoolId: p.schoolId, sourceEventId: `exit_permit.approved:${id}:${p.version}`, eventType: 'exit_permit.approved' },
      ids.map((recipientId) => ({ recipientId, title: `Izin keluar ${p.plannedTime}: ${p.student.person.fullName}`, body: `Dijemput ${pickup}. Periksa identitas penjemput sebelum melepas.`, link: '/security/exit-permits' })));
    return sent > 0;
  }

  /** Job: izin lewat hari tanpa pelepasan menjadi kedaluwarsa; izin hari ini diberitahukan ke petugas yang mulai bertugas. */
  async sweep(schoolId: string, now = new Date()) {
    const tz = await schoolTz(this.prisma, schoolId);
    const today = todayIn(tz, now);
    const expired = await this.prisma.studentExitPermit.updateMany({ where: { schoolId, status: { in: OPEN }, permitDate: { lt: toDbDate(today) } }, data: { status: 'EXPIRED', version: { increment: 1 } } });
    const approved = await this.prisma.studentExitPermit.findMany({ where: { schoolId, status: 'APPROVED', permitDate: toDbDate(today) }, select: { id: true } });
    let notified = 0;
    for (const a of approved) if (await this.notifyGuards(a.id, now)) notified++;
    return { expired: expired.count, notified };
  }
}
