import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  CameraSchema,
  CameraUpdateSchema,
  CameraView,
  FootageCancelSchema,
  FootageDecisionSchema,
  FootageQuerySchema,
  FootageRequestSchema,
  FootageRequestView,
  FootageSecureSchema,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import type { RequestMeta } from '../common/request-meta.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { isUniqueViolation, USER_NAME_SELECT, userName, usersWithRoles } from '../services/service-helpers.js';

const CAMERA_INCLUDE = { building: { select: { id: true, name: true } }, room: { select: { id: true, code: true, name: true } } } as const;
const REQUEST_INCLUDE = { camera: { select: { id: true, name: true, systemRef: true, building: { select: { name: true } } } }, incident: { select: { id: true, incidentNo: true } } } as const;
type RequestRow = Prisma.FootageRequestGetPayload<{ include: typeof REQUEST_INCLUDE }>;

/**
 * Referensi kamera dan permintaan rekaman CCTV (PRD R4c E54, ADR 0016). Tidak ada video di aplikasi. Permintaan
 * disetujui pemegang `footage:approve` selain pengaju; admin mencatat rekaman sudah diamankan di sistem CCTV.
 */
@Injectable()
export class CctvService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Admin dan kepala sekolah melihat kode sistem CCTV; petugas tidak. */
  private seesSystemRef(auth: AuthContext) {
    return auth.permissions.has('access:manage') || auth.permissions.has('footage:approve') || auth.permissions.has('footage:request');
  }

  private seesCameras(auth: AuthContext) {
    return this.seesSystemRef(auth) || auth.permissions.has('access-log:read') || auth.permissions.has('security:operate');
  }

  /** Melihat semua permintaan; selain itu hanya permintaan sendiri. */
  private seesAllRequests(auth: AuthContext) {
    return auth.permissions.has('footage:approve') || auth.permissions.has('footage:request') || auth.permissions.has('access:manage');
  }

  /** Pengguna aktif berperan kepala sekolah (Manajemen). */
  private async heads(schoolId: string) {
    return new Set((await usersWithRoles(this.prisma, schoolId, ['MANAGEMENT'])).map((u) => u.id));
  }

  /**
   * Penyetuju (PRD R4c bagian 3): kepala sekolah, bukan pengaju; ajuan kepala sekolah disetujui admin.
   */
  private canDecide(auth: AuthContext, requestedById: string, heads: Set<string>) {
    if (requestedById === auth.userId || !auth.permissions.has('footage:approve')) return false;
    if (auth.activeRole === 'MANAGEMENT') return true;
    return auth.activeRole === 'ADMIN' && heads.has(requestedById);
  }

  // ───────────── Kamera ─────────────

  async cameras(auth: AuthContext): Promise<CameraView[]> {
    if (!this.seesCameras(auth)) throw new NotFoundException('Halaman tidak ditemukan.');
    const ref = this.seesSystemRef(auth);
    const rows = await this.prisma.cameraReference.findMany({ where: { schoolId: auth.schoolId }, include: CAMERA_INCLUDE, orderBy: [{ building: { name: 'asc' } }, { name: 'asc' }] });
    return rows.map((c) => ({ id: c.id, name: c.name, building: c.building, room: c.room, coverage: c.coverage, status: c.status, operator: c.operator, systemRef: ref ? c.systemRef : null, version: c.version }));
  }

  async createCamera(auth: AuthContext, input: z.infer<typeof CameraSchema>, meta: RequestMeta) {
    const b = await this.prisma.building.findFirst({ where: { id: input.buildingId, schoolId: auth.schoolId }, select: { id: true } });
    if (!b) throw validationFailed('Gedung tidak ditemukan.', { buildingId: ['Gedung tidak ditemukan.'] });
    if (input.roomId && !(await this.prisma.room.findFirst({ where: { id: input.roomId, buildingId: b.id }, select: { id: true } })))
      throw validationFailed('Ruang tidak ada di gedung ini.', { roomId: ['Ruang tidak ada di gedung ini.'] });
    try {
      const c = await this.prisma.cameraReference.create({ data: { schoolId: auth.schoolId, ...input } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'camera.create', entityType: 'camera_reference', entityId: c.id, requestId: meta.requestId, metadata: { name: c.name } });
      return { id: c.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Nama kamera sudah dipakai.', { name: ['Nama sudah dipakai.'] });
      throw err;
    }
  }

  async updateCamera(auth: AuthContext, id: string, input: z.infer<typeof CameraUpdateSchema>, meta: RequestMeta) {
    const { version, ...data } = input;
    try {
      const n = await this.prisma.cameraReference.updateMany({ where: { id, schoolId: auth.schoolId, version }, data: { ...data, version: { increment: 1 } } });
      if (!n.count) {
        if (!(await this.prisma.cameraReference.findFirst({ where: { id, schoolId: auth.schoolId }, select: { id: true } }))) throw new NotFoundException('Kamera tidak ditemukan.');
        throw conflict('Kamera sudah diubah orang lain. Muat ulang halaman.');
      }
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Nama kamera sudah dipakai.', { name: ['Nama sudah dipakai.'] });
      throw err;
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'camera.update', entityType: 'camera_reference', entityId: id, requestId: meta.requestId, metadata: { status: data.status } });
  }

  // ───────────── Permintaan rekaman ─────────────

  private async views(rows: RequestRow[], auth: AuthContext): Promise<FootageRequestView[]> {
    const ids = [...new Set(rows.flatMap((r) => [r.requestedById, r.decidedById, r.securedById]).filter((x): x is string => !!x))];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: USER_NAME_SELECT });
    const um = new Map(users.map((u) => [u.id, userName(u)]));
    const name = (id: string | null) => (id ? (um.get(id) ?? null) : null);
    const ref = this.seesSystemRef(auth);
    const heads = await this.heads(auth.schoolId);
    return rows.map((r) => {
      const mine = r.requestedById === auth.userId;
      return {
        id: r.id,
        camera: { id: r.camera.id, name: r.camera.name, building: r.camera.building.name, systemRef: ref ? r.camera.systemRef : null },
        fromAt: r.fromAt.toISOString(),
        toAt: r.toAt.toISOString(),
        reason: r.reason,
        incident: r.incident,
        status: r.status,
        requestedBy: { id: r.requestedById, name: name(r.requestedById) ?? '' },
        createdAt: r.createdAt.toISOString(),
        decidedBy: name(r.decidedById),
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decisionNote: r.decisionNote,
        securedBy: name(r.securedById),
        securedAt: r.securedAt?.toISOString() ?? null,
        storageLocation: r.storageLocation,
        cancelledAt: r.cancelledAt?.toISOString() ?? null,
        cancelReason: r.cancelReason,
        version: r.version,
        can: {
          decide: r.status === 'SUBMITTED' && this.canDecide(auth, r.requestedById, heads),
          secure: r.status === 'APPROVED' && auth.permissions.has('access:manage'),
          cancel: (r.status === 'SUBMITTED' || r.status === 'APPROVED') && mine,
        },
      };
    });
  }

  /** Pemegang `footage:request`, atau penangan insiden yang ditautkan (FR-54.2). */
  async canRequest(auth: AuthContext, incidentId: string | null) {
    if (auth.permissions.has('footage:request')) return true;
    if (!incidentId) return false;
    return !!(await this.prisma.securityIncident.findFirst({ where: { id: incidentId, schoolId: auth.schoolId, handlerUserId: auth.userId }, select: { id: true } }));
  }

  async requestOptions(auth: AuthContext) {
    const [cameras, incidents] = await Promise.all([
      this.prisma.cameraReference.findMany({ where: { schoolId: auth.schoolId, status: { not: 'INACTIVE' } }, select: { id: true, name: true, building: { select: { name: true } } }, orderBy: { name: 'asc' } }),
      this.prisma.securityIncident.findMany({
        where: { schoolId: auth.schoolId, ...(auth.permissions.has('footage:request') ? {} : { handlerUserId: auth.userId }), status: { not: 'RESOLVED' } },
        select: { id: true, incidentNo: true, title: true },
        orderBy: { occurredAt: 'desc' },
        take: 50,
      }),
    ]);
    return {
      canRequestAny: auth.permissions.has('footage:request'),
      cameras: cameras.map((c) => ({ id: c.id, name: c.name, building: c.building.name })),
      incidents: incidents.map((i) => ({ id: i.id, label: `${i.incidentNo} · ${i.title}` })),
    };
  }

  async createRequest(auth: AuthContext, input: z.infer<typeof FootageRequestSchema>, meta: RequestMeta, now = new Date()) {
    if (!(await this.canRequest(auth, input.incidentId))) throw new ForbiddenException('Permintaan rekaman hanya oleh admin, kepala sekolah, atau penangan insiden terkait.');
    const cam = await this.prisma.cameraReference.findFirst({ where: { id: input.cameraId, schoolId: auth.schoolId }, select: { id: true, name: true } });
    if (!cam) throw validationFailed('Kamera tidak ditemukan.', { cameraId: ['Kamera tidak ditemukan.'] });
    if (input.incidentId && !(await this.prisma.securityIncident.findFirst({ where: { id: input.incidentId, schoolId: auth.schoolId }, select: { id: true } })))
      throw validationFailed('Insiden tidak ditemukan.', { incidentId: ['Insiden tidak ditemukan.'] });
    if (Date.parse(input.toAt) > now.getTime() + 5 * 60_000) throw validationFailed('Rekaman tidak bisa diminta untuk waktu yang belum terjadi.', { toAt: ['Waktu selesai di masa depan.'] });
    const r = await this.prisma.footageRequest.create({
      data: { schoolId: auth.schoolId, cameraId: cam.id, fromAt: new Date(input.fromAt), toAt: new Date(input.toAt), reason: input.reason, incidentId: input.incidentId, requestedById: auth.userId },
    });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'footage_request.create', entityType: 'footage_request', entityId: r.id, requestId: meta.requestId, metadata: { cameraId: cam.id, incidentId: input.incidentId } });
    const heads = await this.heads(auth.schoolId);
    const approvers = heads.has(auth.userId) ? (await usersWithRoles(this.prisma, auth.schoolId, ['ADMIN'], auth.userId)).map((u) => u.id) : [...heads];
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `footage_request.created:${r.id}`, eventType: 'footage_request.created' },
      approvers.map((recipientId) => ({ recipientId, title: `Permintaan rekaman CCTV: ${cam.name}`, body: 'Tinjau dan setujui atau tolak permintaan ini.', link: `/security/footage-requests/${r.id}` })));
    return { id: r.id };
  }

  async requests(auth: AuthContext, q: z.infer<typeof FootageQuerySchema>) {
    const where: Prisma.FootageRequestWhereInput = {
      schoolId: auth.schoolId,
      ...(this.seesAllRequests(auth) ? {} : { requestedById: auth.userId }),
      ...(q.status === 'OPEN' ? { status: { in: ['SUBMITTED', 'APPROVED'] } } : q.status ? { status: q.status } : {}),
    };
    const rows = await this.prisma.footageRequest.findMany({ where, include: REQUEST_INCLUDE, orderBy: { createdAt: 'desc' }, take: 200 });
    return this.views(rows, auth);
  }

  private async load(auth: AuthContext, id: string) {
    const r = await this.prisma.footageRequest.findFirst({ where: { id, schoolId: auth.schoolId }, include: REQUEST_INCLUDE });
    if (!r || (!this.seesAllRequests(auth) && r.requestedById !== auth.userId)) throw new NotFoundException('Permintaan rekaman tidak ditemukan.');
    return r;
  }

  /** Setiap pembukaan rincian tercatat di audit (FR-54.3). */
  async detail(auth: AuthContext, id: string, meta: RequestMeta) {
    const r = await this.load(auth, id);
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'footage_request.open', entityType: 'footage_request', entityId: id, requestId: meta.requestId });
    return (await this.views([r], auth))[0]!;
  }

  private async step(auth: AuthContext, id: string, version: number, from: RequestRow['status'][], data: Prisma.FootageRequestUpdateManyMutationInput, action: string, meta: RequestMeta, metadata?: Record<string, unknown>) {
    const n = await this.prisma.footageRequest.updateMany({ where: { id, version, status: { in: from } }, data: { ...data, version: { increment: 1 } } });
    if (!n.count) throw conflict('Permintaan ini sudah berubah. Muat ulang halaman.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action, entityType: 'footage_request', entityId: id, requestId: meta.requestId, metadata });
  }

  async decide(auth: AuthContext, id: string, input: z.infer<typeof FootageDecisionSchema>, meta: RequestMeta) {
    const r = await this.load(auth, id);
    if (r.requestedById === auth.userId) throw new ForbiddenException('Permintaan rekaman tidak dapat disetujui oleh pengajunya sendiri.');
    if (!this.canDecide(auth, r.requestedById, await this.heads(auth.schoolId))) throw new ForbiddenException('Permintaan rekaman disetujui kepala sekolah; ajuan kepala sekolah disetujui admin.');
    await this.step(auth, id, input.version, ['SUBMITTED'], { status: input.approve ? 'APPROVED' : 'REJECTED', decidedById: auth.userId, decidedAt: new Date(), decisionNote: input.note }, input.approve ? 'footage_request.approve' : 'footage_request.reject', meta);
    const admins = input.approve ? (await usersWithRoles(this.prisma, auth.schoolId, ['ADMIN'], auth.userId)).map((u) => u.id) : [];
    const recipients = [...new Set([r.requestedById, ...admins])].filter((x) => x !== auth.userId);
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `footage_request.decided:${id}`, eventType: 'footage_request.decided' },
      recipients.map((recipientId) => ({
        recipientId,
        title: `Permintaan rekaman ${input.approve ? 'disetujui' : 'ditolak'}: ${r.camera.name}`,
        body: input.approve ? 'Admin mengamankan rekaman di sistem CCTV lalu mencatat lokasinya.' : `Alasan: ${input.note}`,
        link: `/security/footage-requests/${id}`,
      })));
  }

  async secure(auth: AuthContext, id: string, input: z.infer<typeof FootageSecureSchema>, meta: RequestMeta) {
    const r = await this.load(auth, id);
    await this.step(auth, id, input.version, ['APPROVED'], { status: 'SECURED', securedById: auth.userId, securedAt: new Date(), storageLocation: input.storageLocation }, 'footage_request.secure', meta);
    if (r.requestedById !== auth.userId) {
      await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `footage_request.secured:${id}`, eventType: 'footage_request.secured' },
        [{ recipientId: r.requestedById, title: `Rekaman diamankan: ${r.camera.name}`, body: 'Lokasi penyimpanan tercatat di rincian permintaan.', link: `/security/footage-requests/${id}` }]);
    }
  }

  async cancel(auth: AuthContext, id: string, input: z.infer<typeof FootageCancelSchema>, meta: RequestMeta) {
    const r = await this.load(auth, id);
    if (r.requestedById !== auth.userId) throw new ForbiddenException('Hanya pengaju yang dapat membatalkan permintaan.');
    await this.step(auth, id, input.version, ['SUBMITTED', 'APPROVED'], { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: input.reason }, 'footage_request.cancel', meta);
  }

  async pendingCounts(auth: AuthContext) {
    const [pendingFootage, approvedFootage] = await Promise.all([
      !auth.permissions.has('footage:approve')
        ? 0
        : auth.activeRole === 'MANAGEMENT'
          ? this.prisma.footageRequest.count({ where: { schoolId: auth.schoolId, status: 'SUBMITTED', requestedById: { not: auth.userId } } })
          : this.heads(auth.schoolId).then((h) => this.prisma.footageRequest.count({ where: { schoolId: auth.schoolId, status: 'SUBMITTED', requestedById: { in: [...h].filter((id) => id !== auth.userId) } } })),
      auth.permissions.has('access:manage') ? this.prisma.footageRequest.count({ where: { schoolId: auth.schoolId, status: 'APPROVED' } }) : 0,
    ]);
    return { pendingFootage, approvedFootage };
  }
}
