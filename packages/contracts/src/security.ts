import { z } from 'zod';
import { isoDate } from './common.js';
import { VisitVehicleSchema, type IncidentListItem, type VehicleType } from './security-r4b.js';

// R4a Keamanan kampus (docs/prd-r4a.md, ADR 0009): pos jaga, tamu, izin keluar siswa.

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: 'Format jam HH:MM.' });
const optText = (max: number) => z.string().trim().max(max).optional().nullable();

// ───────────── Pos jaga dan penugasan ─────────────

export const SecurityPostSchema = z.object({ roomId: z.uuid({ error: 'Pilih ruang pos.' }) });
export const SecurityPostStatusSchema = z.object({ isActive: z.boolean() });

export interface GuardShift {
  employeeId: string;
  name: string;
  startTime: string;
  endTime: string;
  /** Tugas sedang berlangsung. */
  current: boolean;
}

export interface SecurityPostView {
  id: string;
  name: string;
  room: { id: string; code: string; name: string };
  building: { id: string; name: string };
  isActive: boolean;
  /** Tugas jaga hari ini di pos ini. */
  shiftsToday: GuardShift[];
  /** Ada petugas yang sedang bertugas. */
  staffedNow: boolean;
}

export interface MyDuty {
  date: string;
  /** Pos tempat saya punya tugas jaga hari ini (beserta jamnya). */
  posts: { id: string; name: string; building: { id: string; name: string }; startTime: string; endTime: string; current: boolean }[];
  /** Gedung yang boleh saya lihat hari ini (semua gedung untuk koordinator). */
  buildingIds: string[];
  /** Gedung tempat saya sedang bertugas sekarang (boleh mengubah data). */
  activeBuildingIds: string[];
  /** Pos yang sedang saya jaga sekarang. */
  activePostIds: string[];
  coordinator: boolean;
}

// ───────────── Tamu dan kunjungan ─────────────

export const VISIT_STATUSES = ['SCHEDULED', 'INSIDE', 'COMPLETED', 'CANCELLED', 'NO_SHOW'] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];
export const VISIT_STATUS_LABELS: Record<VisitStatus, string> = {
  SCHEDULED: 'Dijadwalkan',
  INSIDE: 'Di dalam',
  COMPLETED: 'Selesai',
  CANCELLED: 'Dibatalkan',
  NO_SHOW: 'Tidak datang',
};

const visitorFields = {
  /** Tamu berulang: pakai data yang sudah ada. */
  visitorId: z.uuid().optional().nullable(),
  fullName: z.string().trim().max(120).optional().nullable(),
  organization: optText(120),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+()\- ]{6,20}$/, { error: 'Nomor telepon tidak valid.' })
    .optional()
    .nullable()
    .or(z.literal('').transform(() => null)),
};
const needsVisitor = (v: { visitorId?: string | null; fullName?: string | null }) => !!v.visitorId || (v.fullName?.trim().length ?? 0) >= 3;
const visitorMessage = { path: ['fullName'], message: 'Isi nama tamu (minimal 3 karakter) atau pilih tamu yang pernah datang.' };

const visitFields = {
  ...visitorFields,
  purpose: z.string().trim().min(3, { error: 'Isi tujuan kunjungan.' }).max(200),
  buildingId: z.uuid({ error: 'Pilih gedung tujuan.' }),
  roomId: z.uuid().optional().nullable(),
};

/** Praregistrasi oleh pegawai (pegawai itu menjadi host). */
export const PreregisterVisitSchema = z
  .object({ ...visitFields, date: isoDate, startTime: time, endTime: time.optional().nullable() })
  .refine(needsVisitor, visitorMessage)
  .refine((v) => !v.endTime || v.endTime > v.startTime, { path: ['endTime'], message: 'Jam selesai harus setelah jam datang.' });

/** Tamu datang tanpa praregistrasi: didaftarkan dan langsung check-in di pos. */
export const WalkInVisitSchema = z
  .object({
    ...visitFields,
    hostEmployeeId: z.uuid({ error: 'Pilih pegawai yang dituju.' }),
    postId: z.uuid({ error: 'Pilih pos.' }),
    endTime: time.optional().nullable(),
    badgeNo: optText(20),
    idChecked: z.literal(true, { error: 'Periksa identitas tamu lebih dahulu.' }),
    /** R4b: kendaraan tamu dicatat masuk sekaligus. */
    vehicle: VisitVehicleSchema.optional().nullable(),
  })
  .refine(needsVisitor, visitorMessage);

export const CheckInSchema = z.object({
  postId: z.uuid({ error: 'Pilih pos.' }),
  badgeNo: optText(20),
  idChecked: z.literal(true, { error: 'Periksa identitas tamu lebih dahulu.' }),
  /** R4b: kendaraan tamu dicatat masuk sekaligus. */
  vehicle: VisitVehicleSchema.optional().nullable(),
});

export const CheckOutSchema = z.object({
  postId: z.uuid({ error: 'Pilih pos.' }),
  /** R4b: catat juga kendaraan tamu yang masih di dalam keluar. */
  vehicleExit: z.boolean().default(false),
});

export const CancelVisitSchema = z.object({ reason: z.string().trim().min(3, { error: 'Isi alasan pembatalan.' }).max(200) });

export const VisitQuerySchema = z.object({
  date: isoDate.optional(),
  status: z.enum(VISIT_STATUSES).optional(),
  buildingId: z.uuid().optional(),
});

export const VisitorSearchSchema = z.object({ q: z.string().trim().min(2, { error: 'Ketik minimal 2 huruf.' }).max(60) });

export interface VisitView {
  id: string;
  visitor: { id: string; fullName: string; organization: string | null; phone: string | null };
  host: { id: string; name: string };
  purpose: string;
  building: { id: string; name: string };
  room: { id: string; code: string; name: string } | null;
  date: string;
  startTime: string;
  endTime: string | null;
  status: VisitStatus;
  badgeNo: string | null;
  idChecked: boolean;
  checkIn: { at: string; post: string | null; by: string | null } | null;
  checkOut: { at: string; post: string | null; by: string | null } | null;
  /** Masih di dalam setelah jam rencana selesai + 30 menit, atau sudah lewat hari. */
  overdue: boolean;
  cancelReason: string | null;
  /** R4b: kendaraan tamu yang tertaut (terakhir), bila ada. */
  vehicle: { id: string; plate: string; type: VehicleType; status: 'INSIDE' | 'EXITED' } | null;
}

export interface VisitorMatch {
  id: string;
  fullName: string;
  organization: string | null;
  phone: string | null;
  lastVisitDate: string | null;
}

// ───────────── Izin keluar siswa ─────────────

export const EXIT_PERMIT_STATUSES = ['SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'RELEASED', 'NEEDS_REVIEW', 'EXPIRED'] as const;
export type ExitPermitStatus = (typeof EXIT_PERMIT_STATUSES)[number];
export const EXIT_PERMIT_STATUS_LABELS: Record<ExitPermitStatus, string> = {
  SUBMITTED: 'Diajukan',
  APPROVED: 'Disetujui',
  REJECTED: 'Ditolak',
  CANCELLED: 'Dibatalkan',
  RELEASED: 'Sudah dilepas',
  NEEDS_REVIEW: 'Perlu tinjauan',
  EXPIRED: 'Kedaluwarsa',
};

export const EXIT_REASONS = ['SICK', 'FAMILY', 'APPOINTMENT', 'OTHER'] as const;
export type ExitReason = (typeof EXIT_REASONS)[number];
export const EXIT_REASON_LABELS: Record<ExitReason, string> = {
  SICK: 'Sakit',
  FAMILY: 'Urusan keluarga',
  APPOINTMENT: 'Janji temu (dokter, instansi)',
  OTHER: 'Lainnya',
};

const pickupFields = {
  /** Wali tertaut yang berhak jemput; kosong = penjemput lain (nama dan hubungan wajib). */
  pickupGuardianId: z.uuid().optional().nullable(),
  pickupName: optText(120),
  pickupRelation: optText(60),
};
const hasPickup = (v: { pickupGuardianId?: string | null; pickupName?: string | null; pickupRelation?: string | null }) =>
  !!v.pickupGuardianId || ((v.pickupName?.trim().length ?? 0) >= 3 && (v.pickupRelation?.trim().length ?? 0) >= 2);
const pickupMessage = { path: ['pickupName'], message: 'Pilih penjemput, atau isi nama dan hubungan penjemput lain.' };

export const ExitPermitSchema = z
  .object({
    studentId: z.uuid({ error: 'Pilih siswa.' }),
    date: isoDate,
    plannedTime: time,
    reasonCategory: z.enum(EXIT_REASONS, { error: 'Pilih alasan.' }),
    reasonNote: optText(300),
    ...pickupFields,
    exitPostId: z.uuid().optional().nullable(),
  })
  .refine(hasPickup, pickupMessage);

export const ExitDecisionSchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT']),
    note: optText(300),
    version: z.number().int().positive(),
    /** Saat menyetujui ulang izin yang perlu tinjauan: penjemput diperbarui. */
    ...pickupFields,
  })
  .refine((v) => v.decision === 'APPROVE' || (v.note?.trim().length ?? 0) >= 3, { path: ['note'], message: 'Tuliskan alasan penolakan.' });

export const ReleaseSchema = z.object({
  postId: z.uuid({ error: 'Pilih pos.' }),
  /** Penjemput yang datang dan identitas yang diperiksa, mis. "Ibu Sari, KTP dicek". */
  pickupDescription: z.string().trim().min(3, { error: 'Catat siapa yang menjemput dan identitas yang diperiksa.' }).max(200),
  pickupVerified: z.literal(true, { error: 'Pastikan penjemput sesuai izin.' }),
});

export const PickupMismatchSchema = z.object({
  postId: z.uuid({ error: 'Pilih pos.' }),
  note: z.string().trim().min(5, { error: 'Jelaskan siapa yang datang.' }).max(300),
});

export const CancelExitPermitSchema = z.object({ reason: z.string().trim().min(3, { error: 'Isi alasan pembatalan.' }).max(200) });

export const ExitPermitQuerySchema = z.object({
  status: z.enum(EXIT_PERMIT_STATUSES).optional(),
  date: isoDate.optional(),
  studentId: z.uuid().optional(),
});

export const PickupOptionsQuerySchema = z.object({ studentId: z.uuid() });

export interface PickupOption {
  guardianId: string;
  name: string;
  relationship: string;
}

export interface ExitPermitView {
  id: string;
  student: { id: string; fullName: string; nis: string; classCode: string | null };
  date: string;
  plannedTime: string;
  reasonCategory: ExitReason;
  reasonNote: string | null;
  requestedBy: { name: string; byGuardian: boolean };
  pickup: { guardianId: string | null; name: string; relation: string; viaGuardianLink: boolean };
  exitPost: { id: string; name: string } | null;
  status: ExitPermitStatus;
  decision: { by: string; at: string; note: string | null } | null;
  /** Catatan internal petugas (penjemput tidak sesuai). Tidak tampil di portal wali dan siswa. */
  reviewNote: string | null;
  cancelReason: string | null;
  release: { at: string; post: string; by: string | null; pickupDescription: string | null } | null;
  version: number;
  canDecide: boolean;
  canCancel: boolean;
  createdAt: string;
}

// ───────────── Beranda keamanan ─────────────

export interface SecurityBoard {
  duty: MyDuty;
  inside: VisitView[];
  expected: VisitView[];
  overdue: VisitView[];
  /** Izin disetujui hari ini yang belum dilepas (gedung yang boleh dilihat). */
  exits: ExitPermitView[];
  needsReview: number;
  /** Koordinator: semua pos dan status jaga. */
  posts: SecurityPostView[] | null;
  /** R4b: insiden terbuka di gedung tugas, yang saya laporkan, atau yang saya tangani (FR-34.6). */
  incidents: IncidentListItem[];
  /** R4b: kendaraan tamu/vendor di dalam gedung tugas. */
  vehicles: { inside: number; notExited: number };
}
