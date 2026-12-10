import { z } from 'zod';
import { isoDate } from './common.js';

// R4c-1 Gerbang dan kartu akses (docs/prd-r4c.md, ADR 0015).

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: 'Format jam HH:MM.' });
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

/** Awalan isi QR kartu akses. */
export const ACCESS_QR_PREFIX = 'ELVARA-AC:';
/** Batas waktu online perangkat (menit) dan pindai ganda (detik), ADR 0015. */
export const DEVICE_ONLINE_MINUTES = 5;
export const DUPLICATE_SCAN_SECONDS = 30;

export const ACCESS_DIRECTIONS = ['IN', 'OUT', 'BOTH'] as const;
export type AccessDirection = (typeof ACCESS_DIRECTIONS)[number];
export const ACCESS_DIRECTION_LABELS: Record<AccessDirection, string> = { IN: 'Masuk', OUT: 'Keluar', BOTH: 'Masuk dan keluar' };
export type ScanDirection = Exclude<AccessDirection, 'BOTH'>;

export const ACCESS_DEVICE_KINDS = ['CARD_READER', 'GATE_BARRIER', 'ALARM_PANEL', 'OTHER'] as const;
export type AccessDeviceKind = (typeof ACCESS_DEVICE_KINDS)[number];
export const ACCESS_DEVICE_KIND_LABELS: Record<AccessDeviceKind, string> = { CARD_READER: 'Pembaca kartu', GATE_BARRIER: 'Palang pintu', ALARM_PANEL: 'Panel alarm', OTHER: 'Lainnya' };

export const CREDENTIAL_STATUSES = ['ACTIVE', 'LOST', 'REVOKED'] as const;
export type CredentialStatus = (typeof CREDENTIAL_STATUSES)[number];
export const CREDENTIAL_STATUS_LABELS: Record<CredentialStatus, string> = { ACTIVE: 'Aktif', LOST: 'Dilaporkan hilang', REVOKED: 'Dicabut' };

export const ACCESS_DECISIONS = ['GRANTED', 'REVOKED', 'EXPIRED', 'UNKNOWN', 'OUT_OF_HOURS', 'CHECK'] as const;
export type AccessDecision = (typeof ACCESS_DECISIONS)[number];
export const ACCESS_DECISION_LABELS: Record<AccessDecision, string> = {
  GRANTED: 'Boleh lewat',
  REVOKED: 'Kartu dicabut',
  EXPIRED: 'Kedaluwarsa',
  UNKNOWN: 'Tidak dikenal',
  OUT_OF_HOURS: 'Di luar jam',
  CHECK: 'Periksa manual',
};

export const ACCESS_SOURCES = ['TABLET', 'DEVICE', 'MANUAL'] as const;
export type AccessSource = (typeof ACCESS_SOURCES)[number];
export const ACCESS_SOURCE_LABELS: Record<AccessSource, string> = { TABLET: 'Tablet pos', DEVICE: 'Perangkat', MANUAL: 'Manual' };

export const ACCESS_SUBJECT_KINDS = ['STUDENT', 'EMPLOYEE'] as const;
export type AccessSubjectKind = (typeof ACCESS_SUBJECT_KINDS)[number];
export const ACCESS_SUBJECT_KIND_LABELS: Record<AccessSubjectKind, string> = { STUDENT: 'Siswa', EMPLOYEE: 'Pegawai' };

export const ACCESS_OUTCOMES = ['ALLOWED', 'DENIED'] as const;
export type AccessOutcome = (typeof ACCESS_OUTCOMES)[number];
export const ACCESS_OUTCOME_LABELS: Record<AccessOutcome, string> = { ALLOWED: 'Diizinkan petugas', DENIED: 'Ditolak petugas' };

export const ACCESS_ANOMALY_KINDS = ['REPEATED_DENIAL', 'REVOKED_USED', 'EXIT_WITHOUT_ENTRY', 'LATE_SYNC', 'CLOCK_SKEW'] as const;
export type AccessAnomalyKind = (typeof ACCESS_ANOMALY_KINDS)[number];
export const ACCESS_ANOMALY_KIND_LABELS: Record<AccessAnomalyKind, string> = {
  REPEATED_DENIAL: 'Ditolak berulang',
  REVOKED_USED: 'Kartu dicabut dipakai',
  EXIT_WITHOUT_ENTRY: 'Keluar tanpa masuk',
  LATE_SYNC: 'Event terlambat diterima',
  CLOCK_SKEW: 'Jam perangkat melenceng',
};

// ───────────── Titik akses dan perangkat (E49) ─────────────

export const AccessPointSchema = z
  .object({
    buildingId: z.uuid({ error: 'Pilih gedung.' }),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2, { error: 'Kode minimal 2 karakter.' })
      .max(20)
      .regex(/^[A-Z0-9-]+$/, { error: 'Kode hanya huruf, angka, dan tanda hubung.' }),
    name: z.string().trim().min(3, { error: 'Nama minimal 3 karakter.' }).max(80),
    direction: z.enum(ACCESS_DIRECTIONS, { error: 'Pilih arah.' }),
    opensAt: time,
    closesAt: time,
    postId: optUuid,
  })
  .refine((v) => v.closesAt > v.opensAt, { path: ['closesAt'], message: 'Jam tutup harus setelah jam buka.' });
export type AccessPointInput = z.infer<typeof AccessPointSchema>;

export const AccessPointUpdateSchema = z
  .object({
    name: z.string().trim().min(3, { error: 'Nama minimal 3 karakter.' }).max(80),
    direction: z.enum(ACCESS_DIRECTIONS, { error: 'Pilih arah.' }),
    opensAt: time,
    closesAt: time,
    postId: optUuid,
    isActive: z.boolean(),
    version,
  })
  .refine((v) => v.closesAt > v.opensAt, { path: ['closesAt'], message: 'Jam tutup harus setelah jam buka.' });

export const AccessDeviceSchema = z.object({
  accessPointId: z.uuid({ error: 'Pilih titik akses.' }),
  name: z.string().trim().min(3, { error: 'Nama minimal 3 karakter.' }).max(80),
  kind: z.enum(ACCESS_DEVICE_KINDS, { error: 'Pilih jenis perangkat.' }),
  deviceRef: optText(80),
});

export interface AccessDeviceView {
  id: string;
  accessPointId: string;
  name: string;
  kind: AccessDeviceKind;
  deviceRef: string | null;
  isActive: boolean;
  online: boolean;
  lastSeenAt: string | null;
  clockSkewSec: number | null;
  secretRotatedAt: string;
}

/** Kunci perangkat: hanya dikembalikan sekali saat dibuat atau diganti. */
export interface DeviceSecretView {
  deviceId: string;
  key: string;
}

export interface AccessPointView {
  id: string;
  code: string;
  name: string;
  building: { id: string; name: string };
  direction: AccessDirection;
  opensAt: string;
  closesAt: string;
  post: { id: string; name: string } | null;
  isActive: boolean;
  version: number;
  devices: AccessDeviceView[];
  eventsToday: number;
}

/** Event dari perangkat (API perangkat). `token` = isi kartu yang dibaca; kosong bila perangkat tidak membaca kartu. */
export const DeviceEventSchema = z.object({
  externalEventId: z.string().trim().min(1).max(100),
  occurredAt: z.iso.datetime({ offset: true, error: 'occurredAt harus ISO 8601.' }),
  direction: z.enum(['IN', 'OUT'], { error: 'direction harus IN atau OUT.' }),
  token: z.string().trim().max(200).optional().nullable(),
});
export type DeviceEventInput = z.infer<typeof DeviceEventSchema>;

export const DeviceHeartbeatSchema = z.object({
  deviceTime: z.iso.datetime({ offset: true, error: 'deviceTime harus ISO 8601.' }),
});

export interface DeviceEventResult {
  eventId: string;
  decision: AccessDecision;
  label: string;
  duplicate: boolean;
}

// ───────────── Kartu akses (E50) ─────────────

export const ISSUE_TARGETS = ['CLASS', 'ALL_EMPLOYEES', 'PEOPLE'] as const;
export const IssueCardsSchema = z
  .object({
    target: z.enum(ISSUE_TARGETS),
    classGroupId: optUuid,
    personIds: z.array(z.uuid()).max(500).optional().default([]),
    /** Terbitkan ulang kartu yang sudah aktif (kartu lama dicabut). Bawaan: hanya yang belum punya kartu aktif. */
    reissue: z.boolean().default(false),
  })
  .refine((v) => v.target !== 'CLASS' || !!v.classGroupId, { path: ['classGroupId'], message: 'Pilih rombel.' })
  .refine((v) => v.target !== 'PEOPLE' || v.personIds.length > 0, { path: ['personIds'], message: 'Pilih minimal satu orang.' });
export type IssueCardsInput = z.infer<typeof IssueCardsSchema>;

export interface IssueCardsResult {
  issued: number;
  reissued: number;
  skipped: number;
}

export const RevokeCardSchema = z.object({
  reason: z.string().trim().min(5, { error: 'Isi alasan (min. 5 karakter).' }).max(300),
});

export const CardQuerySchema = z.object({
  kind: z.enum(ACCESS_SUBJECT_KINDS).default('STUDENT'),
  classGroupId: z.uuid().optional(),
  status: z.enum(['ACTIVE', 'NONE', 'LOST', 'REVOKED']).optional(),
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v ? v : undefined)),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

/** Baris daftar kartu: satu orang dan kartu terakhirnya. */
export interface CardHolderRow {
  personId: string;
  name: string;
  kind: AccessSubjectKind;
  /** Rombel (siswa) atau jabatan (pegawai). */
  unit: string | null;
  card: { id: string; status: CredentialStatus; issuedAt: string; revokeReason: string | null; code: string } | null;
}

/** Kartu untuk dicetak atau ditampilkan pemilik: berisi kode lengkap untuk QR. */
export interface PrintableCard {
  id: string;
  name: string;
  kind: AccessSubjectKind;
  unit: string | null;
  number: string | null;
  code: string;
  qr: string;
  issuedAt: string;
}

export interface MyAccessCard {
  card: (PrintableCard & { status: CredentialStatus }) | null;
  /** Kartu terakhir yang tidak aktif (dicabut/hilang), untuk penjelasan. */
  previous: { status: CredentialStatus; revokedAt: string | null; revokeReason: string | null } | null;
  eligible: boolean;
}

// ───────────── Pemindaian dan event (E51) ─────────────

export const ScanSchema = z.object({
  accessPointId: z.uuid({ error: 'Pilih titik akses.' }),
  direction: z.enum(['IN', 'OUT'], { error: 'Pilih arah.' }),
  /** Isi QR (`ELVARA-AC:…`) atau kode yang diketik (spasi dan tanda hubung diabaikan). */
  code: z.string().trim().min(4, { error: 'Pindai kartu atau ketik kodenya.' }).max(200),
});

export const ManualAccessSchema = z.object({
  accessPointId: z.uuid({ error: 'Pilih titik akses.' }),
  direction: z.enum(['IN', 'OUT'], { error: 'Pilih arah.' }),
  personId: z.uuid({ error: 'Pilih orang.' }),
  reason: z.string().trim().min(5, { error: 'Isi alasan (min. 5 karakter).' }).max(300),
});

export const AccessDecisionSchema = z.object({
  outcome: z.enum(ACCESS_OUTCOMES, { error: 'Pilih izinkan atau tolak.' }),
  note: z.string().trim().min(3, { error: 'Isi catatan (min. 3 karakter).' }).max(300),
});

export interface ScanResult {
  eventId: string;
  decision: AccessDecision;
  label: string;
  reason: string | null;
  duplicate: boolean;
  direction: ScanDirection;
  occurredAt: string;
  person: { name: string; kind: AccessSubjectKind; unit: string | null } | null;
  /** Izin keluar hari ini yang terkait (untuk tautan pelepasan R4a). */
  permit: { id: string; status: string; plannedTime: string } | null;
  review: { outcome: AccessOutcome; note: string } | null;
}

export interface AccessPointOption {
  id: string;
  name: string;
  code: string;
  direction: AccessDirection;
  building: { id: string; name: string };
  opensAt: string;
  closesAt: string;
}

export const ACCESS_LOG_DECISION_FILTERS = ['GRANTED', 'NOT_GRANTED', 'REVIEWED'] as const;
export const AccessLogQuerySchema = z.object({
  date: isoDate.optional(),
  buildingId: z.uuid().optional(),
  accessPointId: z.uuid().optional(),
  direction: z.enum(['IN', 'OUT']).optional(),
  decision: z.enum(ACCESS_DECISIONS).optional(),
  source: z.enum(ACCESS_SOURCES).optional(),
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v ? v : undefined)),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export interface AccessEventRow {
  id: string;
  occurredAt: string;
  receivedAt: string;
  accessPoint: { id: string; code: string; name: string };
  building: string;
  direction: ScanDirection;
  decision: AccessDecision;
  reason: string | null;
  source: AccessSource;
  person: { name: string; kind: AccessSubjectKind; unit: string | null } | null;
  anonymized: boolean;
  review: { outcome: AccessOutcome; note: string; by: string; at: string } | null;
}

export const AnomalyQuerySchema = z.object({
  status: z.enum(['OPEN', 'RESOLVED']).default('OPEN'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export const ResolveAnomalySchema = z.object({
  note: z.string().trim().min(3, { error: 'Isi catatan (min. 3 karakter).' }).max(300),
});

export interface AccessAnomalyRow {
  id: string;
  kind: AccessAnomalyKind;
  detail: string;
  detectedAt: string;
  accessPoint: { code: string; name: string } | null;
  building: string | null;
  device: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolveNote: string | null;
}

/** Perkiraan di dalam kampus per gedung (FR-52.3). */
export interface OccupancyView {
  date: string;
  generatedAt: string;
  buildings: {
    id: string;
    name: string;
    students: number;
    employees: number;
    lastEventAt: string | null;
    offlineDevices: number;
    pointsWithoutReader: number;
  }[];
}

/** Ringkasan R4c untuk beranda (FR-55.1, FR-55.2). */
export interface AccessSummary {
  openAnomalies: number;
  offlineDevices: number;
  eventsToday: number;
  deniedToday: number;
}

export const PersonPickQuerySchema = z.object({
  q: z.string().trim().min(2, { error: 'Ketik minimal 2 huruf.' }).max(100),
});

export interface PersonPick {
  personId: string;
  name: string;
  kind: AccessSubjectKind;
  unit: string | null;
}
