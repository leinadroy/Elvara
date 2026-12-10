import type { Readable } from 'node:stream';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AchievementSchema, AchievementStatus, AchievementView, VerifyAchievementSchema } from '@smart-school/contracts';
import type { z } from 'zod';
import { ScopeService } from '../academics/scope.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Env } from '../config/env.js';
import type { UploadedFile } from '../documents/documents.service.js';
import { storePrivateUpload } from '../documents/private-upload.js';
import { StorageService } from '../documents/storage.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const INCLUDE = {
  student: { select: { id: true, nis: true, person: { select: { fullName: true, user: { select: { id: true } } } } } },
  extracurricular: { select: { id: true, name: true, coaches: { select: { employeeId: true } } } },
} satisfies Prisma.AchievementInclude;
type Row = Prisma.AchievementGetPayload<{ include: typeof INCLUDE }>;

/**
 * Prestasi siswa (ADR 0007). Siswa mengajukan prestasinya sendiri dan menunggu verifikasi; pembina (untuk ekskulnya)
 * atau koordinator mencatat langsung sebagai terverifikasi dan memverifikasi pengajuan. Wali hanya melihat yang terverifikasi.
 */
@Injectable()
export class AchievementsService {
  private readonly maxBytes: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
    config: ConfigService<Env, true>,
  ) {
    this.maxBytes = config.get('MAX_UPLOAD_MB', { infer: true }) * 1024 * 1024;
  }

  private isCoordinator(auth: AuthContext) {
    return auth.permissions.has('extracurricular:manage');
  }

  private async me(auth: AuthContext) {
    return (await this.scope.employee(auth))?.id ?? null;
  }

  /** Boleh memverifikasi: koordinator, atau pembina ekskul terkait. */
  private canVerify(r: Row, auth: AuthContext, myEmployeeId: string | null) {
    return this.isCoordinator(auth) || (!!myEmployeeId && !!r.extracurricular?.coaches.some((c) => c.employeeId === myEmployeeId));
  }

  view(r: Row, auth: AuthContext, myEmployeeId: string | null): AchievementView {
    const verifier = this.canVerify(r, auth, myEmployeeId);
    return {
      id: r.id,
      student: { id: r.student.id, fullName: r.student.person.fullName, nis: r.student.nis },
      extracurricular: r.extracurricular ? { id: r.extracurricular.id, name: r.extracurricular.name } : null,
      title: r.title, level: r.level, result: r.result, organizer: r.organizer, eventDate: fromDbDate(r.eventDate), status: r.status, verifyNote: r.verifyNote,
      proof: r.proofFileName ? { fileName: r.proofFileName, sizeBytes: r.proofSizeBytes ?? 0 } : null,
      can: {
        verify: r.status === 'SUBMITTED' && verifier,
        uploadProof: r.status === 'SUBMITTED' && (r.submittedById === auth.userId || verifier),
      },
    };
  }

  /** Prestasi seorang siswa untuk portal: siswa melihat semua miliknya, wali hanya yang terverifikasi. */
  async forStudent(auth: AuthContext, studentId: string, verifiedOnly: boolean): Promise<AchievementView[]> {
    const rows = await this.prisma.achievement.findMany({ where: { studentId, ...(verifiedOnly ? { status: 'VERIFIED' } : {}) }, include: INCLUDE, orderBy: { eventDate: 'desc' } });
    return rows.map((r) => this.view(r, auth, null));
  }

  /** Daftar untuk koordinator (semua) atau pembina (ekskul yang dibina). */
  async list(auth: AuthContext, q: { status?: AchievementStatus; extracurricularId?: string }): Promise<AchievementView[]> {
    const me = await this.me(auth);
    if (!this.isCoordinator(auth) && !me) throw new ForbiddenException('Hanya koordinator atau pembina ekstrakurikuler.');
    const rows = await this.prisma.achievement.findMany({
      where: {
        schoolId: auth.schoolId, status: q.status, extracurricularId: q.extracurricularId,
        ...(this.isCoordinator(auth) ? {} : { extracurricular: { coaches: { some: { employeeId: me! } } } }),
      },
      include: INCLUDE,
      orderBy: [{ status: 'asc' }, { eventDate: 'desc' }],
      take: 300,
    });
    return rows.map((r) => this.view(r, auth, me));
  }

  async create(auth: AuthContext, input: z.infer<typeof AchievementSchema>, meta: RequestMeta) {
    const me = await this.me(auth);
    let studentId: string;
    let status: AchievementStatus;
    if (auth.activeRole === 'STUDENT') {
      const s = await this.scope.student(auth);
      if (!s) throw new ForbiddenException('Akun ini tidak terhubung ke data siswa.');
      studentId = s.id;
      status = 'SUBMITTED';
      if (input.extracurricularId && !(await this.prisma.extracurricularMember.findFirst({ where: { extracurricularId: input.extracurricularId, studentId, status: 'ACCEPTED' } }))) {
        throw validationFailed('Pilih ekstrakurikuler yang Anda ikuti.', { extracurricularId: ['Bukan ekstrakurikuler Anda.'] });
      }
    } else {
      if (!input.studentId) throw validationFailed('Pilih siswa.', { studentId: ['Siswa wajib.'] });
      studentId = input.studentId;
      if (!(await this.prisma.student.findFirst({ where: { id: studentId, schoolId: auth.schoolId } }))) throw validationFailed('Siswa tidak ditemukan.', { studentId: ['Pilih siswa.'] });
      if (!this.isCoordinator(auth)) {
        // Pembina: hanya untuk peserta ekskul yang dibinanya.
        const ok = me && input.extracurricularId && (await this.prisma.extracurricularMember.findFirst({ where: { extracurricularId: input.extracurricularId, studentId, status: 'ACCEPTED', extracurricular: { coaches: { some: { employeeId: me } } } } }));
        if (!ok) throw new ForbiddenException('Pembina mencatat prestasi peserta ekstrakurikuler yang dibinanya.');
      }
      status = 'VERIFIED';
    }
    if (input.extracurricularId && !(await this.prisma.extracurricular.findFirst({ where: { id: input.extracurricularId, schoolId: auth.schoolId } }))) throw validationFailed('Ekstrakurikuler tidak ditemukan.', { extracurricularId: ['Pilih ekstrakurikuler.'] });
    const a = await this.prisma.achievement.create({
      data: {
        schoolId: auth.schoolId, studentId, extracurricularId: input.extracurricularId ?? null, title: input.title, level: input.level, result: input.result, organizer: input.organizer,
        eventDate: toDbDate(input.eventDate), status, submittedById: auth.userId, ...(status === 'VERIFIED' ? { verifiedById: auth.userId, verifiedAt: new Date() } : {}),
      },
    });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'achievement.create', entityType: 'achievement', entityId: a.id, requestId: meta.requestId, metadata: { studentId, status, title: input.title } });
    return { id: a.id, status };
  }

  private async load(auth: AuthContext, id: string) {
    const r = await this.prisma.achievement.findFirst({ where: { id, schoolId: auth.schoolId }, include: INCLUDE });
    if (!r) throw new NotFoundException('Prestasi tidak ditemukan.');
    const me = await this.me(auth);
    return { r, me, view: this.view(r, auth, me) };
  }

  async uploadProof(auth: AuthContext, id: string, file: UploadedFile | undefined, meta: RequestMeta) {
    const { r, view } = await this.load(auth, id);
    if (!view.can.uploadProof) throw new ForbiddenException('Bukti hanya diunggah pengaju atau verifikator selama menunggu verifikasi.');
    const stored = await storePrivateUpload(this.storage, file, this.maxBytes);
    try {
      await this.prisma.achievement.update({ where: { id }, data: { proofFileName: stored.fileName, proofMimeType: stored.mimeType, proofSizeBytes: stored.sizeBytes, proofStorageKey: stored.storageKey } });
    } catch (err) {
      await this.storage.remove(stored.storageKey);
      throw err;
    }
    if (r.proofStorageKey) await this.storage.remove(r.proofStorageKey);
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'achievement.proof', entityType: 'achievement', entityId: id, requestId: meta.requestId, metadata: { fileName: stored.fileName } });
  }

  /** Bukti dibuka siswa pemilik, wali anak (hanya prestasi terverifikasi), koordinator, atau pembina terkait. */
  async openProof(auth: AuthContext, id: string, meta: RequestMeta): Promise<{ stream: Readable; size: number; mimeType: string; fileName: string }> {
    const { r, me } = await this.load(auth, id);
    const student = await this.scope.student(auth);
    const allowed =
      this.canVerify(r, auth, me) ||
      (student && student.id === r.studentId) ||
      (auth.activeRole === 'GUARDIAN' && r.status === 'VERIFIED' && (await this.scope.guardianChildIds(auth, 'academic')).includes(r.studentId));
    if (!allowed || !r.proofStorageKey) throw new NotFoundException('Bukti tidak ditemukan.');
    const file = await this.storage.open(r.proofStorageKey).catch(() => {
      throw new NotFoundException('File bukti tidak tersedia.');
    });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'achievement.proof_open', entityType: 'achievement', entityId: id, requestId: meta.requestId });
    return { ...file, mimeType: r.proofMimeType ?? 'application/octet-stream', fileName: r.proofFileName ?? 'bukti' };
  }

  async verify(auth: AuthContext, id: string, input: z.infer<typeof VerifyAchievementSchema>, meta: RequestMeta) {
    const { r, view } = await this.load(auth, id);
    if (!view.can.verify) throw r.status !== 'SUBMITTED' ? conflict('Prestasi sudah diverifikasi atau ditolak.') : new ForbiddenException('Hanya koordinator atau pembina ekstrakurikuler terkait yang memverifikasi.');
    const to: AchievementStatus = input.approve ? 'VERIFIED' : 'REJECTED';
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.achievement.updateMany({ where: { id, status: 'SUBMITTED' }, data: { status: to, verifiedById: auth.userId, verifiedAt: new Date(), verifyNote: input.note } });
      if (!n.count) throw conflict('Prestasi sudah diputuskan; muat ulang halaman.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: input.approve ? 'achievement.verify' : 'achievement.reject', entityType: 'achievement', entityId: id, requestId: meta.requestId, metadata: { note: input.note } }, tx);
      const uid = r.student.person.user?.id;
      if (uid) {
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `achievement.decided:${id}`, eventType: 'achievement.decided' }, [
          { recipientId: uid, title: `Prestasi ${input.approve ? 'terverifikasi' : 'ditolak'}`, body: `${r.title}: ${r.result}.${input.note ? ` ${input.note}` : ''}`, link: '/student/extracurriculars' },
        ]);
      }
    });
  }
}
