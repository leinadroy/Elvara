import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { SettlementCreateSchema, SettlementOverview, SettlementPaidSchema, SettlementView, WalletLimitSchema, WalletListQuerySchema, WalletOverview, WalletView } from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { assertPeriodOpen, studentRef, studentRefSelect, userNames } from './finance-common.js';
import { FinanceService } from './finance.service.js';
import { walletView } from './wallet-ledger.js';

const rp = (n: number) => `Rp${n.toLocaleString('id-ID')}`;
/** Pesanan saldo yang menjadi hak kios: diambil, atau tidak diambil (makanan sudah disiapkan). */
const SETTLEABLE = ['PICKED_UP', 'NOT_PICKED_UP'] as const;

/**
 * Saldo kantin dan setoran ke kios (PRD R3d FR-42.3–42.8, ADR 0014). Mutasi saldo dilakukan lewat `walletMove`
 * di alur pembayaran R3c dan pesanan kantin; layanan ini membaca saldo, mengatur batas harian, dan mengelola setoran.
 */
@Injectable()
export class WalletService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly finance: FinanceService,
  ) {}

  private async ownStudent(auth: AuthContext, studentId: string) {
    const s = await this.prisma.student.findFirst({ where: { id: studentId, schoolId: auth.schoolId }, select: { id: true } });
    if (!s) throw new NotFoundException('Siswa tidak ditemukan.');
  }

  /** Petugas keuangan, atau wali berhak keuangan anak itu. */
  private async canManageWallet(auth: AuthContext, studentId: string) {
    if (auth.permissions.has('finance:manage')) return this.ownStudent(auth, studentId);
    if (!(await this.finance.guardianFinanceChildIds(auth)).includes(studentId)) throw new ForbiddenException('Saldo kantin anak ini hanya dapat diatur wali yang punya akses keuangan.');
  }

  async wallet(auth: AuthContext, studentId: string): Promise<WalletView> {
    if (auth.permissions.has('finance:read')) await this.ownStudent(auth, studentId);
    else await this.canManageWallet(auth, studentId);
    const { today } = await this.finance.clock(auth.schoolId);
    return walletView(this.prisma, studentId, today);
  }

  async overview(auth: AuthContext, q: z.infer<typeof WalletListQuerySchema>): Promise<WalletOverview> {
    const { today } = await this.finance.clock(auth.schoolId);
    const where: Prisma.CanteenWalletWhereInput = {
      schoolId: auth.schoolId,
      ...(q.q ? { student: { OR: [{ nis: { startsWith: q.q } }, { person: { fullName: { contains: q.q, mode: 'insensitive' } } }] } } : {}),
    };
    const [rows, total, sum] = await Promise.all([
      this.prisma.canteenWallet.findMany({ where, include: { student: { select: studentRefSelect(today) } }, orderBy: [{ balance: 'desc' }, { updatedAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.canteenWallet.count({ where }),
      this.prisma.canteenWallet.aggregate({ where: { schoolId: auth.schoolId }, _sum: { balance: true }, _count: true }),
    ]);
    return {
      totalBalance: sum._sum.balance ?? 0, wallets: sum._count, page: q.page, pageSize: q.pageSize, total,
      items: rows.map((w) => ({ student: studentRef(w.student), balance: w.balance, dailyLimit: w.dailyLimit, updatedAt: w.updatedAt.toISOString() })),
    };
  }

  async setLimit(auth: AuthContext, input: z.infer<typeof WalletLimitSchema>, meta: RequestMeta) {
    await this.canManageWallet(auth, input.studentId);
    await this.prisma.$transaction(async (tx) => {
      await tx.canteenWallet.upsert({ where: { studentId: input.studentId }, create: { studentId: input.studentId, schoolId: auth.schoolId, dailyLimit: input.dailyLimit }, update: { dailyLimit: input.dailyLimit } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'canteen.wallet_limit', entityType: 'student', entityId: input.studentId, requestId: meta.requestId, metadata: { dailyLimit: input.dailyLimit } }, tx);
    });
  }

  // ───────────── Setoran ke kios (FR-42.8) ─────────────

  private async settlementViews(where: Prisma.CanteenSettlementWhereInput): Promise<SettlementView[]> {
    const rows = await this.prisma.canteenSettlement.findMany({ where, include: { tenant: { select: { id: true, name: true, code: true } } }, orderBy: { createdAt: 'desc' }, take: 100 });
    const name = await userNames(this.prisma, rows.flatMap((r) => [r.createdById, r.paidById]));
    return rows.map((r) => ({
      id: r.id, tenant: r.tenant, untilDate: fromDbDate(r.untilDate), orderCount: r.orderCount, amount: r.amount, note: r.note, createdBy: name(r.createdById) ?? '—', createdAt: r.createdAt.toISOString(),
      status: r.paidOn ? 'PAID' : 'OPEN', paidOn: fromDbDate(r.paidOn), paidRef: r.paidRef, paidBy: name(r.paidById),
    }));
  }

  private async unsettled(schoolId: string, tenantIds: string[]) {
    const groups = await this.prisma.canteenOrder.groupBy({
      by: ['tenantId'],
      where: { schoolId, tenantId: { in: tenantIds }, paymentMethod: 'WALLET', status: { in: [...SETTLEABLE] }, settlementId: null },
      _count: { _all: true },
      _sum: { total: true },
      _min: { date: true },
    });
    return new Map(groups.map((g) => [g.tenantId, { count: g._count._all, amount: g._sum.total ?? 0, oldest: g._min.date ? fromDbDate(g._min.date) : null }]));
  }

  async settlements(auth: AuthContext): Promise<SettlementOverview> {
    const tenants = await this.prisma.canteenTenant.findMany({ where: { schoolId: auth.schoolId }, select: { id: true, name: true, code: true }, orderBy: { name: 'asc' } });
    const [u, settlements] = await Promise.all([this.unsettled(auth.schoolId, tenants.map((t) => t.id)), this.settlementViews({ schoolId: auth.schoolId })]);
    return {
      tenants: tenants.map((t) => ({ ...t, unsettledCount: u.get(t.id)?.count ?? 0, unsettledAmount: u.get(t.id)?.amount ?? 0, oldestDate: u.get(t.id)?.oldest ?? null })),
      settlements,
    };
  }

  /** Setoran tenant akun kantin yang sedang masuk. */
  async mySettlements(auth: AuthContext): Promise<SettlementOverview> {
    const member = auth.personId ? await this.prisma.canteenTenantMember.findFirst({ where: { personId: auth.personId, isActive: true, tenant: { schoolId: auth.schoolId } }, include: { tenant: { select: { id: true, name: true, code: true } } } }) : null;
    if (!member) throw new ForbiddenException('Akun ini tidak terhubung ke kios.');
    const [u, settlements] = await Promise.all([this.unsettled(auth.schoolId, [member.tenant.id]), this.settlementViews({ tenantId: member.tenant.id })]);
    const x = u.get(member.tenant.id);
    return { tenants: [{ ...member.tenant, unsettledCount: x?.count ?? 0, unsettledAmount: x?.amount ?? 0, oldestDate: x?.oldest ?? null }], settlements };
  }

  async createSettlement(auth: AuthContext, input: z.infer<typeof SettlementCreateSchema>, meta: RequestMeta) {
    const { today } = await this.finance.clock(auth.schoolId);
    if (input.untilDate > today) throw validationFailed('Tanggal akhir setoran tidak boleh setelah hari ini.', { untilDate: ['Setelah hari ini.'] });
    const tenant = await this.prisma.canteenTenant.findFirst({ where: { id: input.tenantId, schoolId: auth.schoolId }, select: { id: true, name: true } });
    if (!tenant) throw validationFailed('Kios tidak ditemukan.', { tenantId: ['Pilih kios.'] });
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM canteen_tenant WHERE id = ${tenant.id}::uuid FOR UPDATE`;
      const orders = await tx.canteenOrder.findMany({ where: { tenantId: tenant.id, paymentMethod: 'WALLET', status: { in: [...SETTLEABLE] }, settlementId: null, date: { lte: toDbDate(input.untilDate) } }, select: { id: true, total: true } });
      if (!orders.length) throw conflict(`Tidak ada pesanan saldo ${tenant.name} sampai ${input.untilDate} yang belum disetor.`);
      const amount = orders.reduce((s, o) => s + o.total, 0);
      const row = await tx.canteenSettlement.create({ data: { schoolId: auth.schoolId, tenantId: tenant.id, untilDate: toDbDate(input.untilDate), orderCount: orders.length, amount, note: input.note, createdById: auth.userId } });
      const n = await tx.canteenOrder.updateMany({ where: { id: { in: orders.map((o) => o.id) }, settlementId: null }, data: { settlementId: row.id } });
      if (n.count !== orders.length) throw conflict('Pesanan berubah saat setoran dibuat. Coba lagi.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'canteen.settlement_create', entityType: 'canteen_settlement', entityId: row.id, requestId: meta.requestId, metadata: { tenantId: tenant.id, untilDate: input.untilDate, orderCount: orders.length, amount } }, tx);
      return { id: row.id, orderCount: orders.length, amount };
    });
  }

  private async settlementFor(auth: AuthContext, id: string) {
    const s = await this.prisma.canteenSettlement.findFirst({ where: { id, schoolId: auth.schoolId }, include: { tenant: { select: { name: true, members: { where: { isActive: true }, select: { person: { select: { user: { select: { id: true } } } } } } } } } });
    if (!s) throw new NotFoundException('Setoran tidak ditemukan.');
    return s;
  }

  async markSettlementPaid(auth: AuthContext, id: string, input: z.infer<typeof SettlementPaidSchema>, meta: RequestMeta) {
    const s = await this.settlementFor(auth, id);
    const { today } = await this.finance.clock(auth.schoolId);
    if (input.paidOn > today) throw validationFailed('Tanggal tidak boleh setelah hari ini.', { paidOn: ['Setelah hari ini.'] });
    if (input.paidOn < fromDbDate(s.untilDate)) throw validationFailed('Tanggal dibayarkan tidak boleh sebelum tanggal akhir setoran.', { paidOn: ['Sebelum tanggal akhir setoran.'] });
    await assertPeriodOpen(this.prisma, auth.schoolId, input.paidOn, 'Setoran kios');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.canteenSettlement.updateMany({ where: { id, paidOn: null }, data: { paidOn: toDbDate(input.paidOn), paidRef: input.paidRef, paidById: auth.userId, paidAt: new Date() } });
      if (!n.count) throw conflict('Setoran ini sudah ditandai dibayarkan.');
      const uids = s.tenant.members.map((m) => m.person.user?.id).filter((u): u is string => !!u);
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `canteen.settlement_paid:${id}`, eventType: 'canteen.settlement_paid' }, uids.map((u) => ({ recipientId: u, title: `Setoran ${rp(s.amount)} dibayarkan`, body: `${s.orderCount} pesanan saldo sampai ${fromDbDate(s.untilDate)}${input.paidRef ? ` · ${input.paidRef}` : ''}`, link: '/canteen/settlements' })));
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'canteen.settlement_paid', entityType: 'canteen_settlement', entityId: id, requestId: meta.requestId, metadata: input }, tx);
    });
  }

  /** Batalkan setoran yang belum dibayarkan: pesanannya kembali menjadi belum disetor. */
  async cancelSettlement(auth: AuthContext, id: string, meta: RequestMeta) {
    const s = await this.settlementFor(auth, id);
    if (s.paidOn) throw conflict('Setoran yang sudah dibayarkan tidak dapat dibatalkan.');
    await this.prisma.$transaction(async (tx) => {
      await tx.canteenOrder.updateMany({ where: { settlementId: id }, data: { settlementId: null } });
      const n = await tx.canteenSettlement.deleteMany({ where: { id, paidOn: null } });
      if (!n.count) throw conflict('Setoran ini baru saja berubah. Muat ulang halaman.');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'canteen.settlement_cancel', entityType: 'canteen_settlement', entityId: id, requestId: meta.requestId, metadata: { tenantId: s.tenantId, amount: s.amount, orderCount: s.orderCount } }, tx);
    });
  }
}
