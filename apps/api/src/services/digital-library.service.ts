import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DigitalAudience, DigitalResourceSchema, DigitalResourceView, UpdateDigitalResourceSchema } from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { validationFailed } from '../common/api-exception.filter.js';
import type { RequestMeta } from '../common/request-meta.js';
import type { Env } from '../config/env.js';
import { safeFileName, sniffMime, type UploadedFile } from '../documents/documents.service.js';
import { StorageService } from '../documents/storage.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const EMPLOYEE_ROLES = ['ADMIN', 'MANAGEMENT', 'CURRICULUM', 'TEACHER', 'STAFF'];

/** Audiens materi digital yang boleh dilihat peran aktif (ADR 0007): pegawai semua, siswa "semua" dan "siswa", wali hanya "semua". */
export function visibleAudiences(auth: AuthContext): DigitalAudience[] {
  if (EMPLOYEE_ROLES.includes(auth.activeRole)) return ['ALL', 'STAFF', 'STUDENTS'];
  if (auth.activeRole === 'STUDENT') return ['ALL', 'STUDENTS'];
  return ['ALL'];
}

type Row = Prisma.DigitalResourceGetPayload<{ include: { catalogItem: { select: { id: true; title: true } } } }>;

export function digitalView(r: Row): DigitalResourceView {
  return {
    id: r.id, title: r.title, description: r.description, audience: r.audience, rightsNote: r.rightsNote, fileName: r.fileName, mimeType: r.mimeType,
    sizeBytes: r.sizeBytes, catalogItem: r.catalogItem, isActive: r.isActive, createdAt: r.createdAt.toISOString(),
  };
}

/**
 * Materi digital perpustakaan (PRD R3 FR-21.7, ADR 0007). File disimpan privat (tanpa URL publik) dan hanya diunduh
 * lewat API setelah audiens diperiksa; setiap unduhan dicatat di audit.
 */
@Injectable()
export class DigitalLibraryService {
  private readonly maxBytes: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    this.maxBytes = config.get('MAX_UPLOAD_MB', { infer: true }) * 1024 * 1024;
  }

  private isManager(auth: AuthContext) {
    return auth.permissions.has('library:manage');
  }

  async list(auth: AuthContext): Promise<DigitalResourceView[]> {
    const rows = await this.prisma.digitalResource.findMany({
      where: { schoolId: auth.schoolId, ...(this.isManager(auth) ? {} : { isActive: true, audience: { in: visibleAudiences(auth) } }) },
      include: { catalogItem: { select: { id: true, title: true } } },
      orderBy: [{ isActive: 'desc' }, { title: 'asc' }],
    });
    return rows.map(digitalView);
  }

  private async checkItem(auth: AuthContext, catalogItemId: string | null | undefined) {
    if (catalogItemId && !(await this.prisma.catalogItem.findFirst({ where: { id: catalogItemId, schoolId: auth.schoolId } }))) {
      throw validationFailed('Judul katalog tidak ditemukan.', { catalogItemId: ['Pilih judul lain.'] });
    }
  }

  async upload(auth: AuthContext, input: z.infer<typeof DigitalResourceSchema>, file: UploadedFile | undefined, meta: RequestMeta) {
    if (!file?.buffer?.length) throw validationFailed('Pilih file yang akan diunggah.', { file: ['File wajib.'] });
    if (file.size > this.maxBytes) throw validationFailed(`Ukuran file melebihi ${this.maxBytes / 1024 / 1024} MB.`, { file: ['File terlalu besar.'] });
    const mimeType = sniffMime(file.buffer);
    if (!mimeType) throw validationFailed('Jenis file tidak didukung.', { file: ['Hanya PDF, JPG, atau PNG.'] });
    await this.checkItem(auth, input.catalogItemId);
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const storageKey = await this.storage.put(file.buffer);
    try {
      const row = await this.prisma.digitalResource.create({
        data: {
          schoolId: auth.schoolId, catalogItemId: input.catalogItemId ?? null, title: input.title, description: input.description, audience: input.audience, rightsNote: input.rightsNote,
          fileName: safeFileName(file.originalname, mimeType), mimeType, sizeBytes: file.size, sha256, storageKey, createdById: auth.userId,
        },
      });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.digital_upload', entityType: 'digital_resource', entityId: row.id, requestId: meta.requestId, metadata: { title: input.title, audience: input.audience, sizeBytes: file.size } });
      return { id: row.id };
    } catch (err) {
      await this.storage.remove(storageKey);
      throw err;
    }
  }

  async update(auth: AuthContext, id: string, input: z.infer<typeof UpdateDigitalResourceSchema>, meta: RequestMeta) {
    await this.checkItem(auth, input.catalogItemId);
    const n = await this.prisma.digitalResource.updateMany({
      where: { id, schoolId: auth.schoolId },
      data: { title: input.title, description: input.description, audience: input.audience, rightsNote: input.rightsNote, catalogItemId: input.catalogItemId ?? null, isActive: input.isActive },
    });
    if (!n.count) throw new NotFoundException('Materi tidak ditemukan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.digital_update', entityType: 'digital_resource', entityId: id, requestId: meta.requestId, metadata: input });
  }

  /** Membuka file untuk diunduh setelah audiens diperiksa; materi nonaktif hanya untuk pustakawan. */
  async open(auth: AuthContext, id: string, meta: RequestMeta): Promise<{ stream: Readable; size: number; mimeType: string; fileName: string }> {
    const r = await this.prisma.digitalResource.findFirst({ where: { id, schoolId: auth.schoolId } });
    const allowed = r && (this.isManager(auth) || (r.isActive && visibleAudiences(auth).includes(r.audience)));
    if (!r || !allowed) throw new NotFoundException('Materi tidak ditemukan.');
    const file = await this.storage.open(r.storageKey).catch(() => {
      throw new NotFoundException('File materi tidak tersedia.');
    });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.digital_download', entityType: 'digital_resource', entityId: id, requestId: meta.requestId });
    return { ...file, mimeType: r.mimeType, fileName: r.fileName };
  }
}
