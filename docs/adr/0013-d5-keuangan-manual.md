# ADR 0013: Keuangan dengan pembayaran manual (D5, R3c)

- **Status:** Diterima
- **Tanggal:** 9 Desember 2026
- **Diputuskan oleh:** pemilik produk (jawaban D5 untuk [PRD R3c](../prd-r3c.md)); rincian operasional di bawah adalah default yang dapat diubah sekolah

## Konteks

R3c (tagihan, pembayaran, rekonsiliasi, refund) menunggu D5: struktur biaya, gateway, rekonsiliasi, pembatalan, dan refund. Sekolah pilot belum punya kontrak payment gateway. Pemilik produk memutuskan empat hal pokok pada 9 Desember 2026; sisanya dipilih saat membangun dan dicatat sebagai default.

## Keputusan

| Hal | Keputusan |
| --- | --- |
| Cara bayar (D5, diputuskan) | **Manual dulu.** Tunai di sekolah atau transfer ke rekening sekolah. Petugas mencatat pembayaran; wali dapat mengirim konfirmasi transfer dengan bukti yang diverifikasi petugas. Tidak ada gateway, `payment_intent`, atau webhook di R3c. |
| Parsial dan lebih bayar (D5, diputuskan) | Pembayaran parsial boleh. Lebih bayar menjadi **saldo siswa** (bagian pembayaran yang belum teralokasi), otomatis dipakai untuk tagihan berikutnya. Saldo tidak berpindah antar-anak. |
| Prorata (D5, diputuskan) | **Tanpa prorata.** Tagihan dihitung penuh per periode bagi siswa yang ditempatkan pada tanggal acuan. Keringanan atau pengurangan dilakukan manual dan tercatat. |
| Persetujuan (D5, diputuskan) | **Kepala sekolah** (`finance:approve`) menyetujui keringanan, pengurangan dan pembatalan tagihan, pembatalan pembayaran, dan refund. Staf TU/Admin (`finance:manage`) mengajukan. Pengaju tidak pernah memutuskan pengajuannya sendiri. |
| Nominal | Rupiah bulat (`integer`), seperti harga kantin. Tidak ada pecahan sen, sehingga tidak ada aturan pembulatan selain potongan persen yang dibulatkan ke bawah per baris. |
| Nomor | Tagihan `TG-<tahun>-<5 digit>`, kuitansi `KW-<tahun>-<5 digit>`, urut per sekolah per tahun lewat `finance_sequence` dalam transaksi yang sama. |
| Periode | Bulanan `YYYY-MM`, semester `S1`/`S2`, sekali `ONCE`. Satu tagihan per rencana, siswa, dan periode (`fee_assessment` unik). Pembatalan yang disetujui menghapus baris `fee_assessment` itu agar periode dapat ditagih ulang; tagihan lama tetap ada. |
| Rencana biaya | Tidak dapat diubah setelah dibuat; hanya dihentikan. Sasaran = tingkat (kosong = semua). Program/jurusan dan layanan pilihan belum dipakai sebagai sasaran. |
| Keringanan | Persen atau nominal, per jenis biaya atau semua, dengan masa berlaku. Diterapkan saat tagihan terbit (persen lebih dulu, lalu nominal, tidak melebihi baris). Tidak menghitung ulang tagihan terbit. |
| Alokasi | Tagihan yang dipilih lebih dulu, lalu jatuh tempo tertua. Semua mutasi uang satu siswa dikunci `SELECT … FOR UPDATE` pada baris `student` agar permintaan bersamaan tidak melebihi nominal. Alokasi yang dilepas (pembatalan tagihan/pembayaran) diberi `releasedAt`, tidak dihapus. |
| Refund | Hanya dari saldo satu pembayaran. Diajukan → disetujui → dibayarkan (atau ditolak). Nominal dicadangkan sejak diajukan. |
| Rekonsiliasi | Impor CSV mutasi rekening (kolom tanggal, uraian, nominal, referensi; pemisah koma atau titik koma). Hanya dana masuk. Cocok otomatis bila referensi sama, atau nominal sama dan tanggal ±3 hari dengan satu kandidat. Konfirmasi wali yang cocok tetap diverifikasi petugas. |
| Tutup periode | Bulanan oleh kepala sekolah. Pembayaran (tanggal bayar), refund (tanggal dibayarkan), dan pengurangan (tanggal disetujui) di bulan tertutup ditolak. Tidak ada buka kembali di R3c. |
| Hak wali | Hubungan `VERIFIED` yang berlaku dan `canViewFinance` (bawaan mati, dinyalakan admin per hubungan). Siswa tidak melihat tagihan. |
| Pengingat | Dalam aplikasi ([ADR 0003](0003-d8-kanal-notifikasi.md)): N hari sebelum jatuh tempo (bawaan 3) dan sehari sesudahnya, dicek ulang saat job berjalan; `sourceEventId` per tagihan per jenis pengingat. |
| Bukti transfer | JPG/PNG/PDF ≤ 5 MB, file privat. Hanya wali pengirim, wali berhak lain anak itu, dan petugas keuangan yang dapat membukanya. |

## Alasan

Pembayaran manual dapat dipakai segera tanpa kontrak dan biaya gateway, dan sebagian besar sekolah masih menerima tunai dan transfer. Saldo dihitung dari bagian pembayaran yang belum teralokasi sehingga tidak ada buku besar kedua yang bisa selisih. Kunci per siswa sederhana dan cukup karena semua mutasi uang terkait satu siswa. Pemisahan pengaju dan penyetuju mengikuti modul keuangan bagian 2.

## Konsekuensi

- Skema (migrasi `20261209090000_r3c_keuangan`): `fee_item`, `fee_plan_version`, `billing_batch`, `fee_assessment`, `discount_grant`, `invoice`, `invoice_line`, `invoice_adjustment`, `payment`, `payment_allocation`, `refund`, `bank_statement`, `reconciliation_match`, `finance_period_close`, `finance_setting`, `finance_sequence`.
- Izin baru `finance:read`, `finance:manage`, `finance:approve` (peta di `apps/api/src/auth/permissions.ts`).
- Kode: `apps/api/src/finance/`; job `finance-reminders` setiap 60 menit. Web: area `/finance` dan `/guardian/finance`.
- Uji: `apps/api/test/r3c-keuangan.e2e-spec.ts`.

## Masih terbuka

Payment gateway (penyedia, biaya layanan, siapa menanggung), sasaran per program/layanan, denda keterlambatan, cicilan terjadwal, buka kembali periode tertutup, laporan resmi untuk yayasan/dinas, serta pembayaran kantin dan iuran antar-jemput (R3d-2).
