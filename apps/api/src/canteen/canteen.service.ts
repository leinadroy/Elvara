import type { Readable } from 'node:stream';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  CANTEEN_ORDER_STATUSES,
  MENU_PHOTO_MAX_MB,
  type Allergen,
  type CancelOrderSchema,
  type CanteenOrderStatus,
  type CanteenOrderView,
  type CanteenQueue,
  type CanteenQueueQuerySchema,
  type CanteenRecap,
  type CanteenRecapQuerySchema,
  type CanteenItemsQuerySchema,
  type InvitationCreated,
  type MenuDecisionSchema,
  type MenuItemSchema,
  type MenuItemView,
  type MyCanteen,
  type MyCanteenTenant,
  type OrderProgressSchema,
  type PickupWindowSchema,
  type PickupWindowView,
  type PlaceOrderSchema,
  type TenantMemberSchema,
  type TenantSchema,
  type TenantView,
  type TodayMenu,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { activeOn } from '../academics/classes.service.js';
import { ScopeService } from '../academics/scope.service.js';
import { InvitationsService } from '../accounts/invitations.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, isoDayOfWeek, localParts } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { UploadedFile } from '../documents/documents.service.js';
import { storePrivateUpload } from '../documents/private-upload.js';
import { StorageService } from '../documents/storage.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { isUniqueViolation, schoolTz, usersWithRoles, type Db } from '../services/service-helpers.js';
import { holidayDates } from '../staff/staff-calendar.js';
import { lockStudents } from '../finance/finance-common.js';
import { walletBalance, walletMove, walletSpentToday } from '../finance/wallet-ledger.js';

const ACTIVE_ORDER: CanteenOrderStatus[] = ['PLACED', 'READY', 'PICKED_UP'];
/** Pesanan disimpan 1 tahun (ADR 0011). */
const ORDER_RETENTION_DAYS = 365;

const ORDER_INCLUDE = {
  tenant: { select: { id: true, name: true, code: true } },
  window: { select: { id: true, name: true, orderCutoff: true, pickupStart: true, pickupEnd: true } },
  lines: { select: { name: true, unitPrice: true, quantity: true }, orderBy: { name: 'asc' } },
  student: { select: { id: true, person: { select: { fullName: true, user: { select: { id: true } } } } } },
} satisfies Prisma.CanteenOrderInclude;
type OrderRow = Prisma.CanteenOrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

const ITEM_INCLUDE = { tenant: { select: { id: true, name: true, code: true } } } satisfies Prisma.MenuItemInclude;

interface DayRecap { date: string; orders: number; pickedUp: number; notPickedUp: number; cancelled: number; valuePickedUp: number; items: Map<string, number> }
const emptyDay = (date: string): DayRecap => ({ date, orders: 0, pickedUp: 0, notPickedUp: 0, cancelled: 0, valuePickedUp: 0, items: new Map() });

/** Rekap harian per tenant (kunci `tenantId|tanggal`) dari baris pesanan. */
function dailyRecaps(orders: { tenantId: string; date: Date; status: CanteenOrderStatus; total: number; lines: { name: string; quantity: number }[] }[]) {
  const out = new Map<string, DayRecap>();
  for (const o of orders) {
    const date = fromDbDate(o.date);
    const key = `${o.tenantId}|${date}`;
    const d = out.get(key) ?? emptyDay(date);
    if (o.status !== 'CANCELLED') d.orders++;
    if (o.status === 'CANCELLED') d.cancelled++;
    if (o.status === 'NOT_PICKED_UP') d.notPickedUp++;
    if (o.status === 'PICKED_UP') {
      d.pickedUp++;
      d.valuePickedUp += o.total;
      for (const l of o.lines) d.items.set(l.name, (d.items.get(l.name) ?? 0) + l.quantity);
    }
    out.set(key, d);
  }
  return out;
}

function fromRecapRow(r: { date: Date; orders: number; pickedUp: number; notPickedUp: number; cancelled: number; valuePickedUp: number; items: unknown }): DayRecap {
  const items = new Map<string, number>();
  for (const i of (Array.isArray(r.items) ? r.items : []) as { name: string; quantity: number }[]) items.set(i.name, (items.get(i.name) ?? 0) + i.quantity);
  return { date: fromDbDate(r.date), orders: r.orders, pickedUp: r.pickedUp, notPickedUp: r.notPickedUp, cancelled: r.cancelled, valuePickedUp: r.valuePickedUp, items };
}
type ItemRow = Prisma.MenuItemGetPayload<{ include: typeof ITEM_INCLUDE }>;

/** Hari sekolah: Senin–Jumat dan bukan libur kalender untuk siswa. */
export async function isSchoolDay(db: Db, schoolId: string, date: string) {
  if (isoDayOfWeek(date) > 5) return false;
  return !(await holidayDates(db, schoolId, date, date, ['ALL', 'STUDENTS_GUARDIANS'])).has(date);
}

/**
 * Kantin (PRD R3d E36–E37, ADR 0011). Koordinator layanan (`canteen:manage`) mengelola tenant, akun kantin,
 * persetujuan menu, dan jendela ambil. Akun kantin (`canteen:operate`) hanya tenantnya sendiri, selama tenant aktif
 * dan dalam masa kerja sama. Siswa dan wali terverifikasi memesan; pembayaran tunai di kios (tidak dicatat).
 */
@Injectable()
export class CanteenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly notifications: NotificationsService,
    private readonly invitations: InvitationsService,
    private readonly storage: StorageService,
  ) {}

  private isManager(auth: AuthContext) {
    return auth.permissions.has('canteen:manage');
  }

  private async clock(schoolId: string, now = new Date()) {
    const tz = await schoolTz(this.prisma, schoolId);
    const p = localParts(now, tz);
    return { tz, today: p.date, time: p.time };
  }

  private tenantActiveOn(t: { isActive: boolean; contractFrom: Date; contractUntil: Date | null }, date: string) {
    return t.isActive && fromDbDate(t.contractFrom) <= date && (!t.contractUntil || fromDbDate(t.contractUntil) >= date);
  }

  /** Tenant akun kantin yang sedang masuk, atau alasan mengapa tidak aktif. */
  async myTenant(auth: AuthContext): Promise<MyCanteenTenant> {
    if (!auth.personId) return { tenant: null, inactiveReason: 'Akun ini belum terhubung ke kios.' };
    const m = await this.prisma.canteenTenantMember.findUnique({ where: { personId: auth.personId }, include: { tenant: true } });
    if (!m || m.tenant.schoolId !== auth.schoolId) return { tenant: null, inactiveReason: 'Akun ini belum terhubung ke kios.' };
    const { today } = await this.clock(auth.schoolId);
    const t = m.tenant;
    const view = { id: t.id, name: t.name, code: t.code, location: t.location, contractFrom: fromDbDate(t.contractFrom), contractUntil: fromDbDate(t.contractUntil) };
    if (!m.isActive) return { tenant: view, inactiveReason: 'Akses Anda ke kios ini sudah dicabut koordinator.' };
    if (!t.isActive) return { tenant: view, inactiveReason: 'Kios ini sedang dinonaktifkan koordinator.' };
    if (fromDbDate(t.contractFrom) > today) return { tenant: view, inactiveReason: `Masa kerja sama kios mulai ${view.contractFrom}.` };
    if (t.contractUntil && fromDbDate(t.contractUntil) < today) return { tenant: view, inactiveReason: `Masa kerja sama kios berakhir ${view.contractUntil}.` };
    return { tenant: view, inactiveReason: null };
  }

  /** Tenant yang boleh dikelola: milik sendiri (akun kantin aktif) atau, untuk koordinator, tenant yang diminta. */
  private async tenantFor(auth: AuthContext, tenantId?: string | null): Promise<string> {
    if (this.isManager(auth)) {
      if (!tenantId) throw validationFailed('Pilih kios.', { tenantId: ['Pilih kios.'] });
      const t = await this.prisma.canteenTenant.findFirst({ where: { id: tenantId, schoolId: auth.schoolId }, select: { id: true } });
      if (!t) throw new NotFoundException('Kios tidak ditemukan.');
      return t.id;
    }
    if (!auth.permissions.has('canteen:operate')) throw new ForbiddenException('Halaman ini untuk kantin dan koordinator layanan.');
    const mine = await this.myTenant(auth);
    if (!mine.tenant || mine.inactiveReason) throw new ForbiddenException(mine.inactiveReason ?? 'Akun ini belum terhubung ke kios.');
    if (tenantId && tenantId !== mine.tenant.id) throw new NotFoundException('Kios tidak ditemukan.');
    return mine.tenant.id;
  }

  // ───────────── Tenant dan akun kantin (FR-36.1, FR-36.2) ─────────────

  async tenants(auth: AuthContext): Promise<TenantView[]> {
    const { today } = await this.clock(auth.schoolId);
    const rows = await this.prisma.canteenTenant.findMany({
      where: { schoolId: auth.schoolId },
      include: {
        members: { include: { person: { select: { fullName: true, email: true, user: { select: { status: true } }, invitations: { where: { role: 'CANTEEN', acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } } } } }, orderBy: { createdAt: 'asc' } },
        menuItems: { select: { status: true } },
      },
      orderBy: { name: 'asc' },
    });
    return rows.map((t) => ({
      id: t.id, name: t.name, code: t.code, location: t.location, contactName: t.contactName, contactPhone: t.contactPhone,
      contractFrom: fromDbDate(t.contractFrom), contractUntil: fromDbDate(t.contractUntil), isActive: t.isActive, activeToday: this.tenantActiveOn(t, today),
      members: t.members.map((m) => ({
        id: m.id, personId: m.personId, fullName: m.person.fullName, email: m.person.email, isActive: m.isActive,
        account: m.person.user?.status === 'ACTIVE' ? 'ACTIVE' : m.person.invitations.length ? 'INVITED' : 'NONE',
      })),
      counts: { approved: t.menuItems.filter((i) => i.status === 'APPROVED').length, pending: t.menuItems.filter((i) => i.status === 'PENDING').length },
    }));
  }

  async saveTenant(auth: AuthContext, id: string | null, input: z.infer<typeof TenantSchema>, meta: RequestMeta) {
    const data = { ...input, contractFrom: toDbDate(input.contractFrom), contractUntil: toDbDate(input.contractUntil ?? null) };
    try {
      const row = id
        ? await this.prisma.canteenTenant.update({ where: { id: (await this.ownTenant(auth, id)).id }, data })
        : await this.prisma.canteenTenant.create({ data: { ...data, schoolId: auth.schoolId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: id ? 'canteen.tenant_update' : 'canteen.tenant_create', entityType: 'canteen_tenant', entityId: row.id, requestId: meta.requestId, metadata: input });
      return { id: row.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Nama atau kode kios sudah dipakai.', { code: ['Sudah dipakai kios lain.'] });
      throw err;
    }
  }

  private async ownTenant(auth: AuthContext, id: string) {
    const t = await this.prisma.canteenTenant.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!t) throw new NotFoundException('Kios tidak ditemukan.');
    return t;
  }

  /** Menambah pengelola kios: data orang baru + undangan akun peran Kantin. */
  async addMember(auth: AuthContext, tenantId: string, input: z.infer<typeof TenantMemberSchema>, meta: RequestMeta): Promise<InvitationCreated> {
    const tenant = await this.ownTenant(auth, tenantId);
    if (await this.prisma.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
      throw conflict('Email ini sudah dipakai akun lain. Gunakan email khusus pengelola kios.', { email: ['Sudah dipakai.'] });
    }
    const draft = await this.prisma.$transaction(async (tx) => {
      const person = await tx.person.create({ data: { schoolId: auth.schoolId, fullName: input.fullName, email: input.email, phone: input.phone, createdById: auth.userId } });
      await tx.canteenTenantMember.create({ data: { tenantId: tenant.id, personId: person.id, createdById: auth.userId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'canteen.member_add', entityType: 'canteen_tenant', entityId: tenant.id, requestId: meta.requestId, metadata: { personId: person.id } }, tx);
      return this.invitations.create(tx, auth, meta, { personId: person.id, role: 'CANTEEN' });
    });
    return this.invitations.deliver(draft, meta);
  }

  async reinviteMember(auth: AuthContext, memberId: string, meta: RequestMeta): Promise<InvitationCreated> {
    const m = await this.prisma.canteenTenantMember.findFirst({ where: { id: memberId, tenant: { schoolId: auth.schoolId } } });
    if (!m) throw new NotFoundException('Pengelola tidak ditemukan.');
    if (!m.isActive) throw conflict('Akses pengelola ini sudah dicabut.');
    const draft = await this.prisma.$transaction((tx) => this.invitations.create(tx, auth, meta, { personId: m.personId, role: 'CANTEEN' }));
    return this.invitations.deliver(draft, meta);
  }

  async setMemberActive(auth: AuthContext, memberId: string, isActive: boolean, meta: RequestMeta) {
    const n = await this.prisma.canteenTenantMember.updateMany({ where: { id: memberId, tenant: { schoolId: auth.schoolId } }, data: { isActive } });
    if (!n.count) throw new NotFoundException('Pengelola tidak ditemukan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: isActive ? 'canteen.member_restore' : 'canteen.member_revoke', entityType: 'canteen_tenant_member', entityId: memberId, requestId: meta.requestId });
  }

  // ───────────── Jendela ambil (FR-36.7) ─────────────

  private windowView(w: { id: string; name: string; orderCutoff: string; pickupStart: string; pickupEnd: string; isActive: boolean }): PickupWindowView {
    return { id: w.id, name: w.name, orderCutoff: w.orderCutoff, pickupStart: w.pickupStart, pickupEnd: w.pickupEnd, isActive: w.isActive };
  }

  async windows(auth: AuthContext, activeOnly = false): Promise<PickupWindowView[]> {
    const rows = await this.prisma.canteenPickupWindow.findMany({ where: { schoolId: auth.schoolId, ...(activeOnly ? { isActive: true } : {}) }, orderBy: [{ pickupStart: 'asc' }, { name: 'asc' }] });
    return rows.map((w) => this.windowView(w));
  }

  async saveWindow(auth: AuthContext, id: string | null, input: z.infer<typeof PickupWindowSchema>, meta: RequestMeta) {
    try {
      let row;
      if (id) {
        const n = await this.prisma.canteenPickupWindow.updateMany({ where: { id, schoolId: auth.schoolId }, data: input });
        if (!n.count) throw new NotFoundException('Jendela ambil tidak ditemukan.');
        row = { id };
      } else row = await this.prisma.canteenPickupWindow.create({ data: { ...input, schoolId: auth.schoolId } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: id ? 'canteen.window_update' : 'canteen.window_create', entityType: 'canteen_pickup_window', entityId: row.id, requestId: meta.requestId, metadata: input });
      return { id: row.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Nama jendela ambil sudah dipakai.', { name: ['Sudah ada.'] });
      throw err;
    }
  }

  // ───────────── Menu (FR-36.3–36.6) ─────────────

  private itemView(r: ItemRow, soldOut: Set<string>): MenuItemView {
    return {
      id: r.id, tenant: r.tenant, name: r.name, category: r.category, description: r.description, allergens: r.allergens as Allergen[], price: r.price,
      status: r.status, statusNote: r.statusNote, soldOutToday: soldOut.has(r.id),
      photoUrl: r.photoKey ? `/api/v1/canteen/menu-photos/${r.id}?v=${r.updatedAt.getTime()}` : null,
      version: r.version,
    };
  }

  private async soldOutOn(itemIds: string[], date: string) {
    const rows = await this.prisma.menuSoldOut.findMany({ where: { menuItemId: { in: itemIds }, date: toDbDate(date) }, select: { menuItemId: true } });
    return new Set(rows.map((r) => r.menuItemId));
  }

  async items(auth: AuthContext, q: z.infer<typeof CanteenItemsQuerySchema>): Promise<MenuItemView[]> {
    const tenantId = this.isManager(auth) ? q.tenantId : await this.tenantFor(auth);
    const rows = await this.prisma.menuItem.findMany({
      where: { tenant: { schoolId: auth.schoolId }, ...(tenantId ? { tenantId } : {}), ...(q.status ? { status: q.status } : {}) },
      include: ITEM_INCLUDE,
      orderBy: [{ tenant: { name: 'asc' } }, { category: 'asc' }, { name: 'asc' }],
    });
    const { today } = await this.clock(auth.schoolId);
    const so = await this.soldOutOn(rows.map((r) => r.id), today);
    return rows.map((r) => this.itemView(r, so));
  }

  async createItem(auth: AuthContext, input: z.infer<typeof MenuItemSchema>, meta: RequestMeta) {
    const tenantId = await this.tenantFor(auth, input.tenantId);
    const byManager = this.isManager(auth);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const item = await tx.menuItem.create({
          data: {
            tenantId, name: input.name, category: input.category, description: input.description, allergens: input.allergens, price: input.price, createdById: auth.userId,
            // Menu yang dibuat koordinator langsung tampil; menu dari kantin menunggu persetujuan sekali (ADR 0011).
            ...(byManager ? { status: 'APPROVED' as const, decidedById: auth.userId, decidedAt: new Date() } : {}),
          },
          include: ITEM_INCLUDE,
        });
        await tx.menuPriceVersion.create({ data: { menuItemId: item.id, price: input.price, createdById: auth.userId } });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'canteen.item_create', entityType: 'menu_item', entityId: item.id, requestId: meta.requestId, metadata: { name: input.name, price: input.price } }, tx);
        if (!byManager) {
          const managers = await usersWithRoles(tx, auth.schoolId, ['ADMIN', 'STAFF'], auth.userId);
          await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `canteen.menu_pending:${item.id}`, eventType: 'canteen.menu_pending' },
            managers.map((u) => ({ recipientId: u.id, title: `Menu baru menunggu persetujuan: ${item.tenant.name}`, body: `${item.name} · Rp${item.price.toLocaleString('id-ID')}`, link: '/canteen/menu?status=PENDING' })));
        }
        return item;
      });
      return { id: row.id, status: row.status };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Nama menu sudah ada di kios ini.', { name: ['Sudah ada.'] });
      throw err;
    }
  }

  private async ownItem(auth: AuthContext, id: string) {
    const item = await this.prisma.menuItem.findFirst({ where: { id, tenant: { schoolId: auth.schoolId } }, include: ITEM_INCLUDE });
    if (!item) throw new NotFoundException('Menu tidak ditemukan.');
    await this.tenantFor(auth, item.tenantId);
    return item;
  }

  async updateItem(auth: AuthContext, id: string, input: z.infer<typeof MenuItemSchema>, meta: RequestMeta) {
    const item = await this.ownItem(auth, id);
    if (input.version !== undefined && input.version !== item.version) throw conflict('Menu ini baru saja diubah. Muat ulang halaman.');
    // Menu ditolak yang diperbaiki kantin diajukan ulang.
    const resubmit = item.status === 'REJECTED' && !this.isManager(auth);
    try {
      await this.prisma.$transaction(async (tx) => {
        const n = await tx.menuItem.updateMany({
          where: { id, version: item.version },
          data: { name: input.name, category: input.category, description: input.description, allergens: input.allergens, price: input.price, version: { increment: 1 }, ...(resubmit ? { status: 'PENDING', statusNote: null } : {}) },
        });
        if (!n.count) throw conflict('Menu ini baru saja diubah. Muat ulang halaman.');
        if (input.price !== item.price) await tx.menuPriceVersion.create({ data: { menuItemId: id, price: input.price, createdById: auth.userId } });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'canteen.item_update', entityType: 'menu_item', entityId: id, requestId: meta.requestId, metadata: { name: input.name, price: input.price, previousPrice: item.price } }, tx);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Nama menu sudah ada di kios ini.', { name: ['Sudah ada.'] });
      throw err;
    }
  }

  // ───────────── Foto menu ─────────────

  /** Foto menu (JPG/PNG ≤ 2 MB) oleh kantin pemilik atau koordinator. Foto lama dihapus dari penyimpanan. */
  async setPhoto(auth: AuthContext, id: string, file: UploadedFile | undefined, meta: RequestMeta) {
    const item = await this.ownItem(auth, id);
    const stored = await storePrivateUpload(this.storage, file, MENU_PHOTO_MAX_MB * 1024 * 1024);
    if (!stored.mimeType.startsWith('image/')) {
      await this.storage.remove(stored.storageKey);
      throw validationFailed('Foto menu harus JPG atau PNG.', { file: ['Hanya JPG atau PNG.'] });
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.menuItem.update({ where: { id }, data: { photoKey: stored.storageKey, photoMime: stored.mimeType } });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'canteen.item_photo', entityType: 'menu_item', entityId: id, requestId: meta.requestId, metadata: { sizeBytes: stored.sizeBytes, mimeType: stored.mimeType } }, tx);
      });
    } catch (err) {
      await this.storage.remove(stored.storageKey);
      throw err;
    }
    if (item.photoKey) await this.storage.remove(item.photoKey).catch(() => undefined);
  }

  async removePhoto(auth: AuthContext, id: string, meta: RequestMeta) {
    const item = await this.ownItem(auth, id);
    if (!item.photoKey) return;
    await this.prisma.menuItem.update({ where: { id }, data: { photoKey: null, photoMime: null } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'canteen.item_photo_remove', entityType: 'menu_item', entityId: id, requestId: meta.requestId });
    await this.storage.remove(item.photoKey).catch(() => undefined);
  }

  /** Foto menu untuk semua pengguna sekolah; menu yang belum disetujui hanya untuk kantin pemilik dan koordinator. */
  async openPhoto(auth: AuthContext, id: string): Promise<{ stream: Readable; size: number; mimeType: string }> {
    const item = await this.prisma.menuItem.findFirst({ where: { id, tenant: { schoolId: auth.schoolId } }, select: { tenantId: true, status: true, photoKey: true, photoMime: true } });
    if (!item?.photoKey) throw new NotFoundException('Foto tidak ditemukan.');
    if (item.status !== 'APPROVED') await this.tenantFor(auth, item.tenantId).catch(() => {
      throw new NotFoundException('Foto tidak ditemukan.');
    });
    const file = await this.storage.open(item.photoKey).catch(() => {
      throw new NotFoundException('File foto tidak tersedia.');
    });
    return { ...file, mimeType: item.photoMime ?? 'image/jpeg' };
  }

  /** Koordinator menyetujui, menolak, menyembunyikan, atau menampilkan kembali menu. */
  async decideItem(auth: AuthContext, id: string, input: z.infer<typeof MenuDecisionSchema>, meta: RequestMeta) {
    const item = await this.prisma.menuItem.findFirst({ where: { id, tenant: { schoolId: auth.schoolId } }, include: { tenant: { select: { name: true, members: { where: { isActive: true }, select: { person: { select: { user: { select: { id: true } } } } } } } } } });
    if (!item) throw new NotFoundException('Menu tidak ditemukan.');
    const allowed: Record<typeof input.decision, string[]> = { APPROVE: ['PENDING', 'REJECTED'], REJECT: ['PENDING'], HIDE: ['APPROVED'], SHOW: ['HIDDEN'] };
    if (!allowed[input.decision].includes(item.status)) throw conflict('Status menu sudah berubah. Muat ulang halaman.');
    const to = input.decision === 'REJECT' ? 'REJECTED' : input.decision === 'HIDE' ? 'HIDDEN' : 'APPROVED';
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.menuItem.updateMany({ where: { id, status: item.status }, data: { status: to, statusNote: input.note, decidedById: auth.userId, decidedAt: new Date(), version: { increment: 1 } } });
      if (!n.count) throw conflict('Status menu sudah berubah. Muat ulang halaman.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `canteen.item_${input.decision.toLowerCase()}`, entityType: 'menu_item', entityId: id, requestId: meta.requestId, metadata: { note: input.note } }, tx);
      const uids = item.tenant.members.map((m) => m.person.user?.id).filter((u): u is string => !!u);
      const title = { APPROVE: `Menu disetujui: ${item.name}`, REJECT: `Menu ditolak: ${item.name}`, HIDE: `Menu disembunyikan: ${item.name}`, SHOW: `Menu ditampilkan kembali: ${item.name}` }[input.decision];
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `canteen.menu_decided:${id}:${to}:${Date.now()}`, eventType: 'canteen.menu_decided' },
        uids.map((u) => ({ recipientId: u, title, body: input.note ?? '', link: '/canteen/menu' })));
    });
  }

  async setSoldOut(auth: AuthContext, id: string, soldOut: boolean, meta: RequestMeta) {
    const item = await this.ownItem(auth, id);
    const { today } = await this.clock(auth.schoolId);
    if (soldOut) {
      await this.prisma.menuSoldOut.upsert({ where: { menuItemId_date: { menuItemId: id, date: toDbDate(today) } }, create: { menuItemId: id, date: toDbDate(today), createdById: auth.userId }, update: {} });
    } else {
      await this.prisma.menuSoldOut.deleteMany({ where: { menuItemId: id, date: toDbDate(today) } });
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: soldOut ? 'canteen.item_sold_out' : 'canteen.item_available', entityType: 'menu_item', entityId: item.id, requestId: meta.requestId, metadata: { date: today } });
  }

  /** Menu hari ini untuk semua pengguna (FR-36.6). */
  async todayMenu(auth: AuthContext, now = new Date()): Promise<TodayMenu> {
    const { today, time } = await this.clock(auth.schoolId, now);
    const [schoolDay, windows, tenants] = await Promise.all([
      isSchoolDay(this.prisma, auth.schoolId, today),
      this.windows(auth, true),
      this.prisma.canteenTenant.findMany({
        where: { schoolId: auth.schoolId, isActive: true, contractFrom: { lte: toDbDate(today) }, OR: [{ contractUntil: null }, { contractUntil: { gte: toDbDate(today) } }] },
        include: { menuItems: { where: { status: 'APPROVED' }, include: ITEM_INCLUDE, orderBy: [{ category: 'asc' }, { name: 'asc' }] } },
        orderBy: { name: 'asc' },
      }),
    ]);
    const so = await this.soldOutOn(tenants.flatMap((t) => t.menuItems.map((i) => i.id)), today);
    return {
      date: today,
      isSchoolDay: schoolDay,
      windows: windows.map((w) => ({ ...w, open: schoolDay && time < w.orderCutoff })),
      tenants: tenants.map((t) => ({ id: t.id, name: t.name, code: t.code, location: t.location, items: t.menuItems.map((i) => this.itemView(i, so)) })),
    };
  }

  // ───────────── Pesan-ambil (E37) ─────────────

  private number(code: string, seq: number) {
    return `${code}-${String(seq).padStart(3, '0')}`;
  }

  private async classes(studentIds: string[], date: string) {
    const rows = await this.prisma.enrollment.findMany({ where: { studentId: { in: studentIds }, ...activeOn(date) }, select: { studentId: true, classGroup: { select: { code: true } } } });
    return new Map(rows.map((r) => [r.studentId, r.classGroup.code]));
  }

  private orderView(o: OrderRow, cls: Map<string, string>, ctx: { today: string; time: string; canCancel: (o: OrderRow) => boolean }): CanteenOrderView {
    return {
      id: o.id, number: this.number(o.tenant.code, o.seq), tenant: o.tenant,
      student: { id: o.student.id, fullName: o.student.person.fullName, classGroup: cls.get(o.studentId) ?? null },
      date: fromDbDate(o.date), window: { id: o.window.id, name: o.window.name, pickupStart: o.window.pickupStart, pickupEnd: o.window.pickupEnd },
      status: o.status, total: o.total, lines: o.lines, cancelReason: o.cancelReason, paymentMethod: o.paymentMethod,
      byGuardian: o.orderedById !== o.student.person.user?.id,
      canCancel: ctx.canCancel(o), createdAt: o.createdAt.toISOString(),
    };
  }

  private async orderingStudent(auth: AuthContext, studentId?: string | null) {
    if (auth.activeRole !== 'STUDENT' && auth.activeRole !== 'GUARDIAN') throw new ForbiddenException('Pesanan kantin dibuat siswa atau orang tua/wali.');
    return this.scope.portalStudentId(auth, 'attendance', studentId ?? undefined);
  }

  /** Saldo kantin dipakai siswa sendiri, atau wali yang punya akses keuangan anak itu (ADR 0014). */
  private async canUseWallet(auth: AuthContext, studentId: string) {
    if (auth.activeRole === 'STUDENT') return true;
    if (auth.activeRole !== 'GUARDIAN' || !auth.personId) return false;
    const now = new Date();
    return (await this.prisma.studentGuardian.count({ where: { studentId, guardian: { personId: auth.personId }, status: 'VERIFIED', canViewFinance: true, validFrom: { lte: now }, OR: [{ validUntil: null }, { validUntil: { gt: now } }] } })) > 0;
  }

  async place(auth: AuthContext, input: z.infer<typeof PlaceOrderSchema>, meta: RequestMeta, now = new Date()) {
    const existing = await this.prisma.canteenOrder.findUnique({ where: { orderedById_idempotencyKey: { orderedById: auth.userId, idempotencyKey: input.idempotencyKey } }, select: { id: true } });
    if (existing) return { id: existing.id };
    const studentId = await this.orderingStudent(auth, input.studentId);
    const wallet = input.paymentMethod === 'WALLET';
    if (wallet && !(await this.canUseWallet(auth, studentId))) throw new ForbiddenException('Saldo kantin anak ini hanya dapat dipakai wali yang punya akses keuangan. Pilih bayar tunai di kios.');
    const { today, time } = await this.clock(auth.schoolId, now);
    if (!(await isSchoolDay(this.prisma, auth.schoolId, today))) throw conflict('Hari ini bukan hari sekolah; kantin tidak menerima pesanan.');
    const window = await this.prisma.canteenPickupWindow.findFirst({ where: { id: input.windowId, schoolId: auth.schoolId, isActive: true } });
    if (!window) throw validationFailed('Jam ambil tidak tersedia.', { windowId: ['Pilih jam ambil lain.'] });
    if (time >= window.orderCutoff) throw conflict(`Batas pesan untuk ${window.name} (${window.orderCutoff}) sudah lewat.`);
    const tenant = await this.prisma.canteenTenant.findFirst({ where: { id: input.tenantId, schoolId: auth.schoolId } });
    if (!tenant || !this.tenantActiveOn(tenant, today)) throw validationFailed('Kios ini tidak sedang menerima pesanan.', { tenantId: ['Pilih kios lain.'] });
    const items = await this.prisma.menuItem.findMany({ where: { id: { in: input.lines.map((l) => l.menuItemId) }, tenantId: tenant.id } });
    const so = await this.soldOutOn(items.map((i) => i.id), today);
    for (const l of input.lines) {
      const it = items.find((i) => i.id === l.menuItemId);
      if (!it || it.status !== 'APPROVED') throw validationFailed('Ada menu yang tidak tersedia di kios ini.', { lines: ['Muat ulang menu.'] });
      if (so.has(it.id)) throw conflict(`${it.name} sudah habis hari ini.`);
    }
    try {
      const order = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM canteen_tenant WHERE id = ${tenant.id}::uuid FOR UPDATE`;
        const last = await tx.canteenOrder.aggregate({ where: { tenantId: tenant.id, date: toDbDate(today) }, _max: { seq: true } });
        const lines = input.lines.map((l) => {
          const it = items.find((i) => i.id === l.menuItemId)!;
          return { menuItemId: it.id, name: it.name, unitPrice: it.price, quantity: l.quantity };
        });
        const row = await tx.canteenOrder.create({
          data: {
            schoolId: auth.schoolId, tenantId: tenant.id, studentId, orderedById: auth.userId, date: toDbDate(today), windowId: window.id,
            seq: (last._max.seq ?? 0) + 1, total: lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0), idempotencyKey: input.idempotencyKey,
            paymentMethod: input.paymentMethod, lines: { create: lines },
          },
        });
        if (wallet) {
          await lockStudents(tx, [studentId]);
          if (auth.activeRole === 'STUDENT') {
            const limit = (await tx.canteenWallet.findUnique({ where: { studentId }, select: { dailyLimit: true } }))?.dailyLimit;
            // Pesanan baru sudah tersimpan, jadi ikut terhitung di belanja hari ini.
            if (limit && (await walletSpentToday(tx, studentId, today)) > limit) throw conflict(`Pesanan ini melewati batas belanja harian dari orang tua (Rp${limit.toLocaleString('id-ID')}). Pilih bayar tunai di kios.`);
          }
          await walletMove(tx, { schoolId: auth.schoolId, studentId, kind: 'ORDER', amount: -row.total, orderId: row.id, createdById: auth.userId }, `Saldo kantin tidak cukup (saldo Rp${(await walletBalance(tx, studentId)).toLocaleString('id-ID')}, pesanan Rp${row.total.toLocaleString('id-ID')}). Pilih bayar tunai di kios.`);
        }
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'canteen.order_place', entityType: 'canteen_order', entityId: row.id, requestId: meta.requestId, metadata: { studentId, tenantId: tenant.id, windowId: window.id, total: row.total, paymentMethod: input.paymentMethod } }, tx);
        return row;
      });
      return { id: order.id, number: this.number(tenant.code, order.seq) };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict(`Sudah ada pesanan untuk ${window.name} di kios ini. Batalkan dulu bila ingin mengganti.`);
      throw err;
    }
  }

  /** Pesanan siswa (sendiri, atau anak wali) 14 hari terakhir, beserta menu hari ini. */
  async mine(auth: AuthContext, studentId?: string, now = new Date()): Promise<MyCanteen> {
    const sid = await this.orderingStudent(auth, studentId);
    const { today, time } = await this.clock(auth.schoolId, now);
    const [student, menu, rows, canWallet] = await Promise.all([
      this.prisma.student.findUniqueOrThrow({ where: { id: sid }, select: { id: true, person: { select: { fullName: true } } } }),
      this.todayMenu(auth, now),
      this.prisma.canteenOrder.findMany({ where: { studentId: sid, date: { gte: toDbDate(addDays(today, -14)) } }, include: ORDER_INCLUDE, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] }),
      this.canUseWallet(auth, sid),
    ]);
    const cls = await this.classes([sid], today);
    const w = canWallet ? await this.prisma.canteenWallet.findUnique({ where: { studentId: sid }, select: { balance: true, dailyLimit: true } }) : null;
    return {
      student: { id: student.id, fullName: student.person.fullName },
      wallet: canWallet ? { balance: w?.balance ?? 0, dailyLimit: w?.dailyLimit ?? null, spentToday: await walletSpentToday(this.prisma, sid, today), limitApplies: auth.activeRole === 'STUDENT' } : null,
      menu,
      orders: rows.map((o) => this.orderView(o, cls, { today, time, canCancel: (x) => x.status === 'PLACED' && fromDbDate(x.date) === today && time < x.window.orderCutoff })),
    };
  }

  async cancel(auth: AuthContext, id: string, input: z.infer<typeof CancelOrderSchema>, meta: RequestMeta, now = new Date()) {
    const o = await this.prisma.canteenOrder.findFirst({ where: { id, schoolId: auth.schoolId }, include: ORDER_INCLUDE });
    if (!o) throw new NotFoundException('Pesanan tidak ditemukan.');
    const { today, time } = await this.clock(auth.schoolId, now);
    const byOrderer = auth.activeRole === 'STUDENT' || auth.activeRole === 'GUARDIAN';
    if (byOrderer) {
      const sid = await this.orderingStudent(auth, o.studentId);
      if (sid !== o.studentId) throw new NotFoundException('Pesanan tidak ditemukan.');
      if (o.status !== 'PLACED') throw conflict('Pesanan yang sudah disiapkan tidak dapat dibatalkan dari sini. Hubungi kios.');
      if (fromDbDate(o.date) !== today || time >= o.window.orderCutoff) throw conflict(`Batas pembatalan (${o.window.orderCutoff}) sudah lewat. Hubungi kios.`);
    } else {
      await this.tenantFor(auth, o.tenantId);
      if (!input.reason || input.reason.length < 3) throw validationFailed('Isi alasan pembatalan.', { reason: ['Wajib diisi kantin.'] });
      if (o.status !== 'PLACED' && o.status !== 'READY') throw conflict('Pesanan ini sudah selesai atau dibatalkan.');
    }
    await this.prisma.$transaction(async (tx) => {
      if (o.paymentMethod === 'WALLET') await lockStudents(tx, [o.studentId]);
      const n = await tx.canteenOrder.updateMany({ where: { id, status: o.status }, data: { status: 'CANCELLED', cancelReason: input.reason, cancelledById: auth.userId, cancelledAt: new Date() } });
      if (!n.count) throw conflict('Pesanan berubah; muat ulang halaman.');
      // FR-42.5: pesanan saldo yang batal langsung kembali ke saldo.
      if (o.paymentMethod === 'WALLET') await walletMove(tx, { schoolId: auth.schoolId, studentId: o.studentId, kind: 'ORDER_RETURN', amount: o.total, orderId: id, note: input.reason ?? null, createdById: auth.userId });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'canteen.order_cancel', entityType: 'canteen_order', entityId: id, requestId: meta.requestId, metadata: { reason: input.reason, byOrderer } }, tx);
      if (!byOrderer) {
        // FR-41.6: pemesan dan siswa diberi tahu bila kios membatalkan.
        const uids = [o.orderedById, o.student.person.user?.id].filter((u): u is string => !!u);
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `canteen.order_cancelled:${id}`, eventType: 'canteen.order_cancelled' },
          uids.map((u) => ({ recipientId: u, title: `Pesanan ${this.number(o.tenant.code, o.seq)} dibatalkan ${o.tenant.name}`, body: `${input.reason ?? ''}${o.paymentMethod === 'WALLET' ? ` · Rp${o.total.toLocaleString('id-ID')} kembali ke saldo kantin` : ''}`, link: u === o.student.person.user?.id ? '/student/canteen' : '/guardian/canteen' })));
      }
    });
  }

  /** Antrean pesanan kios per jendela (FR-37.4). */
  async queue(auth: AuthContext, q: z.infer<typeof CanteenQueueQuerySchema>, now = new Date()): Promise<CanteenQueue> {
    const tenantId = await this.tenantFor(auth, q.tenantId);
    const { today, time } = await this.clock(auth.schoolId, now);
    const date = q.date ?? today;
    const [tenant, windows] = await Promise.all([
      this.prisma.canteenTenant.findUniqueOrThrow({ where: { id: tenantId }, select: { id: true, name: true, code: true } }),
      this.windows(auth),
    ]);
    const active = windows.filter((w) => w.isActive);
    const window = q.windowId ? (windows.find((w) => w.id === q.windowId) ?? null) : (active.find((w) => date !== today || time < w.pickupEnd) ?? active.at(-1) ?? null);
    const rows = window ? await this.prisma.canteenOrder.findMany({ where: { tenantId, date: toDbDate(date), windowId: window.id }, include: ORDER_INCLUDE, orderBy: { seq: 'asc' } }) : [];
    const cls = await this.classes([...new Set(rows.map((r) => r.studentId))], date);
    const counts = Object.fromEntries(CANTEEN_ORDER_STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length])) as Record<CanteenOrderStatus, number>;
    return {
      date, tenant, windows, window, counts,
      orders: rows.map((o) => this.orderView(o, cls, { today, time, canCancel: (x) => x.status === 'PLACED' || x.status === 'READY' })),
    };
  }

  async progress(auth: AuthContext, id: string, input: z.infer<typeof OrderProgressSchema>, meta: RequestMeta) {
    const o = await this.prisma.canteenOrder.findFirst({ where: { id, schoolId: auth.schoolId }, select: { id: true, tenantId: true, status: true, date: true } });
    if (!o) throw new NotFoundException('Pesanan tidak ditemukan.');
    await this.tenantFor(auth, o.tenantId);
    const from: CanteenOrderStatus[] = input.status === 'READY' ? ['PLACED'] : ['PLACED', 'READY'];
    if (!from.includes(o.status)) throw conflict('Pesanan sudah diproses atau dibatalkan.');
    const n = await this.prisma.canteenOrder.updateMany({ where: { id, status: { in: from } }, data: { status: input.status, ...(input.status === 'READY' ? { readyAt: new Date() } : { pickedUpAt: new Date() }) } });
    if (!n.count) throw conflict('Pesanan berubah; muat ulang halaman.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `canteen.order_${input.status.toLowerCase()}`, entityType: 'canteen_order', entityId: id, requestId: meta.requestId });
  }

  /** Rekap kantin (FR-37.7). Nilai pesanan diambil hanya referensi, bukan pembukuan. */
  async recap(auth: AuthContext, q: z.infer<typeof CanteenRecapQuerySchema>): Promise<CanteenRecap> {
    const tenantId = this.isManager(auth) ? (q.tenantId ?? null) : await this.tenantFor(auth);
    const { today } = await this.clock(auth.schoolId);
    const to = q.to ?? today;
    const from = q.from ?? addDays(to, -29);
    if (from > to) throw validationFailed('Tanggal awal setelah tanggal akhir.', { from: ['Periksa periode.'] });
    if (addDays(from, 366) < to) throw validationFailed('Periode maksimal 1 tahun.', { from: ['Persempit periode.'] });
    const where = { schoolId: auth.schoolId, date: { gte: toDbDate(from), lte: toDbDate(to) }, ...(tenantId ? { tenantId } : {}) };
    const [orders, kept, tenant] = await Promise.all([
      this.prisma.canteenOrder.findMany({ where, select: { tenantId: true, date: true, status: true, total: true, lines: { select: { name: true, quantity: true } } } }),
      // Hari yang pesanannya sudah dihapus (retensi) dibaca dari rekap tetap; keduanya tidak pernah tumpang tindih.
      this.prisma.canteenDailyRecap.findMany({ where }),
      tenantId ? this.prisma.canteenTenant.findFirst({ where: { id: tenantId, schoolId: auth.schoolId }, select: { id: true, name: true } }) : null,
    ]);
    const days = new Map<string, DayRecap>();
    for (const r of [...dailyRecaps(orders).values(), ...kept.map(fromRecapRow)]) {
      const d = days.get(r.date) ?? emptyDay(r.date);
      d.orders += r.orders; d.pickedUp += r.pickedUp; d.notPickedUp += r.notPickedUp; d.cancelled += r.cancelled; d.valuePickedUp += r.valuePickedUp;
      for (const [name, q] of r.items) d.items.set(name, (d.items.get(name) ?? 0) + q);
      days.set(r.date, d);
    }
    const all = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
    const sum = (k: 'orders' | 'pickedUp' | 'notPickedUp' | 'cancelled' | 'valuePickedUp') => all.reduce((s, d) => s + d[k], 0);
    const qty = new Map<string, number>();
    for (const d of all) for (const [name, q] of d.items) qty.set(name, (qty.get(name) ?? 0) + q);
    return {
      from, to, tenant, generatedAt: new Date().toISOString(),
      figures: [
        { key: 'orders', label: 'Pesanan', value: sum('orders'), definition: 'Pesanan pada periode ini yang tidak dibatalkan.' },
        { key: 'picked_up', label: 'Diambil', value: sum('pickedUp'), definition: 'Pesanan yang ditandai kios sudah diambil.' },
        { key: 'not_picked_up', label: 'Tidak diambil', value: sum('notPickedUp'), definition: 'Pesanan yang belum diambil saat jam ambilnya berakhir.' },
        { key: 'cancelled', label: 'Dibatalkan', value: sum('cancelled'), definition: 'Pesanan yang dibatalkan pemesan atau kios.' },
        { key: 'value_picked_up', label: 'Nilai pesanan diambil', value: sum('valuePickedUp'), unit: 'Rp', definition: 'Jumlah total harga pesanan yang diambil (harga saat dipesan). Referensi, bukan catatan uang diterima; pembayaran tunai di kios. Hari yang pesanannya sudah dihapus (lebih dari 1 tahun) dihitung dari rekap harian yang disimpan.' },
      ],
      topItems: [...qty.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, quantity]) => ({ name, quantity })),
      daily: all.map((d) => ({ date: d.date, orders: d.orders, pickedUp: d.pickedUp, notPickedUp: d.notPickedUp, cancelled: d.cancelled })),
    };
  }

  // ───────────── Job dan beranda ─────────────

  /** Pesanan yang belum diambil saat jendela berakhir menjadi tidak diambil (FR-37.5); pesanan > 1 tahun dihapus. */
  async sweep(schoolId: string, now = new Date()) {
    const { today, time } = await this.clock(schoolId, now);
    const ended = await this.prisma.canteenPickupWindow.findMany({ where: { schoolId, pickupEnd: { lte: time } }, select: { id: true } });
    const past = await this.prisma.canteenOrder.updateMany({ where: { schoolId, status: { in: ['PLACED', 'READY'] }, date: { lt: toDbDate(today) } }, data: { status: 'NOT_PICKED_UP' } });
    const todays = ended.length
      ? await this.prisma.canteenOrder.updateMany({ where: { schoolId, status: { in: ['PLACED', 'READY'] }, date: toDbDate(today), windowId: { in: ended.map((w) => w.id) } }, data: { status: 'NOT_PICKED_UP' } })
      : { count: 0 };
    const purged = await this.purgeOld(schoolId, addDays(today, -ORDER_RETENTION_DAYS));
    return { ordersNotPickedUp: past.count + todays.count, ordersPurged: purged };
  }

  /** Retensi: pesanan sebelum `before` dihapus; rekap jumlah per tenant per hari disimpan dulu di transaksi yang sama. */
  async purgeOld(schoolId: string, before: string) {
    return this.prisma.$transaction(async (tx) => {
      // Pesanan saldo yang belum disetor dan dibayarkan ke kios tidak dihapus (ADR 0014).
      const where: Prisma.CanteenOrderWhereInput = { schoolId, date: { lt: toDbDate(before) }, OR: [{ paymentMethod: 'CASH' }, { status: 'CANCELLED' }, { settlement: { paidOn: { not: null } } }] };
      const orders = await tx.canteenOrder.findMany({ where, select: { tenantId: true, date: true, status: true, total: true, lines: { select: { name: true, quantity: true } } } });
      if (!orders.length) return 0;
      for (const [key, r] of dailyRecaps(orders)) {
        const tenantId = key.split('|')[0];
        const data = { orders: r.orders, pickedUp: r.pickedUp, notPickedUp: r.notPickedUp, cancelled: r.cancelled, valuePickedUp: r.valuePickedUp, items: [...r.items].map(([name, quantity]) => ({ name, quantity })) };
        const prev = await tx.canteenDailyRecap.findUnique({ where: { tenantId_date: { tenantId, date: toDbDate(r.date) } } });
        if (prev) {
          // Pesanan terlambat dihapus untuk hari yang sudah direkap: jumlahkan.
          const merged = fromRecapRow(prev);
          for (const [name, q] of r.items) merged.items.set(name, (merged.items.get(name) ?? 0) + q);
          await tx.canteenDailyRecap.update({ where: { id: prev.id }, data: { orders: prev.orders + r.orders, pickedUp: prev.pickedUp + r.pickedUp, notPickedUp: prev.notPickedUp + r.notPickedUp, cancelled: prev.cancelled + r.cancelled, valuePickedUp: prev.valuePickedUp + r.valuePickedUp, items: [...merged.items].map(([name, quantity]) => ({ name, quantity })) } });
        } else await tx.canteenDailyRecap.create({ data: { schoolId, tenantId, date: toDbDate(r.date), ...data } });
      }
      return (await tx.canteenOrder.deleteMany({ where })).count;
    }, { timeout: 60000 });
  }

  async pendingMenuCount(schoolId: string) {
    return this.prisma.menuItem.count({ where: { status: 'PENDING', tenant: { schoolId } } });
  }

  /** Ringkasan beranda akun kantin (FR-41.12). */
  async tenantToday(auth: AuthContext) {
    const mine = await this.myTenant(auth);
    if (!mine.tenant || mine.inactiveReason) return null;
    const { today } = await this.clock(auth.schoolId);
    const [orders, soldOut] = await Promise.all([
      this.prisma.canteenOrder.groupBy({ by: ['status'], where: { tenantId: mine.tenant.id, date: toDbDate(today) }, _count: { _all: true } }),
      this.prisma.menuSoldOut.count({ where: { date: toDbDate(today), menuItem: { tenantId: mine.tenant.id, status: 'APPROVED' } } }),
    ]);
    const get = (s: CanteenOrderStatus) => orders.find((o) => o.status === s)?._count._all ?? 0;
    return { waiting: get('PLACED'), ready: get('READY'), pickedUp: get('PICKED_UP'), soldOut, activeOrders: ACTIVE_ORDER.reduce((s, x) => s + get(x), 0) };
  }
}
