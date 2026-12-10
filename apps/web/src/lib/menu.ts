import type { Me, Permission, RoleKey } from "@smart-school/contracts";
import { homeFor } from "./areas";

export type MenuGroup = "Utama" | "Kelas & absensi" | "Akademik" | "Keamanan" | "Kantin & antar-jemput" | "Keselamatan & kesehatan" | "Keuangan" | "Layanan" | "Data induk" | "Sekolah" | "Pesan" | "Sistem" | "Akun saya";

type MenuDef = {
  href: string;
  label: string;
  group: MenuGroup;
  icon: MenuIcon;
  /** Kata kunci tambahan untuk kotak cari. */
  keywords?: string;
  permission?: Permission;
  /** Cukup salah satu izin ini. */
  anyPermission?: Permission[];
  roles?: RoleKey[];
  needsPerson?: boolean;
};

export type MenuIcon = "home" | "child" | "students" | "staff" | "family" | "users" | "building" | "calendar" | "upload" | "log" | "inbox" | "profile" | "lock" | "classes" | "timetable" | "attendance" | "settings" | "megaphone" | "bell" | "chart" | "book" | "wrench" | "trophy" | "door" | "package" | "shield" | "visitor" | "exit" | "alert" | "car" | "utensils" | "bus" | "route" | "pin" | "lifebuoy" | "heart" | "counsel" | "folder" | "wallet" | "receipt" | "camera" | "video";

export type MenuItem = Pick<MenuDef, "href" | "label" | "group" | "icon" | "keywords">;

/** Satu sumber menu untuk sidebar dan kotak cari. Hanya menu yang diizinkan untuk peran aktif yang ditampilkan. */
const MENU: MenuDef[] = [
  { href: "/dashboard", label: "Beranda", group: "Utama", icon: "home", keywords: "dashboard ringkasan" },
  { href: "/guardian/children", label: "Anak saya", group: "Utama", icon: "child", roles: ["GUARDIAN"], keywords: "anak wali" },
  { href: "/guardian/attendance", label: "Kehadiran anak", group: "Utama", icon: "attendance", roles: ["GUARDIAN"], keywords: "absensi alpa izin sakit" },
  { href: "/guardian/grades", label: "Nilai anak", group: "Utama", icon: "chart", roles: ["GUARDIAN"], keywords: "nilai penilaian akademik" },
  { href: "/guardian/activities", label: "Tugas anak", group: "Utama", icon: "classes", roles: ["GUARDIAN"] },
  { href: "/guardian/reports", label: "Rapor anak", group: "Utama", icon: "chart", roles: ["GUARDIAN"] },
  { href: "/guardian/timetable", label: "Jadwal anak", group: "Utama", icon: "timetable", roles: ["GUARDIAN"], keywords: "jadwal pelajaran" },
  { href: "/student/timetable", label: "Jadwal saya", group: "Utama", icon: "timetable", roles: ["STUDENT"], keywords: "jadwal pelajaran" },
  { href: "/student/attendance", label: "Kehadiran saya", group: "Utama", icon: "attendance", roles: ["STUDENT"], keywords: "absensi" },
  { href: "/student/grades", label: "Nilai saya", group: "Utama", icon: "chart", roles: ["STUDENT"], keywords: "nilai penilaian akademik" },
  { href: "/student/activities", label: "Tugas saya", group: "Utama", icon: "classes", roles: ["STUDENT"] },
  { href: "/student/reports", label: "Rapor saya", group: "Utama", icon: "chart", roles: ["STUDENT"] },
  { href: "/staff/schedule", label: "Jadwal tugas saya", group: "Utama", icon: "calendar", roles: ["STAFF", "TEACHER", "SECURITY"], needsPerson: true, keywords: "shift piket tugas staf jaga pos" },
  { href: "/staff/attendance", label: "Kehadiran saya", group: "Utama", icon: "attendance", roles: ["STAFF", "TEACHER", "CURRICULUM", "SECURITY", "COUNSELOR", "HEALTH"], needsPerson: true, keywords: "absen masuk pulang presensi pegawai koreksi" },
  { href: "/staff/leave", label: "Cuti dan izin", group: "Utama", icon: "calendar", roles: ["STAFF", "TEACHER", "CURRICULUM", "SECURITY", "COUNSELOR", "HEALTH"], needsPerson: true, keywords: "cuti izin sakit dinas saldo" },
  { href: "/teacher/attendance", label: "Absensi hari ini", group: "Kelas & absensi", icon: "attendance", permission: "attendance:take", keywords: "absen presensi kelas jadwal mengajar" },
  { href: "/teacher/assessments", label: "Penilaian", group: "Akademik", icon: "chart", roles: ["TEACHER"], keywords: "nilai penilaian draf kelas mapel" },
  { href: "/teacher/reports", label: "Rapor kelas", group: "Akademik", icon: "chart", roles: ["TEACHER"] },
  { href: "/teacher/attendance/corrections", label: "Koreksi absensi", group: "Kelas & absensi", icon: "inbox", anyPermission: ["attendance:take", "attendance:manage"], keywords: "koreksi wali kelas" },
  { href: "/academics/attendance-recap", label: "Rekap absensi", group: "Kelas & absensi", icon: "chart", anyPermission: ["attendance:read", "attendance:take"], keywords: "rekap persentase kehadiran" },
  { href: "/academics/calendar", label: "Kalender akademik", group: "Akademik", icon: "calendar", permission: "classes:read", keywords: "agenda ujian libur rapor semester" },
  { href: "/academics/calendar", label: "Kalender akademik", group: "Utama", icon: "calendar", roles: ["TEACHER", "STAFF", "STUDENT", "GUARDIAN"], keywords: "agenda ujian libur rapor semester" },
  { href: "/academics/classes", label: "Kelas", group: "Akademik", icon: "classes", permission: "classes:read", keywords: "kelas rombongan belajar wali kelas penempatan" },
  { href: "/academics/timetable", label: "Jadwal pelajaran", group: "Akademik", icon: "timetable", permission: "classes:read", keywords: "jadwal benturan terbit" },
  { href: "/academics/substitutes", label: "Guru pengganti", group: "Akademik", icon: "timetable", permission: "curriculum:manage", keywords: "cuti guru pengganti perubahan jadwal tiadakan" },
  { href: "/academics/grading", label: "Skema nilai", group: "Akademik", icon: "chart", permission: "grading:read", keywords: "bobot komponen nilai kktp capaian pembelajaran rapor" },
  { href: "/academics/grade-recap", label: "Rekap nilai sekolah", group: "Akademik", icon: "chart", permission: "grading:read" },
  { href: "/academics/report-progress", label: "Progres rapor", group: "Akademik", icon: "chart", permission: "grading:read", keywords: "rapor rombel kelengkapan baca" },
  { href: "/academics/report-review", label: "Peninjauan rapor", group: "Akademik", icon: "chart", permission: "report-cards:approve" },
  { href: "/academics/setup", label: "Pengaturan akademik", group: "Akademik", icon: "settings", permission: "classes:read", keywords: "tingkat program jurusan mapel mata pelajaran jam pelajaran penugasan guru" },
  { href: "/student/extracurriculars", label: "Ekstrakurikuler saya", group: "Utama", icon: "trophy", roles: ["STUDENT"], keywords: "ekstrakurikuler klub daftar" },
  { href: "/guardian/extracurriculars", label: "Ekstrakurikuler anak", group: "Utama", icon: "trophy", roles: ["GUARDIAN"], keywords: "ekstrakurikuler klub" },
  { href: "/security/visits", label: "Tamu di pos", group: "Keamanan", icon: "visitor", permission: "security:operate", keywords: "tamu check-in check-out badge pengunjung satpam" },
  { href: "/security/exit-permits", label: "Pelepasan siswa", group: "Keamanan", icon: "exit", permission: "security:operate", keywords: "izin keluar jemput penjemput pulang awal satpam" },
  { href: "/security/incidents", label: "Insiden keamanan", group: "Keamanan", icon: "alert", anyPermission: ["security-incidents:report", "security-incidents:read", "security-incidents:manage"], keywords: "insiden kejadian lapor pencurian perkelahian penyusup kerusakan darurat" },
  { href: "/security/vehicles", label: "Kendaraan di pos", group: "Keamanan", icon: "car", permission: "security:operate", keywords: "kendaraan parkir mobil motor nomor polisi plat tamu vendor" },
  { href: "/security/scan", label: "Pindai kartu", group: "Keamanan", icon: "door", permission: "security:operate", keywords: "pindai scan kartu akses qr gerbang masuk keluar tablet" },
  { href: "/security/access-log", label: "Log gerbang", group: "Keamanan", icon: "log", anyPermission: ["access-log:read", "access:manage", "security:operate"], keywords: "log gerbang masuk keluar anomali di dalam kampus okupansi" },
  { href: "/security/alarms", label: "Alarm", group: "Keamanan", icon: "alert", anyPermission: ["security:operate", "access-log:read"], keywords: "alarm kebakaran pintu paksa penyusup akui eskalasi uji" },
  { href: "/security/cameras", label: "Kamera CCTV", group: "Keamanan", icon: "camera", anyPermission: ["access:manage", "access-log:read", "security:operate"], keywords: "kamera cctv daftar area rekaman" },
  { href: "/security/footage-requests", label: "Permintaan rekaman", group: "Keamanan", icon: "video", anyPermission: ["footage:request", "footage:approve", "access:manage"], keywords: "rekaman cctv video permintaan setujui amankan" },
  { href: "/security/access-cards", label: "Kartu akses", group: "Keamanan", icon: "profile", permission: "access:manage", keywords: "kartu akses qr cetak terbitkan cabut hilang" },
  { href: "/security/access-points", label: "Titik akses dan perangkat", group: "Keamanan", icon: "door", permission: "access:manage", keywords: "titik akses gerbang pintu perangkat pembaca kartu palang kunci" },
  { href: "/security/posts", label: "Pos jaga", group: "Keamanan", icon: "shield", permission: "security:operate", keywords: "pos petugas keamanan satpam bertugas jaga" },
  { href: "/security/parking", label: "Area parkir", group: "Keamanan", icon: "car", permission: "parking:manage", keywords: "parkir area kapasitas kendaraan pegawai" },
  { href: "/security/reports", label: "Laporan keamanan", group: "Keamanan", icon: "chart", permission: "security-reports:read", keywords: "laporan keamanan rekap tamu insiden kendaraan ekspor csv waktu respons" },
  { href: "/exit-permits", label: "Izin keluar siswa", group: "Keamanan", icon: "exit", permission: "exit-permits:approve", keywords: "izin keluar pulang awal jemput persetujuan wali kelas" },
  { href: "/visits", label: "Tamu saya", group: "Keamanan", icon: "visitor", permission: "visits:register", keywords: "tamu praregistrasi kunjungan pengunjung" },
  { href: "/vehicles", label: "Kendaraan saya", group: "Akun saya", icon: "car", permission: "vehicles:register", needsPerson: true, keywords: "kendaraan pribadi nomor polisi plat motor mobil parkir" },
  { href: "/guardian/exit-permits", label: "Izin keluar anak", group: "Utama", icon: "exit", roles: ["GUARDIAN"], keywords: "izin pulang awal jemput sakit" },
  { href: "/student/exit-permits", label: "Izin keluar saya", group: "Utama", icon: "exit", roles: ["STUDENT"], keywords: "izin pulang awal jemput" },
  { href: "/student/canteen", label: "Kantin", group: "Utama", icon: "utensils", roles: ["STUDENT"], keywords: "pesan makan jajan menu istirahat" },
  { href: "/guardian/finance", label: "Tagihan anak", group: "Utama", icon: "wallet", roles: ["GUARDIAN"], keywords: "spp bayar tagihan transfer kuitansi keuangan" },
  { href: "/guardian/canteen", label: "Kantin anak", group: "Utama", icon: "utensils", roles: ["GUARDIAN"], keywords: "pesan makan jajan menu istirahat" },
  { href: "/student/transport", label: "Antar-jemput saya", group: "Utama", icon: "bus", roles: ["STUDENT"], keywords: "bus jemputan halte" },
  { href: "/guardian/transport", label: "Antar-jemput anak", group: "Utama", icon: "bus", roles: ["GUARDIAN"], keywords: "bus jemputan halte daftar tidak ikut" },
  { href: "/canteen/queue", label: "Antrean pesanan", group: "Kantin & antar-jemput", icon: "utensils", anyPermission: ["canteen:operate", "canteen:manage"], keywords: "pesanan siap diambil kios tablet" },
  { href: "/canteen/menu", label: "Menu kantin", group: "Kantin & antar-jemput", icon: "utensils", anyPermission: ["canteen:operate", "canteen:manage"], keywords: "menu harga habis alergen persetujuan" },
  { href: "/canteen/recap", label: "Rekap kantin", group: "Kantin & antar-jemput", icon: "chart", anyPermission: ["canteen:operate", "canteen:manage"], keywords: "rekap pesanan terlaris tidak diambil" },
  { href: "/canteen/settlements", label: "Setoran saldo kantin", group: "Kantin & antar-jemput", icon: "wallet", roles: ["CANTEEN"], keywords: "setoran saldo pesanan dibayar sekolah" },
  { href: "/canteen/tenants", label: "Kios kantin", group: "Kantin & antar-jemput", icon: "building", permission: "canteen:manage", keywords: "tenant kios pengelola kerja sama akun kantin" },
  { href: "/canteen/windows", label: "Jam ambil kantin", group: "Kantin & antar-jemput", icon: "timetable", permission: "canteen:manage", keywords: "istirahat batas pesan jendela" },
  { href: "/canteen/today", label: "Menu kantin hari ini", group: "Layanan", icon: "utensils", roles: ["ADMIN", "MANAGEMENT", "CURRICULUM", "TEACHER", "STAFF", "SECURITY", "COUNSELOR", "HEALTH"], keywords: "kantin menu makan" },
  { href: "/transport/trips", label: "Perjalanan antar-jemput", group: "Kantin & antar-jemput", icon: "bus", anyPermission: ["transport:manage", "transport:read"], keywords: "bus jemputan manifest naik turun terlambat" },
  { href: "/transport/trips?mine=1", label: "Pendampingan antar-jemput", group: "Utama", icon: "bus", roles: ["STAFF", "TEACHER", "CURRICULUM", "SECURITY"], needsPerson: true, keywords: "pendamping pengemudi sopir manifest naik turun bus" },
  { href: "/transport/enrollments", label: "Pendaftaran antar-jemput", group: "Kantin & antar-jemput", icon: "inbox", anyPermission: ["transport:manage", "transport:read"], keywords: "daftar tunggu kapasitas kursi" },
  { href: "/transport/routes", label: "Rute antar-jemput", group: "Kantin & antar-jemput", icon: "route", anyPermission: ["transport:manage", "transport:read"], keywords: "rute halte pendamping versi" },
  { href: "/transport/recap", label: "Rekap antar-jemput", group: "Kantin & antar-jemput", icon: "chart", anyPermission: ["transport:manage", "transport:read"], keywords: "rekap perjalanan naik tidak naik lewat batas" },
  { href: "/transport/stops", label: "Halte", group: "Kantin & antar-jemput", icon: "pin", permission: "transport:manage", keywords: "halte titik jemput usulan wali" },
  { href: "/transport/vehicles", label: "Kendaraan sekolah", group: "Kantin & antar-jemput", icon: "car", anyPermission: ["transport:manage", "transport:read"], keywords: "bus kapasitas layak nomor polisi" },
  { href: "/safety/help", label: "Bantuan & lapor", group: "Utama", icon: "lifebuoy", permission: "safety:report", keywords: "bantuan lapor perundungan bullying kekerasan ancaman pelecehan sos darurat bk aman rahasia" },
  { href: "/safety/reports", label: "Laporan keselamatan saya", group: "Akun saya", icon: "lifebuoy", permission: "safety:report", keywords: "laporan saya status pesan konselor" },
  { href: "/safety/counseling/mine", label: "Konseling", group: "Utama", icon: "counsel", permission: "counseling:request", keywords: "konseling bk curhat jadwal karier belajar" },
  { href: "/finance/invoices", label: "Tagihan", group: "Keuangan", icon: "wallet", permission: "finance:read", keywords: "spp invoice piutang tunggakan jatuh tempo" },
  { href: "/finance/payments", label: "Pembayaran", group: "Keuangan", icon: "receipt", permission: "finance:read", keywords: "bayar kuitansi transfer tunai verifikasi konfirmasi" },
  { href: "/finance/students", label: "Rekening siswa", group: "Keuangan", icon: "students", permission: "finance:read", keywords: "saldo siswa riwayat bayar" },
  { href: "/finance/billing", label: "Terbitkan tagihan", group: "Keuangan", icon: "upload", permission: "finance:manage", keywords: "tagihan massal bulanan spp batch" },
  { href: "/finance/canteen", label: "Saldo kantin", group: "Keuangan", icon: "utensils", permission: "finance:read", keywords: "saldo kantin prabayar uang jajan isi saldo setoran kios" },
  { href: "/finance/approvals", label: "Persetujuan keuangan", group: "Keuangan", icon: "inbox", permission: "finance:read", keywords: "setujui keringanan refund pembatalan pengurangan" },
  { href: "/finance/discounts", label: "Keringanan", group: "Keuangan", icon: "heart", permission: "finance:read", keywords: "beasiswa potongan diskon" },
  { href: "/finance/refunds", label: "Refund", group: "Keuangan", icon: "exit", permission: "finance:read", keywords: "pengembalian dana saldo" },
  { href: "/finance/reconciliation", label: "Rekonsiliasi mutasi", group: "Keuangan", icon: "log", permission: "finance:read", keywords: "mutasi rekening bank csv cocok" },
  { href: "/finance/reports", label: "Laporan keuangan", group: "Keuangan", icon: "chart", permission: "finance:read", keywords: "laporan piutang umur tagihan penerimaan" },
  { href: "/finance/catalog", label: "Jenis & rencana biaya", group: "Keuangan", icon: "package", permission: "finance:read", keywords: "jenis biaya tarif spp rencana" },
  { href: "/finance/settings", label: "Pengaturan keuangan", group: "Keuangan", icon: "settings", permission: "finance:read", keywords: "rekening sekolah pengingat tutup periode bulan" },
  { href: "/safety/triage", label: "Antrean laporan", group: "Keselamatan & kesehatan", icon: "inbox", permission: "safety:triage", keywords: "laporan keselamatan baru triase urgensi" },
  { href: "/safety/cases", label: "Kasus keselamatan", group: "Keselamatan & kesehatan", icon: "folder", roles: ["COUNSELOR", "MANAGEMENT", "CURRICULUM", "TEACHER", "STAFF", "SECURITY", "HEALTH"], needsPerson: true, keywords: "kasus tim tugas catatan penanganan" },
  { href: "/safety/emergencies", label: "SOS", group: "Keselamatan & kesehatan", icon: "alert", permission: "sos:respond", keywords: "sos darurat bantuan akui menuju lokasi" },
  { href: "/safety/counseling", label: "Antrean konseling", group: "Keselamatan & kesehatan", icon: "counsel", permission: "counseling:manage", keywords: "permintaan konseling jadwalkan tolak" },
  { href: "/safety/counseling/appointments", label: "Janji konseling", group: "Keselamatan & kesehatan", icon: "calendar", permission: "counseling:manage", keywords: "jadwal sesi catatan konseling" },
  { href: "/safety/oversight", label: "Pengawasan keselamatan", group: "Keselamatan & kesehatan", icon: "shield", permission: "safety:oversee", keywords: "kasus akses darurat eskalasi kepala sekolah" },
  { href: "/safety/analytics", label: "Ringkasan keselamatan", group: "Keselamatan & kesehatan", icon: "chart", anyPermission: ["safety:oversee", "safety:triage"], keywords: "agregat statistik laporan kasus sos uks konseling" },
  { href: "/health/visits", label: "Kunjungan ruang kesehatan", group: "Keselamatan & kesehatan", icon: "heart", permission: "health:record", keywords: "uks sakit cedera dipulangkan rujuk" },
  { href: "/library", label: "Katalog perpustakaan", group: "Layanan", icon: "book", keywords: "buku pustaka cari judul pengarang isbn" },
  { href: "/library/my", label: "Pinjaman buku saya", group: "Layanan", icon: "book", roles: ["STUDENT", "TEACHER", "STAFF", "CURRICULUM"], needsPerson: true, keywords: "pinjam buku jatuh tempo denda" },
  { href: "/library/digital", label: "Materi digital", group: "Layanan", icon: "book", keywords: "ebook modul unduh pdf bacaan digital" },
  { href: "/library/circulation", label: "Sirkulasi perpustakaan", group: "Layanan", icon: "book", permission: "library:manage", keywords: "pinjam kembali perpanjang denda terlambat barcode" },
  { href: "/facilities/bookings", label: "Pemesanan ruang", group: "Layanan", icon: "door", permission: "room-bookings:request", keywords: "booking pinjam ruang aula lab rapat" },
  { href: "/facilities/agenda", label: "Agenda ruang", group: "Layanan", icon: "calendar", permission: "room-bookings:request", keywords: "jadwal ruang mingguan pemakaian" },
  { href: "/facilities/rooms", label: "Pengaturan ruang", group: "Layanan", icon: "building", permission: "facilities:manage", keywords: "ruang dapat dipesan penutupan tutup ruang" },
  { href: "/security/incidents/new", label: "Lapor kejadian keamanan", group: "Layanan", icon: "alert", permission: "security-incidents:report", roles: ["MANAGEMENT", "CURRICULUM", "TEACHER", "STAFF"], keywords: "lapor insiden keamanan kejadian guru piket perkelahian pencurian" },
  { href: "/maintenance/tickets", label: "Laporan kerusakan", group: "Layanan", icon: "wrench", permission: "maintenance:report", keywords: "tiket perbaikan rusak lapor teknisi" },
  { href: "/maintenance/plans", label: "Pemeliharaan rutin", group: "Layanan", icon: "wrench", permission: "maintenance:manage", keywords: "preventif servis berkala jadwal perawatan" },
  { href: "/maintenance/assets", label: "Aset sekolah", group: "Layanan", icon: "package", permission: "assets:manage", keywords: "inventaris barang tag lokasi" },
  { href: "/extracurriculars", label: "Ekstrakurikuler", group: "Layanan", icon: "trophy", anyPermission: ["extracurricular:manage", "attendance:take"], keywords: "ekskul klub pembina pendaftar latihan" },
  { href: "/admin/students", label: "Siswa", group: "Data induk", icon: "students", permission: "people:read", keywords: "murid nis nisn" },
  { href: "/admin/employees", label: "Pegawai", group: "Data induk", icon: "staff", permission: "people:read", keywords: "guru staf nip" },
  { href: "/admin/guardians", label: "Orang tua / wali", group: "Data induk", icon: "family", permission: "people:read", keywords: "ortu wali" },
  { href: "/admin/corrections", label: "Pengajuan koreksi", group: "Data induk", icon: "inbox", permission: "corrections:review", keywords: "koreksi perubahan data" },
  { href: "/admin/imports", label: "Impor data", group: "Data induk", icon: "upload", permission: "imports:manage", keywords: "csv excel xlsx" },
  { href: "/admin/school", label: "Gedung & ruang", group: "Sekolah", icon: "building", permission: "school:read", keywords: "kelas lab ruangan lantai" },
  { href: "/admin/staff-schedule", label: "Jadwal tugas staf", group: "Sekolah", icon: "calendar", permission: "work-shifts:read", keywords: "shift piket tugas pegawai" },
  { href: "/admin/work-schedules", label: "Pola kerja pegawai", group: "Sekolah", icon: "timetable", permission: "work-schedules:manage", keywords: "jam kerja shift pola mingguan" },
  { href: "/admin/staff-attendance", label: "Kehadiran pegawai", group: "Sekolah", icon: "attendance", permission: "staff-attendance:read", keywords: "absen guru staf terlambat alpa koreksi" },
  { href: "/management/leave", label: "Persetujuan cuti", group: "Sekolah", icon: "inbox", permission: "leave:approve", keywords: "cuti izin pegawai persetujuan" },
  { href: "/admin/leave-types", label: "Jenis cuti", group: "Sekolah", icon: "settings", permission: "leave:manage", keywords: "kuota cuti izin" },
  { href: "/admin/academic-years", label: "Tahun ajaran", group: "Sekolah", icon: "calendar", permission: "academic-years:read", keywords: "semester" },
  { href: "/admin/accounts", label: "Akun pengguna", group: "Sistem", icon: "users", permission: "accounts:manage", keywords: "user peran role mfa" },
  { href: "/safety/settings", label: "Pengaturan keselamatan", group: "Sistem", icon: "settings", permission: "safety:settings", keywords: "sos nomor bantuan aktifkan" },
  { href: "/admin/audit", label: "Log audit", group: "Sistem", icon: "log", permission: "audit:read", keywords: "riwayat aktivitas" },
  { href: "/messages/announcements", label: "Pengumuman", group: "Pesan", icon: "megaphone", keywords: "info berita sekolah" },
  { href: "/messages/notifications", label: "Notifikasi", group: "Pesan", icon: "bell", keywords: "pemberitahuan" },
  { href: "/me", label: "Profil saya", group: "Akun saya", icon: "profile", needsPerson: true, keywords: "data diri dokumen koreksi" },
  { href: "/me/access-card", label: "Kartu akses saya", group: "Akun saya", icon: "profile", roles: ["STUDENT", "TEACHER", "STAFF", "CURRICULUM", "MANAGEMENT", "ADMIN", "SECURITY", "CANTEEN", "COUNSELOR", "HEALTH"], needsPerson: true, keywords: "kartu akses qr gerbang hilang" },
  { href: "/me/security", label: "Keamanan akun", group: "Akun saya", icon: "lock", keywords: "kata sandi password mfa autentikator" },
];

export function menuFor(me: Me): MenuItem[] {
  return MENU.filter(
    (m) =>
      (!m.permission || me.permissions.includes(m.permission)) &&
      (!m.anyPermission || m.anyPermission.some((p) => me.permissions.includes(p))) &&
      (!m.roles || m.roles.includes(me.activeRole)) &&
      (!m.needsPerson || me.person),
  ).map(({ href, label, group, icon, keywords }) => ({ href: href === "/dashboard" ? homeFor(me.activeRole) : href, label, group, icon, keywords }));
}
