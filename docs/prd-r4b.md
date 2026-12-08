# PRD lanjutan: R4b Insiden Keamanan, Kendaraan, dan Laporan

Rincian kebutuhan tahap **R4b** untuk Elvara School Ecosystem: catatan dan penanganan insiden keamanan, kendaraan tamu dan vendor di pos, serta laporan keamanan per periode. Semuanya masih dijalankan petugas lewat web/tablet, tanpa perangkat gerbang. Dokumen ini melanjutkan [PRD R4a](prd-r4a.md). Dasar rancangan: modul [keamanan kampus](campus_security_access_control.md) bagian 2, 7, 9.3, 10, 12–15, `architecture_blueprint/04_dashboards_roles.md` (beranda 9 Keamanan) dan `06_database_domain_tables.md` (tabel `security_incident`, `visitor`, `visit`).

- **Status:** Dibangun 3 Desember 2026 dengan default D16 di [ADR 0010](adr/0010-r4b-insiden-kendaraan.md). Semua kebutuhan Must dan Should E31–E34 terpenuhi. Lanjutan 8 Desember 2026: FR-31.9 (pelaporan oleh pegawai lain), FR-35.1 (jaga lewat tengah malam), pemberitahuan wali siswa yang terlibat, dan ekspor oleh kepala sekolah, sebagai default sampai D16 diputuskan. FR-35.2 (keterangan izin keluar di absensi) belum dibangun.
- **Tanggal:** 3 Desember 2026
- **Syarat mulai:** R4a selesai (sudah). Aturan insiden dan kendaraan (D16) memakai default di bagian 3 sampai sekolah memutuskan.

## 1. Tujuan R4b

1. Petugas mencatat **insiden keamanan** di lapangan dalam satu menit dari tablet atau ponsel, dan koordinator **menanganinya sampai selesai** dengan jejak siapa melakukan apa dan kapan.
2. Pos mengetahui **kendaraan tamu dan vendor yang sedang berada di kampus**, di area parkir mana, dan kendaraan mana yang belum keluar.
3. Koordinator dan pimpinan membaca **laporan keamanan per periode** (tamu, izin keluar, kendaraan, insiden, waktu respons) tanpa membuka data pribadi yang tidak perlu; ekspor dibatasi dan diaudit.

**Di luar R4b:** perangkat gerbang, kartu/QR/NFC, pembaca nomor polisi otomatis, alarm, dan referensi CCTV (R4c); kasus keselamatan siswa, laporan rahasia, SOS, UKS/konseling (R4d); kendaraan antar-jemput sekolah (modul transportasi). R4b tidak menggantikan SOP darurat sekolah: kebakaran, kecelakaan berat, atau ancaman tetap ditangani lewat prosedur fisik dan nomor darurat lebih dulu, lalu dicatat.

## 2. Tahap R4

| Tahap | Isi | Syarat |
| --- | --- | --- |
| R4a Keamanan dasar | Peran Keamanan, pos jaga, tamu, izin keluar siswa, notifikasi sesuai penugasan | Sudah dibangun ([ADR 0009](adr/0009-r4a-keamanan-dasar.md)) |
| **R4b Insiden, kendaraan, laporan** | Insiden keamanan dan penanganannya, kendaraan tamu/vendor dan area parkir, kendaraan pegawai terdaftar, laporan dan ekspor keamanan | Default D16 (dapat diubah sekolah) |
| R4c Perangkat | Titik akses, kredensial, event gerbang, alarm, referensi CCTV | D6, D7 |
| R4d Keselamatan siswa | Kanal laporan rahasia, kasus, SOS, UKS/konseling | D6, kajian privasi |

## 3. Default sementara (D16)

Dipakai sampai sekolah memutuskan lain; semua bisa diubah lewat data atau satu tempat di kode. D16 adalah bagian D6 yang menyangkut insiden keamanan area dan kendaraan; bagian D6 lainnya (SOP keselamatan siswa, petugas siaga, retensi catatan sensitif kasus) tetap untuk R4d.

| Hal | Default |
| --- | --- |
| Pelapor insiden | Petugas keamanan (sedang bertugas atau tidak) dan admin. Pegawai lain melaporkan lewat petugas atau koordinator. |
| Penangan | **Admin sebagai koordinator keamanan** menerima, menugaskan penangan (petugas keamanan atau pegawai lain), dan menutup insiden. Kepala sekolah dapat membaca semua insiden. |
| Kategori | Kehilangan/pencurian, kerusakan/vandalisme, orang tidak dikenal/penyusup, perkelahian/kekerasan, kecelakaan/cedera, kebakaran/bahaya, gangguan ketertiban, lainnya. |
| Tingkat | Rendah, sedang, tinggi, darurat. **Tinggi dan darurat** langsung diberitahukan ke koordinator dan kepala sekolah. |
| Status | Dilaporkan → ditriase → ditangani → selesai; insiden selesai dapat dibuka kembali. Selesai wajib berisi ringkasan tindakan. Insiden tidak dihapus. |
| Target respons | Insiden tinggi/darurat ditriase dalam **15 menit**, sedang dalam 1 hari sekolah, rendah dalam 3 hari sekolah. Lewat target → pengingat ke koordinator. |
| Rujukan keselamatan siswa | Bila insiden menyangkut kekerasan terhadap siswa, perundungan, atau cedera siswa, pelapor atau koordinator menandai **perlu rujukan keselamatan siswa**. Uraian insiden itu hanya terbaca pelapor, koordinator, dan kepala sekolah; laporan umum hanya menampilkan kategori dan jumlah. Penanganan kasusnya di luar Elvara sampai R4d. |
| Bukti | Foto atau berkas (JPG, PNG, PDF; maks. 5 MB per berkas, 5 berkas per insiden) sebagai file privat; setiap unduhan tercatat. |
| Pihak terlibat | Siswa atau pegawai dipilih dari data sekolah (nama saja yang ditampilkan ke petugas); tamu dipilih dari kunjungan; orang lain cukup nama dan keterangan. Wali siswa tidak diberi tahu otomatis; koordinator atau wali kelas menghubungi dan mencatatnya. |
| Kendaraan yang dicatat | Kendaraan **tamu dan vendor/pengiriman** dicatat masuk dan keluar di pos. Kendaraan **pegawai** cukup didaftarkan sekali (nomor polisi dan jenis) dan tidak dicatat tiap hari. |
| Data kendaraan | Jenis (motor, mobil, truk/boks, lainnya), nomor polisi, kategori, nama pengemudi (opsional), area parkir, kunjungan terkait (opsional). Tanpa foto kendaraan. |
| Area parkir | Data area parkir per gedung dengan kapasitas opsional; angka terisi diberi label perkiraan. |
| Retensi | Nomor polisi kendaraan tamu/vendor dan nama pengemudi disamarkan **12 bulan** setelah kunjungan, bersama data tamu (FR-27.8). Kendaraan pegawai dihapus dari daftar saat pegawai nonaktif. Insiden disimpan tanpa batas sampai sekolah menetapkan retensi. |
| Ekspor | Hanya koordinator. Nama tamu, nomor polisi, dan nama pihak terlibat **disamarkan** di ekspor kecuali koordinator memilih menyertakannya dengan alasan; setiap ekspor tercatat di log audit. |

## 4. Kebutuhan fungsional

### E31. Insiden keamanan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-31.1 | **Lapor insiden:** petugas atau admin mengisi kategori, tingkat, waktu kejadian (default sekarang), lokasi (gedung dan ruang, atau keterangan area seperti "parkir motor"), judul singkat, uraian, dan tindakan awal. Formulir satu kolom yang nyaman di tablet dan ponsel; draf tidak hilang bila koneksi putus sesaat. | Must |
| FR-31.2 | Setiap insiden mendapat nomor urut per sekolah (mis. INS-2026-0007) dan status awal **dilaporkan**. | Must |
| FR-31.3 | **Pihak terlibat:** siswa, pegawai, tamu (dari kunjungan), atau orang lain, dengan peran korban, terduga pelaku, saksi, atau terlibat. | Must |
| FR-31.4 | **Bukti:** unggah foto/berkas sebagai file privat (batas di bagian 3); unduhan tercatat di audit. | Should |
| FR-31.5 | **Penanganan:** koordinator mentriase (menetapkan tingkat akhir dan penangan), lalu penangan menambah catatan tindakan. Status: dilaporkan, ditriase, ditangani, selesai, dibuka kembali. Menutup wajib berisi ringkasan; membuka kembali wajib berisi alasan. Setiap perubahan mencatat pelaku dan waktu, dan perubahan bersamaan memakai version check (409). | Must |
| FR-31.6 | **Rujukan keselamatan siswa:** tanda pada insiden yang membatasi uraian, bukti, dan pihak terlibat hanya untuk pelapor, koordinator, dan kepala sekolah; daftar dan laporan lain hanya menampilkan nomor, kategori, tingkat, dan status. Tanda hanya dapat dicabut koordinator dengan alasan. | Must |
| FR-31.7 | **Tiket perbaikan dari insiden:** untuk kerusakan/vandalisme, koordinator atau penangan membuat tiket perbaikan (modul R3b) dari insiden dengan lokasi dan uraian terisi; insiden dan tiket saling menautkan. | Should |
| FR-31.8 | **Daftar insiden:** petugas melihat insiden yang ia laporkan atau tangani, dan insiden terbuka di gedung pos yang sedang ia jaga; koordinator dan kepala sekolah melihat semua. Filter status, tingkat, kategori, gedung, periode; filter tersimpan di URL. | Must |
| FR-31.9 | Pegawai selain petugas dapat melaporkan kejadian keamanan dari menu Layanan (masuk sebagai insiden **dilaporkan** dan diteruskan ke koordinator). | Could |

### E32. Kendaraan dan parkir

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-32.1 | Admin mengelola **area parkir**: nama, gedung, kapasitas (opsional), aktif/nonaktif. | Must |
| FR-32.2 | **Kendaraan masuk:** petugas bertugas mencatat jenis, nomor polisi, kategori (tamu, vendor/pengiriman, lainnya), nama pengemudi (opsional), area parkir, dan keperluan. Saat check-in tamu atau tamu datang langsung, petugas dapat menambahkan kendaraannya dalam formulir yang sama sehingga kendaraan tertaut ke kunjungan. | Must |
| FR-32.3 | **Kendaraan keluar:** petugas mencatat waktu keluar dan pos. Saat check-out tamu yang punya kendaraan di dalam, Elvara menawarkan untuk sekaligus mencatat kendaraannya keluar. | Must |
| FR-32.4 | **Daftar kendaraan di dalam** per gedung dan area parkir; kendaraan yang belum keluar saat pos tutup (akhir tugas jaga terakhir hari itu) masuk antrean **belum keluar**. | Must |
| FR-32.5 | Pencarian nomor polisi (dinormalkan: huruf besar, tanpa spasi) menampilkan kendaraan pegawai terdaftar beserta pemiliknya, atau kunjungan kendaraan tamu sebelumnya agar data tidak diketik ulang. | Should |
| FR-32.6 | **Kendaraan pegawai:** pegawai mendaftarkan kendaraannya sendiri di profil (nomor polisi dan jenis), atau admin mendaftarkannya. Petugas hanya melihat nama pemilik dan jenis saat mencari nomor polisi. | Should |
| FR-32.7 | Penyamaran otomatis nomor polisi dan nama pengemudi kendaraan tamu/vendor sesuai retensi (bagian 3), bersama job penyamaran tamu R4a. | Should |
| FR-32.8 | Okupansi per area parkir (terisi/kapasitas) di beranda koordinator, berlabel perkiraan. | Could |

### E33. Laporan dan ekspor keamanan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-33.1 | Halaman **Laporan keamanan** untuk koordinator dan kepala sekolah, dengan filter periode (maks. 1 tahun) dan gedung, filter tersimpan di URL. | Must |
| FR-33.2 | Isi laporan: kunjungan tamu (jumlah per hari, rata-rata lama kunjungan, belum check-out, tidak datang); izin keluar (diajukan, disetujui, ditolak, dilepas, penjemput tidak sesuai, kedaluwarsa); kendaraan (masuk per kategori, belum keluar); insiden (per kategori, tingkat, status). | Must |
| FR-33.3 | **Waktu respons insiden:** median dan persentase insiden yang ditriase dalam target per tingkat, serta median lama sampai selesai. | Must |
| FR-33.4 | Setiap angka mengikuti FR-8.8 (definisi, sumber, waktu pembaruan) dan dapat diklik ke daftar terkait. Insiden dengan rujukan keselamatan siswa hanya terhitung sebagai jumlah per kategori. | Must |
| FR-33.5 | **Ekspor CSV** (koordinator saja): kunjungan, izin keluar, kendaraan, dan ringkasan insiden untuk periode terpilih. Data identitas disamarkan secara default; menyertakannya wajib dengan alasan. Setiap ekspor tercatat di audit (jenis, periode, disamarkan atau tidak, alasan). | Should |

### E34. Notifikasi dan beranda R4b

Semua notifikasi dalam aplikasi, dengan aturan penerima R4a ("petugas bertugas" dan koordinator sebagai cadangan). Notifikasi insiden hanya memuat nomor, kategori, tingkat, dan lokasi; tanpa uraian atau nama pihak terlibat.

| ID | Kejadian | Penerima | Prioritas |
| --- | --- | --- | --- |
| FR-34.1 | Insiden baru | Koordinator; tingkat tinggi/darurat juga kepala sekolah dan petugas bertugas di pos gedung itu | Must |
| FR-34.2 | Insiden ditugaskan | Penangan | Must |
| FR-34.3 | Insiden belum ditriase melewati target | Koordinator | Must |
| FR-34.4 | Insiden selesai atau dibuka kembali | Pelapor dan penangan | Should |
| FR-34.5 | Kendaraan belum keluar saat pos tutup | Petugas bertugas di pos gedung itu; koordinator bila tidak ada | Should |

| ID | Beranda | Prioritas |
| --- | --- | --- |
| FR-34.6 | **Petugas:** insiden terbuka di gedung pos, kendaraan di dalam, kendaraan belum keluar, tombol **Lapor insiden** yang mudah dijangkau. | Must |
| FR-34.7 | **Koordinator (admin):** insiden belum ditriase, insiden tinggi/darurat terbuka, insiden lewat target, kendaraan di dalam. | Must |
| FR-34.8 | **Kepala sekolah:** insiden terbuka per tingkat dan tautan ke laporan keamanan. | Should |

### E35. Lanjutan R4a (opsional dalam R4b)

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-35.1 | Tugas jaga **melewati tengah malam** (mis. 22:00–06:00) diakui sebagai satu tugas untuk penentuan "sedang bertugas", notifikasi, dan kehadiran petugas. | Should |
| FR-35.2 | FR-28.10 dari R4a: izin keluar yang dilepas tampil sebagai keterangan pada sesi absensi berikutnya hari itu, tanpa mengubah status absensi. | Could |

## 5. Hak akses

| Izin | Peran | Untuk |
| --- | --- | --- |
| `security-incidents:report` | Keamanan, Admin | Melaporkan insiden, menambah catatan pada insiden yang ia laporkan atau tangani |
| `security-incidents:manage` | Admin (koordinator) | Triase, menugaskan, menutup, membuka kembali, mengatur tanda rujukan |
| `security-incidents:read` | Kepala sekolah (Manajemen), Admin | Membaca semua insiden, termasuk uraian bertanda rujukan |
| `security:operate` (R4a) | Keamanan, Admin | Kendaraan masuk/keluar, daftar kendaraan di dalam |
| `parking:manage` | Admin | Area parkir |
| `vehicles:register` | Semua pegawai | Mendaftarkan kendaraan pribadi |
| `security-reports:read` | Admin, Manajemen | Laporan keamanan |
| `security-reports:export` | Admin | Ekspor CSV |

Penangan yang bukan petugas keamanan (mis. guru piket atau staf TU) hanya melihat insiden yang ditugaskan kepadanya. Backend memeriksa izin, sekolah, gedung pos, penugasan, dan tanda rujukan di setiap endpoint, termasuk unduhan bukti.

## 6. Tabel (blueprint 06)

- Baru: `security_incident` (nomor, kategori, tingkat, status, waktu kejadian, dilaporkan pada, gedung/ruang/keterangan lokasi, judul, uraian, tindakan awal, pelapor, penangan, tanda rujukan, ringkasan penutupan, ditriase/selesai pada, tiket perbaikan, versi), `security_incident_event` (aksi, dari/ke status, catatan, pelaku, waktu), `security_incident_party` (jenis, orang/kunjungan/nama, peran), `security_incident_attachment` (file privat), `parking_area`, `vehicle` (nomor polisi ternormalisasi, jenis, kategori, pemilik pegawai bila ada, disamarkan pada), `vehicle_visit` (kendaraan, kunjungan, kategori, keperluan, pengemudi, area parkir, masuk/keluar oleh, pada, dan pos, status).
- Dipakai ulang: `visit` dan job penyamaran R4a, `maintenance_ticket` (R3b), file privat dan audit R0, notifikasi R1, `work_shift` (R3a).

Rincian kolom ada di [model data](r0-data-model.md) bagian R4b.

## 7. Kriteria penerimaan R4b

1. Petugas dapat melaporkan insiden dari tablet (768 px) dan ponsel (390 px) dalam satu formulir; insiden langsung terlihat oleh koordinator, dan tingkat tinggi/darurat memicu notifikasi ke koordinator dan kepala sekolah tanpa notifikasi ganda.
2. Status insiden hanya berpindah sesuai alur; menutup tanpa ringkasan dan membuka kembali tanpa alasan ditolak API; perubahan bersamaan menghasilkan 409.
3. Insiden bertanda rujukan keselamatan siswa: uraian, bukti, dan pihak terlibat ditolak API untuk peran selain pelapor, koordinator, dan kepala sekolah; laporan dan ekspor hanya memuat kategori dan jumlahnya.
4. Petugas tidak dapat membaca insiden di luar gedung posnya kecuali yang ia laporkan atau tangani; penangan non-keamanan hanya membaca insiden yang ditugaskan kepadanya.
5. Kendaraan tidak berstatus "di dalam" sebelum dicatat masuk; check-out tamu menawarkan pencatatan keluar kendaraannya; kendaraan yang belum keluar saat pos tutup masuk antrean dan memicu notifikasi.
6. Petugas yang mencari nomor polisi hanya melihat nama pemilik dan jenis kendaraan pegawai, tanpa data pegawai lain.
7. Laporan menghitung angka yang sama dengan daftar asalnya untuk periode dan gedung yang sama; ekspor CSV tersedia hanya untuk koordinator, menyamarkan identitas secara default, dan tercatat di audit.
8. Penyamaran otomatis mengosongkan nomor polisi dan nama pengemudi kendaraan tamu/vendor yang melewati masa retensi, tanpa mengubah jumlah di laporan.

## 8. Keputusan terbuka R4b

| ID | Keputusan | Memblokir | Status |
| --- | --- | --- | --- |
| D16 | SOP insiden keamanan dan kendaraan: kategori dan tingkat, siapa penangan, target respons, kapan rujukan keselamatan siswa, data kendaraan yang dicatat, area parkir, retensi, siapa boleh ekspor | R4b | Default sementara: [ADR 0010](adr/0010-r4b-insiden-kendaraan.md) (R4b sudah dibangun) |
| D6 | SOP keselamatan siswa, petugas siaga, retensi catatan kasus | R4d | Terbuka |
| D7 | Perangkat gerbang, kartu/QR/NFC, CCTV, alarm | R4c | Terbuka |

Pertanyaan untuk sekolah di D16: apakah kategori dan tingkat di atas sesuai; siapa yang menerima insiden di luar jam kerja admin (mis. kepala keamanan atau wakasek kesiswaan, perlu peran koordinator sendiri?); apakah guru piket dan staf boleh melapor langsung (FR-31.9); apakah wali siswa yang terlibat diberi tahu dari Elvara; apakah kendaraan pegawai perlu dicatat harian atau cukup terdaftar; apakah ada area parkir khusus tamu/vendor; berapa lama insiden dan data kendaraan disimpan; apakah kepala sekolah juga boleh mengekspor; apakah ada jaga malam yang perlu FR-35.1.

## 9. Urutan pembangunan R4b

1. ADR 0010 (default D16), model data, izin baru (`security-incidents:*`, `parking:manage`, `vehicles:register`, `security-reports:*`).
2. Insiden: lapor, nomor, pihak terlibat, bukti, alur status dan version check, tanda rujukan dan pembatasan aksesnya (E31 kecuali FR-31.7, FR-31.9).
3. Notifikasi insiden dan job pengingat target triase (FR-34.1–34.4), digabung ke job `security-reminders` R4a.
4. Area parkir, kendaraan masuk/keluar, tautan ke check-in/check-out tamu, kendaraan pegawai, antrean belum keluar, penyamaran (E32).
5. Laporan keamanan dan ekspor CSV beraudit (E33).
6. Beranda petugas, koordinator, dan kepala sekolah (FR-34.6–34.8); tiket perbaikan dari insiden (FR-31.7).
7. Bila disetujui: tugas jaga lewat tengah malam (FR-35.1) dan keterangan izin keluar di absensi (FR-35.2).
8. Seed contoh (area parkir, kendaraan pegawai, kendaraan tamu di dalam, insiden di berbagai status termasuk satu bertanda rujukan), tes e2e lintas peran untuk kriteria 1–8, uji tablet dan ponsel di browser, pembaruan panduan pengguna (Keamanan, Admin, Kepala Sekolah, dan pegawai untuk kendaraan pribadi).
