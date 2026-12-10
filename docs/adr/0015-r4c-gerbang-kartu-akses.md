# ADR 0015: Default gerbang dan kartu akses (R4c-1)

- **Status:** Diterima sebagai default sementara (keputusan D19 dan D7 belum ditetapkan sekolah)
- **Tanggal:** 10 Desember 2026
- **Diputuskan oleh:** pemilik produk ("Setuju, bangun R4c-1" untuk [PRD R4c](../prd-r4c.md))

## Konteks

Sekolah belum memilih perangkat gerbang (D7). Agar catatan masuk-keluar tetap bisa dimulai, R4c-1 memakai kartu QR yang dipindai kamera tablet pos, ditambah API perangkat umum supaya pembaca kartu atau palang pintu dapat disambungkan kemudian. ADR ini mencatat default D19 di [PRD R4c](../prd-r4c.md) bagian 3 dan pilihan rancangan saat membangun. Alarm dan referensi CCTV (R4c-2) belum dibangun.

## Keputusan

| Hal | Default |
| --- | --- |
| Izin | `access:manage` (Admin): titik akses, perangkat, kartu. `access-log:read` (Admin, Kepala sekolah): semua log gerbang dan anomali. Petugas Keamanan memakai `security:operate` dengan cakupan **pos tempat ia sedang bertugas**: memindai, catat manual, dan memberi keputusan hanya di titik akses yang ditautkan ke pos itu; membaca log dan anomali titik pos tempat ia punya tugas jaga hari ini (seperti R4a). |
| Titik akses | `access_point`: gedung, kode unik per sekolah, nama, arah (`IN`, `OUT`, `BOTH`), jam buka–tutup (HH:MM, berlaku setiap hari), pos jaga terkait (opsional), aktif. Titik nonaktif menolak pemindaian dan event perangkat. |
| Kartu | `credential`: satu kartu `ACTIVE` per orang (indeks unik parsial). Token 128 bit acak (26 karakter base32), disimpan sebagai **hash SHA-256** untuk pencarian dan **terenkripsi** (AES-256-GCM dengan `APP_SECRET`, sama dengan rahasia MFA) agar QR dapat ditampilkan ulang ke pemilik dan dicetak. Isi QR: `ELVARA-AC:<token>`. Token tidak pernah memuat NIS/NIP. |
| Penerbitan | Admin menerbitkan per rombel, untuk semua pegawai aktif, atau per orang. Penerbitan ulang mencabut kartu lama (`REVOKED`, alasan "diganti"). |
| Pencabutan | Pemilik melaporkan hilang (`LOST`, admin diberi tahu). Admin mencabut dengan alasan. Job keamanan mencabut kartu milik siswa yang tidak `ACTIVE` dan pegawai `INACTIVE`; pemindaian juga memeriksa status pemilik saat itu. |
| Hasil pindai | `GRANTED` (boleh lewat), `REVOKED`, `EXPIRED`, `UNKNOWN`, `OUT_OF_HOURS`, `CHECK` (periksa manual). Urutan pemeriksaan: tidak dikenal → dicabut/hilang → kedaluwarsa → pemilik tidak aktif → di luar jam titik → aturan siswa keluar → boleh lewat. |
| Siswa keluar | Pada hari sekolah, di antara jam pelajaran pertama dan terakhir (`lesson_period`), siswa yang keluar tanpa izin keluar `APPROVED`/`RELEASED` hari itu → `CHECK` "tidak ada izin keluar". Izin `APPROVED` → `CHECK` dengan tautan ke pelepasan siswa R4a. Izin `RELEASED` → `GRANTED`. |
| Keputusan petugas | Untuk hasil selain `GRANTED`, petugas mencatat **izinkan** atau **tolak** dengan catatan di `access_event_decision` (satu per event). Event asli tidak diubah. |
| Pindai ganda | Kartu yang sama di titik dan arah yang sama dalam 30 detik mengembalikan event yang sudah ada. |
| Catat manual | Sumber `MANUAL`: orang (siswa/pegawai aktif), arah, alasan wajib; hasil `GRANTED` karena petugas sudah memeriksa langsung. |
| Perangkat | `access_device`: nama, jenis, referensi, kunci rahasia 32 byte acak yang ditampilkan sekali dan disimpan sebagai hash. Header `X-Device-Id` dan `X-Device-Key`. `POST /security/device-events` (idempoten per perangkat + `externalEventId`) dan `POST /security/device-heartbeat`. Online bila sinyal terakhir < 5 menit. |
| Anomali | `access_anomaly` dengan kunci dedupe: ditolak ≥ 3 kali dalam 10 menit (per kartu), kartu dicabut/hilang dipakai, keluar tanpa masuk hari itu, event diterima > 15 menit setelah kejadian, jam perangkat selisih > 2 menit (per perangkat per hari). Ditandai selesai dengan catatan. |
| Di dalam kampus | Perkiraan per gedung untuk hari ini: event terakhir orang itu (hasil `GRANTED` atau diizinkan petugas) adalah masuk. Disertai jumlah perangkat offline dan titik tanpa pembaca (tanpa perangkat aktif dan tanpa pos). |
| Retensi | Job keamanan menyamarkan event berumur > 12 bulan: `person_id` dan `credential_id` dikosongkan, `anonymized_at` diisi; jenis subjek, titik, arah, dan hasil tetap untuk jumlah. |
| Ekspor | CSV log gerbang lewat Laporan keamanan (jenis "Log gerbang"), dengan izin ekspor R4b `security-reports:export` (Admin, Kepala sekolah): nama disamarkan kecuali disertakan dengan alasan; tercatat di audit. |
| Notifikasi wali | Tidak ada notifikasi per pindai. |

## Alasan

- QR di aplikasi dan kartu cetak bisa dipakai hari ini tanpa anggaran perangkat; kamera tablet pos sudah ada.
- Hash + enkripsi: pencarian cepat tanpa menyimpan token apa adanya, tetapi pemilik tetap dapat membuka QR-nya lagi.
- Keputusan petugas di tabel terpisah menjaga log gerbang tidak berubah, sesuai blueprint ("event mentah immutable").
- Cakupan per pos mengikuti pola R4a: petugas hanya melihat yang ada di pos tempat ia bertugas.

## Konsekuensi

- Kode: `apps/api/src/security/access.service.ts` (titik, perangkat, kartu, pindai, log, anomali, okupansi), `access.controller.ts`, job di `security-jobs.service.ts`; kontrak `packages/contracts/src/access.ts`; web `/security/access-points`, `/security/access-cards`, `/security/scan`, `/security/access-log`, `/me/access-card`.
- Mengganti `APP_SECRET` membuat QR lama tidak dapat ditampilkan ulang (pencarian hash tetap berjalan); terbitkan ulang kartu bila kunci diganti.
- QR statis dapat difoto orang lain. Kartu yang dicurigai disalin harus dicabut dan diterbitkan ulang; petugas tetap memeriksa wajah dengan nama di layar.

## Masih terbuka

- D7: merek dan jenis perangkat (NFC, palang pintu), titik yang dipasang pembaca, kemampuan offline perangkat.
- D19: jam operasional tiap gerbang, apakah wali ingin notifikasi tiba/pulang, masa simpan log.
- R4c-2: alarm dan referensi CCTV.
