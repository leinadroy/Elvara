# PRD lanjutan: R3 Keuangan & Layanan

Rincian kebutuhan rilis **R3 Keuangan & Layanan** untuk Elvara School Ecosystem. Dokumen ini melanjutkan [PRD utama](prd.md) bagian 6 dan [PRD R2](prd-r2.md). Dasar rancangan: modul [guru & staf](teacher_staff_management.md), [keuangan](finance_payment_management.md), [perpustakaan](library_learning_resource_management.md), [fasilitas](facility_campus_management.md), [aset](maintenance_asset_management.md), [ekstrakurikuler](extracurricular_school_activities.md), [kantin](canteen_school_services.md), [transportasi](transportation_management.md), serta `architecture_blueprint/05_database_core_tables.md` bagian D dan `06_database_domain_tables.md` bagian A–C.

- **Status:** Draf. Tahap R3a (default ADR 0006), R3b (default ADR 0007), dan R3c (D5 diputuskan, [ADR 0013](adr/0013-d5-keuangan-manual.md), rincian di [PRD R3c](prd-r3c.md)) sudah dibangun. R3d dirinci di [PRD R3d](prd-r3d.md): R3d-1 (tanpa pembayaran) sudah dibangun dengan default D17 ([ADR 0011](adr/0011-r3d-kantin-transportasi.md)), R3d-2 (pembayaran: saldo kantin prabayar dan tagihan antar-jemput, [ADR 0014](adr/0014-r3d2-saldo-kantin-tagihan-antar-jemput.md)) sudah dibangun.
- **Tanggal:** 30 November 2026
- **Syarat mulai:** R0 selesai (sudah). D5 diputuskan 9 Desember 2026 (pembayaran manual dulu).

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
| **R3b Layanan** | Perpustakaan, peminjaman ruang, aset dan tiket perbaikan, ekstrakurikuler | Default ADR 0007 (dapat diubah sekolah) |
| **R3c Keuangan** | Komponen biaya, tagihan, pembayaran, alokasi, rekonsiliasi, refund, portal wali ([PRD R3c](prd-r3c.md)) | D5 diputuskan: [ADR 0013](adr/0013-d5-keuangan-manual.md) |
| R3d Kantin & transportasi | Menu dan pesan-ambil kantin, antar-jemput dan naik/turun siswa ([PRD R3d](prd-r3d.md)); pembayarannya di R3d-2 | R3d-1: D14 (diputuskan), default D17. R3d-2: [ADR 0014](adr/0014-r3d2-saldo-kantin-tagihan-antar-jemput.md) |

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
| FR-19.8 | Pegawai melampirkan bukti (PDF/gambar) pada pengajuan yang menunggu. Jenis yang ditandai wajib lampiran (default: sakit) tidak dapat disetujui tanpa lampiran; lampiran hanya dibuka pemilik dan pemberi persetujuan. | Should |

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
| D5 | Struktur biaya, gateway pembayaran, rekonsiliasi, pembatalan dan refund | R3c | Diputuskan 9 Desember 2026: pembayaran manual dulu ([ADR 0013](adr/0013-d5-keuangan-manual.md)); gateway masih terbuka |
| D12 | Jam kerja, toleransi terlambat, jenis cuti dan kuota, alur persetujuan | R3a | Default sementara: [ADR 0006](adr/0006-r3a-kehadiran-cuti-pegawai.md) |
| D13 | Pemilik proses perpustakaan, ruang, aset, ekstrakurikuler; denda perpustakaan | R3b | Default sementara: [ADR 0007](adr/0007-r3b-layanan-sekolah.md) |
| D14 | Apakah kantin dan transportasi dipakai sekolah pilot | R3d | Diputuskan 3 Desember 2026: keduanya dipakai ([PRD R3d](prd-r3d.md)) |
| D17 | SOP kantin dan antar-jemput | R3d-1 | Default sementara: [ADR 0011](adr/0011-r3d-kantin-transportasi.md) (R3d-1 sudah dibangun) |

## 7. Urutan pembangunan R3a

1. PRD, ADR 0006, model data.
2. Pola kerja dan pembuatan tugas dari pola (E17).
3. Kehadiran pegawai, finalisasi alpa, koreksi (E18).
4. Jenis cuti, pengajuan, persetujuan, saldo, dampak ke kehadiran (E19).
5. Beranda R3a (E20), seed contoh, tes e2e lintas peran, uji browser.

## 8. Kebutuhan fungsional R3b

Dasar: modul [perpustakaan](library_learning_resource_management.md), [fasilitas](facility_campus_management.md), [aset](maintenance_asset_management.md), [ekstrakurikuler](extracurricular_school_activities.md). Aturan default: [ADR 0007](adr/0007-r3b-layanan-sekolah.md).

### E21. Perpustakaan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-21.1 | Pustakawan mengelola judul (judul, penulis, penerbit, tahun, ISBN, kategori) dan eksemplar (barcode unik per sekolah, lokasi, kondisi). ISBN yang sudah ada diperingatkan. Judul/eksemplar yang pernah dipinjam tidak dihapus, hanya ditarik. | Must |
| FR-21.2 | Pustakawan mengatur kebijakan pinjam per jenis peminjam (siswa, pegawai): kuota, lama pinjam, jumlah perpanjangan, denda per hari. | Must |
| FR-21.3 | Peminjaman: barcode eksemplar + peminjam (siswa/pegawai aktif). Ditolak bila eksemplar tidak tersedia, sedang dipinjam, atau kuota peminjam habis. Satu eksemplar tidak pernah punya dua pinjaman aktif (dijaga basis data). Jatuh tempo dan denda per hari disalin dari kebijakan saat itu. | Must |
| FR-21.4 | Pengembalian mencatat waktu dan kondisi (baik, rusak, hilang). Terlambat menghasilkan denda; rusak/hilang mengubah kondisi eksemplar. Perpanjangan sesuai kebijakan, ditolak bila sudah terlambat. | Must |
| FR-21.5 | Denda ditandai lunas atau dihapuskan dengan alasan; riwayat tercatat di audit. | Must |
| FR-21.6 | Siswa dan pegawai mencari katalog (ketersediaan) dan melihat pinjaman serta dendanya sendiri. | Must |
| FR-21.7 | Pustakawan mengunggah materi digital (PDF/gambar) dengan audiens dan catatan hak distribusi; pengguna mengunduh sesuai perannya lewat API, setiap unduhan tercatat. | Should |
| FR-21.8 | Peminjam memesan judul yang semua eksemplarnya dipinjam (antrean). Eksemplar yang kembali disimpan untuk antrean terdepan selama batas waktu, lalu kedaluwarsa ke antrean berikutnya; peminjam diberi tahu. Perpanjangan ditolak bila ada antrean. | Should |

### E22. Peminjaman ruang

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-22.1 | Pengelola menandai ruang yang dapat dipesan dan menutup ruang untuk rentang waktu dengan alasan (penutupan). | Must |
| FR-22.2 | Pegawai mengajukan pemesanan: ruang, tanggal, jam mulai–selesai, keperluan, jumlah peserta. Sistem langsung menolak benturan dengan pemesanan disetujui, penutupan, dan jadwal pelajaran terbit; peserta melebihi kapasitas ditolak. | Must |
| FR-22.3 | Admin menyetujui atau menolak dengan catatan; persetujuan diperiksa ulang secara atomik sehingga dua pemesanan bentrok tidak bisa sama-sama disetujui. Pemohon membatalkan pemesanannya sendiri. | Must |
| FR-22.4 | Agenda ruang per minggu menampilkan pemesanan disetujui, penutupan, dan jadwal pelajaran. Penutupan memperlihatkan pemesanan disetujui yang terdampak (tidak dibatalkan otomatis). | Must |
| FR-22.5 | Notifikasi ke admin saat ada pengajuan baru, dan ke pemohon saat diputuskan. | Should |
| FR-22.6 | Pemesanan dapat diulang tiap pekan sampai tanggal tertentu (satu seri); tanggal bentrok dilewati dan dilaporkan; seri dapat diputuskan atau dibatalkan sekaligus. | Should |
| FR-22.7 | Pemesanan kategori akademik (kurikulum/pengelola) diprioritaskan: saat disetujui menggeser pemesanan umum yang bentrok, pemohonnya diberi tahu. | Should |

### E23. Aset dan tiket perbaikan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-23.1 | Pengelola aset mencatat aset: tag unik, nama, kategori, lokasi ruang, kondisi, status. Pindah lokasi membuat riwayat perpindahan. Aset tidak dihapus; dilepas/hilang tetap punya riwayat. | Must |
| FR-23.2 | Semua pegawai melaporkan kerusakan: lokasi (wajib), aset (opsional), judul, uraian, dan apakah ruang tidak aman dipakai. Tiket mendapat nomor unik. | Must |
| FR-23.3 | Pengelola menetapkan prioritas dan petugas. Petugas yang ditugaskan memperbarui status (dikerjakan, menunggu material, selesai) dengan catatan. Pelapor atau pengelola menutup atau membuka kembali tiket. Setiap langkah tercatat sebagai linimasa. | Must |
| FR-23.4 | Tiket "ruang tidak aman" menutup ruang sejak dilaporkan sampai tiket ditutup; ruang tertutup tidak dapat dipesan. | Must |
| FR-23.5 | Notifikasi ke pengelola saat ada laporan baru, ke petugas saat ditugaskan, dan ke pelapor saat selesai. | Should |
| FR-23.6 | Pengelola membuat rencana pemeliharaan rutin per aset (interval hari, daftar periksa, petugas). Saat jatuh tempo dibuat tiket otomatis, satu per rencana; jatuh tempo berikutnya dihitung dari penutupan tiket; penundaan wajib alasan. | Should |
| FR-23.7 | Petugas atau pengelola mencatat material dan biaya referensi pada tiket yang masih terbuka; total tampil di tiket. | Should |
| FR-23.8 | Aset mencatat garansi, pemasok, harga perolehan, dan dokumen (nota, manual, kartu garansi); pengelola diingatkan saat garansi tinggal 30 hari. | Could |

### E24. Ekstrakurikuler

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-24.1 | Koordinator membuat ekskul per tahun ajaran: nama, kategori, uraian, jadwal latihan (teks), lokasi, kapasitas, pembina; status draf → dibuka → ditutup. | Must |
| FR-24.2 | Siswa melihat ekskul yang dibuka dan mendaftar. Satu siswa paling banyak satu pendaftaran aktif per ekskul (dijaga basis data). Siswa dapat mengundurkan diri. | Must |
| FR-24.3 | Koordinator atau pembina menerima/menolak. Penerimaan melebihi kapasitas tidak mungkin (atomik); bila penuh pendaftar masuk daftar tunggu, dan pengunduran diri menaikkan daftar tunggu pertama. | Must |
| FR-24.4 | Pembina membuat sesi latihan dan mencatat kehadiran peserta (hadir, izin, alpa), terpisah dari absensi kelas. Pembina hanya melihat ekskul yang ditugaskan kepadanya. | Must |
| FR-24.5 | Wali melihat ekskul anaknya beserta status dan rekap kehadiran latihan. | Should |
| FR-24.6 | Ekskul dapat mewajibkan persetujuan wali: pendaftar baru diterima setelah wali terverifikasi menyetujui; wali dapat menolak atau mencabut persetujuan; riwayat keputusan tersimpan. | Should |
| FR-24.7 | Prestasi siswa (lomba, tingkat, hasil, tanggal, bukti) diajukan siswa atau dicatat pembina/koordinator; pengajuan siswa diverifikasi sebelum tampil ke wali. | Should |
| FR-24.8 | Sesi latihan memperingatkan bila peserta punya pelajaran terbit pada jam yang sama. | Could |

### E25. Beranda R3b

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-25.1 | **Staf/Admin:** pinjaman terlambat, tiket terbuka, pemesanan ruang menunggu (admin). | Must |
| FR-25.2 | **Petugas tiket:** tiket yang ditugaskan kepadanya. **Pembina/koordinator:** pendaftar ekskul menunggu. | Should |
| FR-25.3 | **Siswa/pegawai:** pinjaman buku aktif dan jatuh tempo terdekat. | Should |

**Kriteria penerimaan R3b:** eksemplar tidak dapat dipinjam ganda dan kuota ditaati lewat API langsung; dua pemesanan bentrok tidak dapat sama-sama disetujui; ruang tertutup tidak dapat dipesan; petugas hanya mengubah tiket yang ditugaskan; pendaftaran ekskul tidak ganda dan tidak melampaui kapasitas; pembina hanya melihat ekskulnya; pengguna hanya melihat pinjaman, pemesanan, dan pendaftarannya sendiri.

## 9. Hak akses R3b

| Izin | Peran | Untuk |
| --- | --- | --- |
| `library:manage` | Admin, Staf | Katalog, eksemplar, sirkulasi, kebijakan, denda |
| `facilities:manage` | Admin | Ruang dapat dipesan, penutupan, keputusan pemesanan |
| `room-bookings:request` | Admin, Pimpinan, Kurikulum, Guru, Staf | Mengajukan pemesanan ruang |
| `assets:manage` | Admin, Staf | Data aset dan perpindahan |
| `maintenance:manage` | Admin, Staf | Prioritas, penugasan, menutup tiket |
| `maintenance:report` | Admin, Pimpinan, Kurikulum, Guru, Staf | Melaporkan kerusakan |
| `extracurricular:manage` | Admin, Kurikulum | Membuat ekskul, pembina, keputusan pendaftaran |

Pembina dan petugas tiket mendapat akses lewat penugasan (bukan izin peran). Siswa mendaftar ekskul dan semua pengguna mencari katalog tanpa izin tambahan.

## 10. Tabel R3b

`library_policy` (pengganti sederhana `loan_policy_version`; nilainya disalin ke `loan`), `catalog_item`, `book_copy`, `loan`, `library_fine`; kolom `room.bookable`, `room_booking`, `room_block`; `asset`, `asset_movement`, `maintenance_ticket`, `ticket_event` (petugas dicatat di tiket, menggantikan `work_order`), `maintenance_plan` (pengganti `maintenance_plan_version`), `ticket_material`; `reservation`, `digital_resource`; `extracurricular` (pengganti `activity` agar tidak tertukar dengan tugas belajar R2), `extracurricular_coach`, `extracurricular_member`, `extracurricular_session`, `extracurricular_attendance`. Rincian kolom ada di [model data](r0-data-model.md).

## 11. Urutan pembangunan R3b

1. PRD, ADR 0007, model data, izin.
2. Perpustakaan (E21).
3. Peminjaman ruang (E22).
4. Aset dan tiket (E23), termasuk penutupan ruang dari tiket.
5. Ekstrakurikuler (E24).
6. Beranda (E25), seed contoh, tes e2e lintas peran, uji browser.
