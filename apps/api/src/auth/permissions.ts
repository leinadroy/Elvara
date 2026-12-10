import type { Permission, RoleKey } from '@smart-school/contracts';

/**
 * Peta peran → izin untuk R0. Izin ini menentukan endpoint yang boleh dipanggil;
 * scope data (anak sendiri, diri sendiri) diperiksa lagi di service masing-masing.
 * Peran STUDENT dan GUARDIAN tidak memegang izin administratif: aksesnya lewat endpoint /me dan /guardian.
 */
export const ROLE_PERMISSIONS: Record<RoleKey, readonly Permission[]> = {
  ADMIN: [
    'school:read',
    'school:manage',
    'academic-years:read',
    'academic-years:manage',
    'people:read',
    'people:manage',
    'guardian-links:manage',
    'accounts:manage',
    'imports:manage',
    'audit:read',
    'documents:read',
    'documents:manage',
    'corrections:review',
    'classes:read',
    'classes:manage',
    'curriculum:manage',
    'timetable:read',
    'attendance:take',
    'attendance:read',
    'attendance:manage',
    'announcements:publish',
    'work-shifts:read',
    'work-shifts:manage',
    'calendar:manage',
    'grading:manage',
    'grading:read',
    'report-cards:approve',
    'staff-attendance:read',
    'staff-attendance:manage',
    'work-schedules:manage',
    'leave:approve',
    'leave:manage',
    'library:manage',
    'facilities:manage',
    'room-bookings:request',
    'assets:manage',
    'maintenance:manage',
    'maintenance:report',
    'extracurricular:manage',
    'security:operate',
    'security:coordinate',
    'visits:register',
    'exit-permits:request',
    'exit-permits:approve',
    'security-incidents:report',
    'security-incidents:manage',
    'security-incidents:read',
    'parking:manage',
    'vehicles:register',
    'security-reports:read',
    'security-reports:export',
    'canteen:manage',
    'canteen:operate',
    'transport:manage',
    'transport:read',
    'safety:report',
    'safety:settings',
    'finance:read',
    'finance:manage',
    'access:manage',
    'access-log:read',
    'footage:request',
    'footage:approve',
  ],
  /** R4b: kepala sekolah membaca semua insiden dan laporan keamanan, boleh melapor dan mengekspor (ADR 0010). R3c: penyetuju keuangan (ADR 0013). */
  MANAGEMENT: ['finance:read', 'finance:approve', 'access-log:read', 'footage:request', 'footage:approve', 'school:read', 'academic-years:read', 'people:read', 'audit:read', 'classes:read', 'timetable:read', 'attendance:read', 'announcements:publish', 'work-shifts:read', 'grading:read', 'report-cards:approve', 'staff-attendance:read', 'leave:approve', 'room-bookings:request', 'maintenance:report', 'visits:register', 'security-incidents:read', 'security-incidents:report', 'security-reports:read', 'security-reports:export', 'vehicles:register', 'transport:read', 'safety:report', 'safety:oversee', 'sos:respond'],
  CURRICULUM: [
    'school:read',
    'academic-years:read',
    'academic-years:manage',
    'people:read',
    'classes:read',
    'classes:manage',
    'curriculum:manage',
    'timetable:read',
    'attendance:read',
    'announcements:publish',
    'calendar:manage',
    'grading:manage',
    'grading:read',
    'room-bookings:request',
    'maintenance:report',
    'extracurricular:manage',
    'visits:register',
    'vehicles:register',
    'security-incidents:report',
    'safety:report',
    'sos:send',
    'counseling:request',
  ],
  /** Guru (termasuk guru piket): mengisi absensi kelas yang diajar; boleh melapor insiden keamanan (FR-31.9). Wali kelas mendapat scope tambahan dari data (rombel yang diampu). */
  /** R4a: izin keluar hanya untuk siswa rombel binaan (wali kelas), diperiksa di service. */
  TEACHER: ['school:read', 'academic-years:read', 'timetable:read', 'attendance:take', 'room-bookings:request', 'maintenance:report', 'visits:register', 'exit-permits:request', 'exit-permits:approve', 'vehicles:register', 'security-incidents:report', 'safety:report', 'sos:send', 'counseling:request'],
  /** Staf tata usaha: juga pustakawan dan pengelola aset/tiket (ADR 0007), koordinator kantin dan antar-jemput (ADR 0011), bendahara (ADR 0013). */
  STAFF: ['finance:read', 'finance:manage', 'school:read', 'academic-years:read', 'timetable:read', 'room-bookings:request', 'maintenance:report', 'library:manage', 'assets:manage', 'maintenance:manage', 'visits:register', 'vehicles:register', 'canteen:manage', 'transport:manage', 'security-incidents:report', 'safety:report', 'sos:send'],
  /** R4d: siswa dan wali memegang izin melapor/meminta konseling; scope (diri sendiri, anak sendiri) diperiksa di service. */
  STUDENT: ['safety:report', 'sos:send', 'counseling:request'],
  GUARDIAN: ['safety:report', 'counseling:request'],
  /** Petugas pos jaga (ADR 0009): data dibatasi ke gedung tempat ia bertugas, diperiksa di service. */
  SECURITY: ['security:operate', 'maintenance:report', 'security-incidents:report', 'vehicles:register', 'safety:report', 'sos:send', 'sos:respond'],
  /** Pengelola kios kantin (ADR 0011): hanya tenantnya sendiri, diperiksa di service. */
  CANTEEN: ['canteen:operate'],
  /** Konselor BK (ADR 0012): triase, kasus (akses per penugasan, diperiksa di service), SOS, konseling. */
  COUNSELOR: ['school:read', 'academic-years:read', 'timetable:read', 'room-bookings:request', 'maintenance:report', 'safety:report', 'safety:triage', 'sos:send', 'sos:respond', 'counseling:manage'],
  /** Petugas UKS (ADR 0012): kunjungan UKS saja; tidak membaca kasus atau konseling. */
  HEALTH: ['school:read', 'maintenance:report', 'safety:report', 'sos:send', 'health:record'],
};

/** Urutan peran default saat pengguna masuk (peran pertama yang dimiliki menjadi konteks aktif). */
export const ROLE_PRIORITY: readonly RoleKey[] = ['ADMIN', 'MANAGEMENT', 'CURRICULUM', 'TEACHER', 'STAFF', 'SECURITY', 'COUNSELOR', 'HEALTH', 'CANTEEN', 'GUARDIAN', 'STUDENT'];

export function permissionsFor(role: RoleKey): Permission[] {
  return [...ROLE_PERMISSIONS[role]];
}
