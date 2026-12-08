import { z } from 'zod';
import type { ScheduleExceptionKind } from './academics.js';
import { isoDate } from './common.js';

// Jadwal tugas staf (work_shift, architecture_blueprint 05 bagian D). R1: diisi admin per tanggal (ADR 0004).

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: 'Format jam HH:MM.' });

export const WORK_SHIFT_STATUSES = ['SCHEDULED', 'CANCELLED'] as const;
export type WorkShiftStatus = (typeof WORK_SHIFT_STATUSES)[number];
export const WORK_SHIFT_STATUS_LABELS: Record<WorkShiftStatus, string> = { SCHEDULED: 'Terjadwal', CANCELLED: 'Dibatalkan' };

/** Tugas paling lama sekian jam; jam selesai ≤ jam mulai berarti selesai keesokan harinya (FR-35.1). */
export const MAX_SHIFT_HOURS = 16;
export function shiftMinutes(start: string, end: string) {
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return (m(end) - m(start) + 1440) % 1440;
}

export const WorkShiftSchema = z
  .object({
    employeeId: z.uuid({ error: 'Pilih pegawai.' }),
    title: z.string().trim().min(3, { error: 'Nama tugas minimal 3 karakter.' }).max(80),
    date: isoDate,
    startTime: time,
    endTime: time,
    roomId: z.uuid().optional().nullable(),
    note: z.string().trim().max(200).optional().nullable(),
  })
  .refine((v) => v.endTime !== v.startTime && shiftMinutes(v.startTime, v.endTime) <= MAX_SHIFT_HOURS * 60, { path: ['endTime'], message: `Jam selesai harus berbeda dari jam mulai dan tugas paling lama ${MAX_SHIFT_HOURS} jam. Jam selesai lebih awal berarti tugas berakhir keesokan harinya (jaga malam).` });

export const CancelWorkShiftSchema = z.object({ reason: z.string().trim().min(5, { error: 'Jelaskan alasan pembatalan.' }).max(200) });

export const WorkShiftQuerySchema = z
  .object({ from: isoDate, to: isoDate, employeeId: z.uuid().optional() })
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'Tanggal akhir sebelum tanggal awal.' });

export const MyWorkShiftQuerySchema = z.object({ from: isoDate.optional(), to: isoDate.optional() });

export interface WorkShiftView {
  id: string;
  employee: { id: string; fullName: string; position: string };
  title: string;
  /** Tanggal dan jam di zona waktu sekolah. */
  date: string;
  startTime: string;
  endTime: string;
  room: { id: string; code: string; name: string } | null;
  status: WorkShiftStatus;
  note: string | null;
  cancelReason: string | null;
}

export interface WorkShiftOptions {
  employees: { id: string; fullName: string; position: string; isTeacher: boolean }[];
  rooms: { id: string; code: string; name: string }[];
}

// ───────────── R3a: pola kerja, kehadiran pegawai, cuti (PRD R3, ADR 0006) ─────────────

export const WEEKDAY_SHORT_LABELS: Record<number, string> = { 1: 'Sen', 2: 'Sel', 3: 'Rab', 4: 'Kam', 5: 'Jum', 6: 'Sab', 7: 'Min' };

export const WorkScheduleSchema = z
  .object({
    employeeId: z.uuid({ error: 'Pilih pegawai.' }),
    title: z.string().trim().min(3, { error: 'Nama pola minimal 3 karakter.' }).max(80),
    weekdays: z.array(z.number().int().min(1).max(7)).min(1, { error: 'Pilih minimal satu hari kerja.' }).max(7),
    startTime: time,
    endTime: time,
    roomId: z.uuid().optional().nullable(),
    validFrom: isoDate,
  })
  .refine((v) => v.endTime !== v.startTime && shiftMinutes(v.startTime, v.endTime) <= MAX_SHIFT_HOURS * 60, { path: ['endTime'], message: `Jam selesai harus berbeda dari jam mulai dan tugas paling lama ${MAX_SHIFT_HOURS} jam. Jam selesai lebih awal berarti tugas berakhir keesokan harinya (jaga malam).` });

export const EndWorkScheduleSchema = z.object({ validTo: isoDate });

export const GenerateShiftsSchema = z
  .object({ from: isoDate, to: isoDate, employeeId: z.uuid().optional() })
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'Tanggal akhir sebelum tanggal awal.' });

export interface WorkScheduleView {
  id: string;
  employee: { id: string; fullName: string; position: string };
  title: string;
  weekdays: number[];
  startTime: string;
  endTime: string;
  room: { id: string; code: string; name: string } | null;
  validFrom: string;
  validTo: string | null;
  active: boolean;
}

export interface GenerateShiftsResult {
  created: number;
  skipped: { date: string; employee: string; reason: string }[];
}

export const STAFF_ATTENDANCE_STATUSES = ['PENDING', 'PRESENT', 'LATE', 'LEAVE', 'ABSENT'] as const;
export type StaffAttendanceStatus = (typeof STAFF_ATTENDANCE_STATUSES)[number];
export const STAFF_ATTENDANCE_STATUS_LABELS: Record<StaffAttendanceStatus, string> = {
  PENDING: 'Belum ada catatan',
  PRESENT: 'Hadir',
  LATE: 'Terlambat',
  LEAVE: 'Cuti/izin',
  ABSENT: 'Alpa',
};

export const CheckInOutSchema = z.object({ kind: z.enum(['CHECK_IN', 'CHECK_OUT']), idempotencyKey: z.uuid() });

export interface StaffAttendanceDay {
  date: string;
  status: StaffAttendanceStatus;
  checkIn: string | null;
  checkOut: string | null;
  expectedStart: string | null;
  lateMinutes: number;
  corrected: boolean;
  leave: { type: string } | null;
  /** Koreksi yang masih menunggu untuk tanggal ini. */
  pendingCorrection: boolean;
}

export interface MyStaffAttendance {
  employee: boolean;
  today: StaffAttendanceDay | null;
  /** Ada tugas terjadwal hari ini. */
  shiftsToday: { title: string; startTime: string; endTime: string }[];
  /** Jaga malam kemarin yang masih bisa dicatat pulang (FR-35.1). */
  nightShift: { date: string; title: string; startTime: string; endTime: string; checkIn: string; checkOut: string | null } | null;
  month: string;
  days: StaffAttendanceDay[];
  counts: Record<StaffAttendanceStatus, number>;
}

export const MonthQuerySchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: 'Format bulan YYYY-MM.' }).optional() });

export const StaffAttendanceCorrectionSchema = z
  .object({
    date: isoDate,
    checkIn: time.optional().nullable(),
    checkOut: time.optional().nullable(),
    reason: z.string().trim().min(10, { error: 'Jelaskan alasan koreksi (min. 10 karakter).' }).max(500),
  })
  .refine((v) => v.checkIn || v.checkOut, { path: ['checkIn'], message: 'Isi jam masuk dan/atau jam pulang yang benar.' })
  .refine((v) => !v.checkIn || !v.checkOut || v.checkOut !== v.checkIn, { path: ['checkOut'], message: 'Jam pulang tidak boleh sama dengan jam masuk. Jam pulang lebih awal berarti pulang keesokan harinya (jaga malam).' });

export const CorrectionDecisionSchema = z.object({
  approve: z.boolean(),
  note: z.string().trim().max(500).optional().nullable(),
});

export interface StaffAttendanceCorrectionView {
  id: string;
  employee: { id: string; fullName: string; position: string };
  date: string;
  current: { status: StaffAttendanceStatus | null; checkIn: string | null; checkOut: string | null };
  proposed: { checkIn: string | null; checkOut: string | null };
  reason: string;
  decision: 'PENDING' | 'APPROVED' | 'REJECTED';
  decisionNote: string | null;
  createdAt: string;
}

export const StaffDailyQuerySchema = z.object({ date: isoDate.optional() });

export interface StaffDailyRecap {
  date: string;
  counts: Record<StaffAttendanceStatus, number>;
  rows: (StaffAttendanceDay & { employee: { id: string; fullName: string; position: string } })[];
}

// Cuti dan izin

export const LeaveTypeSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{2,20}$/, { error: 'Kode 2–20 huruf/angka.' }),
  name: z.string().trim().min(3).max(60),
  annualQuotaDays: z.number().int().min(0).max(365).nullable(),
  isActive: z.boolean().default(true),
  requiresAttachment: z.boolean().default(false),
});

export interface LeaveTypeView {
  id: string;
  code: string;
  name: string;
  annualQuotaDays: number | null;
  isActive: boolean;
  /** Wajib lampiran bukti sebelum disetujui (mis. sakit → surat dokter). */
  requiresAttachment: boolean;
}

export const LEAVE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];
export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = { PENDING: 'Menunggu', APPROVED: 'Disetujui', REJECTED: 'Ditolak', CANCELLED: 'Dibatalkan' };

export const LeaveRequestSchema = z
  .object({
    leaveTypeId: z.uuid({ error: 'Pilih jenis cuti/izin.' }),
    startDate: isoDate,
    endDate: isoDate,
    reason: z.string().trim().min(5, { error: 'Tulis alasan (min. 5 karakter).' }).max(500),
  })
  .refine((v) => v.endDate >= v.startDate, { path: ['endDate'], message: 'Tanggal selesai sebelum tanggal mulai.' });

export const LeaveDecisionSchema = z.object({ approve: z.boolean(), note: z.string().trim().max(500).optional().nullable() });
export const CancelLeaveSchema = z.object({ reason: z.string().trim().min(5, { error: 'Tulis alasan pembatalan.' }).max(500).optional() });
export const LeaveQuerySchema = z.object({ status: z.enum(LEAVE_STATUSES).optional() });

export interface LeaveBalance {
  type: LeaveTypeView;
  used: number;
  pending: number;
  /** null bila jenis ini tanpa kuota. */
  remaining: number | null;
}

export interface LeaveRequestView {
  id: string;
  employee: { id: string; fullName: string; position: string; isTeacher: boolean };
  type: { id: string; code: string; name: string; requiresAttachment: boolean };
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: LeaveStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  /** Guru: jumlah pertemuan mengajar terjadwal dalam rentang cuti (FR-19.6). */
  affectedLessons: number;
  attachments: LeaveAttachmentView[];
}

export interface LeaveAttachmentView {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface MyLeave {
  employee: boolean;
  academicYear: { id: string; name: string } | null;
  balances: LeaveBalance[];
  requests: LeaveRequestView[];
}

/** Satu pertemuan mengajar guru yang jatuh pada hari cutinya (FR-19.6). */
export interface LeaveCoverageLesson {
  date: string;
  slotId: string;
  startTime: string;
  endTime: string;
  classGroup: { id: string; code: string };
  subject: { code: string; name: string };
  /** Perubahan jadwal R1 yang sudah ditetapkan untuk pertemuan ini, bila ada. */
  change: { id: string; kind: ScheduleExceptionKind; substitute: { id: string; fullName: string } | null } | null;
}

/** Cuti guru (menunggu/disetujui) beserta pertemuan yang perlu guru pengganti, mulai hari ini. */
export interface LeaveCoverage {
  leave: LeaveRequestView;
  lessons: LeaveCoverageLesson[];
  /** Pertemuan yang belum punya perubahan jadwal (belum ada pengganti dan belum ditiadakan). */
  open: number;
}

// Ubah tugas staf terjadwal (pegawai tidak diganti; batalkan lalu buat baru untuk pegawai lain).
export const UpdateWorkShiftSchema = z
  .object({
    title: z.string().trim().min(3, { error: 'Nama tugas minimal 3 karakter.' }).max(80),
    date: isoDate,
    startTime: time,
    endTime: time,
    roomId: z.uuid().optional().nullable().or(z.literal('').transform(() => null)),
    note: z.string().trim().max(200).optional().nullable(),
  })
  .refine((v) => v.endTime !== v.startTime && shiftMinutes(v.startTime, v.endTime) <= MAX_SHIFT_HOURS * 60, { path: ['endTime'], message: `Jam selesai harus berbeda dari jam mulai dan tugas paling lama ${MAX_SHIFT_HOURS} jam. Jam selesai lebih awal berarti tugas berakhir keesokan harinya (jaga malam).` });
