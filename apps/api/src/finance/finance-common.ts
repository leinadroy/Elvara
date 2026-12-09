import { ForbiddenException } from '@nestjs/common';
import type { FinanceStudentRef, InvoiceRow, InvoiceStatus, PaymentRow, RefundView } from '@smart-school/contracts';
import { activeOn } from '../academics/classes.service.js';
import { conflict } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { Prisma } from '../generated/prisma/client.js';
import { userName, USER_NAME_SELECT, type Db } from '../services/service-helpers.js';

// Bagian bersama modul keuangan R3c (ADR 0013): kunci per siswa, hitung ulang tagihan, alokasi, saldo, penomoran.

export type Tx = Prisma.TransactionClient;

/** Tagihan yang masih bisa dibayar. */
export const OPEN_STATUSES: InvoiceStatus[] = ['ISSUED', 'PARTIAL'];

/** Data siswa ringkas + rombel pada tanggal tertentu. */
export const studentRefSelect = (date: string) =>
  ({
    id: true,
    nis: true,
    status: true,
    person: { select: { fullName: true } },
    enrollments: { where: activeOn(date), select: { classGroup: { select: { code: true } } }, take: 1 },
  }) satisfies Prisma.StudentSelect;
type StudentRefRow = { id: string; nis: string; person: { fullName: string }; enrollments: { classGroup: { code: string } }[] };

export const studentRef = (s: StudentRefRow): FinanceStudentRef => ({ id: s.id, fullName: s.person.fullName, nis: s.nis, classCode: s.enrollments[0]?.classGroup.code ?? null });

/** Kunci semua mutasi uang satu siswa (pembayaran, alokasi, refund, pembatalan) sampai transaksi selesai. */
export async function lockStudents(tx: Tx, studentIds: string[]) {
  for (const id of [...new Set(studentIds)].sort()) await tx.$queryRaw`SELECT id FROM student WHERE id = ${id}::uuid FOR UPDATE`;
}

/** Hitung ulang `paid`, `reduction`, dan status tagihan dari alokasi aktif dan pengurangan disetujui. */
export async function refreshInvoice(tx: Tx, invoiceId: string) {
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { status: true, total: true } });
  const [alloc, red] = await Promise.all([
    tx.paymentAllocation.aggregate({ where: { invoiceId, releasedAt: null }, _sum: { amount: true } }),
    tx.invoiceAdjustment.aggregate({ where: { invoiceId, kind: 'REDUCTION', status: 'APPROVED' }, _sum: { amount: true } }),
  ]);
  const paid = alloc._sum.amount ?? 0;
  const reduction = red._sum.amount ?? 0;
  const status: InvoiceStatus = inv.status === 'CANCELLED' ? 'CANCELLED' : paid + reduction >= inv.total ? 'PAID' : paid > 0 ? 'PARTIAL' : 'ISSUED';
  await tx.invoice.update({ where: { id: invoiceId }, data: { paid, reduction, status, version: { increment: 1 } } });
}

/** Saldo per pembayaran terkonfirmasi: nominal − alokasi aktif − refund yang belum ditolak. */
export async function paymentCredits(db: Db, paymentIds: string[]) {
  const out = new Map<string, { allocated: number; refunded: number }>();
  if (!paymentIds.length) return out;
  const [allocs, refunds] = await Promise.all([
    db.paymentAllocation.groupBy({ by: ['paymentId'], where: { paymentId: { in: paymentIds }, releasedAt: null }, _sum: { amount: true } }),
    db.refund.groupBy({ by: ['paymentId'], where: { paymentId: { in: paymentIds }, status: { not: 'REJECTED' } }, _sum: { amount: true } }),
  ]);
  for (const id of paymentIds) out.set(id, { allocated: 0, refunded: 0 });
  for (const a of allocs) out.get(a.paymentId)!.allocated = a._sum.amount ?? 0;
  for (const r of refunds) out.get(r.paymentId)!.refunded = r._sum.amount ?? 0;
  return out;
}

/**
 * Alokasikan sisa satu pembayaran terkonfirmasi ke tagihan belum lunas siswanya: tagihan pilihan lebih dulu,
 * lalu jatuh tempo tertua (FR-46.2). Pemanggil sudah mengunci siswa. Mengembalikan total yang dialokasikan.
 */
export async function allocatePayment(tx: Tx, paymentId: string, preferredInvoiceId?: string | null) {
  const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { id: true, studentId: true, amount: true, status: true, purpose: true, voidRequestedAt: true } });
  // Isi saldo kantin (R3d-2) tidak pernah dialokasikan ke tagihan.
  if (p.status !== 'CONFIRMED' || p.purpose !== 'INVOICE') return 0;
  const c = (await paymentCredits(tx, [p.id])).get(p.id)!;
  let credit = p.amount - c.allocated - c.refunded;
  if (credit <= 0) return 0;
  const open = await tx.invoice.findMany({ where: { studentId: p.studentId, status: { in: OPEN_STATUSES } }, select: { id: true, total: true, reduction: true, paid: true }, orderBy: [{ dueDate: 'asc' }, { issuedAt: 'asc' }] });
  const ordered = preferredInvoiceId ? [...open.filter((i) => i.id === preferredInvoiceId), ...open.filter((i) => i.id !== preferredInvoiceId)] : open;
  let total = 0;
  for (const inv of ordered) {
    if (credit <= 0) break;
    const need = inv.total - inv.reduction - inv.paid;
    if (need <= 0) continue;
    const amount = Math.min(need, credit);
    await tx.paymentAllocation.create({ data: { paymentId: p.id, invoiceId: inv.id, amount } });
    await refreshInvoice(tx, inv.id);
    credit -= amount;
    total += amount;
  }
  return total;
}

/** Pakai saldo siswa (pembayaran terkonfirmasi tertua lebih dulu) untuk tagihan belum lunasnya (FR-44.6). */
export async function applyCredit(tx: Tx, studentId: string) {
  const payments = await tx.payment.findMany({ where: { studentId, status: 'CONFIRMED', purpose: 'INVOICE', voidRequestedAt: null }, select: { id: true }, orderBy: [{ paidOn: 'asc' }, { confirmedAt: 'asc' }] });
  let total = 0;
  for (const p of payments) total += await allocatePayment(tx, p.id);
  return total;
}

/** Saldo siswa (jumlah saldo semua pembayaran terkonfirmasi). */
export async function studentCredit(db: Db, studentIds: string[]) {
  const out = new Map<string, number>(studentIds.map((id) => [id, 0]));
  if (!studentIds.length) return out;
  const payments = await db.payment.findMany({ where: { studentId: { in: studentIds }, status: 'CONFIRMED', purpose: 'INVOICE' }, select: { id: true, studentId: true, amount: true } });
  const c = await paymentCredits(db, payments.map((p) => p.id));
  for (const p of payments) {
    const x = c.get(p.id)!;
    out.set(p.studentId, (out.get(p.studentId) ?? 0) + Math.max(0, p.amount - x.allocated - x.refunded));
  }
  return out;
}

/** Nomor berikutnya TG-2026-00001 / KW-2026-00001, aman untuk permintaan bersamaan (kunci baris urutan). */
export async function nextNumber(tx: Tx, schoolId: string, kind: 'TG' | 'KW', year: number) {
  const row = await tx.financeSequence.upsert({
    where: { schoolId_kind_year: { schoolId, kind, year } },
    create: { schoolId, kind, year, last: 1 },
    update: { last: { increment: 1 } },
  });
  return `${kind}-${year}-${String(row.last).padStart(5, '0')}`;
}

/** Tolak mutasi bertanggal di bulan yang sudah ditutup (FR-47.5). */
export async function assertPeriodOpen(db: Db, schoolId: string, date: string, what: string) {
  const period = date.slice(0, 7);
  const closed = await db.financePeriodClose.findUnique({ where: { schoolId_period: { schoolId, period } }, select: { id: true } });
  if (closed) throw conflict(`Periode ${period} sudah ditutup. ${what} bertanggal di bulan itu tidak dapat dicatat; catat koreksinya di periode yang masih terbuka.`, { date: ['Periode sudah ditutup.'] });
}

/** Pengaju tidak boleh memutuskan pengajuannya sendiri. */
export function assertNotSelf(requestedById: string, deciderId: string) {
  if (requestedById === deciderId) throw new ForbiddenException('Anda tidak dapat memutuskan pengajuan Anda sendiri.');
}

/** Nama pengguna untuk sekumpulan id (id yang tidak dikenal → "—"). */
export async function userNames(db: Db, ids: (string | null | undefined)[]) {
  const uniq = [...new Set(ids.filter((x): x is string => !!x))];
  const rows = uniq.length ? await db.user.findMany({ where: { id: { in: uniq } }, select: USER_NAME_SELECT }) : [];
  const map = new Map(rows.map((u) => [u.id, userName(u)]));
  return (id: string | null | undefined) => (id ? (map.get(id) ?? '—') : null);
}

/** Akun wali aktif yang berhak atas informasi keuangan siswa (hubungan VERIFIED berlaku + canViewFinance). */
export async function financeGuardianUserIds(db: Db, studentIds: string[]) {
  const out = new Map<string, string[]>();
  if (!studentIds.length) return out;
  const now = new Date();
  const links = await db.studentGuardian.findMany({
    where: { studentId: { in: studentIds }, status: 'VERIFIED', canViewFinance: true, validFrom: { lte: now }, OR: [{ validUntil: null }, { validUntil: { gt: now } }], guardian: { person: { user: { status: 'ACTIVE' } } } },
    select: { studentId: true, guardian: { select: { person: { select: { user: { select: { id: true } } } } } } },
  });
  for (const l of links) {
    const uid = l.guardian.person.user?.id;
    if (!uid) continue;
    out.set(l.studentId, [...(out.get(l.studentId) ?? []), uid]);
  }
  return out;
}

// ───────────── Pemetaan tampilan ─────────────

export const invoiceRowSelect = (date: string) =>
  ({
    id: true,
    number: true,
    title: true,
    period: true,
    issuedAt: true,
    dueDate: true,
    status: true,
    total: true,
    reduction: true,
    paid: true,
    student: { select: studentRefSelect(date) },
  }) satisfies Prisma.InvoiceSelect;
type InvoiceRowRow = Prisma.InvoiceGetPayload<{ select: ReturnType<typeof invoiceRowSelect> }>;

export function invoiceRow(r: InvoiceRowRow, today: string): InvoiceRow {
  const balance = r.status === 'CANCELLED' ? 0 : r.total - r.reduction - r.paid;
  const dueDate = fromDbDate(r.dueDate);
  return {
    id: r.id, number: r.number, student: studentRef(r.student), title: r.title, period: r.period, issuedAt: r.issuedAt.toISOString(), dueDate,
    status: r.status, total: r.total, reduction: r.reduction, paid: r.paid, balance, overdue: balance > 0 && dueDate < today,
  };
}

export const paymentRowSelect = (date: string) =>
  ({
    id: true,
    number: true,
    purpose: true,
    channel: true,
    source: true,
    status: true,
    amount: true,
    paidOn: true,
    externalRef: true,
    payerName: true,
    proofKey: true,
    createdAt: true,
    voidRequestedAt: true,
    rejectReason: true,
    student: { select: studentRefSelect(date) },
  }) satisfies Prisma.PaymentSelect;
type PaymentRowRow = Prisma.PaymentGetPayload<{ select: ReturnType<typeof paymentRowSelect> }>;

export function paymentRow(r: PaymentRowRow, c: { allocated: number; refunded: number } | undefined): PaymentRow {
  const allocated = c?.allocated ?? 0;
  const refunded = c?.refunded ?? 0;
  return {
    id: r.id, number: r.number, purpose: r.purpose, student: studentRef(r.student), channel: r.channel, source: r.source, status: r.status, amount: r.amount, paidOn: fromDbDate(r.paidOn),
    externalRef: r.externalRef, payerName: r.payerName, allocated, refunded, credit: r.status === 'CONFIRMED' && r.purpose === 'INVOICE' ? Math.max(0, r.amount - allocated - refunded) : 0,
    hasProof: !!r.proofKey, createdAt: r.createdAt.toISOString(), voidRequested: !!r.voidRequestedAt, rejectReason: r.rejectReason,
  };
}

export const refundSelect = (date: string) =>
  ({
    id: true,
    amount: true,
    reason: true,
    method: true,
    status: true,
    requestedById: true,
    requestedAt: true,
    decidedById: true,
    decidedAt: true,
    decisionNote: true,
    paidOn: true,
    paidRef: true,
    payment: { select: { id: true, number: true, student: { select: studentRefSelect(date) } } },
  }) satisfies Prisma.RefundSelect;
type RefundRow = Prisma.RefundGetPayload<{ select: ReturnType<typeof refundSelect> }>;

export function refundView(r: RefundRow, name: (id: string | null) => string | null): RefundView {
  return {
    id: r.id, payment: { id: r.payment.id, number: r.payment.number }, student: studentRef(r.payment.student), amount: r.amount, reason: r.reason, method: r.method, status: r.status,
    requestedBy: name(r.requestedById) ?? '—', requestedAt: r.requestedAt.toISOString(), decidedBy: name(r.decidedById), decidedAt: r.decidedAt?.toISOString() ?? null,
    decisionNote: r.decisionNote, paidOn: fromDbDate(r.paidOn), paidRef: r.paidRef,
  };
}

/** Tanggal acuan dan validasi periode menurut frekuensi rencana (FR-44.2). */
export function referenceDate(frequency: 'ONCE' | 'MONTHLY' | 'SEMESTER', period: string, dueDate: string, year: { startDate: Date; endDate: Date }) {
  const start = fromDbDate(year.startDate);
  const end = fromDbDate(year.endDate);
  if (frequency === 'MONTHLY') {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return { error: 'Periode bulanan memakai format YYYY-MM, mis. 2026-07.' } as const;
    const ref = `${period}-01`;
    const last = `${period}-31`;
    if (last < start || ref > end) return { error: `Bulan ${period} di luar tahun ajaran rencana ini (${start} s.d. ${end}).` } as const;
    return { ref: ref < start ? start : ref } as const;
  }
  if (frequency === 'SEMESTER' && !/^S[12]$/.test(period)) return { error: 'Periode semester diisi S1 atau S2.' } as const;
  if (frequency === 'ONCE' && period !== 'ONCE') return { error: 'Rencana sekali bayar memakai periode ONCE.' } as const;
  return { ref: dueDate < start ? start : dueDate > end ? end : dueDate } as const;
}

export const dbDate = (d: string) => toDbDate(d);
