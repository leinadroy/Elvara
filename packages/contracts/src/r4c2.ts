import { z } from 'zod';
import { INCIDENT_LEVELS } from './security-r4b.js';

// R4c-2 Alarm, referensi CCTV, dan permintaan rekaman (docs/prd-r4c.md E53–E55, ADR 0016).

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
const optUuid = z
  .union([z.uuid(), z.literal('')])
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));
const version = z.number({ error: 'Versi data tidak ada. Muat ulang halaman.' }).int().min(0);
const reason = (min: number, msg: string) => z.string().trim().min(min, { error: msg }).max(500);

/** Alarm belum diakui selama ini → eskalasi ke kepala sekolah (ADR 0016). */
export const ALARM_ESCALATE_MINUTES = 2;

export const ALARM_KINDS = ['FIRE', 'FORCED_DOOR', 'INTRUDER', 'OTHER'] as const;
export type AlarmKind = (typeof ALARM_KINDS)[number];
export const ALARM_KIND_LABELS: Record<AlarmKind, string> = { FIRE: 'Kebakaran', FORCED_DOOR: 'Pintu dibuka paksa', INTRUDER: 'Penyusup', OTHER: 'Lainnya' };

export const ALARM_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'CLOSED'] as const;
export type AlarmStatus = (typeof ALARM_STATUSES)[number];
export const ALARM_STATUS_LABELS: Record<AlarmStatus, string> = { OPEN: 'Belum diakui', ACKNOWLEDGED: 'Diakui', CLOSED: 'Ditutup' };

export const ALARM_OUTCOMES = ['FALSE_ALARM', 'HANDLED', 'INCIDENT'] as const;
export type AlarmOutcome = (typeof ALARM_OUTCOMES)[number];
export const ALARM_OUTCOME_LABELS: Record<AlarmOutcome, string> = { FALSE_ALARM: 'Alarm palsu', HANDLED: 'Ditangani', INCIDENT: 'Jadi insiden' };

export const ALARM_SOURCE_LABELS: Record<'DEVICE' | 'GUARD', string> = { DEVICE: 'Perangkat', GUARD: 'Petugas' };

/** Alarm dicatat petugas (gedung tugasnya) atau admin (gedung mana pun; boleh uji). */
export const RaiseAlarmSchema = z
  .object({
    kind: z.enum(ALARM_KINDS, { error: 'Pilih jenis alarm.' }),
    buildingId: optUuid,
    accessPointId: optUuid,
    note: optText(500),
    isTest: z.boolean().default(false),
  })
  .refine((v) => !!v.buildingId || !!v.accessPointId, { path: ['buildingId'], message: 'Pilih gedung.' });

/** Alarm dari perangkat (API perangkat, header kunci perangkat). */
export const DeviceAlarmSchema = z.object({
  externalEventId: z.string().trim().min(1).max(100),
  occurredAt: z.iso.datetime({ offset: true, error: 'occurredAt harus ISO 8601.' }),
  kind: z.enum(ALARM_KINDS, { error: `kind harus salah satu dari ${ALARM_KINDS.join(', ')}.` }),
  isTest: z.boolean().default(false),
  note: optText(500),
});

export const CloseAlarmSchema = z.object({
  outcome: z.enum(['FALSE_ALARM', 'HANDLED'], { error: 'Pilih hasil.' }),
  note: reason(3, 'Isi catatan (min. 3 karakter).'),
});

export const AlarmIncidentSchema = z.object({
  level: z.enum(INCIDENT_LEVELS, { error: 'Pilih tingkat.' }),
  title: z.string().trim().min(5, { error: 'Judul minimal 5 karakter.' }).max(120),
  description: z.string().trim().min(10, { error: 'Uraikan kejadian (min. 10 karakter).' }).max(4000),
});

export const AlarmQuerySchema = z.object({
  status: z.enum(['ACTIVE', 'CLOSED']).default('ACTIVE'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export interface AlarmView {
  id: string;
  kind: AlarmKind;
  building: { id: string; name: string };
  accessPoint: { id: string; code: string; name: string } | null;
  device: string | null;
  source: 'DEVICE' | 'GUARD';
  isTest: boolean;
  note: string | null;
  occurredAt: string;
  receivedAt: string;
  reportedBy: string | null;
  status: AlarmStatus;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  escalatedAt: string | null;
  closedAt: string | null;
  closedBy: string | null;
  outcome: AlarmOutcome | null;
  closeNote: string | null;
  incident: { id: string; incidentNo: string } | null;
  /** Hak pengguna atas alarm ini. */
  can: { acknowledge: boolean; close: boolean; incident: boolean };
}

export interface DeviceAlarmResult {
  alarmId: string;
  duplicate: boolean;
}

// ───────────── Kamera ─────────────

export const CAMERA_STATUSES = ['ACTIVE', 'INACTIVE', 'BROKEN'] as const;
export type CameraStatus = (typeof CAMERA_STATUSES)[number];
export const CAMERA_STATUS_LABELS: Record<CameraStatus, string> = { ACTIVE: 'Aktif', INACTIVE: 'Nonaktif', BROKEN: 'Rusak' };

export const CameraSchema = z.object({
  buildingId: z.uuid({ error: 'Pilih gedung.' }),
  roomId: optUuid,
  name: z.string().trim().min(3, { error: 'Nama minimal 3 karakter.' }).max(80),
  coverage: z.string().trim().min(3, { error: 'Isi area yang direkam.' }).max(200),
  operator: z.string().trim().min(3, { error: 'Isi pemilik operasional.' }).max(120),
  systemRef: z.string().trim().min(1, { error: 'Isi kode kamera di sistem CCTV.' }).max(80),
});
export const CameraUpdateSchema = z.object({
  name: z.string().trim().min(3, { error: 'Nama minimal 3 karakter.' }).max(80),
  coverage: z.string().trim().min(3, { error: 'Isi area yang direkam.' }).max(200),
  operator: z.string().trim().min(3, { error: 'Isi pemilik operasional.' }).max(120),
  systemRef: z.string().trim().min(1, { error: 'Isi kode kamera di sistem CCTV.' }).max(80),
  status: z.enum(CAMERA_STATUSES, { error: 'Pilih status.' }),
  version,
});

export interface CameraView {
  id: string;
  name: string;
  building: { id: string; name: string };
  room: { id: string; code: string; name: string } | null;
  coverage: string;
  status: CameraStatus;
  operator: string;
  /** Kosong bagi petugas keamanan. */
  systemRef: string | null;
  version: number;
}

// ───────────── Permintaan rekaman ─────────────

export const FOOTAGE_STATUSES = ['SUBMITTED', 'APPROVED', 'REJECTED', 'SECURED', 'CANCELLED'] as const;
export type FootageStatus = (typeof FOOTAGE_STATUSES)[number];
export const FOOTAGE_STATUS_LABELS: Record<FootageStatus, string> = {
  SUBMITTED: 'Menunggu persetujuan',
  APPROVED: 'Disetujui, belum diamankan',
  REJECTED: 'Ditolak',
  SECURED: 'Rekaman diamankan',
  CANCELLED: 'Dibatalkan',
};
/** Rentang rekaman maksimal (jam). */
export const FOOTAGE_MAX_HOURS = 24;

export const FootageRequestSchema = z
  .object({
    cameraId: z.uuid({ error: 'Pilih kamera.' }),
    fromAt: z.iso.datetime({ offset: true, error: 'Isi waktu mulai.' }),
    toAt: z.iso.datetime({ offset: true, error: 'Isi waktu selesai.' }),
    reason: reason(10, 'Isi alasan (min. 10 karakter).'),
    incidentId: optUuid,
  })
  .refine((v) => Date.parse(v.toAt) > Date.parse(v.fromAt), { path: ['toAt'], message: 'Waktu selesai harus setelah waktu mulai.' })
  .refine((v) => Date.parse(v.toAt) - Date.parse(v.fromAt) <= FOOTAGE_MAX_HOURS * 3600_000, { path: ['toAt'], message: `Rentang maksimal ${FOOTAGE_MAX_HOURS} jam.` });

export const FootageDecisionSchema = z.object({
  version,
  approve: z.boolean(),
  note: reason(5, 'Isi alasan (min. 5 karakter).'),
});
export const FootageSecureSchema = z.object({
  version,
  storageLocation: z.string().trim().min(5, { error: 'Isi lokasi penyimpanan rekaman (min. 5 karakter).' }).max(300),
});
export const FootageCancelSchema = z.object({
  version,
  reason: reason(5, 'Isi alasan (min. 5 karakter).'),
});

export const FootageQuerySchema = z.object({
  status: z.enum([...FOOTAGE_STATUSES, 'OPEN']).optional(),
});

export interface FootageRequestView {
  id: string;
  camera: { id: string; name: string; building: string; systemRef: string | null };
  fromAt: string;
  toAt: string;
  reason: string;
  incident: { id: string; incidentNo: string } | null;
  status: FootageStatus;
  requestedBy: { id: string; name: string };
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  securedBy: string | null;
  securedAt: string | null;
  storageLocation: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  version: number;
  can: { decide: boolean; secure: boolean; cancel: boolean };
}

/** Ringkasan R4c-2 untuk beranda (FR-55.1, FR-55.2). Alarm uji tidak dihitung. */
export interface AlarmSummary {
  openAlarms: number;
  pendingFootage: number;
  approvedFootage: number;
}
