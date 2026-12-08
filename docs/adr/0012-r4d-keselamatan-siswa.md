# ADR 0012: Default keselamatan siswa, SOS, UKS, dan konseling (R4d)

- **Status:** Diterima sebagai default sementara (keputusan D18, bagian dari D6, belum ditetapkan sekolah)
- **Tanggal:** 8 Desember 2026
- **Diputuskan oleh:** pemilik produk ("Kerjakan R4 lanjutan" untuk [PRD R4d](../prd-r4d.md))

## Konteks

R4d membangun kanal laporan keselamatan yang rahasia, penanganan kasus, SOS, kunjungan UKS, dan konseling. Data ini paling sensitif di aplikasi: cerita siswa tentang perundungan atau kekerasan, identitas pelapor, keluhan kesehatan, dan catatan konseling. Sekolah belum menetapkan SOP keselamatan siswa (D18). Seperti R4a dan R4b ([ADR 0009](0009-r4a-keamanan-dasar.md), [ADR 0010](0010-r4b-insiden-kendaraan.md)), dipakai default yang ketat dan bisa dilonggarkan kemudian, bukan sebaliknya. R4c (perangkat) ditunda karena menunggu D7.

## Keputusan

| Hal | Default |
| --- | --- |
| Peran baru | **Konselor (BK)** (`COUNSELOR`): triase laporan, penanggung jawab kasus, respons SOS, konseling. **UKS** (`HEALTH`): kunjungan UKS saja. Dipilih peran baru, bukan penugasan fungsi pada peran Guru, agar izin dapat diperiksa di satu peta (`permissions.ts`) dan satu orang tetap bisa memegang Guru + Konselor. |
| Izin | `safety:report` (semua peran kecuali Kantin), `safety:triage` (Konselor), `safety:oversee` (Manajemen), `safety:settings` (Admin), `sos:send` (siswa dan pegawai kecuali Admin/Manajemen; wali tidak), `sos:respond` (Konselor, Manajemen, Keamanan), `health:record` (UKS), `counseling:request` (siswa, wali, guru, kurikulum), `counseling:manage` (Konselor). |
| Akses kasus | Per catatan, bukan per peran: penanggung jawab, anggota tim aktif, atau pemegang akses darurat yang masih berlaku. Tanpa akses → **404** (bukan 403), termasuk Admin dan kepala sekolah, agar keberadaan kasus tidak bocor. Daftar kasus hanya memuat kasus yang dapat dibuka. |
| Pegawai yang disebut | `safety_report_mention`. Dikecualikan dari notifikasi, antrean triase, penanggung jawab, anggota tim, dan ringkasan pengawasan kepala sekolah. Semua konselor disebut → laporan diteruskan ke Manajemen yang tidak disebut. |
| Identitas pelapor | `SHOWN` atau `HIDDEN`. `HIDDEN`: nama hanya untuk konselor penerima (saat triase) dan penanggung jawab; anggota tim dan pemegang akses darurat melihat "dirahasiakan". |
| Nomor dan idempotensi | `LK-YYYY-NNNN` dan `SOS-YYYY-NNNN` per sekolah (kunci baris `FOR UPDATE`). Klien mengirim `idempotencyKey`; kirim ulang dengan kunci sama mengembalikan laporan/SOS yang sama. SOS aktif dari pengirim yang sama dipakai ulang. |
| Target triase | 15 menit bila ada bahaya sekarang, selain itu 1 hari sekolah. Lewat target → satu notifikasi ke konselor (tautan antrean triase) dan kepala sekolah (tautan halaman pengawasan, tanpa isi). |
| Akses darurat | Manajemen, alasan ≥ 10 karakter, berlaku 60 menit, hanya baca (kecuali ganti penanggung jawab dan buka kembali), tercatat sebagai peristiwa SISTEM di kasus dan di audit; penanggung jawab diberi tahu. |
| Catatan kasus | Hanya ditambah. Koreksi = catatan baru `CORRECTION` dengan `correctsId`. Selesai ditolak (409) bila masih ada tugas terbuka, wajib ringkasan ≥ 10 karakter, dan kepala sekolah diberi tahu. |
| SOS | `safety_setting.sosEnabled` awalnya mati; menyalakannya wajib nomor bantuan. Penerima: konselor, Manajemen, petugas keamanan yang sedang bertugas (`SecurityDutyService.guardsOnDuty`). Belum diakui 120 detik → eskalasi sekali ke Manajemen dan Admin, pengirim melihat nomor bantuan. Diakui/ditangani memakai `version` (409 bila didahului orang lain). Pengirim hanya dapat meminta batal; SOS tetap terbuka sampai petugas menutup dengan hasil. Latihan hanya oleh Konselor/Manajemen/Admin, boleh saat SOS mati, tidak masuk statistik. |
| Job | `safety-escalations` setiap 30 detik (SOS butuh respons 2 menit, lebih cepat dari job `security-reminders` 5 menit). Terdaftar di status job; tidak jalan saat `NODE_ENV=test`. |
| UKS | Hanya peran UKS membaca kunjungan; satu kunjungan terbuka per siswa. Dipulangkan/dirujuk → wali berakun otomatis diberi tahu tanpa keluhan dan tindakan; hasil lain opsional. Pembukaan rincian diaudit. |
| Konseling | Siswa untuk diri sendiri, wali untuk anak terverifikasi, guru/kurikulum untuk siswa mana pun. Satu permintaan menunggu per pengaju dan siswa (kirim ulang → 409). Jadwal ditolak (422) bila bentrok dengan janji konselor yang sama atau ruang yang sama. Catatan sesi berversi, hanya konselor penulisnya (konselor lain 404, peran lain 403); setiap pembukaan diaudit. |
| Agregat | Kepala sekolah dan konselor; jumlah 1–4 tampil `"< 5"`, latihan dikecualikan, tidak ada isi atau nama. Setiap tampilan diaudit. |
| Retensi dan ekspor | Disimpan tanpa batas sampai D18 diputuskan; tidak ada ekspor isi. |

## Alasan

Pemisahan akses per catatan dan jawaban 404 mencegah kebocoran yang paling ditakutkan pelapor: orang yang disebut, atau atasan yang ingin tahu, melihat bahwa laporan ada. Akses darurat yang tercatat dan diberitahukan memberi jalan bagi kepala sekolah tanpa membuat semua kasus terbuka untuknya. SOS dimatikan secara default karena tombol bantuan tanpa petugas siaga lebih berbahaya daripada tidak ada tombol.

## Konsekuensi

- Skema (migrasi `20261208120000_r4d_keselamatan_siswa`): `safety_setting`, `safety_report`, `safety_report_mention`, `safety_message`, `safety_attachment`, `safety_case`, `safety_case_member`, `safety_case_event`, `safety_case_task`, `safety_access_grant`, `emergency_request`, `emergency_event`, `health_visit`, `counseling_request`, `counseling_appointment`, `counseling_note`. Rincian di [model data](../r0-data-model.md#r4d-keselamatan-siswa-uks-dan-konseling-16-tabel-baru).
- Kode: `apps/api/src/safety/` (`safety-reports`, `safety-cases`, `emergency`, `health`, `counseling`, `safety-analytics`, `safety-jobs`); web `apps/web/src/app/(portal)/safety/` dan `health/`.
- Uji: `apps/api/test/r4d-keselamatan.e2e-spec.ts` (kriteria penerimaan 1–10).
- Seed: akun Konselor dan UKS contoh serta tiga laporan, satu kasus, kunjungan UKS, dan konseling contoh.

## Masih terbuka

Petugas cadangan di luar jam sekolah, apakah wali kelas atau wakasek kesiswaan ikut menerima laporan, laporan tanpa login, target respons yang realistis, kebijakan pemberitahuan wali, petugas siaga SOS dan nomor bantuan, hasil UKS yang wajib diberitahukan, masa simpan. Penerusan laporan ke insiden keamanan R4b (FR-37.11, Could) belum dibangun.
