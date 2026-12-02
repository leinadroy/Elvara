import { z } from 'zod';
import { isoDate, optionalText } from './common.js';

// R3b Layanan sekolah (PRD R3 bagian 8, ADR 0007): perpustakaan, peminjaman ruang, aset dan tiket, ekstrakurikuler.

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: 'Format jam HH:MM.' });
const intIn = (min: number, max: number, label: string) =>
  z.coerce.number({ error: `${label} harus angka.` }).int({ error: `${label} harus bilangan bulat.` }).min(min, { error: `${label} minimal ${min}.` }).max(max, { error: `${label} maksimal ${max}.` });

// ───────────── Perpustakaan (E21) ─────────────

export const BORROWER_KINDS = ['STUDENT', 'EMPLOYEE'] as const;
export type BorrowerKind = (typeof BORROWER_KINDS)[number];
export const BORROWER_KIND_LABELS: Record<BorrowerKind, string> = { STUDENT: 'Siswa', EMPLOYEE: 'Pegawai' };

export const COPY_CONDITIONS = ['GOOD', 'DAMAGED', 'LOST'] as const;
export type CopyCondition = (typeof COPY_CONDITIONS)[number];
export const COPY_CONDITION_LABELS: Record<CopyCondition, string> = { GOOD: 'Baik', DAMAGED: 'Rusak', LOST: 'Hilang' };

export const COPY_STATUSES = ['AVAILABLE', 'WITHDRAWN'] as const;
export type CopyStatus = (typeof COPY_STATUSES)[number];

export const FINE_STATUSES = ['UNPAID', 'PAID', 'WAIVED'] as const;
export type FineStatus = (typeof FINE_STATUSES)[number];
export const FINE_STATUS_LABELS: Record<FineStatus, string> = { UNPAID: 'Belum lunas', PAID: 'Lunas', WAIVED: 'Dihapuskan' };

export const LibraryPolicySchema = z.object({
  borrowerKind: z.enum(BORROWER_KINDS),
  maxLoans: intIn(1, 50, 'Kuota'),
  loanDays: intIn(1, 120, 'Lama pinjam'),
  maxRenewals: intIn(0, 10, 'Perpanjangan'),
  finePerDay: intIn(0, 100000, 'Denda per hari'),
});

export const CatalogItemSchema = z.object({
  title: z.string().trim().min(2, { error: 'Judul minimal 2 karakter.' }).max(200),
  author: optionalText(150),
  publisher: optionalText(150),
  publishedYear: z
    .union([z.literal(''), z.coerce.number().int().min(1800, { error: 'Tahun tidak valid.' }).max(2100, { error: 'Tahun tidak valid.' })])
    .optional()
    .nullable()
    .transform((v) => (v === '' || v === undefined ? null : v)),
  isbn: z
    .string()
    .trim()
    .max(20)
    .optional()
    .nullable()
    .transform((v) => (v ? v.replace(/[\s-]/g, '') : null))
    .refine((v) => v === null || /^(\d{9}[\dX]|\d{13})$/.test(v), { error: 'ISBN 10 atau 13 digit.' }),
  category: optionalText(60),
});

export const CatalogQuerySchema = z.object({
  q: z.string().trim().max(100).optional().transform((v) => (v ? v : undefined)),
  page: z.coerce.number().int().min(1).default(1),
});

export const BookCopySchema = z.object({
  barcode: z.string().trim().min(3, { error: 'Barcode minimal 3 karakter.' }).max(40),
  location: optionalText(60),
});

export const UpdateCopySchema = z.object({
  condition: z.enum(COPY_CONDITIONS).optional(),
  status: z.enum(COPY_STATUSES).optional(),
  location: optionalText(60),
});

export const CheckoutSchema = z.object({
  barcode: z.string().trim().min(1, { error: 'Isi barcode eksemplar.' }).max(40),
  borrowerPersonId: z.uuid({ error: 'Pilih peminjam.' }),
});

export const ReturnLoanSchema = z.object({ condition: z.enum(COPY_CONDITIONS).default('GOOD'), note: optionalText(200) });

export const SettleFineSchema = z
  .object({ action: z.enum(['PAID', 'WAIVED']), note: optionalText(200) })
  .refine((v) => v.action !== 'WAIVED' || !!v.note, { path: ['note'], message: 'Tulis alasan penghapusan denda.' });

export const LOAN_FILTERS = ['ACTIVE', 'OVERDUE', 'RETURNED'] as const;
export type LoanFilter = (typeof LOAN_FILTERS)[number];
export const LoanQuerySchema = z.object({ status: z.enum(LOAN_FILTERS).default('ACTIVE') });
export const BorrowerQuerySchema = z.object({ q: z.string().trim().min(2, { error: 'Ketik minimal 2 huruf.' }).max(60) });

export interface LibraryPolicyView {
  borrowerKind: BorrowerKind;
  maxLoans: number;
  loanDays: number;
  maxRenewals: number;
  finePerDay: number;
}

export interface CatalogItemView {
  id: string;
  title: string;
  author: string | null;
  publisher: string | null;
  publishedYear: number | null;
  isbn: string | null;
  category: string | null;
  status: 'ACTIVE' | 'WITHDRAWN';
  copies: number;
  available: number;
}

export interface CatalogPage {
  items: CatalogItemView[];
  page: number;
  total: number;
  pageSize: number;
}

export interface BookCopyView {
  id: string;
  barcode: string;
  location: string | null;
  condition: CopyCondition;
  status: CopyStatus;
  /** Pinjaman aktif (hanya untuk pustakawan). */
  onLoan: { loanId: string; borrower: string; dueOn: string } | null;
  /** Disimpan untuk reservasi (nama peminjam hanya untuk pustakawan). */
  heldFor: { name: string | null; until: string } | null;
  lendable: boolean;
}

export interface CatalogItemDetail {
  item: CatalogItemView;
  copies: BookCopyView[];
  /** Judul lain dengan ISBN sama (peringatan duplikat). */
  sameIsbn: { id: string; title: string }[];
  /** Jumlah antrean reservasi menunggu. */
  queue: number;
  /** Reservasi aktif milik pengguna untuk judul ini. */
  myReservation: ReservationView | null;
  /** Pengguna boleh mengantre: peminjam aktif, belum punya reservasi, dan tidak ada eksemplar tersedia. */
  canReserve: boolean;
  digital: DigitalResourceView[];
}

export interface FineView {
  id: string;
  lateDays: number;
  amount: number;
  status: FineStatus;
  note: string | null;
}

export interface LoanView {
  id: string;
  copy: { id: string; barcode: string };
  item: { id: string; title: string };
  borrower: { personId: string; fullName: string; kind: BorrowerKind; identifier: string };
  borrowedAt: string;
  dueOn: string;
  renewals: number;
  maxRenewals: number;
  returnedAt: string | null;
  returnCondition: CopyCondition | null;
  /** Hari terlambat sampai hari ini (aktif) atau sampai dikembalikan. */
  overdueDays: number;
  fine: FineView | null;
}

export interface BorrowerOption {
  personId: string;
  fullName: string;
  kind: BorrowerKind;
  identifier: string;
  activeLoans: number;
  maxLoans: number;
}

export interface MyLibrary {
  reservations: ReservationView[];
  loans: LoanView[];
  history: LoanView[];
  unpaidFines: number;
  policy: LibraryPolicyView | null;
}

// ───────────── Peminjaman ruang (E22) ─────────────

export const ROOM_BOOKING_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type RoomBookingStatus = (typeof ROOM_BOOKING_STATUSES)[number];
export const ROOM_BOOKING_STATUS_LABELS: Record<RoomBookingStatus, string> = { PENDING: 'Menunggu', APPROVED: 'Disetujui', REJECTED: 'Ditolak', CANCELLED: 'Dibatalkan' };

export const ROOM_BOOKING_CATEGORIES = ['GENERAL', 'ACADEMIC'] as const;
export type RoomBookingCategory = (typeof ROOM_BOOKING_CATEGORIES)[number];
export const ROOM_BOOKING_CATEGORY_LABELS: Record<RoomBookingCategory, string> = { GENERAL: 'Umum', ACADEMIC: 'Akademik (prioritas)' };

/** Batas pemesanan berulang: paling lama 26 pekan dari tanggal pertama. */
export const MAX_REPEAT_WEEKS = 26;

export const RoomBookingSchema = z
  .object({
    roomId: z.uuid({ error: 'Pilih ruang.' }),
    date: isoDate,
    startTime: time,
    endTime: time,
    title: z.string().trim().min(3, { error: 'Tulis keperluan (min. 3 karakter).' }).max(120),
    participants: z
      .union([z.literal(''), z.coerce.number().int().min(1, { error: 'Minimal 1 orang.' }).max(2000)])
      .optional()
      .nullable()
      .transform((v) => (v === '' || v === undefined ? null : v)),
    category: z.enum(ROOM_BOOKING_CATEGORIES).default('GENERAL'),
    /** Isi untuk mengulang tiap pekan pada hari yang sama sampai tanggal ini. */
    repeatUntil: isoDate.optional().nullable().or(z.literal('').transform(() => null)),
  })
  .refine((v) => v.endTime > v.startTime, { path: ['endTime'], message: 'Jam selesai harus setelah jam mulai.' })
  .refine((v) => !v.repeatUntil || v.repeatUntil > v.date, { path: ['repeatUntil'], message: 'Tanggal akhir pengulangan harus setelah tanggal pertama.' })
  .refine((v) => !v.repeatUntil || (Date.parse(v.repeatUntil) - Date.parse(v.date)) / 86_400_000 <= MAX_REPEAT_WEEKS * 7, { path: ['repeatUntil'], message: `Pengulangan paling lama ${MAX_REPEAT_WEEKS} pekan.` });

export interface BookingRequestResult {
  /** Kejadian pertama (sama dengan ids[0]). */
  id: string;
  ids: string[];
  seriesId: string | null;
  created: number;
  /** Tanggal yang dilewati karena bentrok (pemesanan berulang). */
  skipped: { date: string; reason: string }[];
}

export interface SeriesDecisionResult {
  approved: number;
  rejected: number;
  skipped: { date: string; reason: string }[];
}

export const BookingDecisionSchema = z.object({ approve: z.boolean(), note: optionalText(300) });

export const RoomBlockSchema = z
  .object({
    roomId: z.uuid({ error: 'Pilih ruang.' }),
    startDate: isoDate,
    startTime: time,
    endDate: isoDate,
    endTime: time,
    reason: z.string().trim().min(5, { error: 'Tulis alasan penutupan.' }).max(200),
  })
  .refine((v) => `${v.endDate}T${v.endTime}` > `${v.startDate}T${v.startTime}`, { path: ['endTime'], message: 'Akhir penutupan harus setelah awal.' });

export const RoomBookableSchema = z.object({ bookable: z.boolean() });
export const RoomBookingQuerySchema = z.object({ status: z.enum(ROOM_BOOKING_STATUSES).optional(), mine: z.enum(['1']).optional() });
export const RoomAgendaQuerySchema = z.object({ from: isoDate.optional(), roomId: z.uuid().optional() });

export interface BookableRoomView {
  id: string;
  code: string;
  name: string;
  building: string;
  type: string;
  capacity: number | null;
  bookable: boolean;
  /** Penutupan yang sedang berlaku. */
  blockedNow: boolean;
}

export interface RoomBookingView {
  id: string;
  room: { id: string; code: string; name: string };
  requester: { id: string; name: string };
  title: string;
  participants: number | null;
  category: RoomBookingCategory;
  /** Seri mingguan: id seri dan jumlah kejadian aktif (menunggu/disetujui) dalam seri. */
  series: { id: string; active: number } | null;
  date: string;
  startTime: string;
  endTime: string;
  status: RoomBookingStatus;
  decisionNote: string | null;
  createdAt: string;
  /** Benturan saat ini yang menghalangi persetujuan (untuk pemesanan menunggu). */
  conflicts: string[];
  /** Pemesanan umum yang akan digeser bila pemesanan akademik ini disetujui. */
  displaces: string[];
}

export interface RoomBlockView {
  id: string;
  room: { id: string; code: string; name: string };
  startsAt: string;
  endsAt: string | null;
  reason: string;
  ticket: { id: string; ticketNo: string } | null;
  /** Pemesanan disetujui yang bertumpuk dengan penutupan ini. */
  affectedBookings: { id: string; title: string; date: string; startTime: string }[];
}

export interface RoomAgendaItem {
  kind: 'BOOKING' | 'BLOCK' | 'LESSON';
  roomId: string;
  date: string;
  startTime: string;
  endTime: string;
  label: string;
}

export interface RoomAgenda {
  from: string;
  to: string;
  rooms: { id: string; code: string; name: string }[];
  items: RoomAgendaItem[];
}

// ───────────── Aset dan tiket (E23) ─────────────

export const ASSET_CONDITIONS = ['GOOD', 'FAIR', 'POOR', 'BROKEN'] as const;
export type AssetCondition = (typeof ASSET_CONDITIONS)[number];
export const ASSET_CONDITION_LABELS: Record<AssetCondition, string> = { GOOD: 'Baik', FAIR: 'Cukup', POOR: 'Kurang', BROKEN: 'Rusak' };

export const ASSET_STATUSES = ['ACTIVE', 'IN_REPAIR', 'DISPOSED', 'LOST'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = { ACTIVE: 'Dipakai', IN_REPAIR: 'Diperbaiki', DISPOSED: 'Dilepas', LOST: 'Hilang' };

export const TICKET_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export const TICKET_PRIORITY_LABELS: Record<TicketPriority, string> = { LOW: 'Rendah', MEDIUM: 'Sedang', HIGH: 'Tinggi', URGENT: 'Mendesak' };

export const TICKET_STATUSES = ['SUBMITTED', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_PARTS', 'RESOLVED', 'CLOSED', 'CANCELLED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  SUBMITTED: 'Diajukan',
  ASSIGNED: 'Ditugaskan',
  IN_PROGRESS: 'Dikerjakan',
  WAITING_PARTS: 'Menunggu material',
  RESOLVED: 'Selesai',
  CLOSED: 'Ditutup',
  CANCELLED: 'Dibatalkan',
};
export const OPEN_TICKET_STATUSES: TicketStatus[] = ['SUBMITTED', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_PARTS', 'RESOLVED'];

export const AssetSchema = z.object({
  assetTag: z.string().trim().min(2, { error: 'Tag minimal 2 karakter.' }).max(40),
  name: z.string().trim().min(2, { error: 'Nama minimal 2 karakter.' }).max(120),
  category: z.string().trim().min(2, { error: 'Isi kategori.' }).max(60),
  roomId: z.uuid().optional().nullable().or(z.literal('').transform(() => null)),
  condition: z.enum(ASSET_CONDITIONS).default('GOOD'),
  status: z.enum(ASSET_STATUSES).default('ACTIVE'),
  serialNumber: optionalText(80),
  acquiredOn: isoDate.optional().nullable().or(z.literal('').transform(() => null)),
  warrantyUntil: isoDate.optional().nullable().or(z.literal('').transform(() => null)),
  vendor: optionalText(120),
  purchasePrice: z
    .union([z.literal(''), z.coerce.number().int().min(0, { error: 'Harga tidak boleh negatif.' }).max(10_000_000_000)])
    .optional()
    .nullable()
    .transform((v) => (v === '' || v === undefined ? null : v)),
  note: optionalText(300),
});

/** Batas pengingat garansi (hari sebelum habis). */
export const WARRANTY_REMINDER_DAYS = 30;

/** Ubah data aset tanpa lokasi (lokasi lewat perpindahan agar ada riwayat). */
export const UpdateAssetSchema = AssetSchema.omit({ roomId: true, assetTag: true });

export const MoveAssetSchema = z.object({ toRoomId: z.uuid().nullable().or(z.literal('').transform(() => null)), note: optionalText(200) });
export const AssetQuerySchema = z.object({
  q: z.string().trim().max(100).optional().transform((v) => (v ? v : undefined)),
  roomId: z.uuid().optional(),
  status: z.enum(ASSET_STATUSES).optional(),
});

export const TicketSchema = z.object({
  roomId: z.uuid({ error: 'Pilih lokasi.' }),
  assetId: z.uuid().optional().nullable().or(z.literal('').transform(() => null)),
  title: z.string().trim().min(5, { error: 'Judul minimal 5 karakter.' }).max(120),
  description: z.string().trim().min(10, { error: 'Uraikan kerusakan (min. 10 karakter).' }).max(2000),
  roomUnsafe: z.boolean().default(false),
});

export const TicketAssignSchema = z.object({ priority: z.enum(TICKET_PRIORITIES), assigneeEmployeeId: z.uuid({ error: 'Pilih petugas.' }), note: optionalText(300) });
export const TicketProgressSchema = z.object({ status: z.enum(['IN_PROGRESS', 'WAITING_PARTS', 'RESOLVED']), note: optionalText(500) });
export const TicketCloseSchema = z
  .object({ action: z.enum(['CLOSE', 'REOPEN', 'CANCEL']), note: optionalText(500) })
  .refine((v) => v.action === 'CLOSE' || !!v.note, { path: ['note'], message: 'Tulis alasannya.' });
export const TicketQuerySchema = z.object({ status: z.enum(['open', 'closed', 'all']).default('open'), scope: z.enum(['all', 'reported', 'assigned']).optional() });

export interface AssetView {
  id: string;
  assetTag: string;
  name: string;
  category: string;
  room: { id: string; code: string; name: string } | null;
  condition: AssetCondition;
  status: AssetStatus;
  serialNumber: string | null;
  acquiredOn: string | null;
  warrantyUntil: string | null;
  /** Sisa hari garansi (negatif = sudah habis), null bila tidak ada garansi. */
  warrantyDaysLeft: number | null;
  vendor: string | null;
  purchasePrice: number | null;
  note: string | null;
  openTickets: number;
}

export interface AssetDocumentView {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface AssetMovementView {
  id: string;
  from: string | null;
  to: string | null;
  movedAt: string;
  note: string | null;
}

export interface TicketView {
  id: string;
  ticketNo: string;
  room: { id: string; code: string; name: string };
  asset: { id: string; assetTag: string; name: string } | null;
  title: string;
  description: string;
  roomUnsafe: boolean;
  priority: TicketPriority | null;
  status: TicketStatus;
  reporter: { id: string; name: string };
  assignee: { id: string; fullName: string } | null;
  /** Rencana pemeliharaan rutin asal tiket, bila ada. */
  plan: { id: string; title: string } | null;
  createdAt: string;
  resolvedAt: string | null;
  closedAt: string | null;
  /** Aksi yang boleh dilakukan pengguna saat ini. */
  can: { edit: boolean; assign: boolean; work: boolean; close: boolean; reopen: boolean; cancel: boolean; materials: boolean };
}

export interface TicketEventView {
  id: string;
  action: string;
  actor: string;
  fromStatus: TicketStatus | null;
  toStatus: TicketStatus | null;
  note: string | null;
  occurredAt: string;
}

export interface TicketDetail {
  ticket: TicketView;
  events: TicketEventView[];
  materials: TicketMaterialView[];
  /** Total biaya referensi material (rupiah). */
  materialsTotal: number;
}

export interface AssetDetail {
  asset: AssetView;
  movements: AssetMovementView[];
  tickets: TicketView[];
  documents: AssetDocumentView[];
}

export interface MaintenanceOptions {
  rooms: { id: string; code: string; name: string; building: string }[];
  assets: { id: string; assetTag: string; name: string; roomId: string | null }[];
  /** Calon petugas (pegawai aktif), hanya untuk pengelola. */
  technicians: { id: string; fullName: string; position: string }[];
}

// ───────────── Ekstrakurikuler (E24) ─────────────

export const EXTRACURRICULAR_STATUSES = ['DRAFT', 'OPEN', 'CLOSED'] as const;
export type ExtracurricularStatus = (typeof EXTRACURRICULAR_STATUSES)[number];
export const EXTRACURRICULAR_STATUS_LABELS: Record<ExtracurricularStatus, string> = { DRAFT: 'Draf', OPEN: 'Dibuka', CLOSED: 'Ditutup' };

export const MEMBER_STATUSES = ['APPLIED', 'ACCEPTED', 'WAITLISTED', 'REJECTED', 'WITHDRAWN'] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];
export const MEMBER_STATUS_LABELS: Record<MemberStatus, string> = { APPLIED: 'Diajukan', ACCEPTED: 'Diterima', WAITLISTED: 'Daftar tunggu', REJECTED: 'Ditolak', WITHDRAWN: 'Mundur' };

export const EX_ATTENDANCE_STATUSES = ['PRESENT', 'EXCUSED', 'ABSENT'] as const;
export type ExAttendanceStatus = (typeof EX_ATTENDANCE_STATUSES)[number];
export const EX_ATTENDANCE_LABELS: Record<ExAttendanceStatus, string> = { PRESENT: 'Hadir', EXCUSED: 'Izin', ABSENT: 'Alpa' };

export const ExtracurricularSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, { error: 'Kode minimal 2 karakter.' })
    .max(20)
    .regex(/^[A-Za-z0-9_-]+$/, { error: 'Kode hanya huruf, angka, - dan _.' })
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(3, { error: 'Nama minimal 3 karakter.' }).max(80),
  category: z.string().trim().min(2, { error: 'Isi kategori.' }).max(40),
  description: optionalText(1000),
  scheduleText: optionalText(120),
  roomId: z.uuid().optional().nullable().or(z.literal('').transform(() => null)),
  capacity: intIn(1, 500, 'Kapasitas'),
  requiresConsent: z.boolean().default(false),
});

export const ExtracurricularStatusSchema = z.object({ status: z.enum(EXTRACURRICULAR_STATUSES) });
export const CoachSchema = z.object({ employeeId: z.uuid({ error: 'Pilih pembina.' }) });
export const MemberDecisionSchema = z.object({ accept: z.boolean(), note: optionalText(300) });
export const ExSessionSchema = z
  .object({ date: isoDate, startTime: time, endTime: time, topic: optionalText(120) })
  .refine((v) => v.endTime > v.startTime, { path: ['endTime'], message: 'Jam selesai harus setelah jam mulai.' });
export const ExAttendanceSchema = z.object({
  entries: z.array(z.object({ studentId: z.uuid(), status: z.enum(EX_ATTENDANCE_STATUSES) })).min(1).max(500),
});

export interface ExtracurricularView {
  id: string;
  code: string;
  name: string;
  category: string;
  description: string | null;
  scheduleText: string | null;
  room: { id: string; code: string; name: string } | null;
  capacity: number;
  /** Pendaftaran perlu persetujuan wali sebelum dapat diterima. */
  requiresConsent: boolean;
  status: ExtracurricularStatus;
  academicYear: { id: string; name: string };
  coaches: { id: string; fullName: string }[];
  counts: { accepted: number; applied: number; waitlisted: number };
  /** Peran pengguna saat ini terhadap ekskul ini. */
  myRole: 'COORDINATOR' | 'COACH' | null;
}

export interface MemberView {
  id: string;
  student: { id: string; fullName: string; nis: string; classGroup: string | null };
  status: MemberStatus;
  consentStatus: ConsentStatus;
  appliedAt: string;
  decisionNote: string | null;
  attendance: { present: number; total: number };
}

export interface ExSessionView {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  topic: string | null;
  recorded: number;
  present: number;
}

export interface ExtracurricularDetail {
  extracurricular: ExtracurricularView;
  members: MemberView[];
  sessions: ExSessionView[];
}

export interface ExSessionDetail {
  session: ExSessionView;
  extracurricular: { id: string; name: string };
  /** Peserta yang punya pelajaran pada jam sesi ini (peringatan, tidak memblokir). */
  clashes: string[];
  roster: { studentId: string; fullName: string; nis: string; status: ExAttendanceStatus | null }[];
  /** False bila tanggal sesi masih di masa depan: kehadiran baru bisa dicatat pada hari latihan. */
  canRecord: boolean;
}

/** Ekskul untuk siswa (atau anak wali): yang dibuka dan keanggotaannya sendiri. */
export interface MyExtracurriculars {
  open: (ExtracurricularView & { myStatus: MemberStatus | null; memberId: string | null })[];
  mine: { memberId: string; extracurricular: ExtracurricularView; status: MemberStatus; consentStatus: ConsentStatus; attendance: { present: number; total: number } }[];
  /** Prestasi siswa (wali hanya melihat yang terverifikasi). */
  achievements: AchievementView[];
}

export interface ExtracurricularOptions {
  employees: { id: string; fullName: string; position: string }[];
  rooms: { id: string; code: string; name: string }[];
}

// Ubah data R3b (add & edit per modul)
export const UpdateRoomBlockSchema = z
  .object({ reason: z.string().trim().min(5, { error: 'Tulis alasan penutupan.' }).max(200), endDate: isoDate, endTime: time })
  .strict();

/** Ubah laporan kerusakan. Status "ruang tidak aman" tidak diubah di sini (penutupan ruang mengikuti tiket). */
export const UpdateTicketSchema = TicketSchema.omit({ roomUnsafe: true });

// ───────────── R3b lanjutan: reservasi, materi digital (E21), pemeliharaan rutin dan material (E23) ─────────────

export const RESERVATION_STATUSES = ['WAITING', 'READY', 'FULFILLED', 'CANCELLED', 'EXPIRED'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];
export const RESERVATION_STATUS_LABELS: Record<ReservationStatus, string> = { WAITING: 'Mengantre', READY: 'Siap diambil', FULFILLED: 'Dipinjam', CANCELLED: 'Dibatalkan', EXPIRED: 'Kedaluwarsa' };

export const ReserveSchema = z.object({ borrowerPersonId: z.uuid().optional() });

export interface ReservationView {
  id: string;
  item: { id: string; title: string };
  borrower: { personId: string; fullName: string; kind: BorrowerKind; identifier: string };
  status: ReservationStatus;
  queuedAt: string;
  /** Urutan antrean (1 = berikutnya) untuk status mengantre. */
  position: number | null;
  copy: { id: string; barcode: string } | null;
  holdUntil: string | null;
}

export const DIGITAL_AUDIENCES = ['ALL', 'STAFF', 'STUDENTS'] as const;
export type DigitalAudience = (typeof DIGITAL_AUDIENCES)[number];
export const DIGITAL_AUDIENCE_LABELS: Record<DigitalAudience, string> = { ALL: 'Semua warga sekolah', STAFF: 'Guru dan staf', STUDENTS: 'Siswa (dan guru/staf)' };

/** Kolom teks unggahan materi digital (multipart; file di kolom "file"). */
export const DigitalResourceSchema = z.object({
  title: z.string().trim().min(3, { error: 'Judul minimal 3 karakter.' }).max(200),
  description: optionalText(1000),
  audience: z.enum(DIGITAL_AUDIENCES).default('ALL'),
  rightsNote: optionalText(300),
  catalogItemId: z.uuid().optional().nullable().or(z.literal('').transform(() => null)),
});

export const UpdateDigitalResourceSchema = DigitalResourceSchema.extend({ isActive: z.boolean().optional() });

export interface DigitalResourceView {
  id: string;
  title: string;
  description: string | null;
  audience: DigitalAudience;
  rightsNote: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  catalogItem: { id: string; title: string } | null;
  isActive: boolean;
  createdAt: string;
}

export const MaintenancePlanSchema = z.object({
  assetId: z.uuid({ error: 'Pilih aset.' }),
  title: z.string().trim().min(3, { error: 'Judul minimal 3 karakter.' }).max(120),
  checklist: z.string().trim().min(5, { error: 'Tulis daftar periksa (min. 5 karakter).' }).max(2000),
  intervalDays: intIn(1, 3650, 'Interval'),
  nextDueOn: isoDate,
  assigneeEmployeeId: z.uuid().optional().nullable().or(z.literal('').transform(() => null)),
});
export const UpdateMaintenancePlanSchema = MaintenancePlanSchema.omit({ assetId: true, nextDueOn: true }).extend({ isActive: z.boolean().optional() });
export const PostponePlanSchema = z.object({ nextDueOn: isoDate, reason: z.string().trim().min(5, { error: 'Tulis alasan penundaan.' }).max(300) });

export interface MaintenancePlanView {
  id: string;
  asset: { id: string; assetTag: string; name: string; room: { id: string; code: string } | null };
  title: string;
  checklist: string;
  intervalDays: number;
  nextDueOn: string;
  overdue: boolean;
  assignee: { id: string; fullName: string } | null;
  isActive: boolean;
  postponeReason: string | null;
  openTicket: { id: string; ticketNo: string; status: TicketStatus } | null;
}

export interface GenerateDueResult {
  created: number;
  skipped: { plan: string; reason: string }[];
}

export const TicketMaterialSchema = z.object({
  name: z.string().trim().min(2, { error: 'Isi nama material.' }).max(120),
  quantity: intIn(1, 100000, 'Jumlah'),
  unit: z.string().trim().min(1, { error: 'Isi satuan.' }).max(20),
  unitCost: intIn(0, 100_000_000, 'Harga satuan'),
});

export interface TicketMaterialView {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  unitCost: number;
  total: number;
  recordedBy: string;
  createdAt: string;
}

// ───────────── Persetujuan wali dan prestasi ekskul (ADR 0007) ─────────────

export const CONSENT_STATUSES = ['NOT_REQUIRED', 'PENDING', 'GIVEN', 'DECLINED', 'REVOKED'] as const;
export type ConsentStatus = (typeof CONSENT_STATUSES)[number];
export const CONSENT_STATUS_LABELS: Record<ConsentStatus, string> = {
  NOT_REQUIRED: 'Tidak perlu persetujuan wali',
  PENDING: 'Menunggu persetujuan wali',
  GIVEN: 'Disetujui wali',
  DECLINED: 'Ditolak wali',
  REVOKED: 'Persetujuan dicabut',
};

export const ConsentDecisionSchema = z
  .object({ decision: z.enum(['GIVEN', 'DECLINED', 'REVOKED']), note: optionalText(300) })
  .refine((v) => v.decision === 'GIVEN' || !!v.note, { path: ['note'], message: 'Tulis alasannya.' });

export const ACHIEVEMENT_LEVELS = ['SCHOOL', 'DISTRICT', 'REGENCY', 'PROVINCE', 'NATIONAL', 'INTERNATIONAL'] as const;
export type AchievementLevel = (typeof ACHIEVEMENT_LEVELS)[number];
export const ACHIEVEMENT_LEVEL_LABELS: Record<AchievementLevel, string> = {
  SCHOOL: 'Sekolah',
  DISTRICT: 'Kecamatan',
  REGENCY: 'Kabupaten/Kota',
  PROVINCE: 'Provinsi',
  NATIONAL: 'Nasional',
  INTERNATIONAL: 'Internasional',
};

export const ACHIEVEMENT_STATUSES = ['SUBMITTED', 'VERIFIED', 'REJECTED'] as const;
export type AchievementStatus = (typeof ACHIEVEMENT_STATUSES)[number];
export const ACHIEVEMENT_STATUS_LABELS: Record<AchievementStatus, string> = { SUBMITTED: 'Menunggu verifikasi', VERIFIED: 'Terverifikasi', REJECTED: 'Ditolak' };

export const AchievementSchema = z.object({
  /** Wajib bila dicatat pembina/koordinator; diabaikan bila siswa mengajukan sendiri. */
  studentId: z.uuid().optional().nullable().or(z.literal('').transform(() => null)),
  extracurricularId: z.uuid().optional().nullable().or(z.literal('').transform(() => null)),
  title: z.string().trim().min(3, { error: 'Nama lomba/kegiatan minimal 3 karakter.' }).max(200),
  level: z.enum(ACHIEVEMENT_LEVELS),
  result: z.string().trim().min(2, { error: 'Isi hasil, mis. Juara 1.' }).max(80),
  organizer: optionalText(150),
  eventDate: isoDate,
});

export const VerifyAchievementSchema = z
  .object({ approve: z.boolean(), note: optionalText(300) })
  .refine((v) => v.approve || !!v.note, { path: ['note'], message: 'Tulis alasan penolakan.' });

export interface AchievementView {
  id: string;
  student: { id: string; fullName: string; nis: string };
  extracurricular: { id: string; name: string } | null;
  title: string;
  level: AchievementLevel;
  result: string;
  organizer: string | null;
  eventDate: string;
  status: AchievementStatus;
  verifyNote: string | null;
  proof: { fileName: string; sizeBytes: number } | null;
  /** Aksi yang boleh dilakukan pengguna saat ini. */
  can: { verify: boolean; uploadProof: boolean };
}
