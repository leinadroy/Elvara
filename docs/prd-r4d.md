# PRD lanjutan: R4d Keselamatan Siswa, UKS, dan Konseling

Rincian kebutuhan tahap **R4d** untuk Elvara School Ecosystem: kanal laporan keselamatan yang rahasia, penanganan kasus dengan akses per penugasan, permintaan bantuan darurat (SOS), kunjungan UKS, dan layanan konseling. Dokumen ini melanjutkan [PRD R4a](prd-r4a.md) dan [PRD R4b](prd-r4b.md). Dasar rancangan: modul [keselamatan siswa](student_safety_safeguarding_system.md) dan [UKS dan konseling](health_counseling_management.md), serta `architecture_blueprint/04_dashboards_roles.md` (beranda 12 UKS/konseling, workspace kasus khusus) dan `06_database_domain_tables.md` bagian D (`safety_report`, `safety_case`, `emergency_request`, `health_visit`, `counseling_*`).

- **Status:** Dibangun 8 Desember 2026 dengan default D18 di [ADR 0012](adr/0012-r4d-keselamatan-siswa.md) sampai sekolah memutuskan D6.
- **Tanggal:** 8 Desember 2026
- **Syarat mulai:** R4a dan R4b selesai (sudah). SOP keselamatan siswa, petugas siaga, dan retensi (D6) memakai default di bagian 3. SOS **tidak aktif** sampai admin menyalakannya setelah sekolah menetapkan petugas dan jalur bantuan.

## 1. Tujuan R4d

1. Siswa, wali, dan pegawai dapat **meminta bantuan dengan aman**: melaporkan perundungan, kekerasan, atau ancaman tanpa harus punya bukti lengkap, mendapat bukti penerimaan, dan mengikuti status yang aman dibaca.
2. Petugas BK **mentriase dan menangani kasus** dengan jejak tindakan yang lengkap, sementara isi laporan dan identitas pelapor hanya terbaca oleh orang yang ditugaskan.
3. Siswa dapat mengirim **SOS** di sekolah; petugas melihat bedanya *terkirim* dan *diakui*, dan permintaan yang tidak diakui naik ke pimpinan.
4. Petugas UKS mencatat **kunjungan UKS** dan wali diberi tahu bila anak perlu dijemput atau dirujuk, tanpa rincian kesehatan di notifikasi.
5. Siswa, wali, dan guru dapat **meminta sesi konseling**; konselor menjadwalkan tanpa bentrok dan mencatat sesi yang hanya terbaca olehnya.

**Di luar R4d:** perangkat (R4c), laporan tanpa login, lokasi GPS atau pelacakan, obat dan stok UKS, rekam medis lengkap, catatan disiplin, kanal pesan eksternal (email/WA) untuk isi kasus. R4d tidak menggantikan SOP darurat, nomor darurat, atau keputusan profesional petugas.

## 2. Tahap R4

| Tahap | Isi | Syarat |
| --- | --- | --- |
| R4a Keamanan dasar | Pos jaga, tamu, izin keluar siswa | Sudah dibangun ([ADR 0009](adr/0009-r4a-keamanan-dasar.md)) |
| R4b Insiden, kendaraan, laporan | Insiden keamanan, kendaraan, laporan keamanan | Sudah dibangun ([ADR 0010](adr/0010-r4b-insiden-kendaraan.md)) |
| R4c Perangkat | Titik akses, kredensial, event gerbang, alarm, referensi CCTV | D6, D7 |
| **R4d Keselamatan siswa** | Laporan keselamatan, kasus, SOS, UKS, konseling | Default D18 (bagian D6, dapat diubah sekolah) |

## 3. Default sementara (D18)

| Hal | Default |
| --- | --- |
| Petugas keselamatan | Peran baru **Konselor (BK)**: menerima dan mentriase laporan, menjadi penanggung jawab kasus, merespons SOS, dan menangani konseling. Satu orang dapat memegang peran Konselor bersama peran Guru. |
| Petugas UKS | Peran baru **UKS**: mencatat kunjungan UKS. Tidak membaca kasus keselamatan atau catatan konseling. |
| Kepala sekolah | Menerima eskalasi (laporan lewat target, SOS tidak diakui, laporan yang menyebut semua konselor), membaca **ringkasan agregat**, dan dapat membuka kasus lewat **akses darurat** (alasan wajib, berlaku 60 menit, tercatat, penanggung jawab diberi tahu). Tidak otomatis membaca isi kasus. |
| Admin | Mengatur akun, peran, dan **pengaturan keselamatan** (SOS aktif/nonaktif, nomor bantuan). Tidak membaca laporan, kasus, kunjungan UKS, atau catatan konseling. |
| Pelapor | Semua pengguna yang masuk: siswa, wali, dan pegawai. Laporan tanpa login **tidak** disediakan. |
| Identitas pelapor | Dua pilihan, dijelaskan sebelum kirim: **Tampilkan nama saya** ke tim yang menangani, atau **Rahasiakan nama saya** sehingga hanya konselor penerima dan penanggung jawab kasus yang melihatnya. Aplikasi tidak memakai kata "anonim". |
| Kategori | Perundungan, kekerasan fisik, kekerasan verbal atau ancaman, pelecehan, keamanan area, butuh teman bicara, lainnya, tidak yakin. |
| Bahaya sekarang | Pelapor menjawab "Apakah ada yang dalam bahaya sekarang?". Jawaban ya menampilkan nomor bantuan sekolah dan mempercepat target triase. |
| Pegawai yang disebut | Pelapor dapat memilih pegawai yang terlibat (opsional). Pegawai itu tidak menerima notifikasi, tidak muncul di antrean triase, dan tidak dapat menjadi penanggung jawab atau anggota tim kasus itu. Bila semua konselor disebut, laporan diteruskan ke kepala sekolah. |
| Urgensi dan target | Triase menetapkan urgensi rendah, sedang, tinggi, atau kritis. Target triase: **15 menit** bila pelapor menjawab ada bahaya sekarang, selain itu **1 hari sekolah**. Lewat target → eskalasi ke semua konselor dan kepala sekolah, sekali. |
| Keputusan triase | Membuka kasus dengan penanggung jawab (konselor), atau menyatakan **di luar lingkup** dengan alasan dan saran tujuan rujukan. Laporan tidak dihapus. |
| Status untuk pelapor | Diterima, Ditangani, Perlu informasi, Selesai. Pelapor tidak melihat catatan internal, urgensi, atau nama petugas lain selain penanggung jawab. |
| Kasus | Penanggung jawab + anggota tim (pegawai, dengan peran singkat dan tanggal berakhir). Status: ditugaskan → ditangani → pemantauan → selesai; dapat dibuka kembali oleh penanggung jawab atau kepala sekolah dengan alasan. Selesai wajib ringkasan; kepala sekolah diberi tahu. |
| Catatan kasus | Jenis: fakta yang dilaporkan, observasi, tindakan, kontak, rujukan, keputusan. Catatan tidak bisa diubah atau dihapus; koreksi ditambahkan sebagai catatan baru yang menautkan catatan lama. |
| Pemberitahuan wali | Tidak otomatis. Penanggung jawab dapat mengirim pemberitahuan singkat ke wali siswa yang terkait (pesan ditulis sendiri, sekali per kasus per siswa). |
| Lampiran | JPG, PNG, PDF, maks. 5 MB, 5 berkas per laporan, sebagai file privat. Unggahan terpisah dari pengiriman laporan, sehingga laporan tetap terkirim bila unggahan gagal. Setiap unduhan tercatat. |
| Audit baca | Setiap pembukaan rincian kasus, rincian kunjungan UKS, dan catatan konseling tercatat di log audit. |
| SOS | **Nonaktif** sampai admin menyalakannya dan mengisi nomor bantuan. Pengirim: siswa dan pegawai. Isi: jenis (butuh pertolongan kesehatan, dalam bahaya, lainnya), gedung atau keterangan tempat, catatan singkat. Penerima: semua konselor, petugas keamanan yang sedang bertugas, dan kepala sekolah. Belum diakui dalam **2 menit** → eskalasi ke kepala sekolah dan admin, dan pengirim melihat nomor bantuan. |
| Latihan SOS | Hanya konselor, kepala sekolah, dan admin yang dapat mengirim SOS **latihan**; ditandai LATIHAN di semua tampilan dan tidak masuk statistik. |
| UKS | Kunjungan: siswa, waktu datang, jenis keluhan (sakit, cedera ringan, cedera perlu penanganan lanjut, lainnya), catatan keluhan dan tindakan (hanya UKS), hasil (kembali ke kelas, istirahat di UKS, dipulangkan, dirujuk), tujuan rujukan. Wali **otomatis** diberi tahu bila dipulangkan atau dirujuk; hasil lain opsional. Notifikasi tanpa keluhan atau tindakan. |
| Konseling | Diminta oleh siswa (untuk diri), wali (untuk anak), atau guru/wali kelas (rujukan siswa). Topik: pribadi, belajar, karier, sosial/teman, keluarga, lainnya; catatan pengaju hanya terbaca konselor. Konselor menjadwalkan (tanggal, jam, ruang opsional) tanpa bentrok dengan janjinya yang lain, atau menolak dengan alasan. Catatan sesi berversi dan hanya terbaca konselor yang menulisnya. |
| Retensi | Laporan, kasus, kunjungan UKS, dan catatan konseling disimpan tanpa batas sampai sekolah menetapkan retensi. Tidak ada ekspor isi. |
| Agregat | Kepala sekolah dan konselor melihat jumlah per bulan, kategori, dan status. Angka 1–4 ditampilkan sebagai **"< 5"**. |

## 4. Kebutuhan fungsional

### E36. Laporan keselamatan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-36.1 | Halaman **Bantuan** untuk semua pengguna: penjelasan siapa yang membaca laporan, batas kerahasiaan, nomor bantuan sekolah, dan tombol Laporkan / SOS (SOS hanya bila aktif). | Must |
| FR-36.2 | **Buat laporan:** kategori (boleh "tidak yakin"), cerita dengan kata sendiri, kapan (opsional), tempat (opsional), bahaya sekarang, pilihan identitas, cara aman dihubungi (hanya lewat aplikasi atau boleh dipanggil ke ruang BK), siswa yang dibantu (wali: anaknya; pegawai: opsional), pegawai yang disebut (opsional). Kunci idempotensi mencegah laporan ganda. | Must |
| FR-36.3 | Bukti penerimaan: nomor laporan (mis. LK-2026-0003), waktu diterima, langkah berikutnya, dan nomor bantuan bila mendesak. | Must |
| FR-36.4 | **Laporan saya:** daftar dan rincian status aman, pesan dari petugas, dan balasan pelapor (menambah informasi). | Must |
| FR-36.5 | Lampiran opsional setelah laporan terkirim (bagian 3). | Should |

### E37. Triase dan kasus

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-37.1 | **Antrean triase** untuk konselor: laporan belum ditriase dengan umur antrean, tanda bahaya sekarang, dan target; laporan yang menyebut konselor itu tidak tampil baginya. | Must |
| FR-37.2 | **Triase:** urgensi, catatan triase, lalu buka kasus dengan penanggung jawab (konselor yang tidak disebut) atau nyatakan di luar lingkup dengan alasan. Version check (409). | Must |
| FR-37.3 | **Rincian kasus:** laporan asal, identitas pelapor sesuai pilihan, tim, catatan, tugas, lampiran, riwayat. Hanya penanggung jawab, anggota tim aktif, dan pemegang akses darurat; selain itu 404. | Must |
| FR-37.4 | **Tim kasus:** penanggung jawab menambah atau mengakhiri anggota (pegawai yang tidak disebut) dengan peran singkat; mengganti penanggung jawab dengan alasan. Riwayat tidak dihapus. | Must |
| FR-37.5 | **Catatan kasus** berjenis, tanpa ubah/hapus; koreksi sebagai catatan baru. | Must |
| FR-37.6 | **Tugas kasus:** judul, penanggung jawab tugas (anggota tim), tenggat, selesai. Tugas lewat tenggat tampil di beranda pemiliknya. | Should |
| FR-37.7 | **Pesan ke pelapor:** penanggung jawab mengirim pesan aman atau meminta informasi tambahan (status pelapor menjadi Perlu informasi sampai pelapor membalas). | Must |
| FR-37.8 | Status kasus, selesai dengan ringkasan, buka kembali dengan alasan (penanggung jawab atau kepala sekolah). | Must |
| FR-37.9 | **Akses darurat** kepala sekolah (bagian 3). | Should |
| FR-37.10 | **Beri tahu wali** siswa terkait dari kasus (bagian 3). | Should |
| FR-37.11 | **Teruskan rujukan insiden:** koordinator keamanan dapat meneruskan insiden bertanda rujukan keselamatan siswa (R4b) ke antrean triase sebagai laporan baru dengan nomor insiden, tanpa menyalin bukti. | Could |

### E38. SOS

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-38.1 | Admin menyalakan/mematikan SOS dan mengisi **nomor bantuan** sekolah (wajib sebelum SOS aktif). | Must |
| FR-38.2 | **Kirim SOS:** jenis, gedung/tempat, catatan opsional; satu ketukan konfirmasi; kunci idempotensi. Status pengirim: *Terkirim ke sistem* → *Diterima petugas (nama)* → *Petugas menuju* → *Selesai*. | Must |
| FR-38.3 | **Antrean SOS** untuk penerima: SOS aktif dengan umur dan status; **Akui**, **Menuju lokasi**, **Selesai** dengan catatan. | Must |
| FR-38.4 | Belum diakui dalam 2 menit → eskalasi (bagian 3); halaman pengirim menampilkan nomor bantuan. | Must |
| FR-38.5 | Pengirim dapat meminta batal; SOS tetap di antrean sampai petugas menutupnya. | Must |
| FR-38.6 | SOS latihan (bagian 3). | Should |

### E39. UKS

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-39.1 | **Catat kunjungan:** cari siswa, waktu datang (default sekarang), jenis keluhan, catatan keluhan, tindakan. | Must |
| FR-39.2 | **Selesaikan kunjungan:** hasil, tujuan rujukan, waktu keluar; pemberitahuan wali sesuai bagian 3. | Must |
| FR-39.3 | **Daftar kunjungan** per tanggal dan siswa yang masih di UKS. | Must |
| FR-39.4 | Riwayat kunjungan seorang siswa untuk petugas UKS. | Should |

### E40. Konseling

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-40.1 | **Minta konseling** (siswa, wali, guru): siswa, topik, catatan opsional, waktu yang cocok. | Must |
| FR-40.2 | Pengaju melihat status (diminta, dijadwalkan dengan waktu dan tempat, selesai, ditolak dengan alasan, dibatalkan); siswa melihat janjinya. Pengaju dapat membatalkan permintaan yang belum dijadwalkan. | Must |
| FR-40.3 | **Antrean konselor:** terima dan jadwalkan, atau tolak dengan alasan; janji tidak boleh bentrok dengan janji konselor itu. | Must |
| FR-40.4 | Janji: selesai, tidak hadir, dibatalkan (dengan alasan), jadwal ulang. Siswa dan pengaju diberi tahu perubahan. | Must |
| FR-40.5 | **Catatan sesi** berversi, hanya konselor penulis. | Must |
| FR-40.6 | Penanggung jawab kasus dapat merujuk siswa ke konseling dari kasus (permintaan dengan topik dan tanpa isi kasus). | Could |

### E41. Notifikasi, beranda, dan agregat

Semua notifikasi dalam aplikasi. Isinya hanya nomor, jenis umum, dan ajakan membuka aplikasi; tanpa cerita laporan, keluhan kesehatan, atau isi konseling.

| ID | Kejadian / Beranda | Penerima | Prioritas |
| --- | --- | --- | --- |
| FR-41.1 | Laporan baru | Konselor yang tidak disebut (atau kepala sekolah) | Must |
| FR-41.2 | Kasus ditugaskan, anggota ditambahkan, tugas diberikan | Yang bersangkutan | Must |
| FR-41.3 | Laporan lewat target, SOS tidak diakui, kasus selesai, akses darurat dipakai | Bagian 3 | Must |
| FR-41.4 | Pesan atau permintaan informasi ke pelapor; balasan pelapor | Pelapor; penanggung jawab | Must |
| FR-41.5 | **Beranda Konselor:** laporan perlu triase, kasus saya, SOS aktif, janji konseling hari ini, permintaan konseling baru. | | Must |
| FR-41.6 | **Beranda UKS:** siswa di UKS sekarang, kunjungan hari ini. | | Must |
| FR-41.7 | **Kepala sekolah:** laporan lewat target dan SOS belum diakui (angka saja), tautan ke ringkasan agregat. | | Should |
| FR-41.8 | **Ringkasan agregat** (bagian 3) untuk kepala sekolah dan konselor. | | Should |

## 5. Hak akses

| Izin | Peran | Untuk |
| --- | --- | --- |
| `safety:report` | Semua peran kecuali Kantin | Membuat laporan, melihat laporannya sendiri |
| `safety:triage` | Konselor | Antrean triase, membuka kasus, menjadi penanggung jawab |
| `safety:oversee` | Manajemen | Eskalasi, akses darurat, agregat |
| `safety:settings` | Admin | Pengaturan SOS dan nomor bantuan |
| `sos:send` | Siswa, pegawai (Guru, Kurikulum, Staf, Keamanan, Konselor, UKS) | Mengirim SOS bila aktif |
| `sos:respond` | Konselor, Keamanan, Manajemen | Antrean dan respons SOS |
| `health:record` | UKS | Kunjungan UKS |
| `counseling:request` | Siswa, Wali, Guru, Kurikulum | Meminta konseling |
| `counseling:manage` | Konselor | Antrean, janji, catatan sesi |

Akses kasus diperiksa per catatan (penanggung jawab, anggota aktif, akses darurat) di setiap endpoint, termasuk lampiran. Pengguna tanpa hak mendapat 404, bukan 403, agar keberadaan kasus tidak bocor. Pencarian global dan beranda umum tidak memuat isi laporan, kasus, kesehatan, atau konseling.

## 6. Tabel (blueprint 06 bagian D)

- Baru: `safety_setting`, `safety_report` (+ `safety_report_mention`, `safety_message`, `safety_attachment`), `safety_case` (+ `safety_case_member`, `safety_case_event`, `safety_case_task`, `safety_access_grant`), `emergency_request` (+ `emergency_event`), `health_visit`, `counseling_request`, `counseling_appointment`, `counseling_note`.
- Dipakai ulang: audit, notifikasi, file privat, `security_incident` (rujukan), `room`/`building`, hubungan wali (hak lihat kehadiran) untuk penerima notifikasi wali.

## 7. Kriteria penerimaan R4d

1. Pelapor mengirim laporan dengan informasi minimum dan menerima nomor; ketukan ulang tidak membuat laporan ganda; laporan tetap terkirim walau lampiran gagal.
2. Pengguna tanpa penugasan (termasuk admin dan kepala sekolah tanpa akses darurat) mendapat 404 untuk rincian kasus, lampiran, dan catatan.
3. Pegawai yang disebut dalam laporan tidak menerima notifikasi, tidak melihatnya di antrean, dan ditolak sebagai penanggung jawab atau anggota tim.
4. Triase mencatat urgensi, pelaku, waktu, dan keputusan; laporan lewat target memicu eskalasi sekali.
5. Pelapor hanya melihat status aman dan pesan petugas; identitas pelapor yang dirahasiakan tidak terbaca anggota tim.
6. Pembukaan kasus, unduhan lampiran, penugasan, akses darurat, rincian UKS, dan catatan konseling tercatat di audit.
7. SOS membedakan terkirim dan diakui, mengeskalasi bila tidak diakui dalam 2 menit, tidak menggandakan SOS saat diketuk ulang, dan tidak dapat dikirim saat nonaktif.
8. Kunjungan UKS yang dipulangkan atau dirujuk memberi tahu wali tanpa isi keluhan; petugas non-UKS tidak dapat membaca kunjungan.
9. Janji konseling tidak bentrok untuk konselor yang sama; catatan sesi hanya terbaca konselor penulis.
10. Agregat menampilkan "< 5" untuk angka 1–4.

## 7a. Keputusan terbuka R4d

| ID | Keputusan | Memblokir | Status |
| --- | --- | --- | --- |
| D18 | SOP keselamatan siswa, SOS, UKS, dan konseling (bagian D6): petugas penerima dan cadangan, target respons, identitas pelapor, pegawai yang disebut, kapan wali diberi tahu, aktivasi SOS dan nomor bantuan, retensi | R4d | Default sementara: [ADR 0012](adr/0012-r4d-keselamatan-siswa.md) |
| D7 | Perangkat gerbang, kartu/QR/NFC, CCTV, alarm | R4c | Terbuka |

Pertanyaan untuk sekolah di D18: siapa petugas BK dan cadangannya di luar jam sekolah; apakah wali kelas atau wakasek kesiswaan ikut menerima laporan; apakah laporan tanpa login diperlukan; berapa target respons yang realistis; kapan wali diberi tahu dan oleh siapa; apakah SOS dipakai, siapa yang siaga, dan nomor bantuan apa yang ditampilkan; hasil UKS mana yang wajib diberitahukan ke wali; berapa lama laporan, kasus, kunjungan UKS, dan catatan konseling disimpan.

## 8. Urutan pembangunan R4d

1. ADR 0012 (default D18), peran Konselor dan UKS, izin, model data.
2. Pengaturan keselamatan, halaman Bantuan, laporan dan laporan saya (E36).
3. Antrean triase, kasus, tim, catatan, tugas, pesan ke pelapor, status, akses darurat, pemberitahuan wali (E37).
4. SOS dan job eskalasi (E38), digabung ke job pengingat yang ada.
5. UKS (E39) dan konseling (E40).
6. Beranda Konselor, UKS, kepala sekolah, dan agregat (E41).
7. Seed contoh, tes e2e lintas peran untuk kriteria 1–10, uji ponsel di browser, panduan pengguna.
