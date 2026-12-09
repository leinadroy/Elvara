import { Injectable, NotFoundException } from '@nestjs/common';
import { periodLabel, type PublishTransportBillingSchema, type TransportBillingPreview, type TransportBillingRequestSchema } from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, isoDayOfWeek } from '../common/school-time.js';
import { NotificationsService, type NotificationDraft } from '../communications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { isUniqueViolation, type Db } from '../services/service-helpers.js';
import { holidayDates } from '../staff/staff-calendar.js';
import { applyCredit, financeGuardianUserIds, lockStudents, nextNumber, studentRef, studentRefSelect } from './finance-common.js';
import { discountFor, FinanceService } from './finance.service.js';

const rp = (n: number) => `Rp${n.toLocaleString('id-ID')}`;
const DIRECTION_LABEL = { MORNING: 'pagi', AFTERNOON: 'pulang', BOTH: 'pulang-pergi' } as const;

/** Hari terakhir bulan `YYYY-MM`. */
function monthEnd(period: string) {
  const [y, m] = period.split('-').map(Number) as [number, number];
  return `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/**
 * Tagihan antar-jemput bulanan (PRD R3d FR-42.2, ADR 0014). Tanpa prorata: bulan ditagih penuh bila pendaftaran
 * yang disetujui aktif minimal satu hari sekolah di bulan itu. Satu tagihan per siswa per bulan (`transport_charge`).
 */
@Injectable()
export class TransportBillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly finance: FinanceService,
  ) {}

  private async compute(db: Db, auth: AuthContext, input: z.infer<typeof TransportBillingRequestSchema>): Promise<TransportBillingPreview> {
    const item = await db.feeItem.findFirst({ where: { id: input.feeItemId, schoolId: auth.schoolId }, select: { id: true, name: true, category: true, isActive: true } });
    if (!item) throw new NotFoundException('Jenis biaya tidak ditemukan.');
    if (!item.isActive || item.category !== 'TRANSPORT') throw validationFailed('Pilih jenis biaya aktif berkategori Transportasi.', { feeItemId: ['Pilih jenis biaya transportasi.'] });
    const start = `${input.period}-01`;
    const end = monthEnd(input.period);
    const [enrollments, holidays] = await Promise.all([
      db.transportEnrollment.findMany({
        where: {
          schoolId: auth.schoolId, status: { in: ['ACCEPTED', 'ENDED'] }, startDate: { lte: toDbDate(end) }, OR: [{ endDate: null }, { endDate: { gte: toDbDate(start) } }],
          student: { status: 'ACTIVE' },
        },
        select: {
          id: true, studentId: true, direction: true, weekdays: true, startDate: true, endDate: true,
          route: { select: { id: true, code: true, name: true, feeRoundTrip: true, feeOneWay: true } },
          student: { select: studentRefSelect(start) },
        },
      }),
      holidayDates(db, auth.schoolId, start, end, ['ALL', 'STUDENTS_GUARDIANS']),
    ]);
    // Hari sekolah aktif di bulan ini: hari pilihan pendaftaran, Senin–Jumat, bukan libur siswa.
    const activeDays = (e: (typeof enrollments)[number]) => {
      const from = fromDbDate(e.startDate) > start ? fromDbDate(e.startDate) : start;
      const to = e.endDate && fromDbDate(e.endDate) < end ? fromDbDate(e.endDate) : end;
      let n = 0;
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const dow = isoDayOfWeek(d);
        if (dow <= 5 && e.weekdays.includes(dow) && !holidays.has(d)) n++;
      }
      return n;
    };
    const byStudent = new Map<string, { e: (typeof enrollments)[number]; fee: number | null }[]>();
    for (const e of enrollments) {
      if (!activeDays(e)) continue;
      const fee = e.direction === 'BOTH' ? e.route.feeRoundTrip : e.route.feeOneWay;
      byStudent.set(e.studentId, [...(byStudent.get(e.studentId) ?? []), { e, fee }]);
    }
    const ids = [...byStudent.keys()];
    const [existing, grants] = await Promise.all([
      db.transportCharge.findMany({ where: { studentId: { in: ids }, period: input.period }, select: { studentId: true, invoice: { select: { number: true } } } }),
      db.discountGrant.findMany({
        where: { studentId: { in: ids }, status: 'APPROVED', OR: [{ feeItemId: null }, { feeItemId: item.id }], validFrom: { lte: toDbDate(start) }, AND: [{ OR: [{ validTo: null }, { validTo: { gte: toDbDate(start) } }] }] },
        select: { studentId: true, kind: true, value: true },
      }),
    ]);
    const billed = new Map(existing.map((x) => [x.studentId, x.invoice.number]));
    const rows: TransportBillingPreview['rows'] = [];
    const skipped: TransportBillingPreview['skipped'] = [];
    const sorted = [...byStudent.values()].map((xs) => xs.sort((a, b) => (b.fee ?? -1) - (a.fee ?? -1))[0]!).sort((a, b) => {
      const ra = studentRef(a.e.student);
      const rb = studentRef(b.e.student);
      return `${ra.classCode ?? ''}${ra.fullName}`.localeCompare(`${rb.classCode ?? ''}${rb.fullName}`, 'id');
    });
    for (const { e, fee } of sorted) {
      const ref = studentRef(e.student);
      const routeLabel = `${e.route.code} · ${e.route.name}`;
      if (billed.has(e.studentId)) {
        skipped.push({ ...ref, reason: 'ALREADY_BILLED', invoiceNumber: billed.get(e.studentId)!, route: routeLabel });
        continue;
      }
      if (fee === null) {
        skipped.push({ ...ref, reason: 'NO_TARIFF', invoiceNumber: null, route: routeLabel });
        continue;
      }
      const discount = discountFor(fee, grants.filter((g) => g.studentId === e.studentId));
      if (fee - discount <= 0) {
        skipped.push({ ...ref, reason: 'FULLY_WAIVED', invoiceNumber: null, route: routeLabel });
        continue;
      }
      rows.push({ ...ref, route: { id: e.route.id, code: e.route.code, name: e.route.name }, direction: e.direction, gross: fee, discount, net: fee - discount });
    }
    return {
      feeItem: { id: item.id, name: item.name }, period: input.period, periodLabel: periodLabel(input.period), dueDate: input.dueDate, rows, skipped,
      totals: { count: rows.length, amount: rows.reduce((s, r) => s + r.net, 0), discount: rows.reduce((s, r) => s + r.discount, 0) },
    };
  }

  async preview(auth: AuthContext, input: z.infer<typeof TransportBillingRequestSchema>) {
    return this.compute(this.prisma, auth, input);
  }

  async publish(auth: AuthContext, input: z.infer<typeof PublishTransportBillingSchema>, meta: RequestMeta) {
    const { year } = await this.finance.clock(auth.schoolId);
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const pv = await this.compute(tx, auth, input);
          if (pv.rows.length !== input.expectedCount) throw conflict(`Data berubah sejak pratinjau (${input.expectedCount} → ${pv.rows.length} tagihan). Muat ulang pratinjau.`);
          if (!pv.rows.length) throw conflict('Tidak ada tagihan antar-jemput baru untuk diterbitkan.');
          await lockStudents(tx, pv.rows.map((r) => r.id));
          const batch = await tx.billingBatch.create({
            data: { schoolId: auth.schoolId, feeItemId: input.feeItemId, label: `Antar-jemput (${pv.feeItem.name})`, period: input.period, dueDate: toDbDate(input.dueDate), invoiceCount: pv.rows.length, totalAmount: pv.totals.amount, createdById: auth.userId },
          });
          const guardians = await financeGuardianUserIds(tx, pv.rows.map((r) => r.id));
          const start = `${input.period}-01`;
          for (const r of pv.rows) {
            const enrollment = await tx.transportEnrollment.findFirstOrThrow({
              where: { studentId: r.id, routeId: r.route.id, direction: r.direction, status: { in: ['ACCEPTED', 'ENDED'] }, startDate: { lte: toDbDate(monthEnd(input.period)) }, OR: [{ endDate: null }, { endDate: { gte: toDbDate(start) } }] },
              select: { id: true },
              orderBy: { startDate: 'desc' },
            });
            const grants = r.discount
              ? await tx.discountGrant.findMany({ where: { studentId: r.id, status: 'APPROVED', OR: [{ feeItemId: null }, { feeItemId: input.feeItemId }], validFrom: { lte: toDbDate(start) }, AND: [{ OR: [{ validTo: null }, { validTo: { gte: toDbDate(start) } }] }] }, select: { id: true } })
              : [];
            const title = `${pv.feeItem.name} · ${pv.periodLabel}`;
            const description = `${title} · rute ${r.route.code} ${DIRECTION_LABEL[r.direction]}`;
            const invoice = await tx.invoice.create({
              data: {
                schoolId: auth.schoolId, number: await nextNumber(tx, auth.schoolId, 'TG', year), studentId: r.id, batchId: batch.id, title, period: input.period, dueDate: toDbDate(input.dueDate), total: r.net, createdById: auth.userId,
                lines: { create: { feeItemId: input.feeItemId, description, quantity: 1, unitPrice: r.gross, discount: r.discount, lineTotal: r.net, discountGrantIds: grants.map((g) => g.id) } },
              },
            });
            await tx.transportCharge.create({ data: { schoolId: auth.schoolId, studentId: r.id, period: input.period, enrollmentId: enrollment.id, routeId: r.route.id, direction: r.direction, amount: r.net, invoiceId: invoice.id } });
            await applyCredit(tx, r.id);
            const drafts: NotificationDraft[] = (guardians.get(r.id) ?? []).map((uid) => ({ recipientId: uid, title: `Tagihan baru: ${title}`, body: `${r.fullName} · ${rp(r.net)} · jatuh tempo ${input.dueDate}`, link: `/guardian/finance/invoices/${invoice.id}` }));
            await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `finance.invoice_issued:${invoice.id}`, eventType: 'finance.invoice_issued' }, drafts);
          }
          await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.transport_batch_publish', entityType: 'billing_batch', entityId: batch.id, requestId: meta.requestId, metadata: { feeItemId: input.feeItemId, period: input.period, dueDate: input.dueDate, count: pv.rows.length, total: pv.totals.amount } }, tx);
          return { batchId: batch.id, created: pv.rows.length, skipped: pv.skipped.length, total: pv.totals.amount };
        },
        { timeout: 120_000, maxWait: 20_000 },
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Sebagian siswa baru saja ditagih antar-jemput untuk bulan ini. Muat ulang pratinjau.');
      throw err;
    }
  }
}
