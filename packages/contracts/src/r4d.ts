import { z } from 'zod';
import type { RoleKey } from './auth.js';
import { isoDate } from './common.js';

// R4d Keselamatan siswa, SOS, UKS, konseling (docs/prd-r4d.md, ADR 0012).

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
const idempotencyKey = z.string().min(8).max(80);

export const SAFETY_ATTACHMENT_MAX_MB = 5;
export const SAFETY_ATTACHMENT_MAX_FILES = 5;
/** Target triase bila pelapor menjawab ada bahaya sekarang. */
export const SAFETY_TRIAGE_FAST_MINUTES = 15;
/** SOS belum diakui setelah ini → eskalasi dan nomor bantuan ditampilkan. */
export const SOS_ACK_SECONDS = 120;
export const SAFETY_ACCESS_GRANT_MINUTES = 60;
/** Angka agregat di bawah ini ditampilkan "< 5". */
export const AGGREGATE_MIN_COUNT = 5;

// ───────────── Label ─────────────

export const SAFETY_CATEGORIES = ['BULLYING', 'PHYSICAL', 'VERBAL_THREAT', 'HARASSMENT', 'AREA_SAFETY', 'NEED_TALK', 'OTHER', 'UNSURE'] as const;
export type SafetyCategory = (typeof SAFETY_CATEGORIES)[number];
export const SAFETY_CATEGORY_LABELS: Record<SafetyCategory, string> = {
  BULLYING: 'Perundungan',
  PHYSICAL: 'Kekerasan fisik',
  VERBAL_THREAT: 'Kekerasan verbal atau ancaman',
  HARASSMENT: 'Pelecehan',
  AREA_SAFETY: 'Tempat yang tidak aman',
  NEED_TALK: 'Butuh teman bicara',
  OTHER: 'Lainnya',
  UNSURE: 'Tidak yakin',
};

export const SAFETY_URGENCIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type SafetyUrgency = (typeof SAFETY_URGENCIES)[number];
export const SAFETY_URGENCY_LABELS: Record<SafetyUrgency, string> = { LOW: 'Rendah', MEDIUM: 'Sedang', HIGH: 'Tinggi', CRITICAL: 'Kritis' };

export const SAFETY_IDENTITY_MODES = ['SHOWN', 'HIDDEN'] as const;
export type SafetyIdentityMode = (typeof SAFETY_IDENTITY_MODES)[number];
export const SAFETY_IDENTITY_LABELS: Record<SafetyIdentityMode, string> = {
  SHOWN: 'Tampilkan nama saya kepada tim yang menangani',
  HIDDEN: 'Rahasiakan nama saya; hanya konselor penerima dan penanggung jawab yang tahu',
};

export const SAFETY_CONTACT_MODES = ['APP_ONLY', 'CALL_OK'] as const;
export type SafetyContactMode = (typeof SAFETY_CONTACT_MODES)[number];
export const SAFETY_CONTACT_LABELS: Record<SafetyContactMode, string> = {
  APP_ONLY: 'Hubungi saya hanya lewat aplikasi',
  CALL_OK: 'Boleh memanggil saya ke ruang bimbingan konseling',
};

/** Status yang dilihat pelapor: lebih sederhana dari status internal. */
export const REPORTER_STATUSES = ['RECEIVED', 'HANDLING', 'NEED_INFO', 'DONE'] as const;
export type ReporterStatus = (typeof REPORTER_STATUSES)[number];
export const REPORTER_STATUS_LABELS: Record<ReporterStatus, string> = { RECEIVED: 'Diterima', HANDLING: 'Ditangani', NEED_INFO: 'Perlu informasi', DONE: 'Selesai' };

export const SAFETY_CASE_STATUSES = ['ASSIGNED', 'IN_PROGRESS', 'MONITORING', 'CLOSED'] as const;
export type SafetyCaseStatus = (typeof SAFETY_CASE_STATUSES)[number];
export const SAFETY_CASE_STATUS_LABELS: Record<SafetyCaseStatus, string> = { ASSIGNED: 'Ditugaskan', IN_PROGRESS: 'Ditangani', MONITORING: 'Pemantauan', CLOSED: 'Selesai' };

export const SAFETY_NOTE_KINDS = ['FACT', 'OBSERVATION', 'ACTION', 'CONTACT', 'REFERRAL', 'DECISION'] as const;
export const SAFETY_EVENT_KINDS = [...SAFETY_NOTE_KINDS, 'CORRECTION', 'SYSTEM'] as const;
export type SafetyEventKind = (typeof SAFETY_EVENT_KINDS)[number];
export const SAFETY_EVENT_KIND_LABELS: Record<SafetyEventKind, string> = {
  FACT: 'Fakta yang dilaporkan',
  OBSERVATION: 'Observasi petugas',
  ACTION: 'Tindakan',
  CONTACT: 'Kontak',
  REFERRAL: 'Rujukan',
  DECISION: 'Keputusan',
  CORRECTION: 'Koreksi',
  SYSTEM: 'Sistem',
};

export const EMERGENCY_KINDS = ['MEDICAL', 'DANGER', 'OTHER'] as const;
export type EmergencyKind = (typeof EMERGENCY_KINDS)[number];
export const EMERGENCY_KIND_LABELS: Record<EmergencyKind, string> = { MEDICAL: 'Butuh pertolongan kesehatan', DANGER: 'Saya atau teman dalam bahaya', OTHER: 'Bantuan lain' };

export const EMERGENCY_STATUSES = ['SENT', 'ACKNOWLEDGED', 'RESPONDING', 'RESOLVED', 'CANCELLED'] as const;
export type EmergencyStatus = (typeof EMERGENCY_STATUSES)[number];
export const EMERGENCY_STATUS_LABELS: Record<EmergencyStatus, string> = {
  SENT: 'Terkirim ke sistem',
  ACKNOWLEDGED: 'Diterima petugas',
  RESPONDING: 'Petugas menuju lokasi',
  RESOLVED: 'Selesai',
  CANCELLED: 'Dibatalkan',
};

export const HEALTH_COMPLAINTS = ['ILLNESS', 'MINOR_INJURY', 'SERIOUS_INJURY', 'OTHER'] as const;
export type HealthComplaint = (typeof HEALTH_COMPLAINTS)[number];
export const HEALTH_COMPLAINT_LABELS: Record<HealthComplaint, string> = { ILLNESS: 'Sakit', MINOR_INJURY: 'Cedera ringan', SERIOUS_INJURY: 'Cedera perlu penanganan lanjut', OTHER: 'Lainnya' };

export const HEALTH_OUTCOMES = ['BACK_TO_CLASS', 'REST', 'SENT_HOME', 'REFERRED'] as const;
export type HealthOutcome = (typeof HEALTH_OUTCOMES)[number];
export const HEALTH_OUTCOME_LABELS: Record<HealthOutcome, string> = { BACK_TO_CLASS: 'Kembali ke kelas', REST: 'Istirahat di ruang kesehatan', SENT_HOME: 'Dipulangkan', REFERRED: 'Dirujuk' };
/** Hasil yang otomatis diberitahukan ke wali (D18). */
export const HEALTH_NOTIFY_OUTCOMES: readonly HealthOutcome[] = ['SENT_HOME', 'REFERRED'];

export const COUNSELING_TOPICS = ['PERSONAL', 'LEARNING', 'CAREER', 'SOCIAL', 'FAMILY', 'OTHER'] as const;
export type CounselingTopic = (typeof COUNSELING_TOPICS)[number];
export const COUNSELING_TOPIC_LABELS: Record<CounselingTopic, string> = { PERSONAL: 'Pribadi', LEARNING: 'Belajar', CAREER: 'Karier dan studi lanjut', SOCIAL: 'Teman dan pergaulan', FAMILY: 'Keluarga', OTHER: 'Lainnya' };

export const COUNSELING_REQUEST_STATUSES = ['REQUESTED', 'SCHEDULED', 'DONE', 'DECLINED', 'CANCELLED'] as const;
export type CounselingRequestStatus = (typeof COUNSELING_REQUEST_STATUSES)[number];
export const COUNSELING_REQUEST_STATUS_LABELS: Record<CounselingRequestStatus, string> = { REQUESTED: 'Diminta', SCHEDULED: 'Dijadwalkan', DONE: 'Selesai', DECLINED: 'Ditolak', CANCELLED: 'Dibatalkan' };

export const COUNSELING_APPOINTMENT_STATUSES = ['SCHEDULED', 'DONE', 'NO_SHOW', 'CANCELLED'] as const;
export type CounselingAppointmentStatus = (typeof COUNSELING_APPOINTMENT_STATUSES)[number];
export const COUNSELING_APPOINTMENT_STATUS_LABELS: Record<CounselingAppointmentStatus, string> = { SCHEDULED: 'Terjadwal', DONE: 'Selesai', NO_SHOW: 'Tidak hadir', CANCELLED: 'Dibatalkan' };

// ───────────── Masukan ─────────────

export const SafetySettingSchema = z
  .object({ sosEnabled: z.boolean(), helpContacts: optText(600) })
  .refine((v) => !v.sosEnabled || (v.helpContacts ?? '').length >= 5, { path: ['helpContacts'], message: 'Isi nomor bantuan sebelum menyalakan SOS.' });

export const CreateSafetyReportSchema = z.object({
  category: z.enum(SAFETY_CATEGORIES, { error: 'Pilih jenis kejadian (boleh "Tidak yakin").' }),
  narrative: z.string().trim().min(10, { error: 'Ceritakan apa yang terjadi (minimal 10 karakter).' }).max(4000),
  whenText: optText(120),
  placeText: optText(160),
  dangerNow: z.boolean(),
  identityMode: z.enum(SAFETY_IDENTITY_MODES, { error: 'Pilih cara nama Anda ditampilkan.' }),
  contactMode: z.enum(SAFETY_CONTACT_MODES).default('APP_ONLY'),
  studentId: z.uuid().optional().nullable(),
  mentionEmployeeIds: z.array(z.uuid()).max(5).default([]),
  idempotencyKey,
});

export const SafetyReplySchema = z.object({ body: z.string().trim().min(2, { error: 'Tulis pesan.' }).max(2000) });

export const SafetyTriageSchema = z
  .object({
    version,
    urgency: z.enum(SAFETY_URGENCIES, { error: 'Pilih urgensi.' }),
    triageNote: optText(1000),
    decision: z.enum(['OPEN_CASE', 'OUT_OF_SCOPE']),
    ownerUserId: z.uuid().optional().nullable(),
    outOfScopeReason: optText(500),
  })
  .refine((v) => v.decision !== 'OPEN_CASE' || !!v.ownerUserId, { path: ['ownerUserId'], message: 'Pilih penanggung jawab kasus.' })
  .refine((v) => v.decision !== 'OUT_OF_SCOPE' || (v.outOfScopeReason ?? '').length >= 10, { path: ['outOfScopeReason'], message: 'Tulis alasan dan saran tujuan rujukan (minimal 10 karakter).' });

export const SafetyCaseMemberSchema = z.object({ userId: z.uuid({ error: 'Pilih pegawai.' }), roleLabel: z.string().trim().min(2, { error: 'Tulis peran singkat, mis. "Wali kelas".' }).max(60) });

export const SafetyCaseNoteSchema = z.object({
  kind: z.enum([...SAFETY_NOTE_KINDS, 'CORRECTION'], { error: 'Pilih jenis catatan.' }),
  content: z.string().trim().min(2, { error: 'Tulis catatan.' }).max(4000),
  correctsId: z.uuid().optional().nullable(),
}).refine((v) => v.kind !== 'CORRECTION' || !!v.correctsId, { path: ['correctsId'], message: 'Pilih catatan yang dikoreksi.' });

export const SafetyCaseTaskSchema = z.object({
  title: z.string().trim().min(3, { error: 'Tulis tugas (minimal 3 karakter).' }).max(160),
  assigneeUserId: z.uuid({ error: 'Pilih penanggung jawab tugas.' }),
  dueDate: isoDate,
});

export const SafetyCaseStatusSchema = z
  .object({ version, action: z.enum(['START', 'MONITOR', 'CLOSE', 'REOPEN']), note: optText(2000) })
  .refine((v) => v.action !== 'CLOSE' || (v.note ?? '').length >= 10, { path: ['note'], message: 'Tulis ringkasan penanganan (minimal 10 karakter).' })
  .refine((v) => v.action !== 'REOPEN' || (v.note ?? '').length >= 5, { path: ['note'], message: 'Tulis alasan membuka kembali.' });

export const SafetyChangeOwnerSchema = z.object({ version, ownerUserId: z.uuid({ error: 'Pilih penanggung jawab baru.' }), reason: z.string().trim().min(5, { error: 'Tulis alasan.' }).max(300) });

export const SafetyReporterMessageSchema = z.object({ body: z.string().trim().min(5, { error: 'Tulis pesan (minimal 5 karakter).' }).max(2000), requestsInfo: z.boolean().default(false) });

export const SafetyAccessGrantSchema = z.object({ reason: z.string().trim().min(10, { error: 'Tulis alasan akses darurat (minimal 10 karakter).' }).max(500) });

export const SafetyGuardianNoticeSchema = z.object({ message: z.string().trim().min(20, { error: 'Tulis pesan untuk wali (minimal 20 karakter).' }).max(600) });

export const SafetyReferCounselingSchema = z.object({ topic: z.enum(COUNSELING_TOPICS, { error: 'Pilih topik.' }), preferredText: optText(160) });

export const SafetyAnalyticsQuerySchema = z.object({ from: isoDate.optional(), to: isoDate.optional() });

export const CreateEmergencySchema = z.object({
  kind: z.enum(EMERGENCY_KINDS, { error: 'Pilih jenis bantuan.' }),
  buildingId: z.uuid().optional().nullable(),
  placeText: optText(120),
  note: optText(300),
  drill: z.boolean().default(false),
  idempotencyKey,
}).refine((v) => !!v.buildingId || !!v.placeText, { path: ['placeText'], message: 'Pilih gedung atau tulis tempat Anda.' });

export const EmergencyActionSchema = z
  .object({ version, action: z.enum(['ACK', 'RESPOND', 'RESOLVE']), outcome: optText(500) })
  .refine((v) => v.action !== 'RESOLVE' || (v.outcome ?? '').length >= 5, { path: ['outcome'], message: 'Tulis hasil penanganan.' });

export const HealthVisitSchema = z.object({
  studentId: z.uuid({ error: 'Pilih siswa.' }),
  arrivedTime: time.optional().nullable(),
  complaint: z.enum(HEALTH_COMPLAINTS, { error: 'Pilih jenis keluhan.' }),
  complaintNote: optText(1000),
  actionNote: optText(1000),
});

export const HealthVisitUpdateSchema = z.object({ version, complaintNote: optText(1000), actionNote: optText(1000) });

export const HealthCloseSchema = z.object({
  version,
  outcome: z.enum(HEALTH_OUTCOMES, { error: 'Pilih hasil.' }),
  referralTarget: optText(160),
  actionNote: optText(1000),
  notifyGuardian: z.boolean().default(false),
}).refine((v) => v.outcome !== 'REFERRED' || !!v.referralTarget, { path: ['referralTarget'], message: 'Tulis tujuan rujukan.' });

export const HealthVisitQuerySchema = z.object({ date: isoDate.optional(), studentId: z.uuid().optional() });

export const CounselingRequestSchema = z.object({
  studentId: z.uuid().optional().nullable(),
  topic: z.enum(COUNSELING_TOPICS, { error: 'Pilih topik.' }),
  note: optText(1000),
  preferredText: optText(160),
});

export const CounselingScheduleSchema = z
  .object({ version, date: isoDate, startTime: time, endTime: time, roomId: z.uuid().optional().nullable() })
  .refine((v) => v.endTime > v.startTime, { path: ['endTime'], message: 'Jam selesai harus setelah jam mulai.' });

export const CounselingDeclineSchema = z.object({ version, reason: z.string().trim().min(5, { error: 'Tulis alasan.' }).max(300) });

export const CounselingAppointmentActionSchema = z
  .object({ action: z.enum(['DONE', 'NO_SHOW', 'CANCEL']), reason: optText(300) })
  .refine((v) => v.action !== 'CANCEL' || (v.reason ?? '').length >= 5, { path: ['reason'], message: 'Tulis alasan pembatalan.' });

export const CounselingNoteSchema = z.object({ content: z.string().trim().min(2, { error: 'Tulis catatan.' }).max(8000) });

// ───────────── Tampilan ─────────────

export type MaskedCount = number | '< 5';

export interface SafetySettingView {
  sosEnabled: boolean;
  helpContacts: string | null;
  updatedAt: string | null;
}

export interface SafetyHelp {
  sosEnabled: boolean;
  helpContacts: string | null;
  canSendSos: boolean;
  canSendDrill: boolean;
  canReport: boolean;
  /** Konselor yang membaca laporan, supaya pelapor tahu siapa penerimanya. */
  counselors: string[];
  /** Siswa yang dapat dipilih pelapor (wali: anaknya; siswa: dirinya). */
  students: { id: string; name: string; classCode: string | null }[];
  buildings: { id: string; name: string }[];
}

export interface SafetyEmployeeOption {
  id: string;
  name: string;
  position: string | null;
}

export interface SafetyMessageView {
  id: string;
  fromReporter: boolean;
  authorName: string;
  body: string;
  requestsInfo: boolean;
  createdAt: string;
}

export interface SafetyAttachmentView {
  id: string;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
}

export interface MySafetyReportItem {
  id: string;
  reportNo: string;
  category: SafetyCategory;
  status: ReporterStatus;
  createdAt: string;
}

export interface MySafetyReportDetail extends MySafetyReportItem {
  narrative: string;
  whenText: string | null;
  placeText: string | null;
  dangerNow: boolean;
  identityMode: SafetyIdentityMode;
  contactMode: SafetyContactMode;
  student: string | null;
  handlerName: string | null;
  outOfScopeReason: string | null;
  messages: SafetyMessageView[];
  attachments: SafetyAttachmentView[];
  canAttach: boolean;
  canReply: boolean;
  helpContacts: string | null;
}

export interface SafetyTriageItem {
  id: string;
  reportNo: string;
  category: SafetyCategory;
  dangerNow: boolean;
  createdAt: string;
  triageDueAt: string;
  overdue: boolean;
  reporterRole: RoleKey;
  student: { name: string; classCode: string | null } | null;
  /** Diteruskan ke kepala sekolah karena semua konselor disebut. */
  escalatedToManagement: boolean;
}

export interface SafetyReportForTriage extends SafetyTriageItem {
  version: number;
  narrative: string;
  whenText: string | null;
  placeText: string | null;
  identityMode: SafetyIdentityMode;
  contactMode: SafetyContactMode;
  reporter: { name: string; role: RoleKey };
  mentions: string[];
  incidentNo: string | null;
  attachments: SafetyAttachmentView[];
  status: 'RECEIVED' | 'CASE_OPENED' | 'OUT_OF_SCOPE';
  caseId: string | null;
  ownerOptions: { userId: string; name: string }[];
}

export interface SafetyCaseListItem {
  id: string;
  reportNo: string;
  category: SafetyCategory;
  urgency: SafetyUrgency;
  status: SafetyCaseStatus;
  ownerName: string;
  openedAt: string;
  access: 'OWNER' | 'MEMBER' | 'GRANT';
  openTasks: number;
  overdueTasks: number;
  student: string | null;
}

export interface SafetyCaseDetail {
  id: string;
  reportId: string;
  reportNo: string;
  category: SafetyCategory;
  urgency: SafetyUrgency;
  status: SafetyCaseStatus;
  version: number;
  owner: { userId: string; name: string };
  openedAt: string;
  closedAt: string | null;
  closeSummary: string | null;
  access: 'OWNER' | 'MEMBER' | 'GRANT';
  grantExpiresAt: string | null;
  report: {
    narrative: string;
    whenText: string | null;
    placeText: string | null;
    dangerNow: boolean;
    createdAt: string;
    contactMode: SafetyContactMode;
    identityMode: SafetyIdentityMode;
    /** null bila nama dirahasiakan dari pengguna ini. */
    reporter: { name: string; role: RoleKey } | null;
    student: { id: string; name: string; classCode: string | null } | null;
    mentions: string[];
    incidentNo: string | null;
    triageNote: string | null;
  };
  members: { id: string; userId: string; name: string; roleLabel: string; startAt: string; endAt: string | null }[];
  events: { id: string; kind: SafetyEventKind; content: string; correctsId: string | null; actorName: string; createdAt: string }[];
  tasks: { id: string; title: string; assigneeUserId: string; assigneeName: string; dueDate: string; doneAt: string | null; overdue: boolean }[];
  messages: SafetyMessageView[];
  attachments: SafetyAttachmentView[];
  infoRequested: boolean;
  guardians: { notifiedAt: string | null; recipients: number } | null;
  counselingReferrals: { id: string; status: CounselingRequestStatus; createdAt: string }[];
  can: { owner: boolean; note: boolean; team: boolean; status: boolean; reopen: boolean; message: boolean; tasks: boolean; notifyGuardians: boolean; refer: boolean };
}

export interface EmergencyView {
  id: string;
  requestNo: string;
  kind: EmergencyKind;
  status: EmergencyStatus;
  drill: boolean;
  building: string | null;
  placeText: string | null;
  note: string | null;
  createdAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  respondingAt: string | null;
  closedAt: string | null;
  closedBy: string | null;
  outcome: string | null;
  cancelRequestedAt: string | null;
  escalated: boolean;
  version: number;
  requester: { name: string; role: RoleKey; classCode: string | null } | null;
  events: { action: string; note: string | null; actorName: string | null; createdAt: string }[];
  /** Pengirim: tampilkan nomor bantuan (belum diakui setelah SOS_ACK_SECONDS). */
  showFallback: boolean;
  helpContacts: string | null;
  canRespond: boolean;
  /** SOS milik pengguna ini. */
  mine: boolean;
}

export interface HealthVisitView {
  id: string;
  student: { id: string; name: string; classCode: string | null };
  arrivedAt: string;
  complaint: HealthComplaint;
  complaintNote: string | null;
  actionNote: string | null;
  outcome: HealthOutcome | null;
  referralTarget: string | null;
  leftAt: string | null;
  recordedBy: string;
  guardianNotifiedAt: string | null;
  guardianAccounts: number;
  version: number;
}

export interface HealthStudentOption {
  id: string;
  name: string;
  nis: string | null;
  classCode: string | null;
}

export interface CounselingRequestView {
  id: string;
  student: { id: string; name: string; classCode: string | null };
  requesterName: string;
  requesterRole: RoleKey;
  topic: CounselingTopic;
  /** Hanya untuk konselor. */
  note: string | null;
  preferredText: string | null;
  status: CounselingRequestStatus;
  counselorName: string | null;
  declineReason: string | null;
  fromCase: boolean;
  createdAt: string;
  version: number;
  appointment: { id: string; startsAt: string; endsAt: string; room: string | null; status: CounselingAppointmentStatus; cancelReason: string | null } | null;
  can: { cancel: boolean; schedule: boolean };
}

export interface CounselingAppointmentDetail {
  id: string;
  request: CounselingRequestView;
  startsAt: string;
  endsAt: string;
  room: { id: string; label: string } | null;
  status: CounselingAppointmentStatus;
  cancelReason: string | null;
  /** Semua versi catatan, terbaru dulu; hanya untuk konselor penulis. */
  notes: { versionNo: number; content: string; createdAt: string }[];
  isAuthor: boolean;
}

export interface CounselingOptions {
  students: HealthStudentOption[];
  rooms: { id: string; label: string }[];
}

export interface SafetyAggregate {
  from: string;
  to: string;
  generatedAt: string;
  reports: { total: MaskedCount; byCategory: { category: SafetyCategory; count: MaskedCount }[]; byMonth: { month: string; count: MaskedCount }[]; outOfScope: MaskedCount };
  cases: { open: MaskedCount; closed: MaskedCount; medianTriageMinutes: number | null; triagedInTarget: number | null };
  sos: { total: MaskedCount; medianAckSeconds: number | null; unacknowledgedEscalations: MaskedCount };
  health: { visits: MaskedCount; sentHome: MaskedCount; referred: MaskedCount };
  counseling: { requests: MaskedCount; done: MaskedCount };
}
