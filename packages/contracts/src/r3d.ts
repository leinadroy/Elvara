import { z } from 'zod';
import { isoDate } from './common.js';
import { plateSchema, VEHICLE_TYPES, type VehicleType } from './security-r4b.js';

const optFee = z.preprocess(
  (v) => (v === '' || v === undefined ? null : v),
  z.coerce.number({ error: 'Isi tarif dalam rupiah.' }).int({ error: 'Tarif harus rupiah bulat.' }).min(1, { error: 'Tarif harus lebih dari 0.' }).max(100_000_000).nullable(),
);

// R3d-1 Kantin dan antar-jemput (docs/prd-r3d.md, ADR 0011).

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: 'Format jam HH:MM.' });
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
const optUuid = z.uuid().optional().nullable().or(z.literal('').transform(() => null));
const version = z.number({ error: 'Versi data tidak ada. Muat ulang halaman.' }).int().min(0);
const reason = (label = 'alasan') => z.string().trim().min(3, { error: `Isi ${label} (minimal 3 karakter).` }).max(300);

// ───────────── Kantin ─────────────

export const MENU_CATEGORIES = ['FOOD', 'DRINK', 'SNACK'] as const;
export type MenuCategory = (typeof MENU_CATEGORIES)[number];
export const MENU_CATEGORY_LABELS: Record<MenuCategory, string> = { FOOD: 'Makanan', DRINK: 'Minuman', SNACK: 'Camilan' };

export const ALLERGENS = ['PEANUT', 'MILK', 'EGG', 'GLUTEN', 'SEAFOOD', 'SOY'] as const;
export type Allergen = (typeof ALLERGENS)[number];
export const ALLERGEN_LABELS: Record<Allergen, string> = { PEANUT: 'Kacang', MILK: 'Susu', EGG: 'Telur', GLUTEN: 'Gandum/gluten', SEAFOOD: 'Makanan laut', SOY: 'Kedelai' };

export const MENU_ITEM_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'HIDDEN'] as const;
export type MenuItemStatus = (typeof MENU_ITEM_STATUSES)[number];
export const MENU_ITEM_STATUS_LABELS: Record<MenuItemStatus, string> = { PENDING: 'Menunggu persetujuan', APPROVED: 'Tampil', REJECTED: 'Ditolak', HIDDEN: 'Disembunyikan' };

export const CANTEEN_ORDER_STATUSES = ['PLACED', 'READY', 'PICKED_UP', 'CANCELLED', 'NOT_PICKED_UP'] as const;
export type CanteenOrderStatus = (typeof CANTEEN_ORDER_STATUSES)[number];
export const CANTEEN_ORDER_STATUS_LABELS: Record<CanteenOrderStatus, string> = {
  PLACED: 'Dipesan',
  READY: 'Siap diambil',
  PICKED_UP: 'Diambil',
  CANCELLED: 'Dibatalkan',
  NOT_PICKED_UP: 'Tidak diambil',
};

/** Batas per pesanan (ADR 0011). */
export const CANTEEN_MAX_ITEMS = 5;

export const TenantSchema = z
  .object({
    name: z.string().trim().min(2, { error: 'Isi nama kios.' }).max(80),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{1,3}$/, { error: 'Kode 1–3 huruf, mis. A.' }),
    location: optText(120),
    contactName: optText(80),
    contactPhone: optText(30),
    contractFrom: isoDate,
    contractUntil: isoDate.optional().nullable().or(z.literal('').transform(() => null)),
    isActive: z.boolean().default(true),
  })
  .refine((v) => !v.contractUntil || v.contractUntil >= v.contractFrom, { error: 'Akhir kerja sama tidak boleh sebelum awalnya.', path: ['contractUntil'] });

export const TenantMemberSchema = z.object({
  fullName: z.string().trim().min(2, { error: 'Isi nama pengelola.' }).max(120),
  email: z.email({ error: 'Email tidak valid.' }).trim().toLowerCase(),
  phone: optText(30),
});

export const MenuItemSchema = z.object({
  /** Wajib untuk koordinator; akun kantin selalu memakai tenantnya sendiri. */
  tenantId: optUuid,
  name: z.string().trim().min(2, { error: 'Isi nama menu.' }).max(80),
  category: z.enum(MENU_CATEGORIES, { error: 'Pilih kategori.' }),
  description: optText(200),
  allergens: z.array(z.enum(ALLERGENS)).max(ALLERGENS.length).default([]),
  price: z.number({ error: 'Isi harga.' }).int().min(0, { error: 'Harga tidak boleh negatif.' }).max(1_000_000),
  version: version.optional(),
});

export const MenuDecisionSchema = z
  .object({ decision: z.enum(['APPROVE', 'REJECT', 'HIDE', 'SHOW']), note: optText(300) })
  .refine((v) => !(v.decision === 'REJECT' || v.decision === 'HIDE') || (v.note && v.note.length >= 3), { error: 'Isi alasan (minimal 3 karakter).', path: ['note'] });

export const SoldOutSchema = z.object({ soldOut: z.boolean() });

export const PickupWindowSchema = z
  .object({
    name: z.string().trim().min(2, { error: 'Isi nama jendela.' }).max(40),
    orderCutoff: time,
    pickupStart: time,
    pickupEnd: time,
    isActive: z.boolean().default(true),
  })
  .refine((v) => v.orderCutoff <= v.pickupStart, { error: 'Batas pesan harus sebelum jam ambil.', path: ['orderCutoff'] })
  .refine((v) => v.pickupStart < v.pickupEnd, { error: 'Jam ambil selesai harus sesudah jam mulai.', path: ['pickupEnd'] });

export const PlaceOrderSchema = z.object({
  /** Wajib bila wali punya lebih dari satu anak. */
  studentId: optUuid,
  tenantId: z.uuid({ error: 'Pilih kios.' }),
  windowId: z.uuid({ error: 'Pilih jam ambil.' }),
  lines: z
    .array(z.object({ menuItemId: z.uuid(), quantity: z.number().int().min(1).max(CANTEEN_MAX_ITEMS) }))
    .min(1, { error: 'Pilih minimal satu menu.' })
    .refine((ls) => ls.reduce((s, l) => s + l.quantity, 0) <= CANTEEN_MAX_ITEMS, { error: `Maksimal ${CANTEEN_MAX_ITEMS} item per pesanan.` })
    .refine((ls) => new Set(ls.map((l) => l.menuItemId)).size === ls.length, { error: 'Menu yang sama cukup sekali dengan jumlahnya.' }),
  /** CASH: tunai di kios. WALLET: dipotong dari saldo kantin (R3d-2, ADR 0014). */
  paymentMethod: z.enum(['CASH', 'WALLET']).default('CASH'),
  idempotencyKey: z.string().min(8).max(64),
});

export type CanteenPaymentMethod = 'CASH' | 'WALLET';
export const CANTEEN_PAYMENT_LABELS: Record<CanteenPaymentMethod, string> = { CASH: 'Tunai di kios', WALLET: 'Saldo kantin' };

export const CancelOrderSchema = z.object({ reason: optText(300) });
export const OrderProgressSchema = z.object({ status: z.enum(['READY', 'PICKED_UP']) });

export const CanteenQueueQuerySchema = z.object({ date: isoDate.optional(), windowId: z.uuid().optional(), tenantId: z.uuid().optional() });
export const CanteenRecapQuerySchema = z.object({ from: isoDate.optional(), to: isoDate.optional(), tenantId: z.uuid().optional() });
export const CanteenItemsQuerySchema = z.object({ tenantId: z.uuid().optional(), status: z.enum(MENU_ITEM_STATUSES).optional() });

export interface TenantView {
  id: string;
  name: string;
  code: string;
  location: string | null;
  contactName: string | null;
  contactPhone: string | null;
  contractFrom: string;
  contractUntil: string | null;
  isActive: boolean;
  /** Aktif dan hari ini di dalam masa kerja sama. */
  activeToday: boolean;
  members: { id: string; personId: string; fullName: string; email: string | null; isActive: boolean; account: 'ACTIVE' | 'INVITED' | 'NONE' }[];
  counts: { approved: number; pending: number };
}

export interface MenuItemView {
  id: string;
  tenant: { id: string; name: string; code: string };
  name: string;
  category: MenuCategory;
  description: string | null;
  allergens: Allergen[];
  price: number;
  status: MenuItemStatus;
  statusNote: string | null;
  soldOutToday: boolean;
  /** URL foto menu (relatif ke web, mis. /api/v1/canteen/menu-photos/:id?v=3) atau null. */
  photoUrl: string | null;
  version: number;
}

/** Foto menu: JPG/PNG, maksimal 2 MB. */
export const MENU_PHOTO_MAX_MB = 2;

export interface PickupWindowView {
  id: string;
  name: string;
  orderCutoff: string;
  pickupStart: string;
  pickupEnd: string;
  isActive: boolean;
}

export interface TodayMenu {
  date: string;
  isSchoolDay: boolean;
  /** Jendela aktif, dengan tanda masih bisa dipesan (sebelum batas). */
  windows: (PickupWindowView & { open: boolean })[];
  tenants: { id: string; name: string; code: string; location: string | null; items: MenuItemView[] }[];
}

export interface CanteenOrderView {
  id: string;
  number: string;
  tenant: { id: string; name: string; code: string };
  student: { id: string; fullName: string; classGroup: string | null };
  date: string;
  window: { id: string; name: string; pickupStart: string; pickupEnd: string };
  status: CanteenOrderStatus;
  total: number;
  lines: { name: string; unitPrice: number; quantity: number }[];
  cancelReason: string | null;
  paymentMethod: CanteenPaymentMethod;
  /** Dipesan oleh wali (bukan siswa sendiri). */
  byGuardian: boolean;
  canCancel: boolean;
  createdAt: string;
}

export interface MyCanteen {
  student: { id: string; fullName: string };
  menu: TodayMenu;
  orders: CanteenOrderView[];
  /** Saldo kantin; null bila pengguna tidak berhak memakainya (wali tanpa akses keuangan). */
  wallet: { balance: number; dailyLimit: number | null; spentToday: number; limitApplies: boolean } | null;
}

export interface CanteenQueue {
  date: string;
  tenant: { id: string; name: string; code: string };
  windows: PickupWindowView[];
  window: PickupWindowView | null;
  orders: CanteenOrderView[];
  counts: Record<CanteenOrderStatus, number>;
}

export interface CanteenRecap {
  from: string;
  to: string;
  tenant: { id: string; name: string } | null;
  generatedAt: string;
  figures: { key: string; label: string; value: number; unit?: 'Rp'; definition: string }[];
  topItems: { name: string; quantity: number }[];
  daily: { date: string; orders: number; pickedUp: number; notPickedUp: number; cancelled: number }[];
}

/** Konteks akun kantin. */
export interface MyCanteenTenant {
  tenant: { id: string; name: string; code: string; location: string | null; contractFrom: string; contractUntil: string | null } | null;
  /** Alasan bila akun tidak aktif (tenant nonaktif, masa kerja sama habis). */
  inactiveReason: string | null;
}

// ───────────── Antar-jemput ─────────────

export const TRIP_DIRECTIONS = ['MORNING', 'AFTERNOON'] as const;
export type TripDirection = (typeof TRIP_DIRECTIONS)[number];
export const ENROLLMENT_DIRECTIONS = ['MORNING', 'AFTERNOON', 'BOTH'] as const;
export type EnrollmentDirection = (typeof ENROLLMENT_DIRECTIONS)[number];
export const DIRECTION_LABELS: Record<EnrollmentDirection, string> = { MORNING: 'Pagi (berangkat)', AFTERNOON: 'Pulang', BOTH: 'Pagi dan pulang' };
export const TRIP_DIRECTION_LABELS: Record<TripDirection, string> = { MORNING: 'Pagi', AFTERNOON: 'Pulang' };

export const TRANSPORT_ENROLLMENT_STATUSES = ['APPLIED', 'ACCEPTED', 'WAITLISTED', 'REJECTED', 'ENDED', 'CANCELLED'] as const;
export type TransportEnrollmentStatus = (typeof TRANSPORT_ENROLLMENT_STATUSES)[number];
export const TRANSPORT_ENROLLMENT_STATUS_LABELS: Record<TransportEnrollmentStatus, string> = {
  APPLIED: 'Menunggu persetujuan',
  ACCEPTED: 'Disetujui',
  WAITLISTED: 'Daftar tunggu',
  REJECTED: 'Ditolak',
  ENDED: 'Berhenti',
  CANCELLED: 'Dibatalkan',
};
export const ACTIVE_ENROLLMENT_STATUSES: readonly TransportEnrollmentStatus[] = ['APPLIED', 'ACCEPTED', 'WAITLISTED'];

export const TRIP_STATUSES = ['SCHEDULED', 'DEPARTED', 'COMPLETED', 'CANCELLED'] as const;
export type TripStatus = (typeof TRIP_STATUSES)[number];
export const TRIP_STATUS_LABELS: Record<TripStatus, string> = { SCHEDULED: 'Dijadwalkan', DEPARTED: 'Berjalan', COMPLETED: 'Selesai', CANCELLED: 'Dibatalkan' };

export const RIDER_STATUSES = ['SCHEDULED', 'BOARDED', 'ALIGHTED', 'NOT_BOARDED', 'SKIPPED', 'REMOVED'] as const;
export type RiderStatus = (typeof RIDER_STATUSES)[number];
export const RIDER_STATUS_LABELS: Record<RiderStatus, string> = {
  SCHEDULED: 'Dijadwalkan',
  BOARDED: 'Naik',
  ALIGHTED: 'Turun',
  NOT_BOARDED: 'Tidak naik',
  SKIPPED: 'Tidak ikut',
  REMOVED: 'Dihapus dari manifest',
};

export const NOT_BOARDED_REASONS = ['ABSENT', 'OWN_PICKUP', 'EXIT_PERMIT', 'OTHER'] as const;
export type NotBoardedReason = (typeof NOT_BOARDED_REASONS)[number];
export const NOT_BOARDED_REASON_LABELS: Record<NotBoardedReason, string> = { ABSENT: 'Tidak hadir', OWN_PICKUP: 'Dijemput sendiri', EXIT_PERMIT: 'Izin keluar', OTHER: 'Lainnya' };

/** Batas wali menandai "tidak ikut" pada hari itu (ADR 0011). */
export const SKIP_CUTOFF: Record<TripDirection, string> = { MORNING: '06:00', AFTERNOON: '12:00' };

export const SchoolVehicleSchema = z.object({
  plate: plateSchema,
  type: z.enum(VEHICLE_TYPES, { error: 'Pilih jenis kendaraan.' }),
  label: z.string().trim().min(2, { error: 'Isi nama kendaraan, mis. Bus 1.' }).max(40),
  seatCapacity: z.number({ error: 'Isi kapasitas kursi.' }).int().min(1, { error: 'Kapasitas minimal 1.' }).max(80),
  assetId: optUuid,
  outOfService: z.boolean().default(false),
  serviceNote: optText(200),
  isActive: z.boolean().default(true),
});

export const TransportStopSchema = z.object({
  name: z.string().trim().min(2, { error: 'Isi nama halte.' }).max(80),
  landmark: optText(160),
  isActive: z.boolean().default(true),
});

export const TransportRouteSchema = z.object({
  code: z.string().trim().toUpperCase().min(1).max(12, { error: 'Kode maksimal 12 karakter.' }),
  name: z.string().trim().min(2, { error: 'Isi nama rute.' }).max(80),
  defaultVehicleId: optUuid,
  driverName: optText(80),
  driverPhone: optText(30),
  /** Pengemudi yang juga pegawai (punya akun): melihat manifest perjalanannya. */
  driverEmployeeId: optUuid,
  isActive: z.boolean().default(true),
  /** Tarif bulanan (R3d-2). Kosong = belum ditagih. */
  feeRoundTrip: optFee,
  feeOneWay: optFee,
});

export const RouteVersionSchema = z.object({
  effectiveFrom: isoDate,
  stops: z
    .array(z.object({ stopId: z.uuid({ error: 'Pilih halte.' }), morningTime: time, afternoonTime: time }))
    .min(1, { error: 'Isi minimal satu halte.' })
    .max(40)
    .refine((s) => new Set(s.map((x) => x.stopId)).size === s.length, { error: 'Halte yang sama hanya boleh sekali.' }),
});

export const RouteStaffSchema = z
  .object({ employeeId: z.uuid({ error: 'Pilih pegawai.' }), validFrom: isoDate, validUntil: isoDate.optional().nullable().or(z.literal('').transform(() => null)) })
  .refine((v) => !v.validUntil || v.validUntil >= v.validFrom, { error: 'Tanggal akhir tidak boleh sebelum tanggal mulai.', path: ['validUntil'] });
export const EndRouteStaffSchema = z.object({ validUntil: isoDate });

export const EnrollmentApplySchema = z
  .object({
    studentId: z.uuid({ error: 'Pilih anak.' }),
    routeId: z.uuid({ error: 'Pilih rute.' }),
    direction: z.enum(ENROLLMENT_DIRECTIONS, { error: 'Pilih arah.' }),
    pickupStopId: optUuid,
    dropoffStopId: optUuid,
    weekdays: z.array(z.number().int().min(1).max(7)).min(1, { error: 'Pilih minimal satu hari.' }).max(7),
    startDate: isoDate,
    note: optText(200),
    /** Diisi bila mengajukan pindah rute/halte dari pendaftaran yang sedang berjalan. */
    replacesId: optUuid,
  })
  .refine((v) => v.direction === 'AFTERNOON' || !!v.pickupStopId, { error: 'Pilih halte naik.', path: ['pickupStopId'] })
  .refine((v) => v.direction === 'MORNING' || !!v.dropoffStopId, { error: 'Pilih halte turun.', path: ['dropoffStopId'] });

export const EnrollmentDecisionSchema = z
  .object({ accept: z.boolean(), note: optText(300), version })
  .refine((v) => v.accept || (v.note && v.note.length >= 3), { error: 'Isi alasan penolakan.', path: ['note'] });
export const EnrollmentEndSchema = z.object({ endDate: isoDate, version });
export const EnrollmentHandoverSchema = z.object({ handover: z.boolean(), version });
export const EnrollmentQuerySchema = z.object({ status: z.enum(TRANSPORT_ENROLLMENT_STATUSES).optional(), routeId: z.uuid().optional() });

export const TransportSkipSchema = z.object({ studentId: z.uuid(), date: isoDate, direction: z.enum(TRIP_DIRECTIONS) });

export const TripQuerySchema = z.object({ date: isoDate.optional(), routeId: z.uuid().optional(), mine: z.enum(['1']).optional() });
export const TripUpdateSchema = z.object({ vehicleId: optUuid, driverName: optText(80), driverEmployeeId: optUuid, escortEmployeeId: optUuid, version });
export const TripCancelSchema = z.object({ reason: reason('alasan pembatalan'), version });
export const TripProgressSchema = z
  .object({ action: z.enum(['DEPART', 'DELAY', 'COMPLETE']), delayMinutes: z.number().int().min(5).max(240).optional().nullable(), version })
  .refine((v) => v.action !== 'DELAY' || !!v.delayMinutes, { error: 'Isi perkiraan terlambat (menit).', path: ['delayMinutes'] });
export const AddRiderSchema = z.object({ studentId: z.uuid({ error: 'Pilih siswa.' }), stopId: optUuid, reason: reason() });
export const RemoveRiderSchema = z.object({ reason: reason(), version });

export const BOARDING_ACTIONS = ['BOARDED', 'ALIGHTED', 'NOT_BOARDED'] as const;
export type BoardingAction = (typeof BOARDING_ACTIONS)[number];
export const BoardingEventSchema = z
  .object({
    riderId: z.uuid(),
    kind: z.enum(BOARDING_ACTIONS),
    reason: z.enum(NOT_BOARDED_REASONS).optional().nullable(),
    note: optText(200),
    handoverTo: optText(120),
    /** Waktu ketukan di perangkat (ISO). */
    occurredAt: z.iso.datetime({ offset: true }),
    /** Kunci unik dari perangkat; kiriman ulang dengan kunci sama diabaikan. */
    clientKey: z.string().min(8).max(64),
  })
  .refine((v) => v.kind !== 'NOT_BOARDED' || !!v.reason, { error: 'Pilih alasan tidak naik.', path: ['reason'] });
export const BoardingBatchSchema = z.object({ events: z.array(BoardingEventSchema).min(1).max(100) });
export const RiderCorrectionSchema = z
  .object({ toStatus: z.enum(['SCHEDULED', 'BOARDED', 'ALIGHTED', 'NOT_BOARDED']), reason: reason('alasan koreksi'), notBoardedReason: z.enum(NOT_BOARDED_REASONS).optional().nullable(), version })
  .refine((v) => v.toStatus !== 'NOT_BOARDED' || !!v.notBoardedReason, { error: 'Pilih alasan tidak naik.', path: ['notBoardedReason'] });

export interface SchoolVehicleView {
  id: string;
  label: string;
  plate: string;
  type: VehicleType;
  seatCapacity: number;
  asset: { id: string; assetTag: string; name: string } | null;
  outOfService: boolean;
  serviceNote: string | null;
  /** Tiket perbaikan terbuka bertanda tidak aman pada aset kendaraan ini. */
  unsafeTicket: { id: string; ticketNo: string; title: string } | null;
  /** Boleh ditugaskan: aktif, tidak ditandai tidak layak, tanpa tiket tidak aman. */
  fit: boolean;
  isActive: boolean;
}

export interface TransportStopView {
  id: string;
  name: string;
  landmark: string | null;
  isActive: boolean;
}

export interface RouteStopView {
  stopId: string;
  name: string;
  landmark: string | null;
  order: number;
  morningTime: string;
  afternoonTime: string;
}

export interface RouteVersionView {
  id: string;
  versionNo: number;
  effectiveFrom: string;
  stops: RouteStopView[];
}

export interface TransportRouteView {
  id: string;
  code: string;
  name: string;
  defaultVehicle: { id: string; label: string; plate: string; seatCapacity: number } | null;
  driverName: string | null;
  driverPhone: string | null;
  driverEmployee: { id: string; fullName: string } | null;
  isActive: boolean;
  feeRoundTrip: number | null;
  feeOneWay: number | null;
  current: RouteVersionView | null;
  upcoming: RouteVersionView[];
  staff: { id: string; employee: { id: string; fullName: string }; validFrom: string; validUntil: string | null }[];
  counts: { accepted: number; applied: number; waitlisted: number; capacity: number | null };
}

export interface TransportEnrollmentView {
  id: string;
  student: { id: string; fullName: string; classGroup: string | null };
  route: { id: string; code: string; name: string };
  pickupStop: { id: string; name: string } | null;
  dropoffStop: { id: string; name: string } | null;
  direction: EnrollmentDirection;
  weekdays: number[];
  startDate: string;
  endDate: string | null;
  status: TransportEnrollmentStatus;
  handover: boolean;
  note: string | null;
  appliedAt: string;
  decisionNote: string | null;
  replacesId: string | null;
  version: number;
}

export interface TripCounts {
  total: number;
  scheduled: number;
  boarded: number;
  alighted: number;
  notBoarded: number;
  skipped: number;
}

export interface TripView {
  id: string;
  route: { id: string; code: string; name: string };
  date: string;
  direction: TripDirection;
  status: TripStatus;
  vehicle: { id: string; label: string; plate: string } | null;
  driverName: string | null;
  driverEmployee: { id: string; fullName: string } | null;
  escort: { id: string; fullName: string } | null;
  delayMinutes: number | null;
  departedAt: string | null;
  completedAt: string | null;
  cancelReason: string | null;
  /** Perkiraan waktu halte pertama dan terakhir (HH:MM). */
  firstTime: string | null;
  lastTime: string | null;
  counts: TripCounts;
  version: number;
}

export interface RiderView {
  id: string;
  student: { id: string; fullName: string; classGroup: string | null };
  stop: { id: string; name: string } | null;
  status: RiderStatus;
  notBoardedReason: NotBoardedReason | null;
  note: string | null;
  handover: boolean;
  handoverTo: string | null;
  boardedAt: string | null;
  alightedAt: string | null;
  changeReason: string | null;
  /** Keterangan dari modul lain, mis. izin keluar dilepas, tercatat sakit di absensi. */
  flags: string[];
  /** Penjemput berhak (nama dan hubungan) untuk siswa wajib diserahkan. */
  pickupOptions: string[];
  version: number;
}

export interface TripDetail {
  trip: TripView;
  stops: { stopId: string | null; name: string; landmark: string | null; time: string | null; riders: RiderView[] }[];
  events: { at: string; kind: string; student: string; actor: string; note: string | null }[];
  canOperate: boolean;
  canManage: boolean;
  /** Pilihan untuk koordinator. */
  options: { vehicles: { id: string; label: string; fit: boolean }[]; escorts: { id: string; fullName: string }[] } | null;
}

export interface TransportOptions {
  routes: { id: string; code: string; name: string; stops: RouteStopView[]; seatsLeft: number | null; feeRoundTrip: number | null; feeOneWay: number | null }[];
}

export interface MyTransport {
  student: { id: string; fullName: string };
  enrollment: TransportEnrollmentView | null;
  pendingChange: TransportEnrollmentView | null;
  history: TransportEnrollmentView[];
  today: { date: string; trips: { direction: TripDirection; status: TripStatus | null; riderStatus: RiderStatus | null; stopName: string | null; time: string | null; boardedAt: string | null; alightedAt: string | null; delayMinutes: number | null; skipped: boolean }[] };
  skips: { id: string; date: string; direction: TripDirection; canUndo: boolean }[];
  /** Notifikasi rutin naik/turun dimatikan oleh wali ini (null bila dilihat siswa). */
  routineMuted: boolean | null;
  /** Usulan halte dari wali ini untuk anak ini (null bila dilihat siswa). */
  stopProposals: StopProposalView[] | null;
}

// ───────────── Lanjutan R3d-1: notifikasi rutin, usulan halte, rekap ─────────────

export const TransportMuteSchema = z.object({ studentId: z.uuid(), muted: z.boolean() });

export const STOP_PROPOSAL_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type StopProposalStatus = (typeof STOP_PROPOSAL_STATUSES)[number];
export const STOP_PROPOSAL_STATUS_LABELS: Record<StopProposalStatus, string> = { PENDING: 'Menunggu', APPROVED: 'Dibuat', REJECTED: 'Ditolak' };
/** Usulan menunggu per wali. */
export const STOP_PROPOSAL_MAX_PENDING = 3;

export const StopProposalSchema = z.object({
  studentId: z.uuid({ error: 'Pilih anak.' }),
  name: z.string().trim().min(3, { error: 'Isi nama halte (minimal 3 karakter).' }).max(80),
  landmark: optText(160),
  note: optText(300),
});

export const StopProposalDecisionSchema = z
  .object({
    approve: z.boolean(),
    /** Nama dan penanda halte yang dibuat (boleh disunting koordinator). */
    name: z.string().trim().min(2).max(80).optional(),
    landmark: optText(160),
    reason: optText(300),
  })
  .refine((v) => v.approve || (v.reason?.length ?? 0) >= 3, { path: ['reason'], message: 'Isi alasan penolakan (minimal 3 karakter).' });

export interface StopProposalView {
  id: string;
  student: { id: string; fullName: string };
  proposedBy: string;
  name: string;
  landmark: string | null;
  note: string | null;
  status: StopProposalStatus;
  decisionNote: string | null;
  stop: { id: string; name: string } | null;
  createdAt: string;
  decidedAt: string | null;
}

export const TransportRecapQuerySchema = z.object({ from: isoDate.optional(), to: isoDate.optional(), routeId: z.uuid().optional() });

/** Rekap antar-jemput per periode (gabungan perjalanan tersimpan dan rekap yang tetap setelah retensi). */
export interface TransportPeriodRecap {
  from: string;
  to: string;
  generatedAt: string;
  figures: { key: string; label: string; value: number; definition: string }[];
  routes: { routeId: string; code: string; trips: number; cancelled: number; riders: number; boarded: number; notBoarded: number; skipped: number; overdue: number }[];
}

export interface TransportRecap {
  enrolled: number;
  tripsToday: number;
  runningToday: number;
  notAlightedToday: number;
  notAlighted30d: number;
}
