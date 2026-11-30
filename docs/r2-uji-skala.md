# Uji skala R2 (30 November 2026)

Mengukur kecepatan alur R2 dengan data seukuran sekolah sungguhan, sebelum pilot.

## Data uji

Dibuat oleh `apps/api/prisma/seed-scale.ts` sebagai **sekolah terpisah** ("Sekolah Uji Skala") di database tes, bukan database development:

| Isi | Jumlah |
| --- | --- |
| Rombel | 24 (3 tingkat × 8) |
| Siswa | 768 (32 per rombel) |
| Mapel / penugasan mengajar | 8 / 192 |
| Guru | 24 (masing-masing 8 penugasan dan wali kelas satu rombel) |
| Penilaian terbit / nilai | 1.152 / 36.864 |
| Deskripsi rapor | 6.144 (semua siswa × mapel) |
| Sesi / catatan absensi | 1.440 / 46.080 (60 hari sekolah) |

Pengisian data selesai dalam ±49 detik.

```powershell
$env:SCALE_DATABASE_URL = "<URL database tes>"; npm run db:seed:scale -w api
```

Skrip menolak berjalan di production atau bila `SCALE_DATABASE_URL` sama dengan `DATABASE_URL`.

## Hasil

API lokal (`prisma dev`/PGlite, satu koneksi), median 3 permintaan:

| Peran | Endpoint | Waktu |
| --- | --- | --- |
| Guru | Antrean R2 di beranda (`/report-cards/teacher-dashboard`) | 871 ms |
| Guru | Pratinjau rapor rombel binaan, 32 siswa × 8 mapel | 529 ms |
| Guru | Buku nilai / rekap / deskripsi satu penugasan | 91–127 ms |
| Kurikulum | Rapor satu rombel (`/report-cards/class-view`) | 491 ms |
| Kurikulum | Progres rapor 24 rombel / antrean beranda | 74 / 154 ms |
| Kurikulum | Rekap nilai sekolah | 95 ms |
| Kepala sekolah | Antrean persetujuan | 44 ms |
| Siswa | Nilai / tugas / rapor | 49–122 ms |
| Semua | Beranda (`/dashboard/summary`) | 55–236 ms |
| Wali kelas | Mengajukan satu rapor | ±0,7 dtk |
| Kepala sekolah | Menyetujui satu rapor (termasuk membuat PDF) | ±0,8–1,0 dtk |

Semua di bawah 1 detik. Database PostgreSQL sungguhan untuk pilot diperkirakan lebih cepat dari PGlite.

## Catatan untuk pilot

- **Pengajuan dan persetujuan rapor kini bisa sekaligus per rombel** (`submit-bulk`, `approve-bulk`): wali kelas mengajukan semua rapor yang lengkap dengan satu tombol, kepala sekolah menyetujui satu rombel sekaligus (±1 detik per rapor karena setiap rapor dibuatkan PDF). Rapor revisi tetap disetujui satu per satu dengan alasan.
- Antrean beranda guru dan pratinjau rapor menghitung ulang nilai akhir setiap kali dibuka. Saat ini cukup cepat; bila data bertambah banyak, hasilnya bisa disimpan sementara.
