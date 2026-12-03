import { ApiTags } from '@nestjs/swagger';
import { Controller, Get, Logger } from '@nestjs/common';
import { MFA_RECOMMENDED_ROLES, type DashboardMetric, type DashboardSummary } from '@smart-school/contracts';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { fromDbDate, longDate, todayIso } from '../common/dates.js';
import { MetricsService } from '../academics/metrics.service.js';
import { WorkShiftsService } from '../staff/work-shifts.service.js';
import { LeaveService } from '../staff/leave.service.js';
import { StaffAttendanceService } from '../staff/staff-attendance.service.js';
import { STAFF_ATTENDANCE_STATUS_LABELS } from '@smart-school/contracts';
import { PrismaService } from '../prisma/prisma.service.js';
import { GuardiansService } from './guardians.service.js';
import { ExtracurricularService } from '../services/extracurricular.service.js';
import { LibraryService } from '../services/library.service.js';
import { MaintenanceService } from '../services/maintenance.service.js';
import { RoomsService } from '../services/rooms.service.js';

/** Ringkasan beranda per peran. Angka dihitung langsung dari data (tanpa cache) dan disaring sesuai izin. */
import { ExitPermitsService } from '../security/exit-permits.service.js';
import { IncidentsService } from '../security/incidents.service.js';
import { VehiclesService } from '../security/vehicles.service.js';
import { VisitsService } from '../security/visits.service.js';
@ApiTags('Beranda')
@Controller('dashboard')
export class DashboardController {
  private readonly logger = new Logger(DashboardController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly guardians: GuardiansService,
    private readonly metrics: MetricsService,
    private readonly shifts: WorkShiftsService,
    private readonly staffAttendance: StaffAttendanceService,
    private readonly leave: LeaveService,
    private readonly library: LibraryService,
    private readonly rooms: RoomsService,
    private readonly maintenance: MaintenanceService,
    private readonly ex: ExtracurricularService,
    private readonly visits: VisitsService,
    private readonly exitPermits: ExitPermitsService,
    private readonly incidents: IncidentsService,
    private readonly vehicles: VehiclesService,
  ) {}

  @Get('summary')
  async summary(@CurrentAuth() auth: AuthContext): Promise<DashboardSummary> {
    const s = auth.schoolId;
    const year = await this.prisma.academicYear.findFirst({ where: { schoolId: s, status: 'ACTIVE' }, include: { terms: { orderBy: { sequence: 'asc' } } } });
    const today = todayIso();
    const term = year?.terms.find((t) => fromDbDate(t.startDate) <= today && today <= fromDbDate(t.endDate));
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { mfaSecret: true } });

    const metrics: DashboardMetric[] = [];
    const out: DashboardSummary = {
      academicYear: year
        ? {
            id: year.id,
            name: year.name,
            startDate: fromDbDate(year.startDate),
            endDate: fromDbDate(year.endDate),
            status: year.status,
            terms: year.terms.map((t) => ({ id: t.id, name: t.name, sequence: t.sequence, startDate: fromDbDate(t.startDate), endDate: fromDbDate(t.endDate) })),
          }
        : null,
      currentTermName: term?.name ?? null,
      mfa: { enabled: !!user.mfaSecret, recommended: auth.roles.some((r) => MFA_RECOMMENDED_ROLES.includes(r)) },
      generatedAt: new Date().toISOString(),
    };

    if (auth.permissions.has('people:read')) {
      const [studentsActive, employeesActive, teachersActive, guardians, withoutGuardian, pendingLinks] = await Promise.all([
        this.prisma.student.count({ where: { schoolId: s, status: 'ACTIVE' } }),
        this.prisma.employee.count({ where: { schoolId: s, status: 'ACTIVE' } }),
        this.prisma.employee.count({ where: { schoolId: s, status: 'ACTIVE', isTeacher: true } }),
        this.prisma.guardian.count({ where: { schoolId: s } }),
        this.prisma.student.count({ where: { schoolId: s, status: 'ACTIVE', guardians: { none: { status: 'VERIFIED' } } } }),
        this.prisma.studentGuardian.count({ where: { status: 'PENDING', student: { schoolId: s } } }),
      ]);
      out.people = { studentsActive, employeesActive, teachersActive, guardians, studentsWithoutVerifiedGuardian: withoutGuardian, pendingGuardianLinks: pendingLinks };
      metrics.push(
        { key: 'students_active', label: 'Siswa aktif', value: studentsActive, href: '/admin/students?status=ACTIVE', definition: 'Siswa berstatus aktif (belum lulus, pindah, atau keluar).', source: 'student' },
        { key: 'employees_active', label: 'Pegawai aktif', value: employeesActive, note: `${teachersActive} guru`, href: '/admin/employees?status=ACTIVE', definition: 'Pegawai berstatus aktif; catatan menunjukkan yang ditandai sebagai guru.', source: 'employee' },
        { key: 'guardian_links_pending', label: 'Tautan wali menunggu verifikasi', value: pendingLinks, warn: true, href: '/admin/guardians', definition: 'Hubungan wali–siswa berstatus menunggu. Wali belum bisa melihat data anak sampai terverifikasi.', source: 'student_guardian' },
        { key: 'students_without_guardian', label: 'Siswa tanpa wali terverifikasi', value: withoutGuardian, warn: true, href: '/admin/students?status=ACTIVE', definition: 'Siswa aktif yang belum punya satu pun hubungan wali berstatus terverifikasi.', source: 'student, student_guardian' },
      );
    }
    if (auth.permissions.has('corrections:review')) {
      out.pendingCorrections = await this.prisma.profileCorrectionRequest.count({ where: { schoolId: s, status: 'PENDING' } });
      metrics.push({ key: 'profile_corrections_pending', label: 'Koreksi data menunggu', value: out.pendingCorrections, warn: true, href: '/admin/corrections?status=PENDING', definition: 'Pengajuan koreksi data diri yang belum disetujui atau ditolak.', source: 'profile_correction_request' });
    }
    if (auth.permissions.has('accounts:manage')) {
      const now = new Date();
      const [open, expired, disabled] = await Promise.all([
        this.prisma.invitation.count({ where: { schoolId: s, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } } }),
        this.prisma.invitation.count({ where: { schoolId: s, acceptedAt: null, revokedAt: null, expiresAt: { lte: now } } }),
        this.prisma.user.count({ where: { status: 'DISABLED', roles: { some: { schoolId: s } } } }),
      ]);
      metrics.push(
        { key: 'invitations_open', label: 'Undangan akun belum diterima', value: open, note: `${disabled} akun nonaktif`, href: '/admin/accounts', definition: 'Undangan akun yang masih berlaku tetapi belum diterima. Catatan menunjukkan akun yang dinonaktifkan.', source: 'account_invitation, user_account' },
        { key: 'invitations_expired', label: 'Undangan kedaluwarsa', value: expired, warn: true, href: '/admin/accounts', definition: 'Undangan yang habis masa berlakunya sebelum diterima dan belum dicabut. Kirim ulang undangan bila orangnya masih perlu akses.', source: 'account_invitation' },
      );
    }
    if (auth.permissions.has('imports:manage')) {
      const last = await this.prisma.importBatch.findFirst({ where: { schoolId: s }, orderBy: { createdAt: 'desc' } });
      out.lastImport = last ? { id: last.id, fileName: last.fileName, createdAt: last.createdAt.toISOString(), errorCount: last.errorCount } : null;
      if (last) {
        metrics.push({ key: 'import_errors_last', label: 'Baris bermasalah impor terakhir', value: last.errorCount, warn: true, href: `/admin/imports/${last.id}`, note: last.fileName ?? undefined, definition: 'Jumlah baris berstatus galat pada batch impor terbaru; baris lain tetap diproses.', source: 'import_batch, import_row_result' });
      }
    }
    if (auth.permissions.has('audit:read')) {
      const events = await this.prisma.auditEvent.findMany({ where: { schoolId: s }, orderBy: { createdAt: 'desc' }, take: 6 });
      const users = await this.prisma.user.findMany({ where: { id: { in: events.map((e) => e.actorUserId).filter((v): v is string => !!v) } }, select: { id: true, email: true } });
      const byId = new Map(users.map((u) => [u.id, u.email]));
      out.recentAudit = events.map((e) => ({ id: e.id, action: e.action, actorEmail: e.actorUserId ? (byId.get(e.actorUserId) ?? null) : null, createdAt: e.createdAt.toISOString() }));
    }
    if (auth.activeRole === 'GUARDIAN') out.children = await this.guardians.children(auth);
    if (auth.personId) {
      const [pending, docs] = await Promise.all([
        this.prisma.profileCorrectionRequest.count({ where: { personId: auth.personId, status: 'PENDING' } }),
        this.prisma.personDocument.count({ where: { personId: auth.personId, deletedAt: null } }),
      ]);
      out.pendingMyCorrection = pending > 0;
      out.myDocumentCount = docs;
    }
    if (auth.activeRole === 'STAFF') {
      const t = await this.shifts.todayCount(auth);
      if (t.employee) {
        metrics.push({ key: 'work_shifts_today', label: 'Tugas saya hari ini', value: t.count, href: '/staff/schedule', definition: 'Tugas terjadwal (belum dibatalkan) atas nama Anda yang dimulai hari ini, zona waktu sekolah.', source: 'work_shift' });
      }
    }
    // Angka R1 dihitung terpisah: bila gagal, ringkasan lain tetap tampil dengan penanda (E8).
    try {
      metrics.push(...(await this.metrics.forRole(auth)));
    } catch (err) {
      this.logger.error('Angka beranda R1 gagal dihitung', err as Error);
      out.metricsUnavailable = true;
    }
    // Angka R3a (PRD R3 E20): kehadiran dan cuti pegawai. Terpisah agar kegagalannya tidak menghapus angka lain.
    try {
      metrics.push(...(await this.r3aMetrics(auth)));
    } catch (err) {
      this.logger.error('Angka beranda R3a gagal dihitung', err as Error);
      out.metricsUnavailable = true;
    }
    // Angka R3b (PRD R3 E25): perpustakaan, ruang, tiket, ekskul.
    try {
      metrics.push(...(await this.r3bMetrics(auth)));
    } catch (err) {
      this.logger.error('Angka beranda R3b gagal dihitung', err as Error);
      out.metricsUnavailable = true;
    }
    // Angka R4a (PRD R4a E30): izin keluar dan tamu.
    try {
      metrics.push(...(await this.r4aMetrics(auth)));
    } catch (err) {
      this.logger.error('Angka beranda R4a gagal dihitung', err as Error);
      out.metricsUnavailable = true;
    }
    out.metrics = metrics;
    return out;
  }

  private async r4aMetrics(auth: AuthContext): Promise<DashboardMetric[]> {
    const out: DashboardMetric[] = [];
    const role = auth.activeRole;
    const p = auth.permissions;
    // FR-30.3 wali kelas dan admin.
    if (p.has('exit-permits:approve') && (role === 'TEACHER' || role === 'ADMIN')) {
      out.push({ key: 'exit_permits_pending', label: 'Izin keluar menunggu keputusan', value: await this.exitPermits.pendingCount(auth), warn: true, href: '/exit-permits', definition: 'Izin keluar siswa (rombel binaan Anda, atau semua siswa untuk admin) yang diajukan atau perlu tinjauan, untuk hari ini dan sesudahnya, selain pengajuan Anda sendiri.', source: 'student_exit_permit' });
    }
    // FR-30.2 koordinator.
    if (p.has('security:coordinate') && role === 'ADMIN') {
      out.push({ key: 'visitors_inside', label: 'Tamu di dalam', value: await this.visits.insideCount(auth.schoolId), href: '/security/visits', definition: 'Kunjungan yang sudah check-in dan belum check-out, semua gedung.', source: 'visit' });
    }
    // R4b FR-34.7 koordinator, FR-34.8 kepala sekolah, penangan insiden.
    if (p.has('security-incidents:manage') && role === 'ADMIN') {
      const c = await this.incidents.counts(auth);
      const v = await this.vehicles.counts(auth);
      out.push({ key: 'incidents_untriaged', label: 'Insiden belum ditriase', value: c.untriaged, note: c.overdue ? `${c.overdue} lewat target` : undefined, warn: true, href: '/security/incidents?status=REPORTED', definition: 'Insiden berstatus dilaporkan atau dibuka kembali yang belum ditriase koordinator. Target: tinggi/darurat 15 menit, sedang 1 hari sekolah, rendah 3 hari sekolah.', source: 'security_incident' });
      out.push({ key: 'incidents_urgent_open', label: 'Insiden tinggi/darurat terbuka', value: c.urgentOpen, warn: true, href: '/security/incidents?status=OPEN&level=EMERGENCY', definition: 'Insiden tingkat tinggi atau darurat yang belum selesai.', source: 'security_incident' });
      out.push({ key: 'vehicles_inside', label: 'Kendaraan tamu/vendor di dalam', value: v.inside, note: v.notExited ? `${v.notExited} belum keluar saat pos tutup` : undefined, href: '/security/vehicles', definition: 'Kendaraan tamu, vendor, dan lainnya yang dicatat masuk dan belum dicatat keluar, semua gedung.', source: 'vehicle_visit' });
    } else if (p.has('security-incidents:read') && role === 'MANAGEMENT') {
      const c = await this.incidents.counts(auth);
      const lv = c.byLevel!;
      out.push({ key: 'incidents_open', label: 'Insiden keamanan terbuka', value: c.open, note: `Darurat ${lv.EMERGENCY} · tinggi ${lv.HIGH} · sedang ${lv.MEDIUM} · rendah ${lv.LOW}`, warn: lv.EMERGENCY + lv.HIGH > 0, href: '/security/incidents?status=OPEN', definition: 'Insiden yang belum selesai menurut tingkat terakhir. Laporan keamanan per periode ada di menu Keamanan.', source: 'security_incident' });
    }
    if (role !== 'SECURITY' && !p.has('security-incidents:manage')) {
      const c = await this.incidents.counts(auth);
      if (c.assignedToMe > 0) out.push({ key: 'incidents_assigned', label: 'Insiden yang saya tangani', value: c.assignedToMe, warn: true, href: '/security/incidents', definition: 'Insiden keamanan terbuka yang ditugaskan koordinator kepada Anda.', source: 'security_incident' });
    }
    // FR-30.4 pegawai host.
    if (p.has('visits:register') && auth.personId && role !== 'ADMIN') {
      const n = await this.visits.todayCountForHost(auth);
      if (n > 0) out.push({ key: 'my_visitors_today', label: 'Tamu saya hari ini', value: n, href: '/visits', definition: 'Kunjungan hari ini dengan Anda sebagai pegawai yang dituju, yang masih dijadwalkan atau sedang di dalam.', source: 'visit' });
    }
    return out;
  }

  private async r3bMetrics(auth: AuthContext): Promise<DashboardMetric[]> {
    const out: DashboardMetric[] = [];
    const role = auth.activeRole;
    const p = auth.permissions;
    // FR-25.1 pengelola.
    if (p.has('library:manage') && (role === 'STAFF' || role === 'ADMIN')) {
      out.push({ key: 'library_overdue', label: 'Pinjaman buku terlambat', value: await this.library.overdueCount(auth.schoolId), warn: true, href: '/library/circulation?status=OVERDUE', definition: 'Pinjaman yang belum dikembalikan dan sudah melewati tanggal jatuh tempo.', source: 'loan' });
    }
    if (p.has('maintenance:manage') && (role === 'STAFF' || role === 'ADMIN')) {
      const t = await this.maintenance.openCount(auth.schoolId);
      out.push({ key: 'tickets_open', label: 'Tiket perbaikan terbuka', value: t.open, note: `${t.urgent} prioritas tinggi/mendesak`, warn: true, href: '/maintenance/tickets', definition: 'Tiket yang belum ditutup atau dibatalkan (termasuk yang selesai dikerjakan tetapi belum diperiksa pelapor).', source: 'maintenance_ticket' });
    }
    if (p.has('assets:manage') && (role === 'STAFF' || role === 'ADMIN')) {
      const w = await this.maintenance.warrantyExpiring(auth.schoolId);
      if (w.length) out.push({ key: 'asset_warranty_expiring', label: 'Garansi aset segera habis', value: w.length, note: w.slice(0, 3).map((x) => x.assetTag).join(', '), warn: true, href: '/maintenance/assets', definition: 'Aset aktif yang garansinya habis dalam 30 hari ke depan.', source: 'asset' });
    }
    if (p.has('facilities:manage') && role === 'ADMIN') {
      out.push({ key: 'room_bookings_pending', label: 'Pemesanan ruang menunggu', value: await this.rooms.pendingCount(auth.schoolId), warn: true, href: '/facilities/bookings?status=PENDING', definition: 'Pengajuan pemesanan ruang yang belum disetujui atau ditolak.', source: 'room_booking' });
    }
    // FR-25.2 petugas dan pembina.
    if (role === 'TEACHER' || role === 'STAFF') {
      const assigned = await this.maintenance.assignedToMe(auth);
      if (assigned) out.push({ key: 'tickets_assigned', label: 'Perbaikan ditugaskan ke saya', value: assigned, warn: true, href: '/maintenance/tickets?scope=assigned', definition: 'Tiket yang ditugaskan kepada Anda dan belum selesai dikerjakan.', source: 'maintenance_ticket' });
    }
    if (role === 'TEACHER' || role === 'CURRICULUM' || role === 'ADMIN') {
      const pending = await this.ex.pendingForMe(auth);
      if (pending || role === 'CURRICULUM') out.push({ key: 'extracurricular_pending', label: 'Pendaftar ekskul menunggu', value: pending, warn: true, href: '/extracurriculars', definition: 'Pendaftaran siswa yang belum diterima atau ditolak pada ekskul yang Anda koordinasi atau bina.', source: 'extracurricular_member' });
    }
    // FR-25.3 peminjam.
    if (role === 'STUDENT' || role === 'TEACHER' || role === 'STAFF') {
      const mine = await this.library.myActive(auth);
      if (mine?.count) out.push({ key: 'my_loans', label: 'Buku yang saya pinjam', value: mine.count, note: mine.nextDue ? `jatuh tempo terdekat ${longDate(mine.nextDue)}` : undefined, href: '/library/my', definition: 'Pinjaman buku atas nama Anda yang belum dikembalikan.', source: 'loan' });
    }
    return out;
  }

  private async r3aMetrics(auth: AuthContext): Promise<DashboardMetric[]> {
    const out: DashboardMetric[] = [];
    const role = auth.activeRole;
    // FR-20.1 pegawai: status kehadiran hari ini, sisa cuti tahunan, pengajuan menunggu.
    if (role === 'TEACHER' || role === 'STAFF' || role === 'CURRICULUM') {
      const mine = await this.staffAttendance.mine(auth, {});
      if (mine.employee && mine.today) {
        const t = mine.today;
        out.push({
          key: 'my_attendance_today', label: 'Kehadiran saya hari ini', value: t.checkIn ? 1 : 0,
          note: t.checkIn ? `${STAFF_ATTENDANCE_STATUS_LABELS[t.status]} · masuk ${t.checkIn}${t.checkOut ? ` · pulang ${t.checkOut}` : ''}` : t.status === 'LEAVE' ? 'Cuti/izin' : 'Belum catat masuk',
          warn: !t.checkIn && t.status !== 'LEAVE' && mine.shiftsToday.length > 0, href: '/staff/attendance',
          definition: '1 bila Anda sudah mencatat masuk hari ini, 0 bila belum. Terlambat bila masuk lewat dari jam mulai tugas pertama ditambah toleransi.',
          source: 'staff_attendance_event, staff_attendance_record, work_shift',
        });
      }
      const quick = await this.leave.myQuick(auth);
      if (quick) {
        const annual = quick.balances.find((b) => b.type.annualQuotaDays !== null && b.type.code === 'CUTI_TAHUNAN') ?? quick.balances.find((b) => b.type.annualQuotaDays !== null);
        if (annual) out.push({
          key: 'my_leave_remaining', label: `Sisa ${annual.type.name}`, value: annual.remaining, note: quick.pending ? `${quick.pending} pengajuan menunggu` : `dari ${annual.type.annualQuotaDays} hari`, href: '/staff/leave',
          definition: `Kuota ${annual.type.name} tahun ajaran aktif dikurangi hari cuti yang sudah disetujui.`, source: 'leave_type, leave_request',
        });
      }
    }
    // FR-20.2 pimpinan: cuti menunggu, pegawai belum masuk/terlambat hari ini.
    if (auth.permissions.has('leave:approve') && (role === 'MANAGEMENT' || role === 'ADMIN')) {
      out.push({
        key: 'leave_pending', label: 'Cuti/izin menunggu persetujuan', value: await this.leave.pendingCount(auth.schoolId), warn: true, href: '/management/leave',
        definition: 'Pengajuan cuti/izin pegawai yang belum disetujui atau ditolak.', source: 'leave_request',
      });
    }
    if (auth.permissions.has('staff-attendance:read') && (role === 'MANAGEMENT' || role === 'ADMIN')) {
      const t = await this.staffAttendance.todaySummary(auth.schoolId);
      out.push({
        key: 'staff_not_checked_in', label: 'Pegawai bertugas belum masuk', value: t.notIn, note: `dari ${t.scheduled} pegawai bertugas · ${t.late} terlambat`, warn: true, href: '/admin/staff-attendance',
        definition: 'Pegawai dengan tugas terjadwal hari ini yang belum mencatat masuk dan tidak sedang cuti/izin.', source: 'work_shift, staff_attendance_event, leave_request',
      });
    }
    // FR-20.3 admin: koreksi kehadiran menunggu.
    if (auth.permissions.has('staff-attendance:manage') && role === 'ADMIN') {
      out.push({
        key: 'staff_corrections_pending', label: 'Koreksi kehadiran pegawai menunggu', value: (await this.staffAttendance.corrections(auth, { status: 'PENDING' })).length, warn: true, href: '/admin/staff-attendance?tab=koreksi',
        definition: 'Pengajuan koreksi jam masuk/pulang pegawai yang belum diputuskan.', source: 'staff_attendance_correction',
      });
    }
    // FR-19.6 kurikulum: pertemuan pada cuti guru yang belum punya pengganti.
    if (auth.permissions.has('curriculum:manage') && role === 'CURRICULUM') {
      out.push({
        key: 'substitutes_needed', label: 'Pertemuan perlu guru pengganti', value: await this.leave.openCoverage(auth), warn: true, href: '/academics/substitutes',
        definition: 'Pertemuan 14 hari ke depan pada cuti guru yang sudah disetujui, yang belum diberi guru pengganti atau ditiadakan.', source: 'leave_request, timetable_slot, schedule_exception',
      });
    }
    return out;
  }
}
