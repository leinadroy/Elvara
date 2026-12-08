# ADR 0010: Default insiden keamanan, kendaraan, dan laporan (R4b)

- **Status:** Diterima sebagai default sementara (keputusan D16 belum ditetapkan sekolah)
- **Tanggal:** 3 Desember 2026
- **Diputuskan oleh:** pemilik produk ("Ya, mulai bangun" untuk [PRD R4b](../prd-r4b.md))

## Konteks

R4b membutuhkan aturan insiden keamanan, kendaraan di pos, dan laporan keamanan. Sekolah belum menetapkannya (D16, bagian dari D6). Seperti R4a ([ADR 0009](0009-r4a-keamanan-dasar.md)), dipakai default sederhana yang bisa diubah lewat data atau satu tempat di kode.

## Keputusan

| Hal | Default |
| --- | --- |
| Pelapor | Peran Keamanan (bertugas atau tidak) dan Admin (izin `security-incidents:report`). Sejak 8 Desember 2026 juga Guru (termasuk guru piket), Staf, Kurikulum, dan Manajemen (FR-31.9): melapor dari menu Layanan → **Lapor kejadian keamanan**, dan hanya melihat insiden yang ia laporkan atau tangani. |
| Koordinator | Admin (`security-incidents:manage`): mentriase, menugaskan penangan, menutup, membuka kembali, mengatur tanda rujukan. Manajemen (`security-incidents:read`) membaca semua insiden. |
| Penangan | Pegawai aktif yang punya akun (`security_incident.handlerUserId`). Penangan bukan petugas keamanan hanya melihat insiden yang ditugaskan kepadanya. |
| Kategori | `THEFT`, `VANDALISM`, `INTRUDER`, `VIOLENCE`, `ACCIDENT`, `FIRE_HAZARD`, `DISORDER`, `OTHER`. |
| Tingkat | `LOW`, `MEDIUM`, `HIGH`, `EMERGENCY`. Tinggi/darurat langsung diberitahukan ke koordinator, Manajemen, dan petugas bertugas di gedung itu. |
| Alur status | `REPORTED` → `TRIAGED` → `IN_PROGRESS` → `RESOLVED`; `RESOLVED` → `REOPENED` → `TRIAGED`. Catatan pertama penangan memindahkan ditriase ke ditangani. Selesai wajib ringkasan, buka kembali wajib alasan. Setiap perubahan membawa `version`; versi yang tidak cocok → 409. Insiden tidak dihapus. |
| Target triase | Tinggi/darurat 15 menit; sedang 1 hari sekolah; rendah 3 hari sekolah (Senin–Jumat, di luar agenda libur yang terbit). Dihitung saat dilaporkan dan saat dibuka kembali (`triageDueAt`). Lewat target → satu pengingat ke koordinator. |
| Rujukan keselamatan siswa | `security_incident.referral`. Uraian, tindakan awal, catatan, pihak terlibat, dan bukti hanya untuk pelapor, koordinator, dan Manajemen. Laporan menghitungnya hanya per kategori. Mencabut tanda hanya koordinator dengan alasan. |
| Bukti | JPG/PNG/PDF, maks. 5 MB per berkas, 5 berkas per insiden, file privat (`security_incident_attachment`), setiap unduhan diaudit. |
| Kendaraan | Kendaraan tamu, vendor/pengiriman, dan lainnya dicatat masuk/keluar di pos (`vehicle_visit`). Kendaraan pegawai didaftarkan sekali (`vehicle.ownerEmployeeId`). Nomor polisi dinormalkan (huruf besar, tanpa spasi/tanda baca). |
| Belum keluar | Kendaraan di dalam setelah akhir tugas jaga terakhir hari itu di gedungnya, atau sejak hari sebelumnya, ditandai `notExitedAt` dan diberitahukan sekali (petugas bertugas di gedung, cadangan koordinator). |
| Retensi | Nama pengemudi dan nomor polisi kendaraan tanpa pemilik pegawai disamarkan 12 bulan setelah kunjungan kendaraan terakhir, di job `security-reminders`. Kendaraan pegawai nonaktif dilepas dari pemiliknya. |
| Laporan dan ekspor | Laporan: `security-reports:read` (Admin, Manajemen), periode maks. 1 tahun. Ekspor CSV: `security-reports:export` (Admin dan, sejak 8 Desember 2026, Manajemen), identitas disamarkan kecuali dipilih dengan alasan; setiap ekspor diaudit. |
| Pemberitahuan wali | Wali tidak diberi tahu otomatis. Koordinator dapat menekan **Beri tahu wali** pada pihak siswa dan menulis pesan sendiri (20–600 karakter, tanpa uraian insiden). Penerima: wali dengan hak lihat kehadiran yang berakun. Sekali per pihak (`security_incident_party.guardiansNotifiedAt`), tercatat di riwayat dan audit; pihak yang walinya sudah diberi tahu tidak bisa dihapus. |
| Jaga malam (FR-35.1) | Jam selesai ≤ jam mulai berarti tugas berakhir keesokan harinya (tugas, pola kerja, dan koreksi kehadiran); jam sama atau tugas > 16 jam ditolak. Status "sedang bertugas" dan penerima notifikasi memakai rentang waktu tugas, sehingga jaga 22:00–06:00 tetap aktif setelah tengah malam. Kehadiran: tugas dihitung pada tanggal mulai; catat pulang setelah tengah malam (tanpa catat masuk hari itu, sampai 6 jam setelah tugas berakhir) masuk ke hari mulai tugas (`staff_attendance_event.workDate`). |

## Alasan

Memakai satu koordinator (Admin) menghindari peran baru sebelum sekolah memutuskan siapa kepala keamanan. Version check menjaga dua orang yang mentriase bersamaan tidak saling menimpa. Tanda rujukan membatasi data sensitif tanpa menunggu modul keselamatan siswa (R4d).

## Konsekuensi

- Skema: `security_incident`, `security_incident_event`, `security_incident_party`, `security_incident_attachment`, `parking_area`, `vehicle`, `vehicle_visit`; `maintenance_ticket` ditautkan dari insiden (`security_incident.maintenanceTicketId`).
- Izin baru: `security-incidents:report`, `security-incidents:manage`, `security-incidents:read`, `parking:manage`, `vehicles:register`, `security-reports:read`, `security-reports:export` (peta di `apps/api/src/auth/permissions.ts`).
- Kode: `apps/api/src/security/incidents.service.ts`, `vehicles.service.ts`, `security-reports.service.ts`; job digabung ke `security-reminders`.

## Masih terbuka

Koordinator di luar jam kerja admin, pencatatan harian kendaraan pegawai, area parkir khusus, masa simpan insiden. Pelaporan oleh pegawai lain, pemberitahuan wali, ekspor oleh kepala sekolah, dan jaga malam dibangun 8 Desember 2026 sebagai default (migrasi `20261208090000_r3d_r4b_lanjutan`, `20261208090100_jaga_malam`; uji `apps/api/test/r3d-r4b-lanjutan.e2e-spec.ts`); sekolah tetap dapat mengubahnya lewat D16.
