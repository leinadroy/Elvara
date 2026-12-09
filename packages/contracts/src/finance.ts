import { z } from 'zod';
import { isoDate } from './common.js';

// R3c Keuangan (docs/prd-r3c.md, ADR 0013). Semua nominal rupiah bulat.

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
const optUuid = z.uuid().optional().nullable().or(z.literal('').transform(() => null));
const reason = (label = 'alasan') => z.string().trim().min(3, { error: `Isi ${label} (minimal 3 karakter).` }).max(500);
const rupiah = (label = 'nominal') =>
  z.coerce
    .number({ error: `Isi ${label}.` })
    .int({ error: `${label[0]!.toUpperCase()}${label.slice(1)} harus rupiah bulat.` })
    .min(1, { error: `${label[0]!.toUpperCase()}${label.slice(1)} harus lebih dari 0.` })
    .max(1_000_000_000, { error: `${label[0]!.toUpperCase()}${label.slice(1)} terlalu besar.` });
const idempotencyKey = z.string().trim().min(8).max(100);

/** Batas berkas bukti transfer (MB). */
export const PAYMENT_PROOF_MAX_MB = 5;
/** Toleransi tanggal pencocokan mutasi rekening (hari). */
export const RECON_DATE_TOLERANCE_DAYS = 3;

// ───────────── Label ─────────────

export const FEE_CATEGORIES = ['TUITION', 'REGISTRATION', 'ACTIVITY', 'EXAM', 'TRANSPORT', 'OTHER'] as const;
export type FeeCategory = (typeof FEE_CATEGORIES)[number];
export const FEE_CATEGORY_LABELS: Record<FeeCategory, string> = {
  TUITION: 'SPP',
  REGISTRATION: 'Pendaftaran',
  ACTIVITY: 'Kegiatan',
  EXAM: 'Ujian',
  TRANSPORT: 'Transportasi',
  OTHER: 'Lainnya',
};

export const FEE_FREQUENCIES = ['ONCE', 'MONTHLY', 'SEMESTER'] as const;
export type FeeFrequency = (typeof FEE_FREQUENCIES)[number];
export const FEE_FREQUENCY_LABELS: Record<FeeFrequency, string> = { ONCE: 'Sekali', MONTHLY: 'Bulanan', SEMESTER: 'Per semester' };

export const INVOICE_STATUSES = ['ISSUED', 'PARTIAL', 'PAID', 'CANCELLED'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = { ISSUED: 'Belum dibayar', PARTIAL: 'Sebagian dibayar', PAID: 'Lunas', CANCELLED: 'Dibatalkan' };

export const PAYMENT_CHANNELS = ['CASH', 'BANK_TRANSFER'] as const;
export type PaymentChannel = (typeof PAYMENT_CHANNELS)[number];
export const PAYMENT_CHANNEL_LABELS: Record<PaymentChannel, string> = { CASH: 'Tunai', BANK_TRANSFER: 'Transfer bank' };

export const PAYMENT_STATUSES = ['PENDING', 'CONFIRMED', 'REJECTED', 'VOIDED'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = { PENDING: 'Menunggu verifikasi', CONFIRMED: 'Terkonfirmasi', REJECTED: 'Ditolak', VOIDED: 'Dibatalkan' };

export const PAYMENT_PURPOSES = ['INVOICE', 'CANTEEN_TOPUP'] as const;
export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];
export const PAYMENT_PURPOSE_LABELS: Record<PaymentPurpose, string> = { INVOICE: 'Tagihan', CANTEEN_TOPUP: 'Isi saldo kantin' };
/** Isi saldo kantin minimal (ADR 0014). */
export const WALLET_TOPUP_MIN = 10_000;

export type PaymentSource = 'STAFF' | 'GUARDIAN' | 'STATEMENT';
export const PAYMENT_SOURCE_LABELS: Record<PaymentSource, string> = { STAFF: 'Dicatat petugas', GUARDIAN: 'Konfirmasi wali', STATEMENT: 'Dari mutasi rekening' };

export const DISCOUNT_KINDS = ['PERCENT', 'FIXED'] as const;
export type DiscountKind = (typeof DISCOUNT_KINDS)[number];
export const DISCOUNT_KIND_LABELS: Record<DiscountKind, string> = { PERCENT: 'Persen', FIXED: 'Nominal tetap' };

export const DISCOUNT_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'REVOKED'] as const;
export type DiscountStatus = (typeof DISCOUNT_STATUSES)[number];
export const DISCOUNT_STATUS_LABELS: Record<DiscountStatus, string> = { PENDING: 'Menunggu persetujuan', APPROVED: 'Disetujui', REJECTED: 'Ditolak', REVOKED: 'Dicabut' };

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = { PENDING: 'Menunggu persetujuan', APPROVED: 'Disetujui', REJECTED: 'Ditolak' };

export const ADJUSTMENT_KINDS = ['REDUCTION', 'CANCELLATION'] as const;
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number];
export const ADJUSTMENT_KIND_LABELS: Record<AdjustmentKind, string> = { REDUCTION: 'Pengurangan', CANCELLATION: 'Pembatalan' };

export const REFUND_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'PAID'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];
export const REFUND_STATUS_LABELS: Record<RefundStatus, string> = { PENDING: 'Menunggu persetujuan', APPROVED: 'Disetujui, belum dibayarkan', REJECTED: 'Ditolak', PAID: 'Sudah dibayarkan' };

export const RECON_STATUSES = ['UNMATCHED', 'AMOUNT_DIFF', 'DUPLICATE', 'MATCHED', 'IGNORED'] as const;
export type ReconStatus = (typeof RECON_STATUSES)[number];
export const RECON_STATUS_LABELS: Record<ReconStatus, string> = {
  UNMATCHED: 'Belum ditemukan',
  AMOUNT_DIFF: 'Nominal berbeda',
  DUPLICATE: 'Ganda',
  MATCHED: 'Cocok',
  IGNORED: 'Diabaikan',
};

// ───────────── Pengaturan dan katalog (E43) ─────────────

export const FinanceSettingSchema = z.object({
  bankName: optText(80),
  accountNumber: optText(40),
  accountHolder: optText(120),
  instructions: optText(1000),
  reminderDaysBefore: z.coerce.number({ error: 'Isi jumlah hari.' }).int().min(0, { error: 'Minimal 0 hari.' }).max(30, { error: 'Maksimal 30 hari.' }),
});

export const FeeItemSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,20}$/, { error: 'Kode 2–20 huruf/angka, mis. SPP.' }),
  name: z.string().trim().min(2, { error: 'Isi nama jenis biaya.' }).max(80),
  category: z.enum(FEE_CATEGORIES, { error: 'Pilih kategori.' }),
  description: optText(300),
  isActive: z.boolean().default(true),
});

export const FeePlanSchema = z.object({
  name: z.string().trim().min(3, { error: 'Isi nama rencana.' }).max(120),
  feeItemId: z.uuid({ error: 'Pilih jenis biaya.' }),
  academicYearId: z.uuid({ error: 'Pilih tahun ajaran.' }),
  frequency: z.enum(FEE_FREQUENCIES, { error: 'Pilih frekuensi.' }),
  amount: rupiah(),
  gradeLevelIds: z.array(z.uuid()).max(30).default([]),
});

export const FeePlanListQuerySchema = z.object({ academicYearId: optUuid, includeRetired: z.enum(['1']).optional() });

// ───────────── Penerbitan (E44) ─────────────

export const BillingRequestSchema = z.object({
  planId: z.uuid({ error: 'Pilih rencana biaya.' }),
  period: z.string().trim().toUpperCase().min(1, { error: 'Isi periode.' }).max(10),
  dueDate: isoDate,
});
export const PublishBillingSchema = BillingRequestSchema.extend({
  /** Jumlah tagihan pada pratinjau; ditolak bila keadaan sudah berubah. */
  expectedCount: z.number().int().min(0),
});

export const SingleInvoiceSchema = z.object({
  studentId: z.uuid({ error: 'Pilih siswa.' }),
  feeItemId: z.uuid({ error: 'Pilih jenis biaya.' }),
  description: z.string().trim().min(3, { error: 'Isi uraian tagihan.' }).max(200),
  amount: rupiah(),
  dueDate: isoDate,
});

export const InvoiceListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v ? v : undefined)),
  status: z.enum([...INVOICE_STATUSES, 'OPEN']).optional(),
  overdue: z.enum(['1']).optional(),
  period: z
    .string()
    .trim()
    .max(10)
    .optional()
    .transform((v) => (v ? v.toUpperCase() : undefined)),
  feeItemId: optUuid,
  classGroupId: optUuid,
  studentId: optUuid,
});

export const AdjustmentSchema = z
  .object({
    kind: z.enum(ADJUSTMENT_KINDS, { error: 'Pilih jenis penyesuaian.' }),
    amount: z.coerce.number().int().min(0).max(1_000_000_000).optional().default(0),
    reason: reason(),
  })
  .refine((v) => v.kind === 'CANCELLATION' || v.amount > 0, { error: 'Isi nominal pengurangan.', path: ['amount'] });

// ───────────── Pembayaran (E46) ─────────────

export const RecordPaymentSchema = z
  .object({
    studentId: z.uuid({ error: 'Pilih siswa.' }),
    channel: z.enum(PAYMENT_CHANNELS, { error: 'Pilih cara bayar.' }),
    amount: rupiah(),
    paidOn: isoDate,
    externalRef: optText(80),
    payerName: optText(120),
    note: optText(300),
    invoiceId: optUuid,
    purpose: z.enum(PAYMENT_PURPOSES).default('INVOICE'),
    idempotencyKey,
  })
  .refine((v) => v.channel !== 'BANK_TRANSFER' || !!v.externalRef, { error: 'Isi referensi transfer dari mutasi bank.', path: ['externalRef'] })
  .refine((v) => v.purpose === 'INVOICE' || v.amount >= WALLET_TOPUP_MIN, { error: `Isi saldo kantin minimal Rp${WALLET_TOPUP_MIN.toLocaleString('id-ID')}.`, path: ['amount'] });

/** Konfirmasi transfer oleh wali (FR-46.3). */
export const TransferConfirmationSchema = z
  .object({
    studentId: z.uuid({ error: 'Pilih anak.' }),
    invoiceId: optUuid,
    amount: rupiah(),
    paidOn: isoDate,
    payerName: z.string().trim().min(2, { error: 'Isi nama pengirim/bank pengirim.' }).max(120),
    externalRef: optText(80),
    note: optText(300),
    purpose: z.enum(PAYMENT_PURPOSES).default('INVOICE'),
    idempotencyKey,
  })
  .refine((v) => v.purpose === 'INVOICE' || v.amount >= WALLET_TOPUP_MIN, { error: `Isi saldo kantin minimal Rp${WALLET_TOPUP_MIN.toLocaleString('id-ID')}.`, path: ['amount'] });

export const RejectSchema = z.object({ reason: reason('alasan penolakan') });
export const VoidRequestSchema = z.object({ reason: reason('alasan pembatalan') });

export const PaymentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v ? v : undefined)),
  status: z.enum(PAYMENT_STATUSES).optional(),
  channel: z.enum(PAYMENT_CHANNELS).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  credit: z.enum(['1']).optional(),
});

// ───────────── Keringanan, refund, persetujuan (E45, E47) ─────────────

export const DiscountSchema = z
  .object({
    studentId: z.uuid({ error: 'Pilih siswa.' }),
    feeItemId: optUuid,
    kind: z.enum(DISCOUNT_KINDS, { error: 'Pilih jenis potongan.' }),
    value: z.coerce.number({ error: 'Isi nilai potongan.' }).int().min(1, { error: 'Nilai minimal 1.' }).max(1_000_000_000),
    validFrom: isoDate,
    validTo: isoDate.optional().nullable().or(z.literal('').transform(() => null)),
    reason: reason('alasan keringanan'),
  })
  .refine((v) => v.kind !== 'PERCENT' || v.value <= 100, { error: 'Persen maksimal 100.', path: ['value'] })
  .refine((v) => !v.validTo || v.validTo >= v.validFrom, { error: 'Akhir berlaku tidak boleh sebelum awalnya.', path: ['validTo'] });

export const DiscountListQuerySchema = z.object({ status: z.enum(DISCOUNT_STATUSES).optional(), studentId: optUuid });

export const RevokeSchema = z.object({ reason: reason('alasan pencabutan') });

export const RefundSchema = z.object({
  paymentId: z.uuid({ error: 'Pilih pembayaran.' }),
  amount: rupiah('nominal refund'),
  method: z.enum(PAYMENT_CHANNELS, { error: 'Pilih cara pengembalian.' }),
  reason: reason('alasan refund'),
});
export const RefundPaidSchema = z.object({ paidOn: isoDate, paidRef: optText(80) });
export const RefundListQuerySchema = z.object({ status: z.enum(REFUND_STATUSES).optional() });

export const APPROVAL_KINDS = ['discount', 'adjustment', 'refund', 'void'] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];
export const ApprovalDecisionSchema = z
  .object({ decision: z.enum(['APPROVE', 'REJECT']), note: optText(500) })
  .refine((v) => v.decision === 'APPROVE' || (v.note?.length ?? 0) >= 3, { error: 'Isi alasan penolakan.', path: ['note'] });

// ───────────── Rekonsiliasi dan periode (E47) ─────────────

export const ReconImportSchema = z.object({
  fileName: optText(200),
  csv: z.string().min(10, { error: 'Isi mutasi kosong.' }).max(2_000_000, { error: 'Berkas mutasi terlalu besar (maks. 2 MB).' }),
});

export const RECON_ACTIONS = ['LINK', 'CREATE', 'IGNORE', 'UNLINK'] as const;
export const ReconDecisionSchema = z
  .object({
    action: z.enum(RECON_ACTIONS),
    paymentId: optUuid,
    studentId: optUuid,
    invoiceId: optUuid,
    note: optText(300),
  })
  .refine((v) => v.action !== 'LINK' || !!v.paymentId, { error: 'Pilih pembayaran.', path: ['paymentId'] })
  .refine((v) => v.action !== 'CREATE' || !!v.studentId, { error: 'Pilih siswa.', path: ['studentId'] })
  .refine((v) => v.action !== 'IGNORE' || (v.note?.length ?? 0) >= 3, { error: 'Isi catatan mengapa baris ini diabaikan.', path: ['note'] });

export const ReconListQuerySchema = z.object({
  status: z.enum(RECON_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export const PeriodCloseSchema = z.object({
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: 'Format bulan YYYY-MM.' }),
  note: optText(300),
});

export const FinanceReportQuerySchema = z.object({ from: isoDate.optional(), to: isoDate.optional() });
export const FinanceStudentQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v ? v : undefined)),
});
export const GuardianFinanceQuerySchema = z.object({ studentId: optUuid });

// ───────────── Tampilan ─────────────

export interface FinanceStudentRef {
  id: string;
  fullName: string;
  nis: string;
  classCode: string | null;
}

export interface FinanceSettingView {
  bankName: string | null;
  accountNumber: string | null;
  accountHolder: string | null;
  instructions: string | null;
  reminderDaysBefore: number;
}

export interface FeeItemView {
  id: string;
  code: string;
  name: string;
  category: FeeCategory;
  description: string | null;
  isActive: boolean;
  /** Sudah dipakai rencana atau tagihan. */
  used: boolean;
}

export interface FeePlanView {
  id: string;
  name: string;
  feeItem: { id: string; code: string; name: string };
  academicYear: { id: string; name: string };
  frequency: FeeFrequency;
  amount: number;
  gradeLevels: { id: string; name: string }[];
  isActive: boolean;
  createdAt: string;
  batchCount: number;
}

export interface BillingPreviewRow extends FinanceStudentRef {
  gross: number;
  discount: number;
  net: number;
}

export interface BillingPreview {
  plan: { id: string; name: string; frequency: FeeFrequency; amount: number; feeItemName: string };
  period: string;
  periodLabel: string;
  dueDate: string;
  referenceDate: string;
  rows: BillingPreviewRow[];
  skipped: (FinanceStudentRef & { reason: 'ALREADY_BILLED' | 'FULLY_WAIVED'; invoiceNumber: string | null })[];
  totals: { count: number; amount: number; discount: number };
}

export interface BillingBatchView {
  id: string;
  /** Kosong untuk batch antar-jemput. */
  plan: { id: string; name: string } | null;
  label: string;
  period: string;
  periodLabel: string;
  dueDate: string;
  invoiceCount: number;
  totalAmount: number;
  createdBy: string;
  createdAt: string;
}

export interface InvoiceRow {
  id: string;
  number: string;
  student: FinanceStudentRef;
  title: string;
  period: string | null;
  issuedAt: string;
  dueDate: string;
  status: InvoiceStatus;
  total: number;
  reduction: number;
  paid: number;
  balance: number;
  overdue: boolean;
}

export interface AdjustmentView {
  id: string;
  kind: AdjustmentKind;
  amount: number;
  reason: string;
  status: ApprovalStatus;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
}

export interface InvoiceDetail extends InvoiceRow {
  lines: { id: string; feeItem: { code: string; name: string }; description: string; quantity: number; unitPrice: number; discount: number; lineTotal: number }[];
  allocations: { id: string; paymentId: string; paymentNumber: string | null; paidOn: string; amount: number; createdAt: string; releasedAt: string | null; releasedReason: string | null }[];
  adjustments: AdjustmentView[];
  cancelledAt: string | null;
  batchId: string | null;
  createdBy: string;
  hasPendingAdjustment: boolean;
}

export interface RefundView {
  id: string;
  payment: { id: string; number: string | null };
  student: FinanceStudentRef;
  amount: number;
  reason: string;
  method: PaymentChannel;
  status: RefundStatus;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  paidOn: string | null;
  paidRef: string | null;
}

export interface PaymentRow {
  id: string;
  number: string | null;
  purpose: PaymentPurpose;
  student: FinanceStudentRef;
  channel: PaymentChannel;
  source: PaymentSource;
  status: PaymentStatus;
  amount: number;
  paidOn: string;
  externalRef: string | null;
  payerName: string | null;
  /** Teralokasi aktif. */
  allocated: number;
  /** Refund yang diajukan, disetujui, atau dibayarkan. */
  refunded: number;
  /** Saldo pembayaran ini (bagian yang belum teralokasi atau direfund). */
  credit: number;
  hasProof: boolean;
  createdAt: string;
  voidRequested: boolean;
  rejectReason: string | null;
}

export interface PaymentDetail extends PaymentRow {
  note: string | null;
  preferredInvoiceId: string | null;
  allocations: { id: string; invoiceId: string; invoiceNumber: string; title: string; amount: number; createdAt: string; releasedAt: string | null; releasedReason: string | null }[];
  refunds: RefundView[];
  submittedBy: string;
  confirmedBy: string | null;
  confirmedAt: string | null;
  rejectedBy: string | null;
  voidReason: string | null;
  voidRequestedBy: string | null;
  voidRequestedAt: string | null;
  voidedAt: string | null;
  reconciled: { id: string; txDate: string; amount: number; description: string }[];
  /** Tagihan belum lunas siswa ini, untuk verifikasi konfirmasi transfer. */
  openInvoices: InvoiceRow[];
}

export interface DiscountView {
  id: string;
  student: FinanceStudentRef;
  feeItem: { id: string; name: string } | null;
  kind: DiscountKind;
  value: number;
  validFrom: string;
  validTo: string | null;
  reason: string;
  status: DiscountStatus;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
}

export interface StudentAccount {
  student: FinanceStudentRef & { status: string };
  outstanding: number;
  overdue: number;
  credit: number;
  pending: number;
  invoices: InvoiceRow[];
  payments: PaymentRow[];
  discounts: DiscountView[];
  refunds: RefundView[];
  guardians: { fullName: string; canViewFinance: boolean; hasAccount: boolean }[];
  wallet: WalletView;
}

export interface FinanceStudentHit extends FinanceStudentRef {
  outstanding: number;
  credit: number;
}

export interface FinanceApprovals {
  discounts: DiscountView[];
  adjustments: (AdjustmentView & { invoice: { id: string; number: string; title: string; total: number; paid: number; balance: number; student: FinanceStudentRef } })[];
  refunds: RefundView[];
  voids: (PaymentRow & { voidReason: string | null; voidRequestedBy: string | null; voidRequestedAt: string | null })[];
}

export interface ReconRow {
  id: string;
  txDate: string;
  description: string;
  amount: number;
  sourceRef: string | null;
  status: ReconStatus;
  auto: boolean;
  payment: { id: string; number: string | null; status: PaymentStatus; amount: number; paidOn: string; student: FinanceStudentRef } | null;
  /** Pembayaran yang mungkin cocok (nominal sama, tanggal ±3 hari) untuk baris belum cocok. */
  candidates: { id: string; number: string | null; status: PaymentStatus; amount: number; paidOn: string; externalRef: string | null; student: FinanceStudentRef }[];
  note: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

export interface ReconImportResult {
  statementId: string;
  imported: number;
  skippedDuplicate: number;
  ignoredDebit: number;
  matched: number;
  unmatched: number;
  errors: { line: number; message: string }[];
}

export interface ReconSummary {
  counts: Record<ReconStatus, number>;
  rows: ReconRow[];
  total: number;
  page: number;
  pageSize: number;
  statements: { id: string; fileName: string | null; lineCount: number; skippedCount: number; importedBy: string; importedAt: string }[];
}

export interface PeriodCloseView {
  period: string;
  note: string | null;
  closedBy: string;
  closedAt: string;
}

export interface FinanceFigure {
  key: string;
  label: string;
  value: number;
  unit: 'Rp' | 'count';
  definition: string;
}

export interface FinanceReport {
  from: string;
  to: string;
  generatedAt: string;
  figures: FinanceFigure[];
  aging: { bucket: 'NOT_DUE' | 'D1_30' | 'D31_60' | 'D60_PLUS'; label: string; count: number; amount: number }[];
  byFeeItem: { feeItem: string; invoiced: number; collected: number; outstanding: number }[];
  byChannel: { channel: PaymentChannel; count: number; amount: number }[];
}

export interface ReceiptView {
  paymentId: string;
  number: string;
  school: { name: string };
  student: FinanceStudentRef;
  paidOn: string;
  amount: number;
  channel: PaymentChannel;
  externalRef: string | null;
  payerName: string | null;
  confirmedAt: string;
  receivedBy: string;
  allocations: { invoiceNumber: string; title: string; amount: number }[];
  credit: number;
  status: PaymentStatus;
  purpose: PaymentPurpose;
}

export interface GuardianFinance {
  student: FinanceStudentRef;
  outstanding: number;
  overdue: number;
  credit: number;
  setting: FinanceSettingView;
  invoices: InvoiceRow[];
  payments: PaymentRow[];
  wallet: WalletView;
}

/** Label periode tagihan: 2026-07 → "Juli 2026", S1 → "Semester 1", ONCE → "Sekali". */
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export function periodLabel(period: string | null | undefined): string {
  if (!period) return '';
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (m) return `${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
  if (/^S[12]$/.test(period)) return `Semester ${period.slice(1)}`;
  if (period === 'ONCE') return 'Sekali';
  return period;
}

// ───────────── R3d-2: saldo kantin, setoran kios, tagihan antar-jemput (ADR 0014) ─────────────

export const WALLET_ENTRY_KINDS = ['TOPUP', 'ORDER', 'ORDER_RETURN', 'REFUND', 'REFUND_RETURN', 'VOID'] as const;
export type WalletEntryKind = (typeof WALLET_ENTRY_KINDS)[number];
export const WALLET_ENTRY_LABELS: Record<WalletEntryKind, string> = {
  TOPUP: 'Isi saldo',
  ORDER: 'Pesanan kantin',
  ORDER_RETURN: 'Pesanan dibatalkan, saldo kembali',
  REFUND: 'Refund saldo',
  REFUND_RETURN: 'Refund ditolak, saldo kembali',
  VOID: 'Isi saldo dibatalkan',
};

export const WalletLimitSchema = z.object({
  studentId: z.uuid({ error: 'Pilih anak.' }),
  dailyLimit: z.preprocess(
    (v) => (v === '' || v === undefined ? null : v),
    z.coerce.number({ error: 'Isi batas dalam rupiah.' }).int({ error: 'Batas harus rupiah bulat.' }).min(1000, { error: 'Batas minimal Rp1.000.' }).max(10_000_000).nullable(),
  ),
});

export const WalletListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v ? v : undefined)),
});

export const SettlementCreateSchema = z.object({
  tenantId: z.uuid({ error: 'Pilih kios.' }),
  untilDate: isoDate,
  note: optText(300),
});
export const SettlementPaidSchema = z.object({ paidOn: isoDate, paidRef: optText(80) });

export const TransportBillingRequestSchema = z.object({
  feeItemId: z.uuid({ error: 'Pilih jenis biaya antar-jemput.' }),
  period: z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: 'Periode memakai format YYYY-MM, mis. 2026-12.' }),
  dueDate: isoDate,
});
export const PublishTransportBillingSchema = TransportBillingRequestSchema.extend({ expectedCount: z.number().int().min(0) });

export interface WalletEntryView {
  id: string;
  kind: WalletEntryKind;
  amount: number;
  balanceAfter: number;
  note: string | null;
  order: { id: string; number: string; tenant: string; date: string } | null;
  payment: { id: string; number: string | null } | null;
  createdAt: string;
}

export interface WalletView {
  studentId: string;
  balance: number;
  dailyLimit: number | null;
  spentToday: number;
  /** Konfirmasi isi saldo yang masih menunggu verifikasi. */
  pendingTopups: number;
  entries: WalletEntryView[];
}

export interface WalletRow {
  student: FinanceStudentRef;
  balance: number;
  dailyLimit: number | null;
  updatedAt: string;
}

export interface WalletOverview {
  totalBalance: number;
  wallets: number;
  items: WalletRow[];
  page: number;
  pageSize: number;
  total: number;
}

export interface SettlementView {
  id: string;
  tenant: { id: string; name: string; code: string };
  untilDate: string;
  orderCount: number;
  amount: number;
  note: string | null;
  createdBy: string;
  createdAt: string;
  status: 'OPEN' | 'PAID';
  paidOn: string | null;
  paidRef: string | null;
  paidBy: string | null;
}

export interface SettlementOverview {
  tenants: { id: string; name: string; code: string; unsettledCount: number; unsettledAmount: number; oldestDate: string | null }[];
  settlements: SettlementView[];
}

export interface TransportBillingRow extends FinanceStudentRef {
  route: { id: string; code: string; name: string };
  direction: 'MORNING' | 'AFTERNOON' | 'BOTH';
  gross: number;
  discount: number;
  net: number;
}

export interface TransportBillingPreview {
  feeItem: { id: string; name: string };
  period: string;
  periodLabel: string;
  dueDate: string;
  rows: TransportBillingRow[];
  skipped: (FinanceStudentRef & { reason: 'ALREADY_BILLED' | 'FULLY_WAIVED' | 'NO_TARIFF'; invoiceNumber: string | null; route: string | null })[];
  totals: { count: number; amount: number; discount: number };
}

export const TRANSPORT_SKIP_LABELS: Record<TransportBillingPreview['skipped'][number]['reason'], string> = {
  ALREADY_BILLED: 'Sudah ditagih bulan ini',
  FULLY_WAIVED: 'Dibebaskan penuh oleh keringanan',
  NO_TARIFF: 'Rute belum punya tarif',
};
