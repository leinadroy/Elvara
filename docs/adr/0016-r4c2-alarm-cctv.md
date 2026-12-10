# ADR 0016: Alarm, referensi CCTV, dan permintaan rekaman (R4c-2)

- **Status:** Diterima sebagai default sementara (D19 dan D7 belum ditetapkan sekolah)
- **Tanggal:** 10 Desember 2026
- **Diputuskan oleh:** pemilik produk ("tolong proses tahap berikutnya R4c-2" untuk [PRD R4c](../prd-r4c.md) bagian 3, E53–E55)

## Konteks

R4c-1 ([ADR 0015](0015-r4c-gerbang-kartu-akses.md)) membangun gerbang dan kartu akses. R4c-2 menambah alarm dengan pengakuan dan eskalasi, daftar kamera sebagai referensi, dan permintaan rekaman CCTV yang disetujui berjenjang. Sekolah belum memilih panel alarm atau sistem CCTV (D7), jadi aplikasi hanya menerima sinyal lewat API perangkat umum dan tidak menyimpan atau menampilkan video.

## Keputusan

| Hal | Default |
| --- | --- |
| Alarm | `security_signal`: jenis (`FIRE` kebakaran, `FORCED_DOOR` pintu dibuka paksa, `INTRUDER` penyusup, `OTHER`), gedung, titik akses (opsional), sumber (`DEVICE` atau `GUARD`), waktu kejadian dan diterima, catatan, tanda **uji**. Status `OPEN` → `ACKNOWLEDGED` → `CLOSED` (boleh langsung ditutup dari `OPEN`). |
| Sumber alarm | Perangkat jenis **panel alarm** (atau perangkat lain) lewat `POST /security/device-alarms` dengan header kunci perangkat yang sama dengan R4c-1; idempoten per perangkat + `externalEventId`; gedung = gedung titik akses perangkat. Petugas yang sedang bertugas mencatat alarm untuk gedung tugasnya; admin untuk gedung mana pun. |
| Penerima | Petugas yang sedang bertugas di pos gedung itu dan semua admin, lewat notifikasi aplikasi. |
| Pengakuan | Petugas yang sedang bertugas di gedung itu atau admin. Tutup wajib hasil (`FALSE_ALARM` alarm palsu, `HANDLED` ditangani, `INCIDENT` jadi insiden) dan catatan. |
| Eskalasi | Alarm bukan uji yang masih `OPEN` 2 menit setelah diterima → notifikasi ke Kepala sekolah (peran Manajemen), **sekali** (`escalated_at`). Dicek job terpisah tiap 30 detik, jadi eskalasi terjadi 2–2,5 menit setelah alarm. |
| Alarm uji | Hanya admin (`access:manage`). Ditandai UJI di judul notifikasi dan semua tampilan, **tidak dieskalasi**, dan tidak dihitung di ringkasan maupun laporan. |
| Insiden dari alarm | Petugas atau admin dengan `security-incidents:report` membuat insiden R4b dari alarm (kategori dari jenis alarm: kebakaran → bahaya kebakaran, pintu dipaksa/penyusup → penyusup, lainnya → lainnya; tingkat dipilih). Alarm tertutup dengan hasil `INCIDENT` dan tertaut ke insiden (`incident_id`); rincian insiden menautkan balik. |
| Kamera | `camera_reference`: nama, gedung, ruang (opsional), area yang direkam, status (`ACTIVE`, `INACTIVE`, `BROKEN`), pemilik operasional, kode di sistem CCTV. Dikelola admin (`access:manage`). Dibaca admin, kepala sekolah, dan petugas keamanan; **kode sistem CCTV disembunyikan** dari petugas. |
| Permintaan rekaman | `footage_request`: kamera, rentang waktu (maks. 24 jam, tidak di masa depan), alasan, insiden terkait (opsional). Diajukan oleh pemegang `footage:request` (Admin, Kepala sekolah) atau penangan insiden terkait. Status `SUBMITTED` → `APPROVED`/`REJECTED` → `SECURED`; `CANCELLED` oleh pengaju sebelum diamankan. |
| Persetujuan | **Kepala sekolah**, bukan pengaju; ajuan kepala sekolah disetujui **admin** (PRD bagian 3). Izin `footage:approve` dimiliki keduanya; aturan peran diperiksa di service. Alasan wajib saat setuju, tolak, batal; lokasi penyimpanan wajib saat diamankan (admin). |
| Audit | Setiap langkah alarm dan permintaan rekaman tercatat; setiap pembukaan rincian permintaan rekaman tercatat (`footage_request.open`). |
| Beranda dan laporan | Ringkasan keamanan ditambah alarm belum diakui (bukan uji) dan permintaan rekaman menunggu. Laporan keamanan ditambah bagian **Gerbang dan alarm**: event gerbang, anomali, alarm (bukan uji), median waktu pengakuan alarm, persentase diakui ≤ 2 menit, dan tabel event per titik. |
| Retensi | Alarm dan permintaan rekaman disimpan tanpa batas sampai sekolah menetapkan retensi. |

## Alasan

- Eskalasi 2 menit butuh pengecekan lebih sering dari job keamanan 5 menit, jadi dibuat interval sendiri yang ringan (satu kueri alarm terbuka).
- Alarm uji tanpa eskalasi agar latihan rutin tidak membangunkan kepala sekolah; jalur eskalasi diuji di e2e.
- Persetujuan "bukan pengaju" menutup celah satu orang mengajukan dan menyetujui rekaman sendiri tanpa perlu peran baru; admin tidak menyetujui ajuan pihak lain agar kepala sekolah tetap memegang keputusan akses rekaman.
- Video tetap di sistem CCTV (blueprint `03_topology.md`); aplikasi hanya mencatat siapa meminta apa, siapa menyetujui, dan di mana rekaman diamankan.

## Konsekuensi

- Izin baru: `footage:request`, `footage:approve` (Admin, Manajemen).
- Kode: `apps/api/src/security/alarms.service.ts`, `cctv.service.ts`, `r4c2.controller.ts`, interval eskalasi di `security-jobs.service.ts`; kontrak `packages/contracts/src/r4c2.ts`; migrasi `20261210160000_r4c2_alarm_cctv`; web `/security/alarms`, `/security/cameras`, `/security/footage-requests`.
- Uji: `apps/api/test/r4c2-alarm-cctv.e2e-spec.ts` (kriteria 8 dan 9).

## Masih terbuka

- D7: panel alarm dan sistem CCTV yang dibeli; adaptor merek tertentu.
- Siapa yang siaga alarm di luar jam jaga (sekarang: admin selalu menerima).
- Masa simpan alarm dan permintaan rekaman; masa simpan rekaman di sistem CCTV.
