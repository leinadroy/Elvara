import type { Readable } from 'node:stream';
import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import {
  OPEN_TICKET_STATUSES,
  WARRANTY_REMINDER_DAYS,
  TICKET_STATUS_LABELS,
  type AssetDetail,
  type AssetSchema,
  type AssetStatus,
  type AssetView,
  type GenerateDueResult,
  type MaintenanceOptions,
  type MaintenancePlanSchema,
  type MaintenancePlanView,
  type PostponePlanSchema,
  type TicketMaterialSchema,
  type UpdateMaintenancePlanSchema,
  type MoveAssetSchema,
  type TicketAssignSchema,
  type TicketCloseSchema,
  type TicketDetail,
  type TicketProgressSchema,
  type TicketSchema,
  type TicketStatus,
  type UpdateTicketSchema,
  type TicketView,
  type UpdateAssetSchema,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, longDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, todayIn } from '../common/school-time.js';
import { JobStatusService } from '../common/job-status.service.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { Env } from '../config/env.js';
import type { UploadedFile } from '../documents/documents.service.js';
import { storePrivateUpload } from '../documents/private-upload.js';
import { StorageService } from '../documents/storage.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RoomsService } from './rooms.service.js';
import { daysBetween, type Db, isUniqueViolation, schoolTz, USER_NAME_SELECT, userName, usersWithRoles } from './service-helpers.js';

const ROOM_SELECT = { id: true, code: true, name: true } as const;
const TICKET_INCLUDE = {
  room: { select: ROOM_SELECT },
  asset: { select: { id: true, assetTag: true, name: true } },
  reportedBy: { select: USER_NAME_SELECT },
  assignee: { select: { id: true, person: { select: { fullName: true, user: { select: { id: true } } } } } },
  plan: { select: { id: true, title: true } },
} satisfies Prisma.MaintenanceTicketInclude;

const PLAN_JOB = 'maintenance-plans';
const PLAN_INTERVAL_MS = 60 * 60 * 1000;
type TicketRow = Prisma.MaintenanceTicketGetPayload<{ include: typeof TICKET_INCLUDE }>;

const CLOSED: TicketStatus[] = ['CLOSED', 'CANCELLED'];
const WORKABLE: TicketStatus[] = ['ASSIGNED', 'IN_PROGRESS', 'WAITING_PARTS'];

/**
 * Aset dan tiket perbaikan (PRD R3 E23, ADR 0007). Petugas hanya mengubah tiket yang ditugaskan kepadanya;
 * tiket "ruang tidak aman" menutup ruang sampai tiket ditutup atau dibatalkan.
 */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);
  private readonly maxBytes: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly rooms: RoomsService,
    private readonly jobs: JobStatusService,
    private readonly storage: StorageService,
    config: ConfigService<Env, true>,
  ) {
    this.jobs.register(PLAN_JOB, PLAN_INTERVAL_MS);
    this.maxBytes = config.get('MAX_UPLOAD_MB', { infer: true }) * 1024 * 1024;
  }

  private isManager(auth: AuthContext) {
    return auth.permissions.has('maintenance:manage');
  }

  private async myEmployeeId(auth: AuthContext) {
    if (!auth.personId) return null;
    return (await this.prisma.employee.findFirst({ where: { personId: auth.personId, schoolId: auth.schoolId }, select: { id: true } }))?.id ?? null;
  }

  async options(auth: AuthContext): Promise<MaintenanceOptions> {
    const [rooms, assets, technicians] = await Promise.all([
      this.prisma.room.findMany({ where: { isActive: true, floor: { building: { schoolId: auth.schoolId } } }, select: { id: true, code: true, name: true, floor: { select: { building: { select: { name: true } } } } }, orderBy: { code: 'asc' } }),
      this.prisma.asset.findMany({ where: { schoolId: auth.schoolId, status: { in: ['ACTIVE', 'IN_REPAIR'] } }, select: { id: true, assetTag: true, name: true, roomId: true }, orderBy: { assetTag: 'asc' } }),
      this.isManager(auth)
        ? this.prisma.employee.findMany({ where: { schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true, position: true, person: { select: { fullName: true } } }, orderBy: { person: { fullName: 'asc' } } })
        : Promise.resolve([]),
    ]);
    return {
      rooms: rooms.map((r) => ({ id: r.id, code: r.code, name: r.name, building: r.floor.building.name })),
      assets,
      technicians: technicians.map((t) => ({ id: t.id, fullName: t.person.fullName, position: t.position })),
    };
  }

  // ───────────── Aset (FR-23.1) ─────────────

  private assetView(a: Prisma.AssetGetPayload<{ include: { room: { select: typeof ROOM_SELECT } } }>, openTickets: number, today: string): AssetView {
    const warrantyUntil = a.warrantyUntil ? fromDbDate(a.warrantyUntil) : null;
    return {
      id: a.id, assetTag: a.assetTag, name: a.name, category: a.category, room: a.room, condition: a.condition, status: a.status,
      serialNumber: a.serialNumber, acquiredOn: a.acquiredOn ? fromDbDate(a.acquiredOn) : null,
      warrantyUntil, warrantyDaysLeft: warrantyUntil ? daysBetween(today, warrantyUntil) : null, vendor: a.vendor, purchasePrice: a.purchasePrice,
      note: a.note, openTickets,
    };
  }

  async assets(auth: AuthContext, q: { q?: string; roomId?: string; status?: AssetStatus }): Promise<AssetView[]> {
    const today = todayIn(await schoolTz(this.prisma, auth.schoolId));
    const rows = await this.prisma.asset.findMany({
      where: {
        schoolId: auth.schoolId, roomId: q.roomId, status: q.status,
        ...(q.q ? { OR: [{ assetTag: { contains: q.q, mode: 'insensitive' } }, { name: { contains: q.q, mode: 'insensitive' } }, { category: { contains: q.q, mode: 'insensitive' } }] } : {}),
      },
      include: { room: { select: ROOM_SELECT } },
      orderBy: { assetTag: 'asc' },
      take: 300,
    });
    const open = await this.prisma.maintenanceTicket.groupBy({ by: ['assetId'], where: { assetId: { in: rows.map((r) => r.id) }, status: { in: OPEN_TICKET_STATUSES } }, _count: { _all: true } });
    return rows.map((r) => this.assetView(r, open.find((o) => o.assetId === r.id)?._count._all ?? 0, today));
  }

  async asset(auth: AuthContext, id: string): Promise<AssetDetail> {
    const a = await this.prisma.asset.findFirst({
      where: { id, schoolId: auth.schoolId },
      include: {
        room: { select: ROOM_SELECT },
        movements: { orderBy: { movedAt: 'desc' }, include: { fromRoom: { select: { code: true } }, toRoom: { select: { code: true } } } },
        documents: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!a) throw new NotFoundException('Aset tidak ditemukan.');
    const tickets = await this.prisma.maintenanceTicket.findMany({ where: { assetId: id }, include: TICKET_INCLUDE, orderBy: { createdAt: 'desc' }, take: 50 });
    const me = await this.myEmployeeId(auth);
    const today = todayIn(await schoolTz(this.prisma, auth.schoolId));
    return {
      documents: a.documents.map((d) => ({ id: d.id, title: d.title, fileName: d.fileName, mimeType: d.mimeType, sizeBytes: d.sizeBytes, createdAt: d.createdAt.toISOString() })),
      asset: this.assetView(a, tickets.filter((t) => OPEN_TICKET_STATUSES.includes(t.status)).length, today),
      movements: a.movements.map((m) => ({ id: m.id, from: m.fromRoom?.code ?? null, to: m.toRoom?.code ?? null, movedAt: m.movedAt.toISOString(), note: m.note })),
      tickets: tickets.map((t) => this.ticketView(t, auth, me)),
    };
  }

  private async checkRoom(roomId: string | null | undefined, schoolId: string) {
    if (roomId && !(await this.prisma.room.findFirst({ where: { id: roomId, floor: { building: { schoolId } } } }))) throw validationFailed('Lokasi tidak ditemukan.', { roomId: ['Pilih ruang.'] });
  }

  async createAsset(auth: AuthContext, input: z.infer<typeof AssetSchema>, meta: RequestMeta) {
    await this.checkRoom(input.roomId, auth.schoolId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const a = await tx.asset.create({
          data: {
            schoolId: auth.schoolId, assetTag: input.assetTag, name: input.name, category: input.category, roomId: input.roomId ?? null, condition: input.condition, status: input.status,
            serialNumber: input.serialNumber, acquiredOn: toDbDate(input.acquiredOn ?? null), warrantyUntil: toDbDate(input.warrantyUntil ?? null), vendor: input.vendor, purchasePrice: input.purchasePrice, note: input.note, createdById: auth.userId,
          },
        });
        if (input.roomId) await tx.assetMovement.create({ data: { assetId: a.id, toRoomId: input.roomId, movedById: auth.userId, note: 'Lokasi awal' } });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'asset.create', entityType: 'asset', entityId: a.id, requestId: meta.requestId, metadata: { assetTag: input.assetTag } }, tx);
        return { id: a.id };
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Tag aset sudah dipakai.', { assetTag: ['Tag sudah ada.'] });
      throw err;
    }
  }

  async updateAsset(auth: AuthContext, id: string, input: z.infer<typeof UpdateAssetSchema>, meta: RequestMeta) {
    const n = await this.prisma.asset.updateMany({
      where: { id, schoolId: auth.schoolId },
      data: { name: input.name, category: input.category, condition: input.condition, status: input.status, serialNumber: input.serialNumber, acquiredOn: toDbDate(input.acquiredOn ?? null), warrantyUntil: toDbDate(input.warrantyUntil ?? null), vendor: input.vendor, purchasePrice: input.purchasePrice, note: input.note },
    });
    if (!n.count) throw new NotFoundException('Aset tidak ditemukan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'asset.update', entityType: 'asset', entityId: id, requestId: meta.requestId, metadata: input });
  }

  async moveAsset(auth: AuthContext, id: string, input: z.infer<typeof MoveAssetSchema>, meta: RequestMeta) {
    const a = await this.prisma.asset.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!a) throw new NotFoundException('Aset tidak ditemukan.');
    if ((a.roomId ?? null) === (input.toRoomId ?? null)) throw validationFailed('Aset sudah berada di lokasi itu.', { toRoomId: ['Pilih lokasi lain.'] });
    await this.checkRoom(input.toRoomId, auth.schoolId);
    await this.prisma.$transaction(async (tx) => {
      await tx.asset.update({ where: { id }, data: { roomId: input.toRoomId ?? null } });
      await tx.assetMovement.create({ data: { assetId: id, fromRoomId: a.roomId, toRoomId: input.toRoomId ?? null, movedById: auth.userId, note: input.note } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'asset.move', entityType: 'asset', entityId: id, requestId: meta.requestId, metadata: { from: a.roomId, to: input.toRoomId } }, tx);
    });
  }

  // ───────────── Dokumen dan garansi aset ─────────────

  async uploadDocument(auth: AuthContext, assetId: string, title: string | undefined, file: UploadedFile | undefined, meta: RequestMeta) {
    if (!(await this.prisma.asset.findFirst({ where: { id: assetId, schoolId: auth.schoolId } }))) throw new NotFoundException('Aset tidak ditemukan.');
    if ((await this.prisma.assetDocument.count({ where: { assetId } })) >= 20) throw validationFailed('Maksimal 20 dokumen per aset.', { file: ['Batas dokumen tercapai.'] });
    const stored = await storePrivateUpload(this.storage, file, this.maxBytes);
    try {
      const docTitle = (title?.trim() || stored.fileName.replace(/\.[^.]*$/, '')).slice(0, 120);
      const d = await this.prisma.assetDocument.create({ data: { assetId, title: docTitle, ...stored, uploadedById: auth.userId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'asset.document_add', entityType: 'asset', entityId: assetId, requestId: meta.requestId, metadata: { documentId: d.id, fileName: stored.fileName } });
      return { id: d.id };
    } catch (err) {
      await this.storage.remove(stored.storageKey);
      throw err;
    }
  }

  private async documentOf(auth: AuthContext, id: string) {
    const d = await this.prisma.assetDocument.findFirst({ where: { id, asset: { schoolId: auth.schoolId } } });
    if (!d) throw new NotFoundException('Dokumen tidak ditemukan.');
    return d;
  }

  async removeDocument(auth: AuthContext, id: string, meta: RequestMeta) {
    const d = await this.documentOf(auth, id);
    await this.prisma.assetDocument.delete({ where: { id } });
    await this.storage.remove(d.storageKey);
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'asset.document_remove', entityType: 'asset', entityId: d.assetId, requestId: meta.requestId, metadata: { fileName: d.fileName } });
  }

  async openDocument(auth: AuthContext, id: string): Promise<{ stream: Readable; size: number; mimeType: string; fileName: string }> {
    const d = await this.documentOf(auth, id);
    const file = await this.storage.open(d.storageKey).catch(() => {
      throw new NotFoundException('File dokumen tidak tersedia.');
    });
    return { ...file, mimeType: d.mimeType, fileName: d.fileName };
  }

  /** Aset aktif dengan garansi yang habis dalam WARRANTY_REMINDER_DAYS hari (termasuk hari ini). */
  async warrantyExpiring(schoolId: string) {
    const today = todayIn(await schoolTz(this.prisma, schoolId));
    return this.prisma.asset.findMany({
      where: { schoolId, status: { in: ['ACTIVE', 'IN_REPAIR'] }, warrantyUntil: { gte: toDbDate(today), lte: toDbDate(addDays(today, WARRANTY_REMINDER_DAYS)) } },
      select: { id: true, assetTag: true, name: true, warrantyUntil: true },
      orderBy: { warrantyUntil: 'asc' },
    });
  }

  /** Pengingat garansi: satu notifikasi per aset per tanggal garansi ke staf/admin (idempoten). */
  async notifyWarranty(schoolId: string) {
    const list = await this.warrantyExpiring(schoolId);
    if (!list.length) return 0;
    const managers = await usersWithRoles(this.prisma, schoolId, ['ADMIN', 'STAFF']);
    let n = 0;
    for (const a of list) {
      const until = fromDbDate(a.warrantyUntil!);
      n += await this.notifications.emit(null, { schoolId, sourceEventId: `asset.warranty:${a.id}:${until}`, eventType: 'asset.warranty' },
        managers.map((u) => ({ recipientId: u.id, title: `Garansi ${a.assetTag} segera habis`, body: `${a.name}: garansi sampai ${longDate(until)}. Periksa kondisi atau klaim sebelum habis.`, link: `/maintenance/assets/${a.id}` })));
    }
    return n;
  }

  // ───────────── Tiket (FR-23.2–23.5) ─────────────

  private ticketView(t: TicketRow, auth: AuthContext, myEmployeeId: string | null): TicketView {
    const manager = this.isManager(auth);
    const reporter = t.reportedById === auth.userId;
    const assignee = !!myEmployeeId && t.assigneeEmployeeId === myEmployeeId;
    return {
      id: t.id, ticketNo: t.ticketNo, room: t.room, asset: t.asset, title: t.title, description: t.description, roomUnsafe: t.roomUnsafe, priority: t.priority, status: t.status,
      reporter: { id: t.reportedBy.id, name: userName(t.reportedBy) },
      assignee: t.assignee ? { id: t.assignee.id, fullName: t.assignee.person.fullName } : null,
      plan: t.plan,
      createdAt: t.createdAt.toISOString(), resolvedAt: t.resolvedAt?.toISOString() ?? null, closedAt: t.closedAt?.toISOString() ?? null,
      can: {
        edit: !CLOSED.includes(t.status) && (manager || (reporter && t.status === 'SUBMITTED')),
        assign: manager && !CLOSED.includes(t.status),
        work: (assignee || manager) && WORKABLE.includes(t.status),
        close: (reporter || manager) && t.status === 'RESOLVED',
        reopen: (reporter || manager) && (t.status === 'RESOLVED' || t.status === 'CLOSED'),
        cancel: (reporter || manager) && (t.status === 'SUBMITTED' || t.status === 'ASSIGNED'),
        materials: (assignee || manager) && !CLOSED.includes(t.status),
      },
    };
  }

  async tickets(auth: AuthContext, q: { status: 'open' | 'closed' | 'all'; scope?: 'all' | 'reported' | 'assigned' }): Promise<TicketView[]> {
    const me = await this.myEmployeeId(auth);
    const scope = q.scope ?? (this.isManager(auth) ? 'all' : undefined);
    const who: Prisma.MaintenanceTicketWhereInput =
      scope === 'all' && this.isManager(auth) ? {}
        : scope === 'reported' ? { reportedById: auth.userId }
        : scope === 'assigned' ? { assigneeEmployeeId: me ?? '00000000-0000-0000-0000-000000000000' }
        : { OR: [{ reportedById: auth.userId }, ...(me ? [{ assigneeEmployeeId: me }] : [])] };
    const status: Prisma.MaintenanceTicketWhereInput = q.status === 'open' ? { status: { in: OPEN_TICKET_STATUSES } } : q.status === 'closed' ? { status: { in: CLOSED } } : {};
    const rows = await this.prisma.maintenanceTicket.findMany({ where: { schoolId: auth.schoolId, ...who, ...status }, include: TICKET_INCLUDE, orderBy: [{ createdAt: 'desc' }], take: 300 });
    const rank = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const;
    const views = rows.map((t) => this.ticketView(t, auth, me));
    if (q.status === 'open') views.sort((a, b) => (a.priority ? rank[a.priority] : -1) - (b.priority ? rank[b.priority] : -1));
    return views;
  }

  private async load(auth: AuthContext, id: string) {
    const t = await this.prisma.maintenanceTicket.findFirst({ where: { id, schoolId: auth.schoolId }, include: TICKET_INCLUDE });
    if (!t) throw new NotFoundException('Tiket tidak ditemukan.');
    const me = await this.myEmployeeId(auth);
    if (!this.isManager(auth) && t.reportedById !== auth.userId && (!me || t.assigneeEmployeeId !== me)) throw new NotFoundException('Tiket tidak ditemukan.');
    return { t, me, view: this.ticketView(t, auth, me) };
  }

  async ticket(auth: AuthContext, id: string): Promise<TicketDetail> {
    const { view } = await this.load(auth, id);
    const events = await this.prisma.ticketEvent.findMany({ where: { ticketId: id }, orderBy: { occurredAt: 'asc' } });
    const materials = await this.prisma.ticketMaterial.findMany({ where: { ticketId: id }, orderBy: { createdAt: 'asc' } });
    const actors = await this.prisma.user.findMany({ where: { id: { in: [...new Set([...events.map((e) => e.actorId), ...materials.map((m) => m.recordedById)])] } }, select: USER_NAME_SELECT });
    const nameOf = (uid: string) => userName(actors.find((a) => a.id === uid) ?? { email: '—', person: null });
    return {
      ticket: view,
      materials: materials.map((m) => ({ id: m.id, name: m.name, quantity: m.quantity, unit: m.unit, unitCost: m.unitCost, total: m.quantity * m.unitCost, recordedBy: nameOf(m.recordedById), createdAt: m.createdAt.toISOString() })),
      materialsTotal: materials.reduce((n, m) => n + m.quantity * m.unitCost, 0),
      events: events.map((e) => ({
        id: e.id, action: e.action, actor: userName(actors.find((a) => a.id === e.actorId) ?? { email: '—', person: null }),
        fromStatus: e.fromStatus, toStatus: e.toStatus, note: e.note, occurredAt: e.occurredAt.toISOString(),
      })),
    };
  }

  private async event(tx: Db, ticketId: string, actorId: string, action: string, from: TicketStatus | null, to: TicketStatus | null, note?: string | null) {
    await tx.ticketEvent.create({ data: { ticketId, actorId, action, fromStatus: from, toStatus: to, note: note ?? null } });
  }

  async report(auth: AuthContext, input: z.infer<typeof TicketSchema>, meta: RequestMeta) {
    const room = await this.prisma.room.findFirst({ where: { id: input.roomId, floor: { building: { schoolId: auth.schoolId } } }, select: { id: true, code: true } });
    if (!room) throw validationFailed('Lokasi tidak ditemukan.', { roomId: ['Pilih lokasi.'] });
    if (input.assetId && !(await this.prisma.asset.findFirst({ where: { id: input.assetId, schoolId: auth.schoolId } }))) throw validationFailed('Aset tidak ditemukan.', { assetId: ['Pilih aset lain.'] });
    const year = todayIn(await schoolTz(this.prisma, auth.schoolId)).slice(0, 4);
    return this.prisma.$transaction(async (tx) => {
      // Nomor tiket berurutan per sekolah per tahun.
      await tx.$queryRaw`SELECT id FROM school WHERE id = ${auth.schoolId}::uuid FOR UPDATE`;
      const n = await tx.maintenanceTicket.count({ where: { schoolId: auth.schoolId, ticketNo: { startsWith: `TKT-${year}-` } } });
      const ticketNo = `TKT-${year}-${String(n + 1).padStart(4, '0')}`;
      const t = await tx.maintenanceTicket.create({
        data: { schoolId: auth.schoolId, ticketNo, roomId: room.id, assetId: input.assetId ?? null, title: input.title, description: input.description, roomUnsafe: input.roomUnsafe, reportedById: auth.userId },
      });
      await this.event(tx, t.id, auth.userId, 'Dilaporkan', null, 'SUBMITTED', input.roomUnsafe ? 'Ruang dinyatakan tidak aman dipakai.' : null);
      if (input.roomUnsafe) {
        const now = new Date();
        const reason = `Tiket ${ticketNo}: ${input.title}`;
        const block = await tx.roomBlock.create({ data: { schoolId: auth.schoolId, roomId: room.id, startsAt: now, endsAt: null, reason, ticketId: t.id, createdById: auth.userId } });
        await this.rooms.notifyAffected(tx, auth.schoolId, block.id, room.id, room.code, now, null, reason);
      }
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'ticket.report', entityType: 'maintenance_ticket', entityId: t.id, requestId: meta.requestId, metadata: { ticketNo, roomUnsafe: input.roomUnsafe } }, tx);
      const managers = await usersWithRoles(tx, auth.schoolId, ['ADMIN', 'STAFF'], auth.userId);
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `ticket.reported:${t.id}`, eventType: 'ticket.reported' },
        managers.map((u) => ({ recipientId: u.id, title: `Laporan kerusakan ${ticketNo}`, body: `${room.code}: ${input.title}${input.roomUnsafe ? ' (ruang ditutup)' : ''}`, link: `/maintenance/tickets/${t.id}` })));
      return { id: t.id, ticketNo };
    }, { timeout: 20000 });
  }

  /** Pelapor mengubah laporannya selama belum ditugaskan; pengelola selama tiket belum ditutup. */
  async updateTicket(auth: AuthContext, id: string, input: z.infer<typeof UpdateTicketSchema>, meta: RequestMeta) {
    const { t } = await this.load(auth, id);
    const manager = this.isManager(auth);
    if (CLOSED.includes(t.status)) throw conflict('Tiket yang sudah ditutup atau dibatalkan tidak dapat diubah.');
    if (!manager && !(t.reportedById === auth.userId && t.status === 'SUBMITTED')) throw new ForbiddenException('Laporan hanya dapat diubah pelapor sebelum ditugaskan, atau oleh pengelola.');
    const room = await this.prisma.room.findFirst({ where: { id: input.roomId, floor: { building: { schoolId: auth.schoolId } } }, select: { id: true } });
    if (!room) throw validationFailed('Lokasi tidak ditemukan.', { roomId: ['Pilih lokasi.'] });
    if (input.assetId && !(await this.prisma.asset.findFirst({ where: { id: input.assetId, schoolId: auth.schoolId } }))) throw validationFailed('Aset tidak ditemukan.', { assetId: ['Pilih aset lain.'] });
    await this.prisma.$transaction(async (tx) => {
      await tx.maintenanceTicket.update({ where: { id }, data: { roomId: room.id, assetId: input.assetId ?? null, title: input.title, description: input.description } });
      // Penutupan ruang ikut pindah bila lokasi tiket "ruang tidak aman" diubah.
      if (t.roomUnsafe && room.id !== t.roomId) await tx.roomBlock.updateMany({ where: { ticketId: id }, data: { roomId: room.id, reason: `Tiket ${t.ticketNo}: ${input.title}` } });
      await this.event(tx, id, auth.userId, 'Laporan diubah', null, null, null);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'ticket.update', entityType: 'maintenance_ticket', entityId: id, requestId: meta.requestId, metadata: { before: { roomId: t.roomId, title: t.title }, after: input } }, tx);
    });
  }

  async assign(auth: AuthContext, id: string, input: z.infer<typeof TicketAssignSchema>, meta: RequestMeta) {
    const { t, view } = await this.load(auth, id);
    if (!view.can.assign) throw conflict('Tiket sudah ditutup atau dibatalkan.');
    const emp = await this.prisma.employee.findFirst({ where: { id: input.assigneeEmployeeId, schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true, person: { select: { fullName: true, user: { select: { id: true } } } } } });
    if (!emp) throw validationFailed('Petugas harus pegawai aktif.', { assigneeEmployeeId: ['Pilih pegawai aktif.'] });
    const to: TicketStatus = t.status === 'SUBMITTED' ? 'ASSIGNED' : t.status;
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.maintenanceTicket.updateMany({ where: { id, status: t.status }, data: { priority: input.priority, assigneeEmployeeId: emp.id, status: to } });
      if (!n.count) throw conflict('Tiket berubah; muat ulang halaman.');
      await this.event(tx, id, auth.userId, `Ditugaskan ke ${emp.person.fullName} (prioritas ${input.priority})`, t.status, to, input.note);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'ticket.assign', entityType: 'maintenance_ticket', entityId: id, requestId: meta.requestId, metadata: input }, tx);
      if (emp.person.user && t.assigneeEmployeeId !== emp.id) {
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `ticket.assigned:${id}:${emp.id}:${Date.now()}`, eventType: 'ticket.assigned' }, [
          { recipientId: emp.person.user.id, title: `Tugas perbaikan ${t.ticketNo}`, body: `${t.room.code}: ${t.title}`, link: `/maintenance/tickets/${id}` },
        ]);
      }
    });
  }

  async progress(auth: AuthContext, id: string, input: z.infer<typeof TicketProgressSchema>, meta: RequestMeta) {
    const { t, view } = await this.load(auth, id);
    if (!view.can.work) throw new ForbiddenException('Hanya petugas yang ditugaskan yang dapat memperbarui pekerjaan ini.');
    if (t.status === input.status) throw conflict(`Tiket sudah berstatus ${TICKET_STATUS_LABELS[input.status].toLowerCase()}.`);
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.maintenanceTicket.updateMany({ where: { id, status: t.status }, data: { status: input.status, resolvedAt: input.status === 'RESOLVED' ? new Date() : null } });
      if (!n.count) throw conflict('Tiket berubah; muat ulang halaman.');
      await this.event(tx, id, auth.userId, TICKET_STATUS_LABELS[input.status], t.status, input.status, input.note);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'ticket.progress', entityType: 'maintenance_ticket', entityId: id, requestId: meta.requestId, metadata: input }, tx);
      if (input.status === 'RESOLVED' && t.reportedById !== auth.userId) {
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `ticket.resolved:${id}:${Date.now()}`, eventType: 'ticket.resolved' }, [
          { recipientId: t.reportedById, title: `Perbaikan ${t.ticketNo} selesai`, body: `${t.room.code}: ${t.title}. Periksa lalu tutup tiket, atau buka kembali bila belum beres.`, link: `/maintenance/tickets/${id}` },
        ]);
      }
    });
  }

  async close(auth: AuthContext, id: string, input: z.infer<typeof TicketCloseSchema>, meta: RequestMeta) {
    const { t, view } = await this.load(auth, id);
    const allowed = input.action === 'CLOSE' ? view.can.close : input.action === 'REOPEN' ? view.can.reopen : view.can.cancel;
    if (!allowed) throw conflict(input.action === 'CLOSE' ? 'Tiket hanya ditutup setelah selesai dikerjakan, oleh pelapor atau pengelola.' : input.action === 'REOPEN' ? 'Hanya tiket selesai/ditutup yang dapat dibuka kembali.' : 'Tiket yang sudah dikerjakan tidak dapat dibatalkan.');
    const to: TicketStatus = input.action === 'CLOSE' ? 'CLOSED' : input.action === 'CANCEL' ? 'CANCELLED' : t.assigneeEmployeeId ? 'ASSIGNED' : 'SUBMITTED';
    const now = new Date();
    const today = todayIn(await schoolTz(this.prisma, auth.schoolId));
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.maintenanceTicket.updateMany({
        where: { id, status: t.status },
        data: { status: to, closedAt: to === 'CLOSED' || to === 'CANCELLED' ? now : null, ...(input.action === 'REOPEN' ? { resolvedAt: null } : {}) },
      });
      if (!n.count) throw conflict('Tiket berubah; muat ulang halaman.');
      // Penutupan ruang dari tiket mengikuti status tiket.
      if (t.roomUnsafe) await tx.roomBlock.updateMany({ where: { ticketId: id }, data: { endsAt: input.action === 'REOPEN' ? null : now } });
      if (t.planId && input.action === 'CLOSE') {
        const plan = await tx.maintenancePlan.findUniqueOrThrow({ where: { id: t.planId }, select: { intervalDays: true } });
        await tx.maintenancePlan.update({ where: { id: t.planId }, data: { nextDueOn: toDbDate(addDays(today, plan.intervalDays)), postponeReason: null } });
      }
      await this.event(tx, id, auth.userId, input.action === 'CLOSE' ? 'Ditutup' : input.action === 'CANCEL' ? 'Dibatalkan' : 'Dibuka kembali', t.status, to, input.note);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `ticket.${input.action.toLowerCase()}`, entityType: 'maintenance_ticket', entityId: id, requestId: meta.requestId, metadata: { note: input.note } }, tx);
    });
  }

  // ───────────── Material dan biaya referensi (FR-23.7) ─────────────

  async addMaterial(auth: AuthContext, ticketId: string, input: z.infer<typeof TicketMaterialSchema>, meta: RequestMeta) {
    const { view } = await this.load(auth, ticketId);
    if (!view.can.materials) throw new ForbiddenException('Material dicatat petugas yang ditugaskan atau pengelola, selama tiket belum ditutup.');
    const m = await this.prisma.ticketMaterial.create({ data: { ticketId, name: input.name, quantity: input.quantity, unit: input.unit, unitCost: input.unitCost, recordedById: auth.userId } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'ticket.material_add', entityType: 'maintenance_ticket', entityId: ticketId, requestId: meta.requestId, metadata: input });
    return { id: m.id };
  }

  async removeMaterial(auth: AuthContext, materialId: string, meta: RequestMeta) {
    const m = await this.prisma.ticketMaterial.findFirst({ where: { id: materialId, ticket: { schoolId: auth.schoolId } } });
    if (!m) throw new NotFoundException('Material tidak ditemukan.');
    const { view } = await this.load(auth, m.ticketId);
    if (!view.can.materials) throw new ForbiddenException('Tiket sudah ditutup atau Anda bukan petugasnya.');
    await this.prisma.ticketMaterial.delete({ where: { id: materialId } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'ticket.material_remove', entityType: 'maintenance_ticket', entityId: m.ticketId, requestId: meta.requestId, metadata: { name: m.name, quantity: m.quantity, unitCost: m.unitCost } });
  }

  // ───────────── Pemeliharaan rutin (FR-23.6) ─────────────

  async plans(auth: AuthContext): Promise<MaintenancePlanView[]> {
    const today = todayIn(await schoolTz(this.prisma, auth.schoolId));
    const rows = await this.prisma.maintenancePlan.findMany({
      where: { schoolId: auth.schoolId },
      include: {
        asset: { select: { id: true, assetTag: true, name: true, room: { select: { id: true, code: true } } } },
        assignee: { select: { id: true, person: { select: { fullName: true } } } },
        tickets: { where: { status: { notIn: CLOSED } }, select: { id: true, ticketNo: true, status: true }, take: 1 },
      },
      orderBy: [{ isActive: 'desc' }, { nextDueOn: 'asc' }],
    });
    return rows.map((p) => ({
      id: p.id, asset: p.asset, title: p.title, checklist: p.checklist, intervalDays: p.intervalDays, nextDueOn: fromDbDate(p.nextDueOn),
      overdue: p.isActive && fromDbDate(p.nextDueOn) <= today && !p.tickets.length,
      assignee: p.assignee ? { id: p.assignee.id, fullName: p.assignee.person.fullName } : null,
      isActive: p.isActive, postponeReason: p.postponeReason, openTicket: p.tickets[0] ?? null,
    }));
  }

  private async checkPlanRefs(auth: AuthContext, assetId: string | null, assigneeEmployeeId: string | null | undefined) {
    if (assetId && !(await this.prisma.asset.findFirst({ where: { id: assetId, schoolId: auth.schoolId } }))) throw validationFailed('Aset tidak ditemukan.', { assetId: ['Pilih aset.'] });
    if (assigneeEmployeeId && !(await this.prisma.employee.findFirst({ where: { id: assigneeEmployeeId, schoolId: auth.schoolId, status: 'ACTIVE' } }))) throw validationFailed('Petugas harus pegawai aktif.', { assigneeEmployeeId: ['Pilih pegawai aktif.'] });
  }

  async createPlan(auth: AuthContext, input: z.infer<typeof MaintenancePlanSchema>, meta: RequestMeta) {
    await this.checkPlanRefs(auth, input.assetId, input.assigneeEmployeeId);
    const p = await this.prisma.maintenancePlan.create({
      data: { schoolId: auth.schoolId, assetId: input.assetId, title: input.title, checklist: input.checklist, intervalDays: input.intervalDays, nextDueOn: toDbDate(input.nextDueOn), assigneeEmployeeId: input.assigneeEmployeeId ?? null, createdById: auth.userId },
    });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'maintenance_plan.create', entityType: 'maintenance_plan', entityId: p.id, requestId: meta.requestId, metadata: input });
    return { id: p.id };
  }

  async updatePlan(auth: AuthContext, id: string, input: z.infer<typeof UpdateMaintenancePlanSchema>, meta: RequestMeta) {
    await this.checkPlanRefs(auth, null, input.assigneeEmployeeId);
    const n = await this.prisma.maintenancePlan.updateMany({
      where: { id, schoolId: auth.schoolId },
      data: { title: input.title, checklist: input.checklist, intervalDays: input.intervalDays, assigneeEmployeeId: input.assigneeEmployeeId ?? null, isActive: input.isActive },
    });
    if (!n.count) throw new NotFoundException('Rencana tidak ditemukan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'maintenance_plan.update', entityType: 'maintenance_plan', entityId: id, requestId: meta.requestId, metadata: input });
  }

  /** Menunda jatuh tempo dengan alasan (tercatat di rencana dan audit). */
  async postponePlan(auth: AuthContext, id: string, input: z.infer<typeof PostponePlanSchema>, meta: RequestMeta) {
    const p = await this.prisma.maintenancePlan.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!p) throw new NotFoundException('Rencana tidak ditemukan.');
    if (input.nextDueOn <= fromDbDate(p.nextDueOn)) throw validationFailed('Tanggal baru harus setelah jatuh tempo saat ini.', { nextDueOn: ['Pilih tanggal yang lebih akhir.'] });
    await this.prisma.maintenancePlan.update({ where: { id }, data: { nextDueOn: toDbDate(input.nextDueOn), postponeReason: input.reason } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'maintenance_plan.postpone', entityType: 'maintenance_plan', entityId: id, requestId: meta.requestId, metadata: { from: fromDbDate(p.nextDueOn), to: input.nextDueOn, reason: input.reason } });
  }

  /**
   * Membuat tiket untuk rencana aktif yang sudah jatuh tempo dan belum punya tiket terbuka. Aman diulang
   * (indeks unik parsial: satu tiket terbuka per rencana). Aset tanpa lokasi dilewati karena tiket wajib berlokasi.
   */
  async generateDue(schoolId: string): Promise<GenerateDueResult> {
    const today = todayIn(await schoolTz(this.prisma, schoolId));
    const year = today.slice(0, 4);
    const due = await this.prisma.maintenancePlan.findMany({
      where: { schoolId, isActive: true, nextDueOn: { lte: toDbDate(today) }, tickets: { none: { status: { notIn: CLOSED } } } },
      include: { asset: { select: { id: true, assetTag: true, roomId: true, status: true } }, assignee: { select: { id: true, person: { select: { user: { select: { id: true } } } } } } },
    });
    const result: GenerateDueResult = { created: 0, skipped: [] };
    for (const p of due) {
      if (!p.asset.roomId) { result.skipped.push({ plan: p.title, reason: `Aset ${p.asset.assetTag} belum punya lokasi.` }); continue; }
      if (p.asset.status === 'DISPOSED' || p.asset.status === 'LOST') { result.skipped.push({ plan: p.title, reason: `Aset ${p.asset.assetTag} sudah dilepas/hilang.` }); continue; }
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM school WHERE id = ${schoolId}::uuid FOR UPDATE`;
          const n = await tx.maintenanceTicket.count({ where: { schoolId, ticketNo: { startsWith: `TKT-${year}-` } } });
          const ticketNo = `TKT-${year}-${String(n + 1).padStart(4, '0')}`;
          const status: TicketStatus = p.assigneeEmployeeId ? 'ASSIGNED' : 'SUBMITTED';
          const t = await tx.maintenanceTicket.create({
            data: {
              schoolId, ticketNo, roomId: p.asset.roomId!, assetId: p.asset.id, planId: p.id, title: `Pemeliharaan rutin: ${p.title}`, description: p.checklist,
              priority: 'MEDIUM', status, reportedById: p.createdById, assigneeEmployeeId: p.assigneeEmployeeId,
            },
          });
          await this.event(tx, t.id, p.createdById, `Dibuat dari rencana pemeliharaan (jatuh tempo ${fromDbDate(p.nextDueOn)})`, null, status, null);
          const uid = p.assignee?.person.user?.id;
          if (uid) {
            await this.notifications.emit(tx, { schoolId, sourceEventId: `ticket.preventive:${t.id}`, eventType: 'ticket.assigned' }, [
              { recipientId: uid, title: `Pemeliharaan rutin ${ticketNo}`, body: `${p.asset.assetTag}: ${p.title}`, link: `/maintenance/tickets/${t.id}` },
            ]);
          }
        });
        result.created++;
      } catch (err) {
        if (isUniqueViolation(err)) continue; // Sudah dibuat proses lain.
        throw err;
      }
    }
    return result;
  }

  @Interval(PLAN_JOB, PLAN_INTERVAL_MS)
  async planJob() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      const schools = await this.prisma.school.findMany({ select: { id: true } });
      let created = 0;
      for (const s of schools) {
        created += (await this.generateDue(s.id)).created;
        await this.notifyWarranty(s.id);
      }
      this.jobs.succeeded(PLAN_JOB);
      if (created) this.logger.log({ job: PLAN_JOB, created });
    } catch (err) {
      this.jobs.failed(PLAN_JOB);
      this.logger.error({ job: PLAN_JOB, message: 'Pembuatan tiket pemeliharaan rutin gagal', error: (err as Error).message }, (err as Error).stack);
    }
  }

  async openCount(schoolId: string) {
    const [open, urgent] = await Promise.all([
      this.prisma.maintenanceTicket.count({ where: { schoolId, status: { in: OPEN_TICKET_STATUSES } } }),
      this.prisma.maintenanceTicket.count({ where: { schoolId, status: { in: OPEN_TICKET_STATUSES }, priority: { in: ['HIGH', 'URGENT'] } } }),
    ]);
    return { open, urgent };
  }

  async assignedToMe(auth: AuthContext) {
    const me = await this.myEmployeeId(auth);
    if (!me) return 0;
    return this.prisma.maintenanceTicket.count({ where: { assigneeEmployeeId: me, status: { in: WORKABLE } } });
  }
}
