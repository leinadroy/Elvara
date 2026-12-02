# ADR 0007: Default layanan sekolah: perpustakaan, ruang, aset, ekstrakurikuler (R3b)

- **Status:** Diterima sebagai default sementara (keputusan D13 belum ditetapkan sekolah)
- **Tanggal:** 30 November 2026
- **Diputuskan oleh:** pemilik produk ("kerjakan R3b")

## Konteks

R3b ([PRD R3](../prd-r3.md) bagian 8) membutuhkan pemilik proses tiap layanan, kebijakan pinjam dan denda perpustakaan, aturan peminjaman ruang, alur tiket perbaikan, dan aturan pendaftaran ekstrakurikuler. Sekolah belum menetapkannya (D13). Seperti R3a, dipakai default sederhana yang bisa diubah lewat data atau satu tempat di kode.

## Keputusan

| Hal | Default |
| --- | --- |
| Pemilik proses | Perpustakaan, aset, dan tiket perbaikan: peran **Staf** (tata usaha) dan Admin. Peminjaman ruang diputuskan **Admin**. Ekstrakurikuler dikoordinasi **Kurikulum** dan Admin; pembina adalah guru/pegawai yang ditugaskan ke ekskul itu. |
| Kebijakan pinjam | Siswa: maks. 3 buku, 7 hari. Pegawai: maks. 5 buku, 14 hari. Perpanjangan 1 kali dengan lama yang sama, ditolak bila sudah terlambat. Kebijakan diatur di aplikasi; nilai yang berlaku disalin ke setiap pinjaman. |
| Denda | Siswa Rp500 per hari kalender keterlambatan; pegawai tanpa denda. Denda dicatat saat pengembalian, lalu ditandai **lunas** (dibayar tunai ke pustakawan) atau **dihapuskan** dengan alasan. Penagihan lewat modul keuangan menunggu R3c. |
| Reservasi buku | Hanya bila tidak ada eksemplar tersedia. Antrean per judul menurut waktu daftar; maks. **3** reservasi aktif per peminjam. Saat eksemplar kembali, antrean terdepan mendapat eksemplar itu **disimpan 3 hari**; lewat batas → kedaluwarsa dan pindah ke antrean berikutnya. Perpanjangan ditolak bila ada antrean. |
| Materi digital | PDF/JPG/PNG maks. sesuai `MAX_UPLOAD_MB`, disimpan privat, diunduh lewat API. Audiens: semua warga sekolah (termasuk wali), guru & staf, atau siswa (dan guru/staf). Setiap unduhan dicatat di audit. |
| Belum termasuk (perpustakaan) | Kartu anggota/pemindai khusus (barcode diketik atau dipindai sebagai teks), materi digital berlisensi pihak ketiga (DRM). |
| Ruang yang dapat dipesan | Ditandai pengelola per ruang. Satu pemesanan = satu rentang waktu pada satu hari, oleh pegawai. Tanpa jeda persiapan. |
| Pemesanan berulang | Opsi "ulangi tiap pekan sampai tanggal" (maks. **26 pekan**) membuat satu seri; tanggal yang bentrok dilewati dan dilaporkan. Pengelola dapat memutuskan seluruh seri sekaligus (kejadian yang bentrok tetap menunggu); pemohon dapat membatalkan sisa seri. |
| Prioritas akademik | Kategori **akademik** (diajukan kurikulum atau pengelola fasilitas) tidak dihalangi pemesanan **umum** yang sudah disetujui; saat disetujui, pemesanan umum yang bentrok dibatalkan dengan catatan "digeser" dan pemohonnya diberi tahu. Akademik tetap dihalangi penutupan, jadwal pelajaran, dan pemesanan akademik lain. |
| Benturan ruang | Diperiksa saat pengajuan dan saat persetujuan: pemesanan lain yang disetujui, penutupan ruang, dan jadwal pelajaran terbit (ruang slot, atau ruang utama rombel bila slot tanpa ruang). |
| Tiket perbaikan | Semua pegawai dapat melapor (lokasi wajib, aset opsional). Alur: diajukan → ditugaskan → dikerjakan → (menunggu material) → selesai → ditutup; pelapor atau pengelola dapat membuka kembali. Prioritas ditetapkan pengelola. Tiket yang menyatakan ruang tidak aman membuat **penutupan ruang** sampai tiket ditutup. |
| Pemeliharaan rutin | Rencana per aset dengan interval hari dan daftar periksa. Saat jatuh tempo (dicek tiap jam) dibuat satu tiket; jatuh tempo berikutnya = tanggal tiket ditutup + interval. Penundaan wajib alasan. Aset tanpa lokasi atau sudah dilepas dilewati. |
| Material dan biaya | Dicatat petugas atau pengelola selama tiket terbuka: nama, jumlah, satuan, harga satuan (rupiah). Hanya referensi laporan, bukan transaksi keuangan. |
| Garansi dan dokumen aset | Aset mencatat tanggal garansi, pemasok, dan harga perolehan (referensi). Pengelola aset menerima pengingat sekali per aset saat garansi tinggal ≤ 30 hari (beranda dan notifikasi). Dokumen (nota, manual, kartu garansi) disimpan privat, maks. 20 per aset. |
| Belum termasuk (aset) | Stok gudang material, penyusutan, integrasi pengadaan dan keuangan. |
| Ekstrakurikuler | Per tahun ajaran; status draf → dibuka → ditutup. Siswa mendaftar sendiri; koordinator atau pembina menerima/menolak; bila penuh masuk **daftar tunggu**; pengunduran diri menaikkan daftar tunggu pertama. Tanpa persetujuan wali (wali dapat melihat). Kehadiran latihan dicatat pembina mulai hari sesi (tidak untuk sesi mendatang), terpisah dari absensi kelas. Sesi yang sudah ada catatan kehadirannya tidak bisa dipindah ke tanggal mendatang. |
| Persetujuan wali | Diatur per ekskul ("wajib persetujuan wali"). Pendaftar menunggu wali terverifikasi menyetujui sebelum dapat diterima; wali dapat menolak (pendaftaran ditolak) atau mencabut persetujuan (keanggotaan berakhir, daftar tunggu naik). Setiap keputusan wali tersimpan sebagai riwayat. |
| Prestasi | Siswa mengajukan prestasinya (dengan bukti) dan menunggu verifikasi pembina ekskul terkait atau koordinator. Prestasi yang dicatat pembina/koordinator langsung terverifikasi. Wali hanya melihat yang terverifikasi. |
| Benturan jadwal | Sesi latihan menampilkan peringatan bila peserta punya pelajaran terbit pada jam itu (tidak memblokir). |
| Belum termasuk (ekskul) | Biaya ekskul (menunggu R3c), publikasi prestasi ke luar aplikasi. |

## Alasan

Default ini cukup untuk pilot dan dapat dijelaskan dalam satu halaman. Kuota, lama pinjam, dan denda adalah data; pemilik proses adalah pemetaan izin di satu berkas. Fitur yang butuh keputusan kebijakan lebih besar (reservasi, persetujuan wali, preventif) ditunda agar tidak mengunci pilihan sekolah.

## Konsekuensi

- Skema: `library_policy`, `catalog_item`, `book_copy`, `loan`, `library_fine`, `reservation`, `digital_resource`; `room.bookable`, `room_booking` (+`category`, `seriesId`), `room_block`; `asset` (+`warrantyUntil`, `vendor`, `purchasePrice`), `asset_document`, `asset_movement`, `maintenance_ticket` (+`planId`), `ticket_event`, `maintenance_plan`, `ticket_material`; `extracurricular` (+`requiresConsent`), `extracurricular_coach`, `extracurricular_member` (+`consentStatus`), `extracurricular_session`, `extracurricular_attendance`, `guardian_consent`, `achievement`.
- Pemetaan izin peran ada di `apps/api/src/auth/permissions.ts`; kebijakan pinjam awal dibuat seed dan dapat diubah di halaman Perpustakaan.

## Masih terbuka

Pemilik proses sebenarnya tiap layanan, besaran denda dan cara bayar, lama simpan reservasi, batas pengulangan pemesanan dan siapa yang boleh memakai kategori akademik, SLA tiket, biaya ekskul, publikasi prestasi.
