# PRD lanjutan: R4a Keamanan Kampus (tahap awal tanpa perangkat)

Rincian kebutuhan tahap **R4a** untuk Elvara School Ecosystem: tamu, izin keluar siswa, dan notifikasi keamanan sesuai penugasan, dijalankan petugas lewat web/tablet tanpa integrasi perangkat gerbang. Dokumen ini melanjutkan [PRD utama](prd.md) bagian 6 (R4 Keselamatan & Perangkat). Dasar rancangan: modul [keamanan kampus](campus_security_access_control.md) bagian 2, 6, 8, 10–13, 16, serta `architecture_blueprint/04_dashboards_roles.md` (beranda 9 Keamanan), `06_database_domain_tables.md` (tabel `visitor`, `visit`, `student_exit_permit`, `student_release_event`) dan `07_module_coverage.md` (alur C: izin keluar → gerbang).

- **Status:** Dibangun 3 Desember 2026 dengan default D15 di [ADR 0009](adr/0009-r4a-keamanan-dasar.md). Semua kebutuhan Must dan Should terpenuhi; FR-28.10 (Could: keterangan izin keluar di absensi) belum dibangun.
- **Tanggal:** 3 Desember 2026
- **Syarat mulai:** R0, R1, dan R3a selesai (sudah). Aturan sekolah untuk tamu dan izin keluar (D15) memakai default di bagian 3 sampai sekolah memutuskan.

## 1. Tujuan R4a

1. Petugas di pos mengetahui **siapa tamu yang sedang berada di kampus**, siapa host-nya, dan kunjungan mana yang belum check-out.
2. Siswa yang pulang lebih awal **hanya dilepas dengan izin keluar yang disetujui** dan penjemput yang terverifikasi; wali mendapat status pelepasan.
3. Petugas yang **sedang bertugas di pos tertentu** mendapat notifikasi yang relevan untuk pos dan shiftnya, bukan semua kabar sekolah.

**Di luar R4a** (tetap di R4 penuh, menunggu D6 dan D7): perangkat gerbang, kartu/QR/NFC, log akses otomatis, okupansi kampus, kendaraan dan parkir, CCTV, alarm, insiden keamanan dan rujukan safeguarding, laporan ekspor. R4a tidak menggantikan pemeriksaan identitas fisik atau SOP keselamatan sekolah.

## 2. Tahap R4

| Tahap | Isi | Syarat |
| --- | --- | --- |
| **R4a Keamanan dasar** | Peran Keamanan, pos jaga dan penugasan, tamu, izin keluar siswa, notifikasi sesuai penugasan, beranda keamanan | Default D15 (dapat diubah sekolah) |
| [R4b Insiden dan kendaraan](prd-r4b.md) | Catatan insiden keamanan, kendaraan/parkir, laporan | SOP insiden dan kendaraan (D16, bagian dari D6) |
| R4c Perangkat | Titik akses, kredensial, event gerbang, alarm, referensi CCTV | D6, D7 |
| [R4d Keselamatan siswa](prd-r4d.md) | Kanal laporan rahasia, kasus, SOS, UKS/konseling | Default D18 ([ADR 0012](adr/0012-r4d-keselamatan-siswa.md), bagian dari D6) |

## 3. Default sementara (D15)

Dipakai sampai sekolah memutuskan lain; semua bisa diubah lewat data atau satu tempat di kode.

| Hal | Default |
| --- | --- |
| Peran | Peran baru **Keamanan** untuk petugas pos. **Admin** bertindak sebagai koordinator keamanan (mengatur pos, melihat semua pos, menerima eskalasi). |
| Pos jaga | Pos adalah ruang di menu Gedung & ruang yang ditandai **pos jaga** (mis. Pos Gerbang Utama Gedung A). Tiap pos menjaga satu gedung. |
| Penugasan | Memakai **Jadwal tugas staf** yang sudah ada: tugas dengan lokasi = pos jaga. Petugas dianggap **bertugas** di pos itu selama jam tugasnya berlangsung. Kehadiran dan keterlambatan petugas mengikuti R3a. |
| Data tamu | Nama, instansi (opsional), nomor telepon (opsional), tujuan, host (pegawai), gedung/ruang tujuan, nomor badge. Tidak menyimpan foto atau nomor dokumen identitas; petugas cukup memeriksa secara visual dan mencentang "identitas diperiksa". |
| Retensi tamu | Data diri tamu disamarkan otomatis 12 bulan setelah kunjungan; ringkasan kunjungan (waktu, host, tujuan) tetap ada. |
| Pengaju izin keluar | Wali terverifikasi dari portal, atau wali kelas/admin atas nama siswa (mis. siswa sakit). |
| Penyetuju izin keluar | Wali kelas rombel siswa, atau admin. Izin yang diajukan wali kelas sendiri disetujui admin. |
| Masa berlaku | Satu hari sekolah, dengan jam keluar rencana; berlaku sampai akhir hari itu. |
| Hak menjemput | Dicatat **terpisah dari hak portal** pada tautan wali (centang "boleh menjemput"). Default saat menautkan: dicentang untuk Ayah/Ibu, tidak untuk hubungan lain. Penjemput selain wali berhak jemput boleh dicantumkan di izin (nama dan hubungan) dan wajib diperiksa identitasnya di pos. |
| Notifikasi | Dalam aplikasi saja (ADR 0003). |

## 4. Kebutuhan fungsional

### E26. Peran keamanan, pos jaga, dan penugasan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-26.1 | Peran **Keamanan** dapat diberikan ke pegawai lewat Akun pengguna (undangan pegawai seperti peran staf lain). Peran ini hanya membuka menu keamanan, kehadiran/cuti diri sendiri, pengumuman, dan profil; tidak membuka data akademik, nilai, atau kontak wali di luar yang dibutuhkan tugas. | Must |
| FR-26.2 | Admin menandai ruang sebagai **pos jaga** dan memilih gedung yang dijaganya. Pos dapat dinonaktifkan; riwayat tetap ada. | Must |
| FR-26.3 | Penugasan petugas ke pos memakai tugas di Jadwal tugas staf (manual atau dari pola kerja) dengan lokasi pos. Sistem menentukan "petugas bertugas di pos X sekarang" dari tugas yang sedang berlangsung. | Must |
| FR-26.4 | Petugas melihat data pos tempat ia bertugas hari ini secara default, dan dapat beralih ke pos lain di gedung yang sama. Petugas tanpa tugas hari ini melihat keterangan "tidak sedang bertugas" dan hanya bisa membaca. | Must |
| FR-26.5 | Koordinator (admin) melihat semua pos, siapa yang bertugas sekarang, dan pos tanpa petugas pada jam operasional. | Should |

### E27. Tamu dan kunjungan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-27.1 | **Praregistrasi:** pegawai mana pun mendaftarkan tamu yang akan datang (nama, instansi, tujuan, waktu rencana, gedung/ruang tujuan); pegawai itu menjadi host. | Must |
| FR-27.2 | **Pendaftaran di pos:** petugas mendaftarkan tamu yang datang tanpa praregistrasi dan memilih host dari daftar pegawai. | Must |
| FR-27.3 | **Check-in:** petugas mencari kunjungan (praregistrasi hari ini atau baru), mencentang identitas diperiksa, mencatat nomor badge, lalu check-in. Tamu tidak berstatus "di dalam" sebelum check-in. Host diberi tahu saat tamunya tiba. | Must |
| FR-27.4 | **Check-out:** petugas mencatat waktu keluar dan pengembalian badge. Check-out dapat dilakukan di pos mana pun di sekolah. | Must |
| FR-27.5 | Status kunjungan: dijadwalkan, di dalam, selesai, dibatalkan, tidak datang. Kunjungan terjadwal yang lewat hari menjadi tidak datang. Setiap perubahan mencatat petugas dan waktu; kunjungan tidak dihapus. | Must |
| FR-27.6 | Daftar **tamu di dalam** per gedung, dan antrean **belum check-out** (melewati jam rencana selesai atau akhir shift). | Must |
| FR-27.7 | Pencarian tamu berulang berdasarkan nama/telepon agar data tidak diketik ulang. | Should |
| FR-27.8 | Penyamaran otomatis data diri tamu sesuai masa retensi (default 12 bulan). | Should |

### E28. Izin keluar siswa dan penjemputan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-28.1 | Wali terverifikasi mengajukan izin keluar dari portal: anak, tanggal, jam keluar rencana, alasan (kategori + keterangan), penjemput (dirinya, wali lain yang berhak jemput, atau orang lain dengan nama dan hubungan), dan pos keluar bila ada lebih dari satu. | Must |
| FR-28.2 | Wali kelas atau admin dapat mengajukan izin atas nama siswa dengan isian yang sama. | Must |
| FR-28.3 | Penyetuju (wali kelas rombel siswa atau admin) menyetujui atau menolak dengan catatan; tidak dapat menyetujui pengajuannya sendiri. Status: diajukan, disetujui, ditolak, dibatalkan, dilepas, kedaluwarsa. | Must |
| FR-28.4 | Di pos, petugas melihat daftar **izin disetujui hari ini** untuk gedung posnya, memverifikasi siswa dan penjemput, lalu mencatat **pelepasan** (waktu, petugas, pos, penjemput yang diperiksa). Pelepasan ditolak bila izin tidak disetujui, kedaluwarsa, atau sudah dilepas. | Must |
| FR-28.5 | Bila penjemput yang datang berbeda dari rencana, petugas **tidak dapat melepas** siswa dan memilih "penjemput tidak sesuai": status izin menjadi perlu tinjauan, koordinator dan wali kelas diberi tahu. Penyetuju dapat memperbarui penjemput lalu menyetujui ulang. | Must |
| FR-28.6 | Wali yang hak portalnya aktif tetapi tidak berhak jemput tidak tercantum sebagai penjemput yang sah; hak jemput diatur admin pada tautan wali (FR-28.9). | Must |
| FR-28.7 | Wali melihat status izin anaknya (diajukan, disetujui, ditolak, dilepas beserta waktu) tanpa catatan internal petugas. Wali mendapat notifikasi saat izin diputuskan dan saat anak dilepas. | Must |
| FR-28.8 | Siswa melihat status izin keluar dirinya sendiri, tanpa dapat mengajukan atau menyetujui. | Should |
| FR-28.9 | Admin mengatur **boleh menjemput** per tautan wali di halaman siswa (default sesuai bagian 3). | Must |
| FR-28.10 | Izin yang dilepas tercatat di absensi siswa sebagai keterangan pada sesi berikutnya hari itu (guru melihat "izin keluar pukul …"), tanpa mengubah status absensi otomatis. | Could |

### E29. Notifikasi keamanan sesuai penugasan

Semua notifikasi dalam aplikasi. "Petugas bertugas" = petugas dengan tugas yang sedang berlangsung di pos terkait (FR-26.3). Bila tidak ada petugas bertugas di pos itu, notifikasi diarahkan ke koordinator.

| ID | Kejadian | Penerima | Prioritas |
| --- | --- | --- | --- |
| FR-29.1 | Izin keluar disetujui untuk hari ini | Petugas bertugas di pos keluar (atau semua pos di gedung siswa) | Must |
| FR-29.2 | Tamu praregistrasi dijadwalkan datang hari ini (saat tugas dimulai, dan saat praregistrasi dibuat untuk hari itu) | Petugas bertugas di pos gedung tujuan | Must |
| FR-29.3 | Tamu belum check-out 30 menit setelah jam rencana selesai, atau menjelang akhir shift | Petugas bertugas di pos gedung tujuan; koordinator bila lewat akhir hari | Must |
| FR-29.4 | Penjemput tidak sesuai (FR-28.5) | Koordinator dan wali kelas siswa | Must |
| FR-29.5 | Tamu check-in | Host tamu | Must |
| FR-29.6 | Izin keluar diputuskan; siswa dilepas | Wali pengaju (dan wali lain dengan hak lihat kehadiran) | Must |
| FR-29.7 | Pos tanpa petugas bertugas pada jam operasional | Koordinator | Should |

Notifikasi ganda untuk kejadian yang sama tidak dikirim ulang (kunci kejadian unik, seperti notifikasi yang ada). Notifikasi tidak memuat alasan izin keluar atau data tamu selain nama dan tujuan.

### E30. Beranda keamanan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-30.1 | **Petugas:** pos dan jam tugas hari ini, tamu di dalam, tamu dijadwalkan hari ini, izin keluar disetujui yang belum dilepas, belum check-out, notifikasi terbaru. Tata letak tablet: satu kolom, tombol besar, tanpa tabel lebar. | Must |
| FR-30.2 | **Koordinator (admin):** ringkasan per gedung, pos tanpa petugas, eskalasi penjemput tidak sesuai. | Should |
| FR-30.3 | **Wali kelas dan admin:** izin keluar menunggu persetujuan. | Must |
| FR-30.4 | **Pegawai host:** tamu saya hari ini. | Should |

Semua angka mengikuti aturan FR-8.8 (definisi, sumber, waktu pembaruan).

## 5. Hak akses

| Izin | Peran | Untuk |
| --- | --- | --- |
| `security:operate` | Keamanan, Admin | Check-in/out tamu, daftar izin hari ini, mencatat pelepasan dan penjemput tidak sesuai |
| `security:coordinate` | Admin | Pos jaga, semua pos, eskalasi |
| `visits:register` | Semua pegawai | Praregistrasi tamu sebagai host |
| `exit-permits:approve` | Admin; wali kelas lewat cakupan data rombel | Memutuskan izin keluar |
| `exit-permits:request` | Admin; wali kelas lewat cakupan; wali lewat portal anak terverifikasi | Mengajukan izin keluar |

Backend memeriksa izin, sekolah, gedung pos, dan penugasan aktif. Petugas hanya melihat identitas minimum siswa (nama, NIS, rombel, foto bila ada nanti) dan data penjemput pada izin yang relevan; tidak ada akses ke nilai, absensi rinci, atau kontak wali di luar izin.

## 6. Tabel (blueprint 06)

- Baru: `security_post` (ruang, gedung yang dijaga, aktif), `visitor` (nama, instansi, telepon, disamarkan pada), `visit` (visitor, host pegawai, tujuan, gedung/ruang, rencana mulai/selesai, status, badge, identitas diperiksa, check-in/out oleh dan pada, pos), `student_exit_permit` (siswa, pengaju, tanggal, jam rencana, kategori alasan, keterangan, penjemput: wali atau nama/hubungan, pos keluar, status, penyetuju, catatan, versi), `student_release_event` (izin, petugas, pos, penjemput diperiksa, dilepas pada).
- Diubah: `student_guardian` + `canPickUp`; `RoleKey` + `SECURITY`.
- Dipakai ulang: `work_shift` (penugasan pos), notifikasi R1, audit.

Rincian kolom ditambahkan ke [model data](r0-data-model.md) saat dibangun.

## 7. Kriteria penerimaan R4a

1. Petugas hanya mengoperasikan pos di gedung tempat ia bertugas; API untuk gedung lain ditolak, dan petugas tanpa tugas aktif hanya bisa membaca.
2. Tamu tidak berstatus "di dalam" sebelum check-in; kunjungan tanpa check-out muncul di antrean akhir shift dan memicu notifikasi.
3. Pelepasan siswa ditolak lewat API langsung bila izin belum disetujui, kedaluwarsa, sudah dilepas, atau penjemput tidak termasuk yang sah.
4. Wali dengan hak portal tetapi tanpa hak jemput tidak dapat dicantumkan sebagai penjemput sah.
5. Penjemput tidak sesuai menghentikan pelepasan dan memberi tahu koordinator serta wali kelas.
6. Notifikasi izin dan tamu hanya sampai ke petugas yang sedang bertugas di pos terkait; tanpa petugas, ke koordinator; tidak dikirim ganda.
7. Wali melihat status izin dan waktu pelepasan anaknya, tanpa catatan internal petugas.
8. Alur petugas diuji di tablet (768 px) dan ponsel: tombol besar, tanpa tabel lebar, status tidak hanya dengan warna.

## 8. Keputusan terbuka R4a

| ID | Keputusan | Memblokir | Status |
| --- | --- | --- | --- |
| D15 | SOP tamu dan izin keluar: penyetuju, masa berlaku, data tamu dan retensinya, hak jemput, pos jaga dan jam operasional | R4a | Default sementara di bagian 3 ([ADR 0009](adr/0009-r4a-keamanan-dasar.md)) |
| D6 | SOP keselamatan, insiden, petugas siaga, SLA | R4b, R4d | Terbuka |
| D7 | Perangkat gerbang, kartu/QR/NFC, CCTV, alarm | R4c | Terbuka |

Pertanyaan untuk sekolah di D15: berapa pos yang dijaga dan jam operasionalnya; apakah koordinator keamanan perlu peran sendiri; siapa selain wali kelas yang boleh menyetujui izin keluar (mis. guru BK, wakasek kesiswaan); bolehkah orang selain wali menjemput dan dengan syarat apa; data tamu apa yang wajib dan berapa lama disimpan; apakah wali perlu diberi tahu saat tamu yang mereka daftarkan (orang tua berkunjung) check-in.

## 9. Urutan pembangunan R4a

1. ADR 0009 (default D15), model data, peran Keamanan, pos jaga (E26).
2. Hak jemput pada tautan wali (FR-28.9).
3. Tamu: praregistrasi, pendaftaran di pos, check-in/out, daftar di dalam, belum check-out (E27).
4. Izin keluar: pengajuan wali dan wali kelas, persetujuan, daftar pos, pelepasan, penjemput tidak sesuai, portal wali (E28).
5. Notifikasi sesuai penugasan dan job pengingat belum check-out (E29).
6. Beranda keamanan dan beranda terkait (E30), seed contoh (pos, petugas, tugas jaga, tamu, izin), tes e2e lintas peran, uji tablet di browser, panduan pengguna peran Keamanan.

### Catatan pembangunan

- Kode: `apps/api/src/security/` (pos dan penugasan, tamu, izin keluar, job pengingat tiap 5 menit), halaman web `/security/*`, `/visits`, `/exit-permits`, `/guardian/exit-permits`, `/student/exit-permits`; hak jemput pada data siswa (admin).
- Migrasi `20261203120000_r4a_keamanan`; tes `apps/api/test/r4a-keamanan.e2e-spec.ts` (kriteria 1–7). Kriteria 8 diperiksa di browser pada lebar 768 px dan 390 px.
- Akun contoh: `keamanan@smartschool.test` (Pos Gerbang Utama, Gedung A, 06:00–22:00) dan `keamanan2@smartschool.test` (Pos Gerbang Belakang, Gedung B, 06:00–14:00).
- Batasan: tugas jaga tidak melewati tengah malam (jadwal tugas staf per tanggal); jaga malam dibuat dua tugas. Gedung izin keluar diambil dari pos keluar, atau ruang utama rombel siswa; tanpa keduanya izin tampil di semua pos.
- Panduan pengguna peran Keamanan dibuat 3 Desember 2026 (di luar repo); panduan peran lain diperbarui untuk R4a.
