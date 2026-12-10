# PRD lanjutan: R4c Perangkat Gerbang, Kartu Akses, Alarm, dan Referensi CCTV

Rincian kebutuhan tahap **R4c** untuk Elvara School Ecosystem: titik akses di gerbang, kartu akses siswa dan pegawai, catatan masuk-keluar, perangkat pembaca, alarm, dan referensi CCTV. Dokumen ini melanjutkan [PRD R4a](prd-r4a.md), [PRD R4b](prd-r4b.md), dan [PRD R4d](prd-r4d.md). Dasar rancangan: modul [keamanan kampus](campus_security_access_control.md) bagian 3–5, 9–15, serta `architecture_blueprint/06_database_domain_tables.md` (`access_point`, `access_device`, `credential`, `access_event`, `security_signal`) dan `03_topology.md` (adaptor integrasi di NestJS; video CCTV tetap di sistem CCTV).

- **Status:** R4c-1 (E49–E52, E55) dibangun 10 Desember 2026 dengan default D19 di bagian 3 (ADR 0015). R4c-2 (alarm dan CCTV, E53–E54, dan tambahan beranda/laporan E55) dibangun 10 Desember 2026 (ADR 0016).
- **Tanggal:** 10 Desember 2026
- **Syarat mulai:** R4a, R4b, dan R4d selesai (sudah). Pilihan perangkat sekolah (D7) belum ada, jadi R4c memakai default D19: **kartu QR yang dipindai kamera tablet pos**, tanpa membeli perangkat, ditambah API umum agar pembaca kartu atau palang pintu dapat disambungkan kemudian.

## 1. Tujuan R4c

1. Petugas pos dapat **memeriksa kartu akses** siswa dan pegawai dengan memindai QR, dan langsung melihat hasilnya: boleh lewat, kartu dicabut, di luar jam, atau perlu diperiksa.
2. Sekolah punya **catatan masuk-keluar** per gerbang yang tidak bisa diubah, beserta **perkiraan** siapa yang masih di dalam kampus per gedung.
3. Siswa yang **keluar pada jam sekolah tanpa izin keluar** terdeteksi di gerbang, menyambung alur izin keluar R4a.
4. Alarm dari perangkat atau petugas **diakui dan ditindaklanjuti** dengan waktu yang terukur.
5. Rekaman CCTV **diminta dengan alasan, disetujui, dan tercatat**, tanpa menyimpan video di aplikasi.

**Di luar R4c:** integrasi merek perangkat tertentu (dibuat setelah D7), streaming atau live view CCTV, penyimpanan video, pengenalan wajah, pembaca nomor polisi otomatis, lokasi siswa berbasis zona atau GPS, absensi otomatis dari gerbang, aplikasi native. Catatan gerbang **bukan** bukti kehadiran pelajaran; absensi tetap diisi guru (R1).

## 2. Tahap R4

| Tahap | Isi | Syarat |
| --- | --- | --- |
| R4a Keamanan dasar | Pos jaga, tamu, izin keluar siswa | Sudah dibangun ([ADR 0009](adr/0009-r4a-keamanan-dasar.md)) |
| R4b Insiden, kendaraan, laporan | Insiden keamanan, kendaraan, laporan keamanan | Sudah dibangun ([ADR 0010](adr/0010-r4b-insiden-kendaraan.md)) |
| **R4c-1 Gerbang dan kartu** | Titik akses, kartu QR, pemindaian di tablet pos, log gerbang, anomali, perkiraan di dalam kampus, API perangkat | Default D19 |
| **R4c-2 Alarm dan CCTV** | Alarm dan pengakuan, referensi kamera, permintaan rekaman | Default D19; setelah R4c-1 |
| R4d Keselamatan siswa | Laporan rahasia, kasus, SOS, UKS, konseling | Sudah dibangun ([ADR 0012](adr/0012-r4d-keselamatan-siswa.md)) |

## 3. Default sementara (D19)

Dipakai sampai sekolah memutuskan D7. Semua bisa diubah lewat data atau satu tempat di kode.

| Hal | Default |
| --- | --- |
| Peran | Tidak ada peran baru. **Admin** bertindak sebagai koordinator: mengatur titik akses, perangkat, kartu, dan kamera. **Keamanan** memindai kartu, mencatat manual, dan mengakui alarm di pos tempat ia bertugas. **Kepala sekolah** membaca laporan dan menyetujui permintaan rekaman. |
| Titik akses | Gerbang atau pintu milik satu gedung: kode, nama, arah (masuk, keluar, dua arah), jam operasional per hari sekolah, status aktif. Boleh ditautkan ke pos jaga R4a sehingga petugas yang bertugas di pos itu dapat memindai di titik tersebut. |
| Kartu akses | Satu kartu aktif per siswa aktif dan pegawai aktif, jenis **QR**. Token acak 128 bit, **bukan** NIS/NIP; yang disimpan hanya hash-nya. QR tampil di aplikasi (menu Profil → Kartu akses) dan dapat dicetak sebagai kartu oleh admin. |
| Penerbitan | Admin menerbitkan kartu massal per rombel atau unit, atau satu per satu. Kartu lama otomatis dicabut saat diterbitkan ulang. Siswa nonaktif atau pegawai keluar: kartu otomatis dicabut. |
| Kartu hilang | Pemilik dapat **melaporkan hilang** sendiri dari aplikasi; kartu langsung dicabut. Admin menerbitkan pengganti. |
| Pemindaian | Kamera tablet atau ponsel petugas di halaman **Pindai kartu**. Bila kamera tidak tersedia, kode di bawah QR dapat diketik, atau dipakai pemindai USB yang bekerja seperti keyboard. |
| Hasil pindai | **Boleh lewat**, **Kartu dicabut**, **Kedaluwarsa**, **Tidak dikenal**, **Di luar jam**, **Periksa manual**. Layar hanya menampilkan nama, rombel atau unit, dan hasil, tidak dengan warna saja. Keputusan akhir tetap pada petugas: ia dapat mengizinkan atau menolak dengan alasan. |
| Siswa keluar | Siswa yang dipindai **keluar** pada jam sekolah tanpa izin keluar aktif mendapat hasil **Periksa manual** dengan keterangan "tidak ada izin keluar". Bila ada izin aktif, layar menautkan ke pelepasan siswa R4a. |
| Notifikasi wali | **Tidak** ada notifikasi ke wali setiap kali anak masuk atau keluar gerbang. Pelepasan siswa tetap memberi tahu wali seperti R4a. |
| Mode manual | Bila pemindaian atau perangkat gagal, petugas mencatat **masuk/keluar manual**: orang (cari nama), arah, alasan. Tercatat dengan sumber "manual". |
| Perangkat | Admin mendaftarkan perangkat (pembaca kartu, palang pintu) pada titik akses dan mendapat **kunci rahasia sekali tampil**. Perangkat mengirim event dan sinyal "masih hidup" ke API. Tanpa sinyal 5 menit → **offline**. Kunci dapat diganti tanpa menghapus log. |
| Event | Event gerbang tidak dapat diubah atau dihapus. Event yang sama dari perangkat (ID event perangkat yang sama) tidak tercatat dua kali. Waktu kejadian menurut perangkat dan waktu diterima server disimpan keduanya. |
| Anomali | Ditolak 3 kali atau lebih dalam 10 menit untuk kartu yang sama; kartu dicabut dipakai; keluar tanpa masuk pada hari yang sama; event diterima lebih dari 15 menit setelah kejadian; jam perangkat selisih lebih dari 2 menit. Anomali masuk antrean tinjau petugas; ditandai selesai dengan catatan. |
| Di dalam kampus | **Perkiraan** per gedung: orang dengan masuk terakhir hari ini tanpa keluar sesudahnya. Selalu ditampilkan dengan label "perkiraan", waktu event terakhir, dan peringatan bila ada titik akses tanpa pembaca atau perangkat offline. |
| Alarm (R4c-2) | Jenis: kebakaran, pintu dibuka paksa, penyusup, lainnya. Dari perangkat lewat API, atau dicatat petugas. Penerima: petugas yang bertugas di pos gedung itu dan admin. Belum diakui dalam **2 menit** → eskalasi ke kepala sekolah. Alarm tidak otomatis menjadi insiden; petugas dapat membuat insiden R4b dari alarm. |
| Kamera (R4c-2) | Hanya **referensi**: nama, gedung/ruang, area yang direkam, status, pemilik operasional, kode di sistem CCTV. Tidak ada live view atau video di aplikasi. |
| Permintaan rekaman (R4c-2) | Diajukan admin, kepala sekolah, atau penanggung jawab insiden: kamera, rentang waktu, alasan, insiden terkait (opsional). Disetujui **kepala sekolah**, bukan pengaju (pengajuan kepala sekolah disetujui admin). Admin mencatat bahwa rekaman sudah diamankan di sistem CCTV beserta lokasinya. Semua langkah tercatat di audit. |
| Retensi | Identitas pada event gerbang disamarkan otomatis **12 bulan** setelah kejadian (sama dengan data tamu R4a); jumlah per titik dan hari tetap ada. Alarm dan permintaan rekaman disimpan tanpa batas sampai sekolah menetapkan retensi. |
| Ekspor | Sama dengan ekspor keamanan R4b (`security-reports:export`: Admin dan Kepala sekolah). Nama disamarkan kecuali pengekspor memilih menyertakannya dengan alasan; setiap ekspor tercatat di log audit. |

## 4. Kebutuhan fungsional

### E49. Titik akses dan perangkat

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-49.1 | Admin membuat, mengubah, dan menonaktifkan titik akses: gedung, kode unik, nama, arah, jam operasional per hari, pos jaga terkait (opsional). Titik nonaktif tidak menerima pemindaian; lognya tetap ada. | Must |
| FR-49.2 | Admin mendaftarkan perangkat pada titik akses: nama, jenis (pembaca kartu, palang pintu, alarm), referensi perangkat. Kunci rahasia dibuat server, ditampilkan sekali, disimpan sebagai hash, dan dapat diganti. | Must |
| FR-49.3 | API perangkat `POST /api/v1/security/device-events` dan `POST /api/v1/security/device-heartbeat` dengan autentikasi kunci perangkat; event idempoten per (perangkat, ID event perangkat). Contoh format dan cara uji ada di dokumentasi OpenAPI. | Must |
| FR-49.4 | Status perangkat: online, offline (tanpa sinyal 5 menit), nonaktif; waktu sinyal terakhir dan selisih jam terakhir terlihat di daftar perangkat dan beranda keamanan. | Must |

### E50. Kartu akses

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-50.1 | Admin menerbitkan kartu QR untuk siswa aktif per rombel atau satu per satu, dan untuk semua pegawai aktif atau satu per satu. Penerbitan ulang mencabut kartu lama. | Must |
| FR-50.2 | Pemilik melihat kartunya di Profil → Kartu akses (QR, kode, nama, status). Wali tidak melihat kartu anak. | Must |
| FR-50.3 | Pemilik dapat melaporkan kartu hilang; kartu langsung dicabut dan admin diberi tahu. Admin dapat mencabut kartu dengan alasan. | Must |
| FR-50.4 | Siswa nonaktif dan pegawai yang berhenti: kartu aktif dicabut otomatis. | Must |
| FR-50.5 | Admin mencetak kartu per rombel, semua pegawai, atau satu orang lewat halaman cetak peramban (ukuran ID-1: nama, rombel/jabatan, QR, kode). | Should |

### E51. Pemindaian dan event gerbang

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-51.1 | Halaman **Pindai kartu** untuk petugas yang sedang bertugas di pos dengan titik akses terkait (dan admin): pilih titik akses dan arah, pindai dengan kamera, ketik kode, atau pemindai USB. Bekerja di tablet dan ponsel. | Must |
| FR-51.2 | Hasil pindai sesuai bagian 3, dengan nama dan rombel/unit saja. Petugas dapat mengubah keputusan (izinkan/tolak) dengan alasan; perubahan dicatat sebagai keputusan petugas, event asli tetap. | Must |
| FR-51.3 | Siswa keluar pada jam sekolah: tanpa izin aktif → Periksa manual "tidak ada izin keluar"; dengan izin aktif → tautan ke pelepasan siswa R4a. | Must |
| FR-51.4 | Catat manual masuk/keluar (orang, arah, alasan) bila pemindaian gagal. | Must |
| FR-51.5 | Pemindaian ganda kartu yang sama di titik dan arah yang sama dalam 30 detik dicatat sekali. | Should |

### E52. Log gerbang, anomali, dan perkiraan di dalam kampus

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-52.1 | Log gerbang dengan filter tanggal, gedung, titik, arah, hasil, sumber (tablet, perangkat, manual), dan pencarian nama. Filter tersimpan di alamat halaman. Petugas hanya melihat titik di pos tempat ia bertugas hari ini; admin dan kepala sekolah melihat semua. | Must |
| FR-52.2 | Antrean anomali sesuai bagian 3, dapat ditandai selesai dengan catatan. | Must |
| FR-52.3 | Perkiraan di dalam kampus per gedung (siswa, pegawai), dengan label perkiraan, waktu event terakhir, dan peringatan perangkat offline atau titik tanpa pembaca. | Should |
| FR-52.4 | Ekspor CSV log gerbang di Laporan keamanan oleh Admin dan Kepala sekolah, mengikuti aturan ekspor R4b (nama disamarkan kecuali disertakan dengan alasan; tercatat di audit). | Should |
| FR-52.5 | Job retensi menyamarkan identitas pada event berumur lebih dari 12 bulan. | Must |

### E53. Alarm (R4c-2)

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-53.1 | Alarm dari perangkat (API) atau dicatat petugas: jenis, titik akses atau gedung, waktu, catatan. Alarm dari perangkat idempoten. | Must |
| FR-53.2 | Penerima diberi tahu; petugas **mengakui**, memeriksa, lalu menutup dengan hasil (alarm palsu, ditangani, jadi insiden). Belum diakui 2 menit → eskalasi ke kepala sekolah, sekali. | Must |
| FR-53.3 | Buat insiden R4b dari alarm, dengan tautan dua arah. | Should |
| FR-53.4 | Alarm **uji** dapat dikirim admin; ditandai UJI di semua tampilan dan tidak masuk statistik. | Should |

### E54. Referensi CCTV dan permintaan rekaman (R4c-2)

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-54.1 | Admin mencatat kamera sesuai bagian 3. Daftar kamera terlihat oleh admin, kepala sekolah, dan petugas keamanan (tanpa kode sistem CCTV untuk petugas). | Must |
| FR-54.2 | Permintaan rekaman: ajukan, setujui/tolak (bukan pengaju), tandai diamankan dengan lokasi di sistem CCTV, atau batalkan. Alasan wajib di setiap langkah. | Must |
| FR-54.3 | Setiap pembukaan rincian permintaan rekaman tercatat di audit. | Must |

### E55. Beranda, notifikasi, dan laporan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-55.1 | Beranda keamanan: anomali terbuka, perangkat offline, alarm belum diakui, perkiraan di dalam kampus untuk gedung posnya. | Must |
| FR-55.2 | Beranda kepala sekolah dan admin: perangkat offline, alarm belum diakui, permintaan rekaman menunggu, jumlah event hari ini. Setiap angka punya definisi. | Should |
| FR-55.3 | Laporan keamanan R4b ditambah: jumlah event per titik dan hari, anomali, waktu pengakuan alarm. | Should |

## 5. Hak akses

| Peran | Boleh | Tidak boleh |
| --- | --- | --- |
| Admin | Semua pengaturan titik akses, perangkat, kartu, kamera; log dan ekspor; menandai rekaman diamankan | Menyetujui permintaan rekaman yang ia ajukan sendiri |
| Kepala sekolah | Membaca log, anomali, laporan; mengekspor log gerbang (aturan R4b); menyetujui permintaan rekaman; mengajukan permintaan | Mengatur perangkat atau kartu |
| Keamanan | Memindai, mencatat manual, menindaklanjuti anomali dan alarm **di pos tempat ia bertugas**; membaca daftar kamera | Membaca log titik lain, mengekspor, melihat kode sistem CCTV |
| Siswa, pegawai | Melihat kartu sendiri, melaporkan hilang | Melihat log gerbang |
| Wali | Tidak ada akses ke R4c | Melihat kartu atau log anak |

Semua pemeriksaan dilakukan di server; percobaan akses di luar hak mendapat 404.

## 6. Tabel (blueprint 06)

- Baru: `access_point`, `access_device`, `credential`, `access_event` (+ `access_event_review` untuk keputusan petugas dan tinjauan anomali), `security_signal`, `camera_reference`, `footage_request`.
- Dipakai ulang: `building`, `security_post` dan jadwal tugas (R4a), `student_exit_permit` (R4a), `security_incident` (R4b), audit, notifikasi, job pengingat, ekspor keamanan.

## 7. Kriteria penerimaan R4c

1. Token kartu tidak sama dengan NIS/NIP dan tidak tersimpan apa adanya; kartu dicabut ditolak, sedangkan event lamanya tetap dapat diaudit.
2. Event perangkat yang dikirim ulang tidak tercatat dua kali; event terlambat menyimpan waktu kejadian dan waktu diterima.
3. Perangkat tanpa kunci yang benar ditolak; kunci yang diganti membuat kunci lama tidak berlaku.
4. Petugas hanya dapat memindai dan membaca log di titik pos tempat ia sedang bertugas; titik lain mendapat 404.
5. Siswa keluar pada jam sekolah tanpa izin aktif mendapat "Periksa manual"; dengan izin aktif diarahkan ke pelepasan R4a.
6. Perubahan keputusan oleh petugas tidak mengubah event asli dan tercatat dengan alasan.
7. Perkiraan di dalam kampus selalu berlabel perkiraan dan menampilkan peringatan perangkat offline.
8. Alarm belum diakui 2 menit mengeskalasi sekali; alarm uji tidak masuk statistik.
9. Permintaan rekaman tidak dapat disetujui oleh pengajunya; setiap langkah dan pembukaan rincian tercatat di audit.
10. Identitas pada event berumur lebih dari 12 bulan tersamarkan, jumlah per titik tetap.

## 7a. Keputusan terbuka R4c

| ID | Keputusan | Memblokir | Status |
| --- | --- | --- | --- |
| D19 | Aturan gerbang dan kartu akses (bagian D7): jenis kartu, pembaca, titik yang dijaga, jam operasional, notifikasi wali, anomali, alarm, permintaan rekaman, retensi | R4c | **Usulan default, menunggu persetujuan** (bagian 3) |
| D7 | Perangkat yang benar-benar dibeli: pembaca kartu/NFC, palang pintu, panel alarm, sistem CCTV | Integrasi merek perangkat | Terbuka |

Pertanyaan untuk sekolah: gerbang dan pintu mana yang dijaga atau akan dipasang pembaca; apakah kartu fisik (cetak QR atau NFC) dibutuhkan selain QR di aplikasi; apakah wali ingin notifikasi saat anak tiba dan pulang; jam operasional tiap gerbang; siapa operator CCTV dan berapa lama rekaman disimpan sistem CCTV; jenis alarm yang ada dan siapa yang siaga; berapa lama log gerbang disimpan.

## 8. Urutan pembangunan R4c

1. ADR 0015 (default D19), izin, model data.
2. Titik akses dan perangkat, API perangkat dengan kunci dan idempotensi (E49).
3. Kartu akses: terbit, lihat, hilang, cabut otomatis, cetak (E50).
4. Halaman Pindai kartu, hasil, keputusan petugas, catat manual, kaitan izin keluar (E51).
5. Log gerbang, anomali, perkiraan di dalam kampus, ekspor, retensi (E52), lalu beranda (E55) — **akhir R4c-1**.
6. Alarm dan eskalasi (E53), kamera dan permintaan rekaman (E54), laporan (E55) — **R4c-2**.
7. Seed contoh (titik akses, perangkat simulasi, kartu), tes e2e untuk kriteria 1–10, uji pindai di tablet dan ponsel, panduan pengguna.
