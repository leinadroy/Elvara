import { z } from 'zod';
import { isoDate } from './common.js';

// R4b Insiden keamanan, kendaraan, laporan (docs/prd-r4b.md, ADR 0010).

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: 'Format jam HH:MM.' });
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
const version = z.number({ error: 'Versi data tidak ada. Muat ulang halaman.' }).int().min(0);

// ───────────── Insiden ─────────────

export const INCIDENT_CATEGORIES = ['THEFT', 'VANDALISM', 'INTRUDER', 'VIOLENCE', 'ACCIDENT', 'FIRE_HAZARD', 'DISORDER', 'OTHER'] as const;
export type IncidentCategory = (typeof INCIDENT_CATEGORIES)[number];
export const INCIDENT_CATEGORY_LABELS: Record<IncidentCategory, string> = {
  THEFT: 'Kehilangan/pencurian',
  VANDALISM: 'Kerusakan/vandalisme',
  INTRUDER: 'Orang tidak dikenal/penyusup',
  VIOLENCE: 'Perkelahian/kekerasan',
  ACCIDENT: 'Kecelakaan/cedera',
  FIRE_HAZARD: 'Kebakaran/bahaya',
  DISORDER: 'Gangguan ketertiban',
  OTHER: 'Lainnya',
};

export const INCIDENT_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY'] as const;
export type IncidentLevel = (typeof INCIDENT_LEVELS)[number];
export const INCIDENT_LEVEL_LABELS: Record<IncidentLevel, string> = { LOW: 'Rendah', MEDIUM: 'Sedang', HIGH: 'Tinggi', EMERGENCY: 'Darurat' };
/** Target triase per tingkat (ADR 0010). */
export const INCIDENT_TRIAGE_TARGET_LABELS: Record<IncidentLevel, string> = { LOW: '3 hari sekolah', MEDIUM: '1 hari sekolah', HIGH: '15 menit', EMERGENCY: '15 menit' };

export const INCIDENT_STATUSES = ['REPORTED', 'TRIAGED', 'IN_PROGRESS', 'RESOLVED', 'REOPENED'] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];
export const INCIDENT_STATUS_LABELS: Record<IncidentStatus, string> = {
  REPORTED: 'Dilaporkan',
  TRIAGED: 'Ditriase',
  IN_PROGRESS: 'Ditangani',
  RESOLVED: 'Selesai',
  REOPENED: 'Dibuka kembali',
};
export const OPEN_INCIDENT_STATUSES: readonly IncidentStatus[] = ['REPORTED', 'TRIAGED', 'IN_PROGRESS', 'REOPENED'];

export const INCIDENT_PARTY_KINDS = ['STUDENT', 'EMPLOYEE', 'VISITOR', 'OTHER'] as const;
export type IncidentPartyKind = (typeof INCIDENT_PARTY_KINDS)[number];
export const INCIDENT_PARTY_KIND_LABELS: Record<IncidentPartyKind, string> = { STUDENT: 'Siswa', EMPLOYEE: 'Pegawai', VISITOR: 'Tamu', OTHER: 'Orang lain' };

export const INCIDENT_PARTY_ROLES = ['VICTIM', 'SUSPECT', 'WITNESS', 'INVOLVED'] as const;
export type IncidentPartyRole = (typeof INCIDENT_PARTY_ROLES)[number];
export const INCIDENT_PARTY_ROLE_LABELS: Record<IncidentPartyRole, string> = { VICTIM: 'Korban', SUSPECT: 'Terduga pelaku', WITNESS: 'Saksi', INVOLVED: 'Terlibat' };

/** Batas bukti insiden (ADR 0010). */
export const INCIDENT_ATTACHMENT_MAX_MB = 5;
export const INCIDENT_ATTACHMENT_MAX_FILES = 5;

export const ReportIncidentSchema = z
  .object({
    category: z.enum(INCIDENT_CATEGORIES, { error: 'Pilih kategori.' }),
    level: z.enum(INCIDENT_LEVELS, { error: 'Pilih tingkat.' }),
    /** Waktu kejadian (waktu sekolah). Kosong = sekarang. */
    occurredDate: isoDate.optional().nullable(),
    occurredTime: time.optional().nullable(),
    buildingId: z.uuid().optional().nullable().or(z.literal('').transform(() => null)),
    roomId: z.uuid().optional().nullable().or(z.literal('').transform(() => null)),
    locationNote: optText(120),
    title: z.string().trim().min(5, { error: 'Judul minimal 5 karakter.' }).max(120),
    description: z.string().trim().min(10, { error: 'Uraikan kejadian (min. 10 karakter).' }).max(4000),
    initialAction: optText(2000),
    referral: z.boolean().default(false),
  })
  .refine((v) => !!v.buildingId || !!v.locationNote, { path: ['locationNote'], message: 'Pilih gedung atau isi keterangan lokasi.' })
  .refine((v) => !v.roomId || !!v.buildingId, { path: ['roomId'], message: 'Pilih gedung lebih dahulu.' })
  .refine((v) => !v.occurredTime || !!v.occurredDate, { path: ['occurredDate'], message: 'Isi tanggal kejadian.' });

export const IncidentQuerySchema = z.object({
  /** OPEN = semua status yang belum selesai. */
  status: z.enum([...INCIDENT_STATUSES, 'OPEN']).optional(),
  level: z.enum(INCIDENT_LEVELS).optional(),
  category: z.enum(INCIDENT_CATEGORIES).optional(),
  buildingId: z.uuid().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  /** Lewat target triase. */
  overdue: z.enum(['1']).optional(),
  referral: z.enum(['1']).optional(),
});

export const TriageIncidentSchema = z.object({
  version,
  level: z.enum(INCIDENT_LEVELS, { error: 'Pilih tingkat akhir.' }),
  handlerUserId: z.uuid({ error: 'Pilih penangan.' }),
  note: optText(1000),
});
export const IncidentNoteSchema = z.object({ version, note: z.string().trim().min(3, { error: 'Isi catatan tindakan.' }).max(2000) });
export const ResolveIncidentSchema = z.object({ version, summary: z.string().trim().min(10, { error: 'Isi ringkasan tindakan (min. 10 karakter).' }).max(2000) });
export const ReopenIncidentSchema = z.object({ version, reason: z.string().trim().min(5, { error: 'Isi alasan membuka kembali.' }).max(500) });
export const IncidentReferralSchema = z
  .object({ version, referral: z.boolean(), reason: optText(500) })
  .refine((v) => v.referral || (v.reason?.length ?? 0) >= 5, { path: ['reason'], message: 'Isi alasan mencabut tanda rujukan.' });
export const IncidentPartySchema = z
  .object({
    kind: z.enum(INCIDENT_PARTY_KINDS, { error: 'Pilih jenis pihak.' }),
    role: z.enum(INCIDENT_PARTY_ROLES, { error: 'Pilih peran.' }),
    studentId: z.uuid().optional().nullable(),
    employeeId: z.uuid().optional().nullable(),
    visitId: z.uuid().optional().nullable(),
    name: optText(120),
    note: optText(300),
  })
  .refine((v) => (v.kind === 'STUDENT' ? !!v.studentId : true), { path: ['studentId'], message: 'Pilih siswa.' })
  .refine((v) => (v.kind === 'EMPLOYEE' ? !!v.employeeId : true), { path: ['employeeId'], message: 'Pilih pegawai.' })
  .refine((v) => (v.kind === 'VISITOR' ? !!v.visitId : true), { path: ['visitId'], message: 'Pilih kunjungan tamu.' })
  .refine((v) => (v.kind === 'OTHER' ? (v.name?.length ?? 0) >= 2 : true), { path: ['name'], message: 'Isi nama.' });
export const IncidentTicketSchema = z.object({ version, roomId: z.uuid({ error: 'Pilih ruang untuk tiket perbaikan.' }).optional().nullable() });
export const PartyPickQuerySchema = z.object({ kind: z.enum(['STUDENT', 'EMPLOYEE', 'VISITOR']), q: z.string().trim().max(60).optional() });

export interface IncidentListItem {
  id: string;
  incidentNo: string;
  category: IncidentCategory;
  level: IncidentLevel;
  status: IncidentStatus;
  occurredAt: string;
  reportedAt: string;
  building: { id: string; name: string } | null;
  room: { id: string; code: string; name: string } | null;
  locationNote: string | null;
  /** Null bila dibatasi tanda rujukan. */
  title: string | null;
  referral: boolean;
  reporter: string;
  handler: { userId: string; name: string } | null;
  triageDueAt: string;
  /** Belum ditriase dan sudah lewat target. */
  overdue: boolean;
  /** Uraian, pihak, dan bukti tidak boleh dibaca pengguna ini (tanda rujukan). */
  restricted: boolean;
}

export interface IncidentPartyView {
  id: string;
  kind: IncidentPartyKind;
  role: IncidentPartyRole;
  name: string;
  /** Kelas siswa / jabatan pegawai / instansi tamu. */
  detail: string | null;
  note: string | null;
  /** Pihak siswa: pemberitahuan ke wali (sekali per pihak). */
  guardians: { notifiedAt: string | null; notifiedBy: string | null; message: string | null; canNotify: boolean; /** Jumlah akun wali penerima; null bila bukan koordinator atau sudah diberi tahu. */ recipients: number | null } | null;
}

/** Koordinator memberi tahu wali siswa yang terlibat; pesannya ditulis sendiri (tanpa uraian insiden). */
export const NotifyIncidentGuardiansSchema = z.object({
  message: z.string().trim().min(20, { error: 'Tulis pesan untuk wali (minimal 20 karakter).' }).max(600),
});

export interface IncidentAttachmentView {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: string;
}

export interface IncidentEventView {
  id: string;
  action: string;
  fromStatus: IncidentStatus | null;
  toStatus: IncidentStatus | null;
  /** Null bila dibatasi tanda rujukan. */
  note: string | null;
  actor: string;
  at: string;
}

export interface IncidentDetail extends IncidentListItem {
  version: number;
  description: string | null;
  initialAction: string | null;
  resolutionSummary: string | null;
  triagedAt: string | null;
  resolvedAt: string | null;
  parties: IncidentPartyView[] | null;
  attachments: IncidentAttachmentView[] | null;
  events: IncidentEventView[];
  maintenanceTicket: { id: string; ticketNo: string; status: string } | null;
  /** Alarm asal insiden (R4c-2). */
  alarm: { id: string; kind: string; occurredAt: string } | null;
  can: { note: boolean; triage: boolean; resolve: boolean; reopen: boolean; referral: boolean; parties: boolean; attachments: boolean; ticket: boolean; /** Minta rekaman CCTV untuk insiden ini (R4c-2). */ footage: boolean };
}

// ───────────── Kendaraan dan parkir ─────────────

export const VEHICLE_TYPES = ['MOTORCYCLE', 'CAR', 'TRUCK', 'OTHER'] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];
export const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = { MOTORCYCLE: 'Motor', CAR: 'Mobil', TRUCK: 'Truk/boks', OTHER: 'Lainnya' };

export const VEHICLE_CATEGORIES = ['GUEST', 'VENDOR', 'OTHER'] as const;
export type VehicleCategory = (typeof VEHICLE_CATEGORIES)[number];
export const VEHICLE_CATEGORY_LABELS: Record<VehicleCategory, string> = { GUEST: 'Tamu', VENDOR: 'Vendor/pengiriman', OTHER: 'Lainnya' };

/** Nomor polisi untuk pencarian: huruf besar tanpa spasi dan tanda baca. */
export const normalizePlate = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

export const plateSchema = z
  .string()
  .trim()
  .max(15, { error: 'Nomor polisi terlalu panjang.' })
  .transform((s) => s.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim())
  .refine((s) => /[A-Z]/.test(s) && /[0-9]/.test(s) && normalizePlate(s).length >= 3, { error: 'Nomor polisi tidak valid (mis. B 1234 XYZ).' });

const capacity = z.number().int().min(1, { error: 'Kapasitas minimal 1.' }).max(5000).optional().nullable();
export const ParkingAreaSchema = z.object({
  buildingId: z.uuid({ error: 'Pilih gedung.' }),
  name: z.string().trim().min(2, { error: 'Isi nama area.' }).max(80),
  capacity,
});
export const ParkingAreaUpdateSchema = z.object({
  name: z.string().trim().min(2, { error: 'Isi nama area.' }).max(80).optional(),
  capacity,
  isActive: z.boolean().optional(),
});

/** Kendaraan tamu yang ditambahkan di form check-in/datang langsung (FR-32.2). */
export const VisitVehicleSchema = z.object({
  plate: plateSchema,
  type: z.enum(VEHICLE_TYPES, { error: 'Pilih jenis kendaraan.' }),
  driverName: optText(120),
  parkingAreaId: z.uuid().optional().nullable().or(z.literal('').transform(() => null)),
});

export const VehicleEntrySchema = VisitVehicleSchema.extend({
  postId: z.uuid({ error: 'Pilih pos.' }),
  category: z.enum(VEHICLE_CATEGORIES, { error: 'Pilih kategori.' }),
  purpose: optText(200),
  visitId: z.uuid().optional().nullable(),
});
export const VehicleExitSchema = z.object({ postId: z.uuid({ error: 'Pilih pos.' }) });
export const VehicleQuerySchema = z.object({ buildingId: z.uuid().optional() });
export const PlateLookupSchema = z.object({ plate: z.string().trim().min(2, { error: 'Ketik minimal 2 karakter.' }).max(15) });
export const OwnVehicleSchema = z.object({ plate: plateSchema, type: z.enum(VEHICLE_TYPES, { error: 'Pilih jenis kendaraan.' }) });
export const EmployeeVehicleSchema = OwnVehicleSchema.extend({ employeeId: z.uuid({ error: 'Pilih pegawai.' }) });

export interface ParkingAreaView {
  id: string;
  name: string;
  building: { id: string; name: string };
  capacity: number | null;
  isActive: boolean;
  /** Kendaraan tamu/vendor yang tercatat di dalam (perkiraan). */
  occupied: number;
}

export interface VehicleVisitView {
  id: string;
  plate: string;
  type: VehicleType;
  category: VehicleCategory;
  driverName: string | null;
  purpose: string | null;
  building: { id: string; name: string };
  parkingArea: { id: string; name: string } | null;
  visit: { id: string; visitorName: string } | null;
  status: 'INSIDE' | 'EXITED';
  entry: { at: string; post: string | null; by: string | null };
  exit: { at: string; post: string | null; by: string | null } | null;
  /** Masuk antrean belum keluar (pos sudah tutup). */
  notExited: boolean;
}

export interface PlateLookupResult {
  plate: string;
  /** Kendaraan pegawai terdaftar: hanya nama pemilik dan jenis (FR-32.6). */
  employee: { ownerName: string; type: VehicleType } | null;
  /** R3d: kendaraan antar-jemput sekolah (ADR 0011). */
  schoolVehicle: { label: string; type: VehicleType } | null;
  /** Kunjungan kendaraan tamu/vendor terakhir, untuk mengisi ulang form. */
  lastVisit: { plate: string; type: VehicleType; category: VehicleCategory; driverName: string | null; date: string } | null;
  inside: boolean;
}

export interface OwnVehicleView {
  id: string;
  plate: string;
  type: VehicleType;
  owner: { employeeId: string; name: string } | null;
  createdAt: string;
}

export interface VehicleBoard {
  inside: VehicleVisitView[];
  notExited: VehicleVisitView[];
  areas: ParkingAreaView[];
}

// ───────────── Laporan keamanan ─────────────

export const SecurityReportQuerySchema = z
  .object({ from: isoDate, to: isoDate, buildingId: z.uuid().optional() })
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'Tanggal akhir harus setelah tanggal awal.' })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= 366, { path: ['to'], message: 'Periode laporan maksimal 1 tahun.' });

export const SECURITY_EXPORT_KINDS = ['visits', 'exit-permits', 'vehicles', 'incidents', 'access-events'] as const;
export type SecurityExportKind = (typeof SECURITY_EXPORT_KINDS)[number];
export const SECURITY_EXPORT_LABELS: Record<SecurityExportKind, string> = { visits: 'Kunjungan tamu', 'exit-permits': 'Izin keluar', vehicles: 'Kendaraan', incidents: 'Ringkasan insiden', 'access-events': 'Log gerbang' };

export const SecurityExportSchema = z
  .object({
    kind: z.enum(SECURITY_EXPORT_KINDS),
    from: isoDate,
    to: isoDate,
    buildingId: z.uuid().optional().nullable(),
    includeIdentity: z.boolean().default(false),
    reason: optText(300),
  })
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'Tanggal akhir harus setelah tanggal awal.' })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= 366, { path: ['to'], message: 'Periode maksimal 1 tahun.' })
  .refine((v) => !v.includeIdentity || (v.reason?.length ?? 0) >= 10, { path: ['reason'], message: 'Isi alasan menyertakan identitas (min. 10 karakter).' });

export interface ReportFigure {
  key: string;
  label: string;
  value: number | string | null;
  /** Definisi angka (FR-8.8). */
  definition: string;
  /** Daftar asal angka, bila ada. */
  href: string | null;
}

export interface ReportSection {
  key: 'visits' | 'permits' | 'vehicles' | 'incidents' | 'response' | 'gates';
  title: string;
  /** Sumber data (FR-8.8). */
  source: string;
  figures: ReportFigure[];
  table: { caption: string; columns: string[]; rows: (string | number)[][] } | null;
}

export interface SecurityReport {
  from: string;
  to: string;
  building: { id: string; name: string } | null;
  generatedAt: string;
  sections: ReportSection[];
  /** Insiden bertanda rujukan: hanya dihitung per kategori. */
  referralNote: string | null;
}
