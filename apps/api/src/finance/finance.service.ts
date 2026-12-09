import type { Readable } from 'node:stream';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  periodLabel,
  PAYMENT_PROOF_MAX_MB,
  type AdjustmentSchema,
  type AdjustmentView,
  type ApprovalDecisionSchema,
  type ApprovalKind,
  type BillingBatchView,
  type BillingPreview,
  type BillingRequestSchema,
  type DiscountListQuerySchema,
  type DiscountSchema,
  type DiscountView,
  type FeeItemSchema,
  type FeeItemView,
  type FeePlanListQuerySchema,
  type FeePlanSchema,
  type FeePlanView,
  type FinanceApprovals,
  type FinanceReport,
  type FinanceReportQuerySchema,
  type FinanceSettingSchema,
  type FinanceSettingView,
  type FinanceStudentHit,
  type GuardianFinance,
  type InvoiceDetail,
  type InvoiceListQuerySchema,
  type InvoiceRow,
  type Paginated,
  type PaymentDetail,
  type PaymentListQuerySchema,
  type PaymentRow,
  type PeriodCloseSchema,
  type PeriodCloseView,
  type PublishBillingSchema,
  type ReceiptView,
  type RecordPaymentSchema,
  type RefundListQuerySchema,
  type RefundPaidSchema,
  type RefundSchema,
  type RefundView,
  type SingleInvoiceSchema,
  type StudentAccount,
  type TransferConfirmationSchema,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { activeOn } from '../academics/classes.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, localParts } from '../common/school-time.js';
import { NotificationsService, type NotificationDraft } from '../communications/notifications.service.js';
import type { UploadedFile } from '../documents/documents.service.js';
import { storePrivateUpload } from '../documents/private-upload.js';
import { StorageService } from '../documents/storage.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { isUniqueViolation, schoolTz, usersWithRoles, type Db } from '../services/service-helpers.js';
import {
  allocatePayment,
  applyCredit,
  assertNotSelf,
  assertPeriodOpen,
  financeGuardianUserIds,
  invoiceRow,
  invoiceRowSelect,
  lockStudents,
  nextNumber,
  OPEN_STATUSES,
  paymentCredits,
  paymentRow,
  paymentRowSelect,
  referenceDate,
  refreshInvoice,
  refundSelect,
  refundView,
  studentCredit,
  studentRef,
  studentRefSelect,
  userNames,
  type Tx,
} from './finance-common.js';
import { walletBalance, walletMove, walletView } from './wallet-ledger.js';

const rp = (n: number) => `Rp${n.toLocaleString('id-ID')}`;
const TX_LONG = { timeout: 120_000, maxWait: 20_000 };

/**
 * Keuangan R3c (PRD R3c E43–E48, ADR 0013): katalog dan rencana biaya, penerbitan tagihan, pembayaran manual dan
 * alokasi, keringanan, penyesuaian, pembatalan, refund, persetujuan kepala sekolah, tutup periode, portal wali,
 * pengingat, dan laporan. Rekonsiliasi mutasi ada di ReconciliationService.
 */
@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
  ) {}

  async clock(schoolId: string, now = new Date()) {
    const tz = await schoolTz(this.prisma, schoolId);
    const p = localParts(now, tz);
    return { tz, today: p.date, year: Number(p.date.slice(0, 4)) };
  }

  private async notifyRoles(tx: Tx, schoolId: string, roles: ('ADMIN' | 'STAFF' | 'MANAGEMENT')[], except: string | null, sourceEventId: string, eventType: string, title: string, body: string, link: string) {
    const users = await usersWithRoles(tx, schoolId, roles, except ?? undefined);
    await this.notifications.emit(tx, { schoolId, sourceEventId, eventType }, users.map((u) => ({ recipientId: u.id, title, body, link })));
  }

  private async notifyGuardians(tx: Tx, schoolId: string, studentId: string, sourceEventId: string, eventType: string, title: string, body: string, link: string) {
    const uids = (await financeGuardianUserIds(tx, [studentId])).get(studentId) ?? [];
    await this.notifications.emit(tx, { schoolId, sourceEventId, eventType }, uids.map((u) => ({ recipientId: u, title, body, link })));
  }

  private async ownStudent(auth: AuthContext, studentId: string, db: Db = this.prisma) {
    const s = await db.student.findFirst({ where: { id: studentId, schoolId: auth.schoolId }, select: { id: true, person: { select: { fullName: true } } } });
    if (!s) throw new NotFoundException('Siswa tidak ditemukan.');
    return s;
  }

  // ───────────── Pengaturan (FR-43.3) ─────────────

  async settings(schoolId: string): Promise<FinanceSettingView> {
    const s = await this.prisma.financeSetting.findUnique({ where: { schoolId } });
    return { bankName: s?.bankName ?? null, accountNumber: s?.accountNumber ?? null, accountHolder: s?.accountHolder ?? null, instructions: s?.instructions ?? null, reminderDaysBefore: s?.reminderDaysBefore ?? 3 };
  }

  async saveSettings(auth: AuthContext, input: z.infer<typeof FinanceSettingSchema>, meta: RequestMeta) {
    await this.prisma.financeSetting.upsert({ where: { schoolId: auth.schoolId }, create: { schoolId: auth.schoolId, ...input, updatedById: auth.userId }, update: { ...input, updatedById: auth.userId } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.settings_update', entityType: 'finance_setting', entityId: auth.schoolId, requestId: meta.requestId, metadata: { bankName: input.bankName, reminderDaysBefore: input.reminderDaysBefore } });
  }

  /** Pilihan form keuangan: tahun ajaran, tingkat, dan rombel tahun aktif (Staf TU tidak punya izin kelas). */
  async options(auth: AuthContext) {
    const [years, grades, classes] = await Promise.all([
      this.prisma.academicYear.findMany({ where: { schoolId: auth.schoolId, status: { in: ['ACTIVE', 'DRAFT'] } }, select: { id: true, name: true, status: true }, orderBy: { startDate: 'desc' } }),
      this.prisma.gradeLevel.findMany({ where: { schoolId: auth.schoolId }, select: { id: true, name: true }, orderBy: { ordinal: 'asc' } }),
      this.prisma.classGroup.findMany({ where: { academicYear: { schoolId: auth.schoolId, status: 'ACTIVE' } }, select: { id: true, code: true }, orderBy: { code: 'asc' } }),
    ]);
    return { years: years.map((y) => ({ id: y.id, name: y.name, active: y.status === 'ACTIVE' })), grades, classes };
  }

  // ───────────── Jenis biaya (FR-43.1) ─────────────

  async feeItems(auth: AuthContext): Promise<FeeItemView[]> {
    const rows = await this.prisma.feeItem.findMany({ where: { schoolId: auth.schoolId }, include: { _count: { select: { plans: true, lines: true } } }, orderBy: [{ isActive: 'desc' }, { code: 'asc' }] });
    return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, category: r.category, description: r.description, isActive: r.isActive, used: r._count.plans + r._count.lines > 0 }));
  }

  async saveFeeItem(auth: AuthContext, id: string | null, input: z.infer<typeof FeeItemSchema>, meta: RequestMeta) {
    try {
      let rowId = id;
      if (id) {
        const n = await this.prisma.feeItem.updateMany({ where: { id, schoolId: auth.schoolId }, data: input });
        if (!n.count) throw new NotFoundException('Jenis biaya tidak ditemukan.');
      } else rowId = (await this.prisma.feeItem.create({ data: { ...input, schoolId: auth.schoolId } })).id;
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: id ? 'finance.fee_item_update' : 'finance.fee_item_create', entityType: 'fee_item', entityId: rowId!, requestId: meta.requestId, metadata: input });
      return { id: rowId! };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Kode jenis biaya sudah dipakai.', { code: ['Sudah dipakai.'] });
      throw err;
    }
  }

  // ───────────── Rencana biaya (FR-43.2) ─────────────

  async feePlans(auth: AuthContext, q: z.infer<typeof FeePlanListQuerySchema>): Promise<FeePlanView[]> {
    const rows = await this.prisma.feePlanVersion.findMany({
      where: { schoolId: auth.schoolId, ...(q.academicYearId ? { academicYearId: q.academicYearId } : {}), ...(q.includeRetired ? {} : { isActive: true }) },
      include: { feeItem: { select: { id: true, code: true, name: true } }, academicYear: { select: { id: true, name: true } }, _count: { select: { batches: true } } },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    });
    const gradeIds = [...new Set(rows.flatMap((r) => r.gradeLevelIds))];
    const grades = gradeIds.length ? await this.prisma.gradeLevel.findMany({ where: { id: { in: gradeIds } }, select: { id: true, name: true, ordinal: true }, orderBy: { ordinal: 'asc' } }) : [];
    return rows.map((r) => ({
      id: r.id, name: r.name, feeItem: r.feeItem, academicYear: r.academicYear, frequency: r.frequency, amount: r.amount,
      gradeLevels: grades.filter((g) => r.gradeLevelIds.includes(g.id)).map((g) => ({ id: g.id, name: g.name })), isActive: r.isActive, createdAt: r.createdAt.toISOString(), batchCount: r._count.batches,
    }));
  }

  async createFeePlan(auth: AuthContext, input: z.infer<typeof FeePlanSchema>, meta: RequestMeta) {
    const [item, year, grades] = await Promise.all([
      this.prisma.feeItem.findFirst({ where: { id: input.feeItemId, schoolId: auth.schoolId }, select: { isActive: true } }),
      this.prisma.academicYear.findFirst({ where: { id: input.academicYearId, schoolId: auth.schoolId }, select: { id: true } }),
      input.gradeLevelIds.length ? this.prisma.gradeLevel.count({ where: { id: { in: input.gradeLevelIds }, schoolId: auth.schoolId } }) : Promise.resolve(0),
    ]);
    if (!item) throw validationFailed('Jenis biaya tidak ditemukan.', { feeItemId: ['Pilih jenis biaya.'] });
    if (!item.isActive) throw validationFailed('Jenis biaya ini nonaktif.', { feeItemId: ['Jenis biaya nonaktif.'] });
    if (!year) throw validationFailed('Tahun ajaran tidak ditemukan.', { academicYearId: ['Pilih tahun ajaran.'] });
    const gradeLevelIds = [...new Set(input.gradeLevelIds)];
    if (grades !== gradeLevelIds.length) throw validationFailed('Tingkat tidak ditemukan.', { gradeLevelIds: ['Pilih tingkat yang ada.'] });
    const row = await this.prisma.feePlanVersion.create({ data: { ...input, gradeLevelIds, schoolId: auth.schoolId, createdById: auth.userId } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.fee_plan_create', entityType: 'fee_plan_version', entityId: row.id, requestId: meta.requestId, metadata: { ...input, gradeLevelIds } });
    return { id: row.id };
  }

  async retireFeePlan(auth: AuthContext, id: string, meta: RequestMeta) {
    const n = await this.prisma.feePlanVersion.updateMany({ where: { id, schoolId: auth.schoolId, isActive: true }, data: { isActive: false, retiredAt: new Date(), retiredById: auth.userId } });
    if (!n.count) throw new NotFoundException('Rencana biaya aktif tidak ditemukan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.fee_plan_retire', entityType: 'fee_plan_version', entityId: id, requestId: meta.requestId });
  }

  // ───────────── Penerbitan tagihan (FR-44.1–44.3) ─────────────

  private async computePreview(db: Db, auth: AuthContext, input: z.infer<typeof BillingRequestSchema>): Promise<BillingPreview> {
    const plan = await db.feePlanVersion.findFirst({ where: { id: input.planId, schoolId: auth.schoolId }, include: { feeItem: { select: { id: true, name: true } }, academicYear: { select: { startDate: true, endDate: true } } } });
    if (!plan) throw new NotFoundException('Rencana biaya tidak ditemukan.');
    if (!plan.isActive) throw conflict('Rencana biaya ini sudah dihentikan.');
    const ref = referenceDate(plan.frequency, input.period, input.dueDate, plan.academicYear);
    if ('error' in ref) throw validationFailed(ref.error!, { period: [ref.error!] });
    const refDate = ref.ref;
    const enrollments = await db.enrollment.findMany({
      where: {
        ...activeOn(refDate),
        classGroup: { academicYearId: plan.academicYearId, ...(plan.gradeLevelIds.length ? { gradeLevelId: { in: plan.gradeLevelIds } } : {}) },
        student: { schoolId: auth.schoolId, status: 'ACTIVE' },
      },
      select: { studentId: true, classGroup: { select: { code: true } }, student: { select: { nis: true, person: { select: { fullName: true } } } } },
    });
    const byStudent = new Map<string, (typeof enrollments)[number]>();
    for (const e of enrollments) if (!byStudent.has(e.studentId)) byStudent.set(e.studentId, e);
    const ids = [...byStudent.keys()];
    const [existing, grants] = await Promise.all([
      db.feeAssessment.findMany({ where: { planId: plan.id, period: input.period, studentId: { in: ids } }, select: { studentId: true, invoice: { select: { number: true } } } }),
      db.discountGrant.findMany({
        where: { studentId: { in: ids }, status: 'APPROVED', OR: [{ feeItemId: null }, { feeItemId: plan.feeItemId }], validFrom: { lte: toDbDate(refDate) }, AND: [{ OR: [{ validTo: null }, { validTo: { gte: toDbDate(refDate) } }] }] },
        select: { studentId: true, kind: true, value: true },
      }),
    ]);
    const billed = new Map(existing.map((e) => [e.studentId, e.invoice.number]));
    const rows: BillingPreview['rows'] = [];
    const skipped: BillingPreview['skipped'] = [];
    for (const [sid, e] of [...byStudent.entries()].sort((a, b) => (a[1].classGroup.code + a[1].student.person.fullName).localeCompare(b[1].classGroup.code + b[1].student.person.fullName, 'id'))) {
      const base = { id: sid, fullName: e.student.person.fullName, nis: e.student.nis, classCode: e.classGroup.code };
      if (billed.has(sid)) {
        skipped.push({ ...base, reason: 'ALREADY_BILLED', invoiceNumber: billed.get(sid)! });
        continue;
      }
      const discount = discountFor(plan.amount, grants.filter((g) => g.studentId === sid));
      if (plan.amount - discount <= 0) {
        skipped.push({ ...base, reason: 'FULLY_WAIVED', invoiceNumber: null });
        continue;
      }
      rows.push({ ...base, gross: plan.amount, discount, net: plan.amount - discount });
    }
    return {
      plan: { id: plan.id, name: plan.name, frequency: plan.frequency, amount: plan.amount, feeItemName: plan.feeItem.name },
      period: input.period, periodLabel: periodLabel(input.period), dueDate: input.dueDate, referenceDate: refDate, rows, skipped,
      totals: { count: rows.length, amount: rows.reduce((s, r) => s + r.net, 0), discount: rows.reduce((s, r) => s + r.discount, 0) },
    };
  }

  async preview(auth: AuthContext, input: z.infer<typeof BillingRequestSchema>) {
    return this.computePreview(this.prisma, auth, input);
  }

  async publish(auth: AuthContext, input: z.infer<typeof PublishBillingSchema>, meta: RequestMeta) {
    const { year } = await this.clock(auth.schoolId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const pv = await this.computePreview(tx, auth, input);
        if (pv.rows.length !== input.expectedCount) throw conflict(`Data berubah sejak pratinjau (${input.expectedCount} → ${pv.rows.length} tagihan). Muat ulang pratinjau.`);
        if (!pv.rows.length) throw conflict('Tidak ada tagihan baru untuk diterbitkan.');
        const plan = await tx.feePlanVersion.findUniqueOrThrow({ where: { id: input.planId }, select: { feeItemId: true, name: true } });
        await lockStudents(tx, pv.rows.map((r) => r.id));
        const batch = await tx.billingBatch.create({ data: { schoolId: auth.schoolId, planId: input.planId, period: input.period, dueDate: toDbDate(input.dueDate), invoiceCount: pv.rows.length, totalAmount: pv.totals.amount, createdById: auth.userId } });
        const title = `${pv.plan.name} · ${pv.periodLabel}`;
        const guardians = await financeGuardianUserIds(tx, pv.rows.map((r) => r.id));
        for (const r of pv.rows) {
          const grants = r.discount
            ? await tx.discountGrant.findMany({ where: { studentId: r.id, status: 'APPROVED', OR: [{ feeItemId: null }, { feeItemId: plan.feeItemId }], validFrom: { lte: toDbDate(pv.referenceDate) }, AND: [{ OR: [{ validTo: null }, { validTo: { gte: toDbDate(pv.referenceDate) } }] }] }, select: { id: true } })
            : [];
          const invoice = await tx.invoice.create({
            data: {
              schoolId: auth.schoolId, number: await nextNumber(tx, auth.schoolId, 'TG', year), studentId: r.id, batchId: batch.id, title, period: input.period, dueDate: toDbDate(input.dueDate), total: r.net, createdById: auth.userId,
              lines: { create: { feeItemId: plan.feeItemId, description: title, quantity: 1, unitPrice: r.gross, discount: r.discount, lineTotal: r.net, discountGrantIds: grants.map((g) => g.id) } },
            },
          });
          await tx.feeAssessment.create({ data: { planId: input.planId, studentId: r.id, period: input.period, amount: r.net, invoiceId: invoice.id } });
          await applyCredit(tx, r.id);
          const drafts: NotificationDraft[] = (guardians.get(r.id) ?? []).map((uid) => ({ recipientId: uid, title: `Tagihan baru: ${title}`, body: `${r.fullName} · ${rp(r.net)} · jatuh tempo ${input.dueDate}`, link: `/guardian/finance/invoices/${invoice.id}` }));
          await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `finance.invoice_issued:${invoice.id}`, eventType: 'finance.invoice_issued' }, drafts);
        }
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.batch_publish', entityType: 'billing_batch', entityId: batch.id, requestId: meta.requestId, metadata: { planId: input.planId, period: input.period, dueDate: input.dueDate, count: pv.rows.length, total: pv.totals.amount } }, tx);
        return { batchId: batch.id, created: pv.rows.length, skipped: pv.skipped.length, total: pv.totals.amount };
      }, TX_LONG);
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Sebagian siswa baru saja ditagih untuk periode ini. Muat ulang pratinjau.');
      throw err;
    }
  }

  async batches(auth: AuthContext): Promise<BillingBatchView[]> {
    const rows = await this.prisma.billingBatch.findMany({ where: { schoolId: auth.schoolId }, include: { plan: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' }, take: 50 });
    const name = await userNames(this.prisma, rows.map((r) => r.createdById));
    return rows.map((r) => ({ id: r.id, plan: r.plan, label: r.plan?.name ?? r.label ?? 'Antar-jemput', period: r.period, periodLabel: periodLabel(r.period), dueDate: fromDbDate(r.dueDate), invoiceCount: r.invoiceCount, totalAmount: r.totalAmount, createdBy: name(r.createdById) ?? '—', createdAt: r.createdAt.toISOString() }));
  }

  /** Tagihan satuan untuk satu siswa (FR-44.4). Keringanan untuk jenis biaya itu ikut diterapkan. */
  async createInvoice(auth: AuthContext, input: z.infer<typeof SingleInvoiceSchema>, meta: RequestMeta) {
    const { year } = await this.clock(auth.schoolId);
    await this.ownStudent(auth, input.studentId);
    const item = await this.prisma.feeItem.findFirst({ where: { id: input.feeItemId, schoolId: auth.schoolId }, select: { isActive: true } });
    if (!item) throw validationFailed('Jenis biaya tidak ditemukan.', { feeItemId: ['Pilih jenis biaya.'] });
    if (!item.isActive) throw validationFailed('Jenis biaya ini nonaktif.', { feeItemId: ['Jenis biaya nonaktif.'] });
    return this.prisma.$transaction(async (tx) => {
      await lockStudents(tx, [input.studentId]);
      const grants = await tx.discountGrant.findMany({ where: { studentId: input.studentId, status: 'APPROVED', OR: [{ feeItemId: null }, { feeItemId: input.feeItemId }], validFrom: { lte: toDbDate(input.dueDate) }, AND: [{ OR: [{ validTo: null }, { validTo: { gte: toDbDate(input.dueDate) } }] }] }, select: { id: true, kind: true, value: true } });
      const discount = discountFor(input.amount, grants);
      if (input.amount - discount <= 0) throw conflict('Siswa ini dibebaskan penuh dari jenis biaya ini oleh keringanan yang berlaku. Tagihan tidak dibuat.');
      const inv = await tx.invoice.create({
        data: {
          schoolId: auth.schoolId, number: await nextNumber(tx, auth.schoolId, 'TG', year), studentId: input.studentId, title: input.description, dueDate: toDbDate(input.dueDate), total: input.amount - discount, createdById: auth.userId,
          lines: { create: { feeItemId: input.feeItemId, description: input.description, quantity: 1, unitPrice: input.amount, discount, lineTotal: input.amount - discount, discountGrantIds: discount ? grants.map((g) => g.id) : [] } },
        },
      });
      await applyCredit(tx, input.studentId);
      await this.notifyGuardians(tx, auth.schoolId, input.studentId, `finance.invoice_issued:${inv.id}`, 'finance.invoice_issued', `Tagihan baru: ${input.description}`, `${rp(inv.total)} · jatuh tempo ${input.dueDate}`, `/guardian/finance/invoices/${inv.id}`);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.invoice_create', entityType: 'invoice', entityId: inv.id, requestId: meta.requestId, metadata: { ...input, discount } }, tx);
      return { id: inv.id, number: inv.number };
    });
  }

  // ───────────── Daftar dan detail tagihan (FR-44.5) ─────────────

  private invoiceWhere(auth: AuthContext, q: z.infer<typeof InvoiceListQuerySchema>, today: string): Prisma.InvoiceWhereInput {
    const where: Prisma.InvoiceWhereInput = { schoolId: auth.schoolId };
    if (q.status === 'OPEN') where.status = { in: OPEN_STATUSES };
    else if (q.status) where.status = q.status;
    if (q.overdue) Object.assign(where, { status: { in: OPEN_STATUSES }, dueDate: { lt: toDbDate(today) } });
    if (q.period) where.period = q.period;
    if (q.feeItemId) where.lines = { some: { feeItemId: q.feeItemId } };
    if (q.studentId) where.studentId = q.studentId;
    if (q.classGroupId) where.student = { enrollments: { some: { classGroupId: q.classGroupId, ...activeOn(today) } } };
    if (q.q) where.OR = [{ number: { contains: q.q, mode: 'insensitive' } }, { title: { contains: q.q, mode: 'insensitive' } }, { student: { nis: { startsWith: q.q } } }, { student: { person: { fullName: { contains: q.q, mode: 'insensitive' } } } }];
    return where;
  }

  async invoices(auth: AuthContext, q: z.infer<typeof InvoiceListQuerySchema>): Promise<Paginated<InvoiceRow> & { totals: { total: number; paid: number; balance: number } }> {
    const { today } = await this.clock(auth.schoolId);
    const where = this.invoiceWhere(auth, q, today);
    const [rows, total, sums] = await Promise.all([
      this.prisma.invoice.findMany({ where, select: invoiceRowSelect(today), orderBy: [{ dueDate: 'desc' }, { number: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.aggregate({ where: { ...where, status: where.status ?? { not: 'CANCELLED' } }, _sum: { total: true, reduction: true, paid: true } }),
    ]);
    const t = sums._sum;
    return { items: rows.map((r) => invoiceRow(r, today)), page: q.page, pageSize: q.pageSize, total, totals: { total: (t.total ?? 0) - (t.reduction ?? 0), paid: t.paid ?? 0, balance: (t.total ?? 0) - (t.reduction ?? 0) - (t.paid ?? 0) } };
  }

  /** CSV daftar tagihan sesuai saringan (maks. 5.000 baris), tercatat di audit (FR-48.5). */
  async exportInvoices(auth: AuthContext, q: z.infer<typeof InvoiceListQuerySchema>, meta: RequestMeta) {
    const { today } = await this.clock(auth.schoolId);
    const where = this.invoiceWhere(auth, q, today);
    const rows = await this.prisma.invoice.findMany({ where, select: invoiceRowSelect(today), orderBy: [{ dueDate: 'asc' }, { number: 'asc' }], take: 5000 });
    const out = [['Nomor', 'NIS', 'Nama siswa', 'Rombel', 'Tagihan', 'Periode', 'Terbit', 'Jatuh tempo', 'Status', 'Total', 'Pengurangan', 'Dibayar', 'Sisa', 'Lewat jatuh tempo']];
    for (const r of rows.map((x) => invoiceRow(x, today))) {
      out.push([r.number, r.student.nis, r.student.fullName, r.student.classCode ?? '', r.title, periodLabel(r.period), r.issuedAt.slice(0, 10), r.dueDate, r.status, String(r.total), String(r.reduction), String(r.paid), String(r.balance), r.overdue ? 'ya' : '']);
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.export_invoices', entityType: 'invoice', requestId: meta.requestId, metadata: { filters: q, rows: rows.length } });
    return { fileName: `tagihan-${today}.csv`, content: toCsv(out) };
  }

  private async adjustmentViews(rows: { id: string; kind: 'REDUCTION' | 'CANCELLATION'; amount: number; reason: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; requestedById: string; requestedAt: Date; decidedById: string | null; decidedAt: Date | null; decisionNote: string | null }[]): Promise<AdjustmentView[]> {
    const name = await userNames(this.prisma, rows.flatMap((r) => [r.requestedById, r.decidedById]));
    return rows.map((r) => ({ id: r.id, kind: r.kind, amount: r.amount, reason: r.reason, status: r.status, requestedBy: name(r.requestedById) ?? '—', requestedAt: r.requestedAt.toISOString(), decidedBy: name(r.decidedById), decidedAt: r.decidedAt?.toISOString() ?? null, decisionNote: r.decisionNote }));
  }

  async invoice(auth: AuthContext, id: string): Promise<InvoiceDetail> {
    const { today } = await this.clock(auth.schoolId);
    const r = await this.prisma.invoice.findFirst({
      where: { id, schoolId: auth.schoolId },
      select: {
        ...invoiceRowSelect(today), cancelledAt: true, batchId: true, createdById: true,
        lines: { select: { id: true, description: true, quantity: true, unitPrice: true, discount: true, lineTotal: true, feeItem: { select: { code: true, name: true } } } },
        allocations: { select: { id: true, amount: true, createdAt: true, releasedAt: true, releasedReason: true, payment: { select: { id: true, number: true, paidOn: true } } }, orderBy: { createdAt: 'asc' } },
        adjustments: { orderBy: { requestedAt: 'asc' } },
      },
    });
    if (!r) throw new NotFoundException('Tagihan tidak ditemukan.');
    const name = await userNames(this.prisma, [r.createdById]);
    const adjustments = await this.adjustmentViews(r.adjustments);
    return {
      ...invoiceRow(r, today),
      lines: r.lines,
      allocations: r.allocations.map((a) => ({ id: a.id, paymentId: a.payment.id, paymentNumber: a.payment.number, paidOn: fromDbDate(a.payment.paidOn), amount: a.amount, createdAt: a.createdAt.toISOString(), releasedAt: a.releasedAt?.toISOString() ?? null, releasedReason: a.releasedReason })),
      adjustments, cancelledAt: r.cancelledAt?.toISOString() ?? null, batchId: r.batchId, createdBy: name(r.createdById) ?? '—', hasPendingAdjustment: adjustments.some((a) => a.status === 'PENDING'),
    };
  }

  /** Pengajuan pengurangan atau pembatalan tagihan (FR-45.3). */
  async requestAdjustment(auth: AuthContext, invoiceId: string, input: z.infer<typeof AdjustmentSchema>, meta: RequestMeta) {
    const inv = await this.prisma.invoice.findFirst({ where: { id: invoiceId, schoolId: auth.schoolId }, select: { id: true, number: true, status: true, total: true, reduction: true, paid: true, adjustments: { where: { status: 'PENDING' }, select: { id: true } } } });
    if (!inv) throw new NotFoundException('Tagihan tidak ditemukan.');
    if (inv.status === 'CANCELLED') throw conflict('Tagihan ini sudah dibatalkan.');
    if (inv.adjustments.length) throw conflict('Masih ada pengajuan penyesuaian yang menunggu persetujuan untuk tagihan ini.');
    const balance = inv.total - inv.reduction - inv.paid;
    if (input.kind === 'REDUCTION' && input.amount > balance) throw validationFailed(`Pengurangan melebihi sisa tagihan (${rp(balance)}).`, { amount: ['Melebihi sisa tagihan.'] });
    const row = await this.prisma.$transaction(async (tx) => {
      const adj = await tx.invoiceAdjustment.create({ data: { schoolId: auth.schoolId, invoiceId, kind: input.kind, amount: input.kind === 'REDUCTION' ? input.amount : 0, reason: input.reason, requestedById: auth.userId } });
      await this.notifyRoles(tx, auth.schoolId, ['MANAGEMENT'], auth.userId, `finance.approval_pending:adjustment:${adj.id}`, 'finance.approval_pending', `Persetujuan ${input.kind === 'REDUCTION' ? 'pengurangan' : 'pembatalan'} tagihan ${inv.number}`, input.kind === 'REDUCTION' ? `Pengurangan ${rp(input.amount)}: ${input.reason}` : input.reason, '/finance/approvals');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.adjustment_request', entityType: 'invoice', entityId: invoiceId, requestId: meta.requestId, metadata: { adjustmentId: adj.id, kind: input.kind, amount: input.amount, reason: input.reason } }, tx);
      return adj;
    });
    return { id: row.id };
  }

  // ───────────── Pembayaran (E46) ─────────────

  private async paymentRows(where: Prisma.PaymentWhereInput, today: string, opts: { skip?: number; take?: number } = {}) {
    const rows = await this.prisma.payment.findMany({ where, select: paymentRowSelect(today), orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }], ...opts });
    const c = await paymentCredits(this.prisma, rows.filter((r) => r.status === 'CONFIRMED').map((r) => r.id));
    return rows.map((r) => paymentRow(r, c.get(r.id)));
  }

  async payments(auth: AuthContext, q: z.infer<typeof PaymentListQuerySchema>): Promise<Paginated<PaymentRow>> {
    const { today } = await this.clock(auth.schoolId);
    const where: Prisma.PaymentWhereInput = {
      schoolId: auth.schoolId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.channel ? { channel: q.channel } : {}),
      ...(q.from || q.to ? { paidOn: { ...(q.from ? { gte: toDbDate(q.from) } : {}), ...(q.to ? { lte: toDbDate(q.to) } : {}) } } : {}),
      ...(q.q ? { OR: [{ number: { contains: q.q, mode: 'insensitive' } }, { externalRef: { contains: q.q, mode: 'insensitive' } }, { payerName: { contains: q.q, mode: 'insensitive' } }, { student: { nis: { startsWith: q.q } } }, { student: { person: { fullName: { contains: q.q, mode: 'insensitive' } } } }] } : {}),
    };
    if (q.credit) {
      // Pembayaran dengan saldo: disaring setelah dihitung (jumlahnya kecil).
      const all = await this.paymentRows({ ...where, status: 'CONFIRMED' }, today);
      const items = all.filter((p) => p.credit > 0);
      return { items: items.slice((q.page - 1) * q.pageSize, q.page * q.pageSize), page: q.page, pageSize: q.pageSize, total: items.length };
    }
    const [items, total] = await Promise.all([this.paymentRows(where, today, { skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.prisma.payment.count({ where })]);
    return { items, page: q.page, pageSize: q.pageSize, total };
  }

  private async paymentFor(auth: AuthContext, id: string) {
    const p = await this.prisma.payment.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!p) throw new NotFoundException('Pembayaran tidak ditemukan.');
    return p;
  }

  async payment(auth: AuthContext, id: string): Promise<PaymentDetail> {
    const { today } = await this.clock(auth.schoolId);
    const p = await this.paymentFor(auth, id);
    const [row] = await this.paymentRows({ id }, today);
    const [allocs, refunds, matches, open] = await Promise.all([
      this.prisma.paymentAllocation.findMany({ where: { paymentId: id }, select: { id: true, amount: true, createdAt: true, releasedAt: true, releasedReason: true, invoice: { select: { id: true, number: true, title: true } } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.refund.findMany({ where: { paymentId: id }, select: refundSelect(today), orderBy: { requestedAt: 'asc' } }),
      this.prisma.reconciliationMatch.findMany({ where: { paymentId: id, status: 'MATCHED' }, select: { id: true, txDate: true, amount: true, description: true } }),
      this.prisma.invoice.findMany({ where: { studentId: p.studentId, status: { in: OPEN_STATUSES } }, select: invoiceRowSelect(today), orderBy: { dueDate: 'asc' } }),
    ]);
    const name = await userNames(this.prisma, [p.submittedById, p.confirmedById, p.rejectedById, p.voidRequestedById, ...refunds.flatMap((r) => [r.requestedById, r.decidedById])]);
    return {
      ...row!, note: p.note, preferredInvoiceId: p.preferredInvoiceId,
      allocations: allocs.map((a) => ({ id: a.id, invoiceId: a.invoice.id, invoiceNumber: a.invoice.number, title: a.invoice.title, amount: a.amount, createdAt: a.createdAt.toISOString(), releasedAt: a.releasedAt?.toISOString() ?? null, releasedReason: a.releasedReason })),
      refunds: refunds.map((r) => refundView(r, name)), submittedBy: name(p.submittedById) ?? '—', confirmedBy: name(p.confirmedById), confirmedAt: p.confirmedAt?.toISOString() ?? null, rejectedBy: name(p.rejectedById),
      voidReason: p.voidReason, voidRequestedBy: name(p.voidRequestedById), voidRequestedAt: p.voidRequestedAt?.toISOString() ?? null, voidedAt: p.voidedAt?.toISOString() ?? null,
      reconciled: matches.map((m) => ({ id: m.id, txDate: fromDbDate(m.txDate), amount: m.amount, description: m.description })), openInvoices: open.map((i) => invoiceRow(i, today)),
    };
  }

  private async checkPreferredInvoice(db: Db, studentId: string, invoiceId: string | null | undefined) {
    if (!invoiceId) return null;
    const inv = await db.invoice.findFirst({ where: { id: invoiceId, studentId }, select: { id: true, status: true } });
    if (!inv) throw validationFailed('Tagihan tidak ditemukan untuk siswa ini.', { invoiceId: ['Pilih tagihan siswa ini.'] });
    if (!OPEN_STATUSES.includes(inv.status)) throw conflict('Tagihan yang dipilih sudah lunas atau dibatalkan.', { invoiceId: ['Tagihan sudah lunas atau dibatalkan.'] });
    return inv.id;
  }

  /** Pembayaran oleh petugas: langsung terkonfirmasi, bernomor kuitansi, dan dialokasikan (FR-46.1–46.2). */
  async recordPayment(auth: AuthContext, input: z.infer<typeof RecordPaymentSchema>, meta: RequestMeta) {
    const existing = await this.prisma.payment.findUnique({ where: { submittedById_idempotencyKey: { submittedById: auth.userId, idempotencyKey: input.idempotencyKey } }, select: { id: true, number: true } });
    if (existing) return existing;
    const { today, year } = await this.clock(auth.schoolId);
    if (input.paidOn > today) throw validationFailed('Tanggal bayar tidak boleh setelah hari ini.', { paidOn: ['Setelah hari ini.'] });
    const student = await this.ownStudent(auth, input.studentId);
    await assertPeriodOpen(this.prisma, auth.schoolId, input.paidOn, 'Pembayaran');
    const topup = input.purpose === 'CANTEEN_TOPUP';
    const preferred = topup ? null : await this.checkPreferredInvoice(this.prisma, input.studentId, input.invoiceId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockStudents(tx, [input.studentId]);
        const number = await nextNumber(tx, auth.schoolId, 'KW', year);
        const p = await tx.payment.create({
          data: {
            schoolId: auth.schoolId, number, purpose: input.purpose, studentId: input.studentId, channel: input.channel, source: 'STAFF', status: 'CONFIRMED', amount: input.amount, paidOn: toDbDate(input.paidOn),
            externalRef: input.externalRef, payerName: input.payerName, note: input.note, preferredInvoiceId: preferred, submittedById: auth.userId, idempotencyKey: input.idempotencyKey, confirmedAt: new Date(), confirmedById: auth.userId,
          },
        });
        const allocated = topup ? 0 : await allocatePayment(tx, p.id, preferred);
        const entry = topup ? await walletMove(tx, { schoolId: auth.schoolId, studentId: input.studentId, kind: 'TOPUP', amount: input.amount, paymentId: p.id, createdById: auth.userId }) : null;
        const body = topup
          ? `${student.person.fullName} · isi saldo kantin ${rp(input.amount)} · saldo ${rp(entry!.balanceAfter)}`
          : `${student.person.fullName} · ${rp(input.amount)}${input.amount > allocated ? ` · saldo ${rp(input.amount - allocated)}` : ''}`;
        await this.notifyGuardians(tx, auth.schoolId, input.studentId, `finance.payment_confirmed:${p.id}`, 'finance.payment_confirmed', `Pembayaran diterima: ${number}`, body, `/guardian/finance/payments/${p.id}/receipt`);
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.payment_record', entityType: 'payment', entityId: p.id, requestId: meta.requestId, metadata: { studentId: input.studentId, channel: input.channel, amount: input.amount, paidOn: input.paidOn, purpose: input.purpose, allocated } }, tx);
        return { id: p.id, number };
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        const again = await this.prisma.payment.findUnique({ where: { submittedById_idempotencyKey: { submittedById: auth.userId, idempotencyKey: input.idempotencyKey } }, select: { id: true, number: true } });
        if (again) return again;
      }
      throw err;
    }
  }

  /** Verifikasi konfirmasi transfer wali setelah dana terlihat di rekening (FR-46.4). */
  async verifyPayment(auth: AuthContext, id: string, meta: RequestMeta) {
    const p = await this.paymentFor(auth, id);
    if (p.status !== 'PENDING') throw conflict('Konfirmasi ini sudah diproses. Muat ulang halaman.');
    await assertPeriodOpen(this.prisma, auth.schoolId, fromDbDate(p.paidOn), 'Pembayaran');
    const { year } = await this.clock(auth.schoolId);
    await this.prisma.$transaction(async (tx) => {
      await lockStudents(tx, [p.studentId]);
      const number = await nextNumber(tx, auth.schoolId, 'KW', year);
      const n = await tx.payment.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'CONFIRMED', number, confirmedAt: new Date(), confirmedById: auth.userId } });
      if (!n.count) throw conflict('Konfirmasi ini sudah diproses. Muat ulang halaman.');
      const topup = p.purpose === 'CANTEEN_TOPUP';
      const preferred = !topup && p.preferredInvoiceId ? await tx.invoice.findFirst({ where: { id: p.preferredInvoiceId, status: { in: OPEN_STATUSES } }, select: { id: true } }) : null;
      const allocated = topup ? 0 : await allocatePayment(tx, id, preferred?.id);
      const entry = topup ? await walletMove(tx, { schoolId: auth.schoolId, studentId: p.studentId, kind: 'TOPUP', amount: p.amount, paymentId: id, createdById: auth.userId }) : null;
      const body = topup ? `Isi saldo kantin ${rp(p.amount)} · saldo ${rp(entry!.balanceAfter)}` : `${rp(p.amount)}${p.amount > allocated ? ` · saldo ${rp(p.amount - allocated)}` : ''}`;
      await this.notifyGuardians(tx, auth.schoolId, p.studentId, `finance.payment_confirmed:${id}`, 'finance.payment_confirmed', `Transfer diterima: ${number}`, body, `/guardian/finance/payments/${id}/receipt`);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.payment_verify', entityType: 'payment', entityId: id, requestId: meta.requestId, metadata: { amount: p.amount, allocated } }, tx);
    });
  }

  async rejectPayment(auth: AuthContext, id: string, reason: string, meta: RequestMeta) {
    const p = await this.paymentFor(auth, id);
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.payment.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED', rejectReason: reason, rejectedById: auth.userId, rejectedAt: new Date() } });
      if (!n.count) throw conflict('Konfirmasi ini sudah diproses. Muat ulang halaman.');
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `finance.payment_rejected:${id}`, eventType: 'finance.payment_rejected' }, [{ recipientId: p.submittedById, title: 'Konfirmasi transfer ditolak', body: `${rp(p.amount)} · ${reason}`, link: `/guardian/finance?studentId=${p.studentId}` }]);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.payment_reject', entityType: 'payment', entityId: id, requestId: meta.requestId, metadata: { reason } }, tx);
    });
  }

  /** Pengajuan pembatalan pembayaran yang salah dicatat (FR-46.6). */
  async requestVoid(auth: AuthContext, id: string, reason: string, meta: RequestMeta) {
    const p = await this.paymentFor(auth, id);
    if (p.status !== 'CONFIRMED') throw conflict('Hanya pembayaran terkonfirmasi yang dapat dibatalkan.');
    if (p.voidRequestedAt) throw conflict('Pembatalan pembayaran ini sudah diajukan.');
    if (await this.prisma.refund.count({ where: { paymentId: id, status: { not: 'REJECTED' } } })) throw conflict('Pembayaran yang punya refund tidak dapat dibatalkan.');
    if (p.purpose === 'CANTEEN_TOPUP' && (await walletBalance(this.prisma, p.studentId)) < p.amount) throw conflict('Saldo kantin siswa sudah lebih kecil dari isi saldo ini (sebagian sudah dipakai). Pembatalan tidak dapat diajukan; gunakan refund untuk sisa saldo.');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.payment.updateMany({ where: { id, status: 'CONFIRMED', voidRequestedAt: null }, data: { voidReason: reason, voidRequestedById: auth.userId, voidRequestedAt: new Date() } });
      if (!n.count) throw conflict('Pembayaran ini baru saja berubah. Muat ulang halaman.');
      await this.notifyRoles(tx, auth.schoolId, ['MANAGEMENT'], auth.userId, `finance.approval_pending:void:${id}:${Date.now()}`, 'finance.approval_pending', `Persetujuan pembatalan pembayaran ${p.number}`, `${rp(p.amount)}: ${reason}`, '/finance/approvals');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.payment_void_request', entityType: 'payment', entityId: id, requestId: meta.requestId, metadata: { reason } }, tx);
    });
  }

  /** Pakai saldo siswa untuk tagihan yang belum lunas (mis. setelah pembatalan tagihan). */
  async useCredit(auth: AuthContext, studentId: string, meta: RequestMeta) {
    await this.ownStudent(auth, studentId);
    const total = await this.prisma.$transaction(async (tx) => {
      await lockStudents(tx, [studentId]);
      const n = await applyCredit(tx, studentId);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.credit_apply', entityType: 'student', entityId: studentId, requestId: meta.requestId, metadata: { allocated: n } }, tx);
      return n;
    });
    return { allocated: total };
  }

  // ───────────── Konfirmasi transfer wali dan bukti (FR-46.3) ─────────────

  /** Anak yang boleh dilihat data keuangannya oleh wali yang masuk. */
  async guardianFinanceChildIds(auth: AuthContext) {
    if (auth.activeRole !== 'GUARDIAN' || !auth.personId) return [];
    const now = new Date();
    const links = await this.prisma.studentGuardian.findMany({ where: { guardian: { personId: auth.personId }, status: 'VERIFIED', canViewFinance: true, validFrom: { lte: now }, OR: [{ validUntil: null }, { validUntil: { gt: now } }] }, select: { studentId: true } });
    return links.map((l) => l.studentId);
  }

  private async assertGuardianChild(auth: AuthContext, studentId: string) {
    if (!(await this.guardianFinanceChildIds(auth)).includes(studentId)) throw new ForbiddenException('Informasi keuangan anak ini belum dibuka untuk akun Anda. Hubungi tata usaha sekolah.');
  }

  async confirmTransfer(auth: AuthContext, input: z.infer<typeof TransferConfirmationSchema>, meta: RequestMeta) {
    await this.assertGuardianChild(auth, input.studentId);
    const existing = await this.prisma.payment.findUnique({ where: { submittedById_idempotencyKey: { submittedById: auth.userId, idempotencyKey: input.idempotencyKey } }, select: { id: true } });
    if (existing) return existing;
    const { today } = await this.clock(auth.schoolId);
    if (input.paidOn > today) throw validationFailed('Tanggal transfer tidak boleh setelah hari ini.', { paidOn: ['Setelah hari ini.'] });
    if (input.paidOn < addDays(today, -90)) throw validationFailed('Transfer lebih dari 90 hari lalu: hubungi tata usaha.', { paidOn: ['Terlalu lama.'] });
    const preferred = input.purpose === 'CANTEEN_TOPUP' ? null : await this.checkPreferredInvoice(this.prisma, input.studentId, input.invoiceId);
    const pending = await this.prisma.payment.count({ where: { studentId: input.studentId, status: 'PENDING' } });
    if (pending >= 5) throw conflict('Masih ada 5 konfirmasi yang menunggu verifikasi untuk anak ini. Tunggu tata usaha memeriksanya.');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const p = await tx.payment.create({
          data: { schoolId: auth.schoolId, purpose: input.purpose, studentId: input.studentId, channel: 'BANK_TRANSFER', source: 'GUARDIAN', status: 'PENDING', amount: input.amount, paidOn: toDbDate(input.paidOn), externalRef: input.externalRef, payerName: input.payerName, note: input.note, preferredInvoiceId: preferred, submittedById: auth.userId, idempotencyKey: input.idempotencyKey },
          include: { student: { select: { person: { select: { fullName: true } } } } },
        });
        await this.notifyRoles(tx, auth.schoolId, ['ADMIN', 'STAFF'], auth.userId, `finance.transfer_submitted:${p.id}`, 'finance.transfer_submitted', `${input.purpose === 'CANTEEN_TOPUP' ? 'Konfirmasi isi saldo kantin' : 'Konfirmasi transfer baru'}: ${p.student.person.fullName}`, `${rp(input.amount)} · ${input.paidOn} · ${input.payerName}`, `/finance/payments/${p.id}`);
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.transfer_confirm', entityType: 'payment', entityId: p.id, requestId: meta.requestId, metadata: { studentId: input.studentId, amount: input.amount, paidOn: input.paidOn } }, tx);
        return { id: p.id };
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        const again = await this.prisma.payment.findUnique({ where: { submittedById_idempotencyKey: { submittedById: auth.userId, idempotencyKey: input.idempotencyKey } }, select: { id: true } });
        if (again) return again;
      }
      throw err;
    }
  }

  /** Bukti transfer: wali pengirim selama menunggu verifikasi, atau petugas keuangan. */
  async setProof(auth: AuthContext, id: string, file: UploadedFile | undefined, meta: RequestMeta) {
    const p = await this.paymentFor(auth, id);
    const staff = auth.permissions.has('finance:manage');
    if (!staff && (p.submittedById !== auth.userId || p.status !== 'PENDING')) throw new NotFoundException('Pembayaran tidak ditemukan.');
    const stored = await storePrivateUpload(this.storage, file, PAYMENT_PROOF_MAX_MB * 1024 * 1024);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.payment.update({ where: { id }, data: { proofKey: stored.storageKey, proofMime: stored.mimeType, proofName: stored.fileName } });
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.payment_proof', entityType: 'payment', entityId: id, requestId: meta.requestId, metadata: { sizeBytes: stored.sizeBytes, mimeType: stored.mimeType, sha256: stored.sha256 } }, tx);
      });
    } catch (err) {
      await this.storage.remove(stored.storageKey);
      throw err;
    }
    if (p.proofKey) await this.storage.remove(p.proofKey).catch(() => undefined);
  }

  /** Petugas keuangan, atau wali berhak atas siswa pembayaran itu (FR-48.1). */
  private async canSeePayment(auth: AuthContext, p: { studentId: string }) {
    if (auth.permissions.has('finance:read')) return true;
    return (await this.guardianFinanceChildIds(auth)).includes(p.studentId);
  }

  async openProof(auth: AuthContext, id: string, meta: RequestMeta): Promise<{ stream: Readable; size: number; mimeType: string; fileName: string }> {
    const p = await this.prisma.payment.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!p?.proofKey || !(await this.canSeePayment(auth, p))) throw new NotFoundException('Bukti tidak ditemukan.');
    const file = await this.storage.open(p.proofKey).catch(() => {
      throw new NotFoundException('File bukti tidak tersedia.');
    });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.payment_proof_open', entityType: 'payment', entityId: id, requestId: meta.requestId });
    return { ...file, mimeType: p.proofMime ?? 'application/octet-stream', fileName: p.proofName ?? 'bukti' };
  }

  async receipt(auth: AuthContext, id: string): Promise<ReceiptView> {
    const { today } = await this.clock(auth.schoolId);
    const p = await this.prisma.payment.findFirst({ where: { id, schoolId: auth.schoolId }, include: { student: { select: studentRefSelect(today) }, allocations: { where: { releasedAt: null }, select: { amount: true, invoice: { select: { number: true, title: true } } } } } });
    if (!p || !(await this.canSeePayment(auth, p))) throw new NotFoundException('Kuitansi tidak ditemukan.');
    if (!p.number || !p.confirmedAt) throw conflict('Kuitansi tersedia setelah pembayaran diverifikasi.');
    const [school, c, name] = await Promise.all([
      this.prisma.school.findUniqueOrThrow({ where: { id: auth.schoolId }, select: { name: true } }),
      paymentCredits(this.prisma, [p.id]),
      userNames(this.prisma, [p.confirmedById]),
    ]);
    const x = c.get(p.id)!;
    return {
      paymentId: p.id, number: p.number, school, student: studentRef(p.student), paidOn: fromDbDate(p.paidOn), amount: p.amount, channel: p.channel, externalRef: p.externalRef, payerName: p.payerName,
      confirmedAt: p.confirmedAt.toISOString(), receivedBy: name(p.confirmedById) ?? '—', allocations: p.allocations.map((a) => ({ invoiceNumber: a.invoice.number, title: a.invoice.title, amount: a.amount })),
      credit: p.status === 'CONFIRMED' && p.purpose === 'INVOICE' ? Math.max(0, p.amount - x.allocated - x.refunded) : 0, status: p.status, purpose: p.purpose,
    };
  }

  // ───────────── Keringanan (FR-45.1–45.2) ─────────────

  private async discountViews(where: Prisma.DiscountGrantWhereInput, today: string): Promise<DiscountView[]> {
    const rows = await this.prisma.discountGrant.findMany({ where, include: { student: { select: studentRefSelect(today) }, feeItem: { select: { id: true, name: true } } }, orderBy: { requestedAt: 'desc' }, take: 200 });
    const name = await userNames(this.prisma, rows.flatMap((r) => [r.requestedById, r.decidedById]));
    return rows.map((r) => ({
      id: r.id, student: studentRef(r.student), feeItem: r.feeItem, kind: r.kind, value: r.value, validFrom: fromDbDate(r.validFrom), validTo: fromDbDate(r.validTo), reason: r.reason, status: r.status,
      requestedBy: name(r.requestedById) ?? '—', requestedAt: r.requestedAt.toISOString(), decidedBy: name(r.decidedById), decidedAt: r.decidedAt?.toISOString() ?? null, decisionNote: r.decisionNote, revokedAt: r.revokedAt?.toISOString() ?? null, revokeReason: r.revokeReason,
    }));
  }

  async discounts(auth: AuthContext, q: z.infer<typeof DiscountListQuerySchema>) {
    const { today } = await this.clock(auth.schoolId);
    return this.discountViews({ schoolId: auth.schoolId, ...(q.status ? { status: q.status } : {}), ...(q.studentId ? { studentId: q.studentId } : {}) }, today);
  }

  async requestDiscount(auth: AuthContext, input: z.infer<typeof DiscountSchema>, meta: RequestMeta) {
    const student = await this.ownStudent(auth, input.studentId);
    if (input.feeItemId && !(await this.prisma.feeItem.findFirst({ where: { id: input.feeItemId, schoolId: auth.schoolId }, select: { id: true } }))) throw validationFailed('Jenis biaya tidak ditemukan.', { feeItemId: ['Pilih jenis biaya.'] });
    const row = await this.prisma.$transaction(async (tx) => {
      const g = await tx.discountGrant.create({ data: { schoolId: auth.schoolId, studentId: input.studentId, feeItemId: input.feeItemId, kind: input.kind, value: input.value, validFrom: toDbDate(input.validFrom), validTo: toDbDate(input.validTo ?? null), reason: input.reason, requestedById: auth.userId } });
      await this.notifyRoles(tx, auth.schoolId, ['MANAGEMENT'], auth.userId, `finance.approval_pending:discount:${g.id}`, 'finance.approval_pending', `Persetujuan keringanan: ${student.person.fullName}`, input.kind === 'PERCENT' ? `${input.value}%` : rp(input.value), '/finance/approvals');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.discount_request', entityType: 'discount_grant', entityId: g.id, requestId: meta.requestId, metadata: { studentId: input.studentId, kind: input.kind, value: input.value, validFrom: input.validFrom, validTo: input.validTo } }, tx);
      return g;
    });
    return { id: row.id };
  }

  async revokeDiscount(auth: AuthContext, id: string, reason: string, meta: RequestMeta) {
    const n = await this.prisma.discountGrant.updateMany({ where: { id, schoolId: auth.schoolId, status: 'APPROVED' }, data: { status: 'REVOKED', revokedById: auth.userId, revokedAt: new Date(), revokeReason: reason } });
    if (!n.count) throw conflict('Keringanan disetujui tidak ditemukan atau sudah berubah.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.discount_revoke', entityType: 'discount_grant', entityId: id, requestId: meta.requestId, metadata: { reason } });
  }

  // ───────────── Refund (FR-47.4) ─────────────

  async refunds(auth: AuthContext, q: z.infer<typeof RefundListQuerySchema>): Promise<RefundView[]> {
    const { today } = await this.clock(auth.schoolId);
    const rows = await this.prisma.refund.findMany({ where: { schoolId: auth.schoolId, ...(q.status ? { status: q.status } : {}) }, select: refundSelect(today), orderBy: { requestedAt: 'desc' }, take: 200 });
    const name = await userNames(this.prisma, rows.flatMap((r) => [r.requestedById, r.decidedById]));
    return rows.map((r) => refundView(r, name));
  }

  async requestRefund(auth: AuthContext, input: z.infer<typeof RefundSchema>, meta: RequestMeta) {
    const p = await this.paymentFor(auth, input.paymentId);
    if (p.status !== 'CONFIRMED') throw conflict('Refund hanya dari pembayaran terkonfirmasi.');
    if (p.voidRequestedAt) throw conflict('Pembayaran ini sedang diajukan untuk dibatalkan.');
    const row = await this.prisma.$transaction(async (tx) => {
      await lockStudents(tx, [p.studentId]);
      const c = (await paymentCredits(tx, [p.id])).get(p.id)!;
      const topup = p.purpose === 'CANTEEN_TOPUP';
      // Isi saldo kantin: tidak melebihi sisa pembayaran itu dan saldo kantin saat ini (ADR 0014).
      const credit = topup ? Math.min(p.amount - c.refunded, await walletBalance(tx, p.studentId)) : p.amount - c.allocated - c.refunded;
      if (input.amount > credit) throw validationFailed(`Refund melebihi ${topup ? 'saldo kantin yang dapat dikembalikan dari isi saldo ini' : 'saldo pembayaran ini'} (${rp(Math.max(0, credit))}).`, { amount: ['Melebihi saldo.'] });
      const r = await tx.refund.create({ data: { schoolId: auth.schoolId, paymentId: p.id, amount: input.amount, method: input.method, reason: input.reason, requestedById: auth.userId } });
      if (topup) await walletMove(tx, { schoolId: auth.schoolId, studentId: p.studentId, kind: 'REFUND', amount: -input.amount, paymentId: p.id, refundId: r.id, note: input.reason, createdById: auth.userId });
      await this.notifyRoles(tx, auth.schoolId, ['MANAGEMENT'], auth.userId, `finance.approval_pending:refund:${r.id}`, 'finance.approval_pending', `Persetujuan refund ${rp(input.amount)}`, `Dari ${p.number}: ${input.reason}`, '/finance/approvals');
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.refund_request', entityType: 'refund', entityId: r.id, requestId: meta.requestId, metadata: { paymentId: p.id, amount: input.amount, method: input.method, reason: input.reason } }, tx);
      return r;
    });
    return { id: row.id };
  }

  async markRefundPaid(auth: AuthContext, id: string, input: z.infer<typeof RefundPaidSchema>, meta: RequestMeta) {
    const r = await this.prisma.refund.findFirst({ where: { id, schoolId: auth.schoolId }, include: { payment: { select: { studentId: true, number: true } } } });
    if (!r) throw new NotFoundException('Refund tidak ditemukan.');
    if (r.status !== 'APPROVED') throw conflict('Hanya refund yang sudah disetujui yang dapat ditandai dibayarkan.');
    const { today } = await this.clock(auth.schoolId);
    if (input.paidOn > today) throw validationFailed('Tanggal tidak boleh setelah hari ini.', { paidOn: ['Setelah hari ini.'] });
    await assertPeriodOpen(this.prisma, auth.schoolId, input.paidOn, 'Refund');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.refund.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'PAID', paidOn: toDbDate(input.paidOn), paidRef: input.paidRef, paidById: auth.userId } });
      if (!n.count) throw conflict('Refund ini baru saja berubah. Muat ulang halaman.');
      await this.notifyGuardians(tx, auth.schoolId, r.payment.studentId, `finance.refund_paid:${id}`, 'finance.refund_paid', 'Refund dibayarkan', `${rp(r.amount)} dari pembayaran ${r.payment.number}`, `/guardian/finance?studentId=${r.payment.studentId}`);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.refund_paid', entityType: 'refund', entityId: id, requestId: meta.requestId, metadata: input }, tx);
    });
  }

  // ───────────── Persetujuan kepala sekolah ─────────────

  async approvals(auth: AuthContext): Promise<FinanceApprovals> {
    const { today } = await this.clock(auth.schoolId);
    const [discounts, adjRows, refunds, voidRows] = await Promise.all([
      this.discountViews({ schoolId: auth.schoolId, status: 'PENDING' }, today),
      this.prisma.invoiceAdjustment.findMany({ where: { schoolId: auth.schoolId, status: 'PENDING' }, include: { invoice: { select: invoiceRowSelect(today) } }, orderBy: { requestedAt: 'asc' } }),
      this.refunds(auth, { status: 'PENDING' }),
      this.prisma.payment.findMany({ where: { schoolId: auth.schoolId, status: 'CONFIRMED', voidRequestedAt: { not: null } }, select: { id: true, voidReason: true, voidRequestedById: true, voidRequestedAt: true }, orderBy: { voidRequestedAt: 'asc' } }),
    ]);
    const adjViews = await this.adjustmentViews(adjRows);
    const voidPayments = await this.paymentRows({ id: { in: voidRows.map((v) => v.id) } }, today);
    const name = await userNames(this.prisma, voidRows.map((v) => v.voidRequestedById));
    return {
      discounts,
      adjustments: adjRows.map((a, i) => {
        const inv = invoiceRow(a.invoice, today);
        return { ...adjViews[i]!, invoice: { id: inv.id, number: inv.number, title: inv.title, total: inv.total - inv.reduction, paid: inv.paid, balance: inv.balance, student: inv.student } };
      }),
      refunds,
      voids: voidRows.map((v) => ({ ...voidPayments.find((p) => p.id === v.id)!, voidReason: v.voidReason, voidRequestedBy: name(v.voidRequestedById), voidRequestedAt: v.voidRequestedAt?.toISOString() ?? null })),
    };
  }

  async pendingApprovalCount(schoolId: string) {
    const [a, b, c, d] = await Promise.all([
      this.prisma.discountGrant.count({ where: { schoolId, status: 'PENDING' } }),
      this.prisma.invoiceAdjustment.count({ where: { schoolId, status: 'PENDING' } }),
      this.prisma.refund.count({ where: { schoolId, status: 'PENDING' } }),
      this.prisma.payment.count({ where: { schoolId, status: 'CONFIRMED', voidRequestedAt: { not: null } } }),
    ]);
    return a + b + c + d;
  }

  async decide(auth: AuthContext, kind: ApprovalKind, id: string, input: z.infer<typeof ApprovalDecisionSchema>, meta: RequestMeta) {
    const approve = input.decision === 'APPROVE';
    const { today } = await this.clock(auth.schoolId);
    const decided = { decidedById: auth.userId, decidedAt: new Date(), decisionNote: input.note };
    const notifyRequester = (tx: Tx, requester: string, title: string, link: string) =>
      this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `finance.decided:${kind}:${id}`, eventType: 'finance.decided' }, [{ recipientId: requester, title, body: input.note ?? '', link }]);
    const verdict = approve ? 'disetujui' : 'ditolak';

    if (kind === 'discount') {
      const g = await this.prisma.discountGrant.findFirst({ where: { id, schoolId: auth.schoolId }, include: { student: { select: { person: { select: { fullName: true } } } } } });
      if (!g) throw new NotFoundException('Pengajuan tidak ditemukan.');
      assertNotSelf(g.requestedById, auth.userId);
      await this.prisma.$transaction(async (tx) => {
        const n = await tx.discountGrant.updateMany({ where: { id, status: 'PENDING' }, data: { status: approve ? 'APPROVED' : 'REJECTED', ...decided } });
        if (!n.count) throw conflict('Pengajuan ini sudah diputuskan. Muat ulang halaman.');
        await notifyRequester(tx, g.requestedById, `Keringanan ${g.student.person.fullName} ${verdict}`, `/finance/discounts`);
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `finance.discount_${approve ? 'approve' : 'reject'}`, entityType: 'discount_grant', entityId: id, requestId: meta.requestId, metadata: { note: input.note } }, tx);
      });
      return;
    }

    if (kind === 'adjustment') {
      const a = await this.prisma.invoiceAdjustment.findFirst({ where: { id, schoolId: auth.schoolId }, include: { invoice: { select: { id: true, number: true, studentId: true } } } });
      if (!a) throw new NotFoundException('Pengajuan tidak ditemukan.');
      assertNotSelf(a.requestedById, auth.userId);
      if (approve && a.kind === 'REDUCTION') await assertPeriodOpen(this.prisma, auth.schoolId, today, 'Pengurangan');
      await this.prisma.$transaction(async (tx) => {
        await lockStudents(tx, [a.invoice.studentId]);
        const n = await tx.invoiceAdjustment.updateMany({ where: { id, status: 'PENDING' }, data: { status: approve ? 'APPROVED' : 'REJECTED', ...decided } });
        if (!n.count) throw conflict('Pengajuan ini sudah diputuskan. Muat ulang halaman.');
        if (approve) {
          const inv = await tx.invoice.findUniqueOrThrow({ where: { id: a.invoiceId }, select: { status: true, total: true, reduction: true, paid: true } });
          if (inv.status === 'CANCELLED') throw conflict('Tagihan ini sudah dibatalkan.');
          if (a.kind === 'REDUCTION') {
            if (a.amount > inv.total - inv.reduction - inv.paid) throw conflict(`Pengurangan melebihi sisa tagihan saat ini (${rp(inv.total - inv.reduction - inv.paid)}). Tolak pengajuan ini dan ajukan ulang.`);
            await refreshInvoice(tx, a.invoiceId);
          } else {
            await tx.paymentAllocation.updateMany({ where: { invoiceId: a.invoiceId, releasedAt: null }, data: { releasedAt: new Date(), releasedReason: 'Tagihan dibatalkan' } });
            await tx.invoice.update({ where: { id: a.invoiceId }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
            // Rencana dan periode ini dapat ditagih ulang; tagihan lama tetap tercatat.
            await tx.feeAssessment.deleteMany({ where: { invoiceId: a.invoiceId } });
            await tx.transportCharge.deleteMany({ where: { invoiceId: a.invoiceId } });
            await refreshInvoice(tx, a.invoiceId);
            await this.notifyGuardians(tx, auth.schoolId, a.invoice.studentId, `finance.invoice_cancelled:${a.invoiceId}`, 'finance.invoice_cancelled', `Tagihan ${a.invoice.number} dibatalkan`, 'Pembayaran yang sudah masuk untuk tagihan ini menjadi saldo.', `/guardian/finance/invoices/${a.invoiceId}`);
          }
        }
        await notifyRequester(tx, a.requestedById, `${a.kind === 'REDUCTION' ? 'Pengurangan' : 'Pembatalan'} tagihan ${a.invoice.number} ${verdict}`, `/finance/invoices/${a.invoiceId}`);
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `finance.adjustment_${approve ? 'approve' : 'reject'}`, entityType: 'invoice', entityId: a.invoiceId, requestId: meta.requestId, metadata: { adjustmentId: id, kind: a.kind, amount: a.amount, note: input.note } }, tx);
      });
      return;
    }

    if (kind === 'refund') {
      const r = await this.prisma.refund.findFirst({ where: { id, schoolId: auth.schoolId }, include: { payment: { select: { id: true, number: true, purpose: true, studentId: true } } } });
      if (!r) throw new NotFoundException('Pengajuan tidak ditemukan.');
      assertNotSelf(r.requestedById, auth.userId);
      await this.prisma.$transaction(async (tx) => {
        if (r.payment.purpose === 'CANTEEN_TOPUP') await lockStudents(tx, [r.payment.studentId]);
        const n = await tx.refund.updateMany({ where: { id, status: 'PENDING' }, data: { status: approve ? 'APPROVED' : 'REJECTED', ...decided } });
        if (!n.count) throw conflict('Pengajuan ini sudah diputuskan. Muat ulang halaman.');
        if (!approve && r.payment.purpose === 'CANTEEN_TOPUP') await walletMove(tx, { schoolId: auth.schoolId, studentId: r.payment.studentId, kind: 'REFUND_RETURN', amount: r.amount, paymentId: r.payment.id, refundId: id, createdById: auth.userId });
        await notifyRequester(tx, r.requestedById, `Refund ${rp(r.amount)} ${verdict}`, `/finance/payments/${r.payment.id}`);
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `finance.refund_${approve ? 'approve' : 'reject'}`, entityType: 'refund', entityId: id, requestId: meta.requestId, metadata: { note: input.note } }, tx);
      });
      return;
    }

    // Pembatalan pembayaran (FR-46.6).
    const p = await this.paymentFor(auth, id);
    if (p.status !== 'CONFIRMED' || !p.voidRequestedAt || !p.voidRequestedById) throw conflict('Pengajuan ini sudah diputuskan. Muat ulang halaman.');
    assertNotSelf(p.voidRequestedById, auth.userId);
    if (approve) await assertPeriodOpen(this.prisma, auth.schoolId, fromDbDate(p.paidOn), 'Pembatalan pembayaran');
    await this.prisma.$transaction(async (tx) => {
      await lockStudents(tx, [p.studentId]);
      if (approve) {
        if (await tx.refund.count({ where: { paymentId: id, status: { not: 'REJECTED' } } })) throw conflict('Pembayaran ini punya refund sehingga tidak dapat dibatalkan.');
        const n = await tx.payment.updateMany({ where: { id, status: 'CONFIRMED', voidRequestedAt: { not: null } }, data: { status: 'VOIDED', voidedAt: new Date(), voidDecidedById: auth.userId } });
        if (!n.count) throw conflict('Pengajuan ini sudah diputuskan. Muat ulang halaman.');
        if (p.purpose === 'CANTEEN_TOPUP') await walletMove(tx, { schoolId: auth.schoolId, studentId: p.studentId, kind: 'VOID', amount: -p.amount, paymentId: id, note: p.voidReason, createdById: auth.userId }, 'Saldo kantin siswa sudah terpakai sebagian sehingga isi saldo ini tidak dapat dibatalkan. Tolak pengajuan ini; sisa saldo dapat direfund.');
        const allocs = await tx.paymentAllocation.findMany({ where: { paymentId: id, releasedAt: null }, select: { invoiceId: true } });
        await tx.paymentAllocation.updateMany({ where: { paymentId: id, releasedAt: null }, data: { releasedAt: new Date(), releasedReason: 'Pembayaran dibatalkan' } });
        for (const invoiceId of new Set(allocs.map((a) => a.invoiceId))) await refreshInvoice(tx, invoiceId);
        await tx.reconciliationMatch.updateMany({ where: { paymentId: id }, data: { status: 'UNMATCHED', paymentId: null, auto: false, note: 'Pembayaran yang tertaut dibatalkan.' } });
      } else {
        const n = await tx.payment.updateMany({ where: { id, status: 'CONFIRMED', voidRequestedAt: { not: null } }, data: { voidRequestedAt: null, voidRequestedById: null, voidReason: null } });
        if (!n.count) throw conflict('Pengajuan ini sudah diputuskan. Muat ulang halaman.');
      }
      await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `finance.decided:void:${id}:${Date.now()}`, eventType: 'finance.decided' }, [{ recipientId: p.voidRequestedById!, title: `Pembatalan pembayaran ${p.number} ${verdict}`, body: input.note ?? '', link: `/finance/payments/${id}` }]);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `finance.payment_void_${approve ? 'approve' : 'reject'}`, entityType: 'payment', entityId: id, requestId: meta.requestId, metadata: { reason: p.voidReason, note: input.note } }, tx);
    });
  }

  // ───────────── Tutup periode (FR-47.5) ─────────────

  async periods(auth: AuthContext): Promise<PeriodCloseView[]> {
    const rows = await this.prisma.financePeriodClose.findMany({ where: { schoolId: auth.schoolId }, orderBy: { period: 'desc' }, take: 24 });
    const name = await userNames(this.prisma, rows.map((r) => r.closedById));
    return rows.map((r) => ({ period: r.period, note: r.note, closedBy: name(r.closedById) ?? '—', closedAt: r.closedAt.toISOString() }));
  }

  async closePeriod(auth: AuthContext, input: z.infer<typeof PeriodCloseSchema>, meta: RequestMeta) {
    const { today } = await this.clock(auth.schoolId);
    if (input.period >= today.slice(0, 7)) throw validationFailed('Hanya bulan yang sudah berakhir yang dapat ditutup.', { period: ['Bulan belum berakhir.'] });
    const pending = await this.prisma.payment.count({ where: { schoolId: auth.schoolId, status: 'PENDING', paidOn: { gte: toDbDate(`${input.period}-01`), lte: toDbDate(`${input.period}-31`) } } });
    if (pending) throw conflict(`Masih ada ${pending} konfirmasi transfer bertanggal ${input.period} yang belum diverifikasi.`);
    try {
      await this.prisma.financePeriodClose.create({ data: { schoolId: auth.schoolId, period: input.period, note: input.note, closedById: auth.userId } });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Periode ini sudah ditutup.');
      throw err;
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.period_close', entityType: 'finance_period_close', entityId: input.period, requestId: meta.requestId, metadata: input });
  }

  // ───────────── Siswa (FR-46.7) ─────────────

  async searchStudents(auth: AuthContext, q: string | undefined): Promise<FinanceStudentHit[]> {
    const { today } = await this.clock(auth.schoolId);
    if (!q || q.length < 2) return [];
    const rows = await this.prisma.student.findMany({
      where: { schoolId: auth.schoolId, OR: [{ nis: { startsWith: q } }, { person: { fullName: { contains: q, mode: 'insensitive' } } }] },
      select: studentRefSelect(today),
      orderBy: { person: { fullName: 'asc' } },
      take: 20,
    });
    const ids = rows.map((r) => r.id);
    const [open, credit] = await Promise.all([
      this.prisma.invoice.groupBy({ by: ['studentId'], where: { studentId: { in: ids }, status: { in: OPEN_STATUSES } }, _sum: { total: true, reduction: true, paid: true } }),
      studentCredit(this.prisma, ids),
    ]);
    return rows.map((r) => {
      const o = open.find((x) => x.studentId === r.id)?._sum;
      return { ...studentRef(r), outstanding: o ? (o.total ?? 0) - (o.reduction ?? 0) - (o.paid ?? 0) : 0, credit: credit.get(r.id) ?? 0 };
    });
  }

  async studentAccount(auth: AuthContext, studentId: string): Promise<StudentAccount> {
    const { today } = await this.clock(auth.schoolId);
    const s = await this.prisma.student.findFirst({
      where: { id: studentId, schoolId: auth.schoolId },
      select: { ...studentRefSelect(today), guardians: { where: { status: 'VERIFIED' }, select: { canViewFinance: true, guardian: { select: { person: { select: { fullName: true, user: { select: { status: true } } } } } } } } },
    });
    if (!s) throw new NotFoundException('Siswa tidak ditemukan.');
    const [invoices, payments, discounts, refundRows, credit, wallet] = await Promise.all([
      this.prisma.invoice.findMany({ where: { studentId }, select: invoiceRowSelect(today), orderBy: [{ dueDate: 'desc' }, { number: 'desc' }] }),
      this.paymentRows({ studentId }, today),
      this.discountViews({ studentId }, today),
      this.prisma.refund.findMany({ where: { payment: { studentId } }, select: refundSelect(today), orderBy: { requestedAt: 'desc' } }),
      studentCredit(this.prisma, [studentId]),
      walletView(this.prisma, studentId, today),
    ]);
    const name = await userNames(this.prisma, refundRows.flatMap((r) => [r.requestedById, r.decidedById]));
    const inv = invoices.map((i) => invoiceRow(i, today));
    return {
      student: { ...studentRef(s), status: s.status },
      outstanding: inv.reduce((n, i) => n + i.balance, 0), overdue: inv.filter((i) => i.overdue).reduce((n, i) => n + i.balance, 0), credit: credit.get(studentId) ?? 0,
      pending: payments.filter((p) => p.status === 'PENDING').reduce((n, p) => n + p.amount, 0),
      invoices: inv, payments, discounts, refunds: refundRows.map((r) => refundView(r, name)),
      guardians: s.guardians.map((g) => ({ fullName: g.guardian.person.fullName, canViewFinance: g.canViewFinance, hasAccount: g.guardian.person.user?.status === 'ACTIVE' })),
      wallet,
    };
  }

  // ───────────── Portal wali (FR-48.1) ─────────────

  async guardianFinance(auth: AuthContext, studentId: string | null | undefined): Promise<GuardianFinance> {
    const ids = await this.guardianFinanceChildIds(auth);
    const chosen = studentId ?? (ids.length === 1 ? ids[0] : undefined);
    if (!chosen || !ids.includes(chosen)) throw new ForbiddenException('Informasi keuangan anak ini belum dibuka untuk akun Anda. Hubungi tata usaha sekolah.');
    const { today } = await this.clock(auth.schoolId);
    const [s, invoices, payments, credit, setting, wallet] = await Promise.all([
      this.prisma.student.findUniqueOrThrow({ where: { id: chosen }, select: studentRefSelect(today) }),
      this.prisma.invoice.findMany({ where: { studentId: chosen, OR: [{ status: { in: OPEN_STATUSES } }, { issuedAt: { gte: new Date(Date.now() - 400 * 86_400_000) } }] }, select: invoiceRowSelect(today), orderBy: [{ dueDate: 'desc' }] }),
      this.paymentRows({ studentId: chosen, OR: [{ status: { in: ['PENDING', 'CONFIRMED'] } }, { status: 'REJECTED', rejectedAt: { gte: new Date(Date.now() - 60 * 86_400_000) } }] }, today, { take: 50 }),
      studentCredit(this.prisma, [chosen]),
      this.settings(auth.schoolId),
      walletView(this.prisma, chosen, today, 30),
    ]);
    const inv = invoices.map((i) => invoiceRow(i, today));
    return { student: studentRef(s), outstanding: inv.reduce((n, i) => n + i.balance, 0), overdue: inv.filter((i) => i.overdue).reduce((n, i) => n + i.balance, 0), credit: credit.get(chosen) ?? 0, setting, invoices: inv, payments, wallet };
  }

  /** Detail tagihan untuk wali: tanpa alasan internal dan nama petugas. */
  async guardianInvoice(auth: AuthContext, id: string): Promise<InvoiceDetail> {
    const inv = await this.prisma.invoice.findFirst({ where: { id, schoolId: auth.schoolId }, select: { studentId: true } });
    if (!inv || !(await this.guardianFinanceChildIds(auth)).includes(inv.studentId)) throw new NotFoundException('Tagihan tidak ditemukan.');
    const d = await this.invoice(auth, id);
    return { ...d, createdBy: '', adjustments: d.adjustments.filter((a) => a.status === 'APPROVED').map((a) => ({ ...a, reason: '', requestedBy: '', decidedBy: null, decisionNote: null })), hasPendingAdjustment: false };
  }

  // ───────────── Pengingat (FR-48.3) ─────────────

  /** Job: pengingat sebelum jatuh tempo (≤ N hari) dan setelah lewat (1–7 hari), sekali per tagihan per jenis. */
  async sweep(schoolId: string, now = new Date()) {
    const tz = await schoolTz(this.prisma, schoolId);
    const today = localParts(now, tz).date;
    const { reminderDaysBefore: n } = await this.settings(schoolId);
    const rows = await this.prisma.invoice.findMany({
      where: { schoolId, status: { in: OPEN_STATUSES }, dueDate: { gte: toDbDate(addDays(today, -7)), lte: toDbDate(addDays(today, Math.max(n, 0))) } },
      select: { id: true, number: true, title: true, studentId: true, dueDate: true, total: true, reduction: true, paid: true, student: { select: { person: { select: { fullName: true } } } } },
    });
    const guardians = await financeGuardianUserIds(this.prisma, [...new Set(rows.map((r) => r.studentId))]);
    let sent = 0;
    for (const r of rows) {
      const due = fromDbDate(r.dueDate);
      // Kueri sudah membatasi: lewat 1–7 hari, atau jatuh tempo hari ini sampai N hari lagi.
      const kind = due < today ? 'overdue' : n > 0 ? 'before' : null;
      if (!kind) continue;
      const uids = guardians.get(r.studentId) ?? [];
      const balance = r.total - r.reduction - r.paid;
      if (!uids.length || balance <= 0) continue;
      const title = kind === 'before' ? `Pengingat: tagihan jatuh tempo ${due}` : `Tagihan lewat jatuh tempo ${due}`;
      sent += await this.notifications.emit(null, { schoolId, sourceEventId: `finance.reminder:${r.id}:${kind}`, eventType: 'finance.reminder' }, uids.map((u) => ({ recipientId: u, title, body: `${r.student.person.fullName} · ${r.title} · sisa ${rp(balance)}`, link: `/guardian/finance/invoices/${r.id}` })));
    }
    return { reminders: sent };
  }

  // ───────────── Beranda dan laporan (FR-48.4–48.5) ─────────────

  async counts(schoolId: string) {
    const tz = await schoolTz(this.prisma, schoolId);
    const today = localParts(new Date(), tz).date;
    const [pending, unmatched, overdue, open, unsettled] = await Promise.all([
      this.prisma.payment.count({ where: { schoolId, status: 'PENDING' } }),
      this.prisma.reconciliationMatch.count({ where: { schoolId, status: { in: ['UNMATCHED', 'AMOUNT_DIFF', 'DUPLICATE'] } } }),
      this.prisma.invoice.aggregate({ where: { schoolId, status: { in: OPEN_STATUSES }, dueDate: { lt: toDbDate(today) } }, _count: true, _sum: { total: true, reduction: true, paid: true } }),
      this.prisma.invoice.aggregate({ where: { schoolId, status: { in: OPEN_STATUSES } }, _count: true, _sum: { total: true, reduction: true, paid: true } }),
      this.prisma.canteenOrder.aggregate({ where: { schoolId, paymentMethod: 'WALLET', status: { in: ['PICKED_UP', 'NOT_PICKED_UP'] }, settlementId: null }, _sum: { total: true } }),
    ]);
    const bal = (s: { total: number | null; reduction: number | null; paid: number | null }) => (s.total ?? 0) - (s.reduction ?? 0) - (s.paid ?? 0);
    return { pending, unmatched, overdueCount: overdue._count, overdueAmount: bal(overdue._sum), openCount: open._count, outstanding: bal(open._sum), canteenUnsettled: unsettled._sum.total ?? 0 };
  }

  async guardianSummary(auth: AuthContext) {
    const ids = await this.guardianFinanceChildIds(auth);
    if (!ids.length) return null;
    const { today } = await this.clock(auth.schoolId);
    const [rows, wallets] = await Promise.all([
      this.prisma.invoice.findMany({ where: { studentId: { in: ids }, status: { in: OPEN_STATUSES } }, select: { dueDate: true, total: true, reduction: true, paid: true } }),
      this.prisma.canteenWallet.aggregate({ where: { studentId: { in: ids } }, _sum: { balance: true }, _count: true }),
    ]);
    return { count: rows.length, amount: rows.reduce((n, r) => n + r.total - r.reduction - r.paid, 0), overdue: rows.filter((r) => fromDbDate(r.dueDate) < today).length, walletBalance: wallets._sum.balance ?? 0, hasWallet: wallets._count > 0 };
  }

  async report(auth: AuthContext, q: z.infer<typeof FinanceReportQuerySchema>): Promise<FinanceReport> {
    const { tz, today } = await this.clock(auth.schoolId);
    const from = q.from ?? `${today.slice(0, 7)}-01`;
    const to = q.to ?? today;
    if (to < from) throw validationFailed('Tanggal akhir tidak boleh sebelum tanggal awal.', { to: ['Sebelum tanggal awal.'] });
    const issued = { gte: atTimeIn(from, '00:00', tz), lt: atTimeIn(addDays(to, 1), '00:00', tz) };
    const paidRange = { gte: toDbDate(from), lte: toDbDate(to) };
    const [invoices, confirmed, pending, refunds, reductions, open, transfersInRange, credit] = await Promise.all([
      this.prisma.invoice.findMany({ where: { schoolId: auth.schoolId, issuedAt: issued, status: { not: 'CANCELLED' } }, select: { total: true, reduction: true, paid: true, lines: { select: { feeItem: { select: { name: true } } }, take: 1 } } }),
      this.prisma.payment.findMany({ where: { schoolId: auth.schoolId, status: 'CONFIRMED', paidOn: paidRange }, select: { id: true, channel: true, amount: true, purpose: true } }),
      this.prisma.payment.aggregate({ where: { schoolId: auth.schoolId, status: 'PENDING' }, _count: true, _sum: { amount: true } }),
      this.prisma.refund.aggregate({ where: { schoolId: auth.schoolId, status: 'PAID', paidOn: paidRange }, _sum: { amount: true } }),
      this.prisma.invoiceAdjustment.aggregate({ where: { schoolId: auth.schoolId, kind: 'REDUCTION', status: 'APPROVED', decidedAt: issued }, _sum: { amount: true } }),
      this.prisma.invoice.findMany({ where: { schoolId: auth.schoolId, status: { in: OPEN_STATUSES } }, select: { dueDate: true, total: true, reduction: true, paid: true } }),
      this.prisma.payment.findMany({ where: { schoolId: auth.schoolId, status: 'CONFIRMED', channel: 'BANK_TRANSFER', paidOn: paidRange }, select: { id: true, matches: { where: { status: 'MATCHED' }, select: { id: true } } } }),
      this.prisma.payment.findMany({ where: { schoolId: auth.schoolId, status: 'CONFIRMED', purpose: 'INVOICE' }, select: { id: true, amount: true } }),
    ]);
    const [walletTotal, settledPaid, unsettled] = await Promise.all([
      this.prisma.canteenWallet.aggregate({ where: { schoolId: auth.schoolId }, _sum: { balance: true } }),
      this.prisma.canteenSettlement.aggregate({ where: { schoolId: auth.schoolId, paidOn: paidRange }, _sum: { amount: true } }),
      this.prisma.canteenOrder.aggregate({ where: { schoolId: auth.schoolId, paymentMethod: 'WALLET', status: { in: ['PICKED_UP', 'NOT_PICKED_UP'] }, OR: [{ settlementId: null }, { settlement: { paidOn: null } }] }, _sum: { total: true } }),
    ]);
    const credits = await paymentCredits(this.prisma, credit.map((p) => p.id));
    const creditTotal = credit.reduce((n, p) => n + Math.max(0, p.amount - credits.get(p.id)!.allocated - credits.get(p.id)!.refunded), 0);
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    const bal = (r: { total: number; reduction: number; paid: number }) => r.total - r.reduction - r.paid;
    const aging = { NOT_DUE: { count: 0, amount: 0 }, D1_30: { count: 0, amount: 0 }, D31_60: { count: 0, amount: 0 }, D60_PLUS: { count: 0, amount: 0 } };
    for (const r of open) {
      const days = Math.round((Date.parse(today) - Date.parse(fromDbDate(r.dueDate))) / 86_400_000);
      const b = days <= 0 ? aging.NOT_DUE : days <= 30 ? aging.D1_30 : days <= 60 ? aging.D31_60 : aging.D60_PLUS;
      b.count++;
      b.amount += bal(r);
    }
    const byFee = new Map<string, { invoiced: number; collected: number; outstanding: number }>();
    for (const i of invoices) {
      const k = i.lines[0]?.feeItem.name ?? 'Lainnya';
      const x = byFee.get(k) ?? { invoiced: 0, collected: 0, outstanding: 0 };
      x.invoiced += i.total - i.reduction;
      x.collected += i.paid;
      x.outstanding += bal(i);
      byFee.set(k, x);
    }
    const reconciled = transfersInRange.filter((p) => p.matches.length).length;
    return {
      from, to, generatedAt: new Date().toISOString(),
      figures: [
        { key: 'invoiced', label: 'Ditagihkan', value: sum(invoices.map((i) => i.total)), unit: 'Rp', definition: 'Total tagihan (setelah potongan keringanan) yang terbit pada rentang ini, selain yang dibatalkan.' },
        { key: 'reductions', label: 'Pengurangan disetujui', value: reductions._sum.amount ?? 0, unit: 'Rp', definition: 'Pengurangan tagihan yang disetujui kepala sekolah pada rentang ini.' },
        { key: 'confirmed', label: 'Dana terkonfirmasi', value: sum(confirmed.map((p) => p.amount)), unit: 'Rp', definition: 'Pembayaran tunai dan transfer terkonfirmasi dengan tanggal bayar pada rentang ini (tidak termasuk yang dibatalkan).' },
        { key: 'pending', label: 'Konfirmasi transfer menunggu', value: pending._sum.amount ?? 0, unit: 'Rp', definition: `Konfirmasi transfer dari wali yang belum diverifikasi saat ini (${pending._count} konfirmasi). Belum dihitung sebagai dana diterima.` },
        { key: 'refunds', label: 'Refund dibayarkan', value: refunds._sum.amount ?? 0, unit: 'Rp', definition: 'Refund yang ditandai sudah dibayarkan dengan tanggal pada rentang ini.' },
        { key: 'outstanding', label: 'Piutang saat ini', value: sum(open.map(bal)), unit: 'Rp', definition: 'Sisa semua tagihan yang belum lunas saat ini, tanpa melihat rentang tanggal.' },
        { key: 'credit', label: 'Saldo siswa saat ini', value: creditTotal, unit: 'Rp', definition: 'Lebih bayar yang belum dipakai tagihan atau direfund, semua siswa.' },
        { key: 'canteen_topups', label: 'Isi saldo kantin diterima', value: sum(confirmed.filter((p) => p.purpose === 'CANTEEN_TOPUP').map((p) => p.amount)), unit: 'Rp', definition: 'Bagian dari dana terkonfirmasi pada rentang ini yang berupa isi saldo kantin (tidak dipakai untuk tagihan).' },
        { key: 'canteen_wallets', label: 'Saldo kantin beredar', value: walletTotal._sum.balance ?? 0, unit: 'Rp', definition: 'Jumlah saldo kantin semua siswa saat ini: uang siswa yang dipegang sekolah dan belum dibelanjakan atau direfund.' },
        { key: 'canteen_unsettled', label: 'Belum disetor ke kios', value: unsettled._sum.total ?? 0, unit: 'Rp', definition: 'Pesanan saldo yang sudah diambil atau tidak diambil, saat ini, yang belum masuk setoran atau setorannya belum dibayarkan ke kios.' },
        { key: 'canteen_settled', label: 'Setoran kios dibayarkan', value: settledPaid._sum.amount ?? 0, unit: 'Rp', definition: 'Setoran pesanan saldo yang ditandai dibayarkan ke kios dengan tanggal pada rentang ini.' },
        { key: 'reconciled', label: 'Transfer tercocokkan', value: reconciled, unit: 'count', definition: `Transfer terkonfirmasi pada rentang ini yang sudah cocok dengan baris mutasi rekening (${reconciled} dari ${transfersInRange.length}).` },
      ],
      aging: [
        { bucket: 'NOT_DUE', label: 'Belum jatuh tempo', ...aging.NOT_DUE },
        { bucket: 'D1_30', label: 'Lewat 1–30 hari', ...aging.D1_30 },
        { bucket: 'D31_60', label: 'Lewat 31–60 hari', ...aging.D31_60 },
        { bucket: 'D60_PLUS', label: 'Lewat lebih dari 60 hari', ...aging.D60_PLUS },
      ],
      byFeeItem: [...byFee.entries()].map(([feeItem, x]) => ({ feeItem, ...x })).sort((a, b) => b.invoiced - a.invoiced),
      byChannel: (['CASH', 'BANK_TRANSFER'] as const).map((channel) => ({ channel, count: confirmed.filter((p) => p.channel === channel).length, amount: sum(confirmed.filter((p) => p.channel === channel).map((p) => p.amount)) })),
    };
  }
}

/** Potongan keringanan untuk satu baris: persen lebih dulu (dijumlah, maks. 100%), lalu nominal tetap, tidak melebihi nilai baris. */
export function discountFor(amount: number, grants: { kind: 'PERCENT' | 'FIXED'; value: number }[]) {
  const pct = Math.min(100, grants.filter((g) => g.kind === 'PERCENT').reduce((s, g) => s + g.value, 0));
  const fixed = grants.filter((g) => g.kind === 'FIXED').reduce((s, g) => s + g.value, 0);
  return Math.min(amount, Math.floor((amount * pct) / 100) + fixed);
}

/** Isi sel CSV: kutip bila perlu; nilai yang diawali = + - @ diberi tanda kutip tunggal agar tidak dianggap rumus. */
function cell(v: string) {
  let s = v;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const toCsv = (rows: string[][]) => '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
