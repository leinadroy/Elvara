# PRD lanjutan: R3 Keuangan & Layanan

Rincian kebutuhan rilis **R3 Keuangan & Layanan** untuk Elvara School Ecosystem. Dokumen ini melanjutkan [PRD utama](prd.md) bagian 6 dan [PRD R2](prd-r2.md). Dasar rancangan: modul [guru & staf](teacher_staff_management.md), [keuangan](finance_payment_management.md), [perpustakaan](library_learning_resource_management.md), [fasilitas](facility_campus_management.md), [aset](maintenance_asset_management.md), [ekstrakurikuler](extracurricular_school_activities.md), [kantin](canteen_school_services.md), [transportasi](transportation_management.md), serta `architecture_blueprint/05_database_core_tables.md` bagian D dan `06_database_domain_tables.md` bagian A–C.

- **Status:** Draf. Tahap R3a sudah dibangun (default ADR 0006); tahap lain menunggu keputusan di bagian 6.
- **Tanggal:** 30 November 2026
- **Syarat mulai:** R0 selesai (sudah). Tahap R3c (keuangan) menunggu keputusan D5.

## 1. Tujuan R3

1. Sekolah mencatat jadwal kerja, kehadiran, serta cuti dan izin pegawai tanpa spreadsheet terpisah, dengan riwayat yang bisa diperiksa.
2. Layanan sekolah sehari-hari (perpustakaan, peminjaman ruang, aset dan perbaikan, ekstrakurikuler) berjalan di aplikasi yang sama.
3. Tagihan dan pembayaran siswa tercatat per siswa, terlihat oleh wali, dan dapat direkonsiliasi tanpa menimpa transaksi.

**Di luar R3:** penggajian, akuntansi umum (buku besar), integrasi perangkat absensi otomatis (fingerprint/QR) selain catatan web, evaluasi kinerja pegawai.

## 2. Tahap pembangunan

R3 terlalu besar untuk satu rilis. Dibagi empat tahap yang bisa dirilis sendiri-sendiri:

| Tahap | Isi | Syarat |
| --- | --- | --- |
| **R3a Pegawai** | Pola jadwal kerja, kehadiran pegawai, koreksi, cuti dan izin, beranda | Default ADR 0006 (dapat diubah sekolah) |
| R3b Layanan | Perpustakaan, peminjaman ruang, aset dan tiket perbaikan, ekstrakurikuler | Pemilik proses tiap layanan |
| R3c Keuangan | Komponen biaya, tagihan, pembayaran, alokasi, rekonsiliasi, refund, portal wali | Keputusan D5 |
| R3d Layanan berbayar | Kantin, transportasi | R3c, dan sekolah memang memakai layanan ini |

## 3. Kebutuhan fungsional R3a

### E17. Pola jadwal kerja

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-17.1 | Admin menetapkan pola kerja mingguan per pegawai: hari kerja, jam mulai–selesai, lokasi, judul, berlaku mulai–sampai. Pola lama tidak ditimpa; mengganti pola = mengakhiri pola lama dan membuat pola baru. | Must |
| FR-17.2 | Admin membuat tugas harian (`work_shift`) dari pola untuk rentang tanggal tertentu. Hari libur pada kalender akademik, cuti yang disetujui, dan tugas yang sudah ada dilewati; hasilnya melaporkan berapa yang dibuat dan dilewati. Proses aman diulang. | Must |
| FR-17.3 | Tugas yang dibuat dari pola tetap bisa dibatalkan per tanggal seperti tugas R1 (ADR 0004). | Must |

### E18. Kehadiran pegawai

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-18.1 | Pegawai mencatat masuk dan pulang lewat web. Setiap catatan disimpan sebagai kejadian mentah yang tidak diubah (waktu, sumber, pencatat); kiriman ulang tidak menggandakan kejadian. | Must |
| FR-18.2 | Sistem menghitung satu hasil harian per pegawai: jam masuk pertama, jam pulang terakhir, status (hadir, terlambat, cuti/izin, alpa, belum ada catatan). Terlambat bila masuk melewati jam mulai tugas pertama hari itu ditambah toleransi. | Must |
| FR-18.3 | Hari yang sudah lewat, ada tugas terjadwal, tanpa catatan masuk dan tanpa cuti disetujui, menjadi **alpa** saat difinalisasi. Hari tanpa tugas tidak dihitung alpa. Menambah atau membatalkan tugas untuk hari ini atau hari lalu langsung menghitung ulang hasil hari itu. | Must |
| FR-18.4 | Pegawai mengajukan koreksi untuk satu tanggal (jam masuk/pulang usulan dan alasan). Admin kepegawaian menyetujui atau menolak; pengaju tidak dapat memutuskan koreksinya sendiri. Persetujuan memperbarui hasil harian; kejadian mentah tetap ada, nilai lama dan baru tersimpan. | Must |
| FR-18.5 | Admin dan pimpinan melihat rekap harian semua pegawai dan rekap bulanan per pegawai. | Must |

### E19. Cuti dan izin

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-19.1 | Admin mengelola jenis cuti/izin: kode, nama, kuota hari per tahun ajaran (kosong = tanpa kuota), aktif/nonaktif. | Must |
| FR-19.2 | Pegawai mengajukan cuti/izin: jenis, tanggal mulai–selesai, alasan. Sistem menghitung jumlah hari kerja (hari pada pola kerja pegawai, atau Senin–Jumat bila tanpa pola, di luar libur kalender akademik), memperlihatkan saldo, dan menolak pengajuan yang tumpang tindih dengan pengajuan lain yang masih menunggu atau disetujui. | Must |
| FR-19.3 | Pimpinan/admin menyetujui atau menolak dengan catatan; tidak dapat memutuskan pengajuannya sendiri. Persetujuan yang melebihi kuota ditolak. | Must |
| FR-19.4 | Cuti yang disetujui mengubah hasil kehadiran hari-hari itu menjadi cuti/izin (tidak dihitung alpa) dan tidak dihitung dua kali pada saldo. | Must |
| FR-19.5 | Pegawai dapat membatalkan pengajuan yang masih menunggu. Cuti yang sudah disetujui dibatalkan oleh pemberi persetujuan dengan alasan; saldo dan kehadiran dihitung ulang. | Must |
| FR-19.6 | Untuk guru, pengajuan memperlihatkan jumlah pertemuan mengajar yang terdampak (di luar hari libur). Halaman **Guru pengganti** untuk kurikulum menampilkan setiap pertemuan pada cuti guru yang menunggu/disetujui mulai hari ini, dan kurikulum menetapkan guru pengganti atau meniadakan pertemuan per tanggal (perubahan jadwal R1; pengganti yang sedang mengajar ditolak). Kurikulum diberi tahu saat cuti guru disetujui. | Should |
| FR-19.7 | Notifikasi dalam aplikasi ke pemberi persetujuan saat ada pengajuan baru, dan ke pegawai saat diputuskan. | Should |

### E20. Beranda R3a

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-20.1 | **Pegawai:** status kehadiran hari ini (sudah masuk/pulang), sisa kuota cuti, pengajuan menunggu. | Must |
| FR-20.2 | **Pimpinan:** cuti menunggu persetujuan, pegawai belum masuk/terlambat hari ini. | Must |
| FR-20.3 | **Admin:** koreksi kehadiran menunggu. | Must |
| FR-20.4 | **Kurikulum:** pertemuan 14 hari ke depan pada cuti guru disetujui yang belum punya pengganti. | Should |

Semua angka mengikuti aturan FR-8.8 (definisi, sumber, waktu pembaruan).

**Kriteria penerimaan R3a:** pegawai hanya melihat kehadiran dan cutinya sendiri; kejadian mentah tidak berubah setelah koreksi; cuti tumpang tindih atau melebihi kuota ditolak lewat API langsung; hari cuti tidak menjadi alpa; finalisasi alpa aman dijalankan berulang.

## 4. Hak akses R3a

| Izin | Peran | Untuk |
| --- | --- | --- |
| `staff-attendance:read` | Admin, Pimpinan | Rekap kehadiran semua pegawai |
| `staff-attendance:manage` | Admin | Memutuskan koreksi kehadiran |
| `work-schedules:manage` | Admin | Pola kerja dan pembuatan tugas dari pola |
| `leave:approve` | Pimpinan, Admin | Memutuskan cuti/izin |
| `leave:manage` | Admin | Jenis cuti/izin dan kuota |

Pegawai (siapa pun yang terhubung ke data pegawai) mencatat kehadiran dan mengajukan cuti untuk dirinya sendiri tanpa izin tambahan.

## 5. Tabel R3a (blueprint bagian D)

`work_schedule`, `work_shift` (sudah ada sejak R1, ditambah tautan ke pola), `staff_attendance_event`, `staff_attendance_record`, `staff_attendance_correction`, `leave_type` (pengganti sederhana `leave_policy_version`), `leave_request`. Rincian kolom ada di [model data](r0-data-model.md).

## 6. Keputusan terbuka R3

| ID | Keputusan | Memblokir | Status |
| --- | --- | --- | --- |
| D5 | Struktur biaya, gateway pembayaran, rekonsiliasi, pembatalan dan refund | R3c | Terbuka |
| D12 | Jam kerja, toleransi terlambat, jenis cuti dan kuota, alur persetujuan | R3a | Default sementara: [ADR 0006](adr/0006-r3a-kehadiran-cuti-pegawai.md) |
| D13 | Pemilik proses perpustakaan, ruang, aset, ekstrakurikuler; denda perpustakaan | R3b | Terbuka |
| D14 | Apakah kantin dan transportasi dipakai sekolah pilot | R3d | Terbuka |

## 7. Urutan pembangunan R3a

1. PRD, ADR 0006, model data.
2. Pola kerja dan pembuatan tugas dari pola (E17).
3. Kehadiran pegawai, finalisasi alpa, koreksi (E18).
4. Jenis cuti, pengajuan, persetujuan, saldo, dampak ke kehadiran (E19).
5. Beranda R3a (E20), seed contoh, tes e2e lintas peran, uji browser.
