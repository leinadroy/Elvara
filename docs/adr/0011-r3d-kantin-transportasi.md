# ADR 0011: Default kantin dan antar-jemput (R3d-1)

- **Status:** Diterima sebagai default sementara (keputusan D17 belum ditetapkan sekolah)
- **Tanggal:** 7 Desember 2026
- **Diputuskan oleh:** pemilik produk ("Mulai bangun R3d-1" untuk [PRD R3d](../prd-r3d.md))

## Konteks

D14 sudah diputuskan: sekolah pilot memakai kantin dan antar-jemput. SOP-nya (D17) belum ada. R3d-1 dibangun tanpa pembayaran dengan default di [PRD R3d](../prd-r3d.md) bagian 3. ADR ini mencatat default itu dan pilihan rancangan yang muncul saat membangun.

## Keputusan

| Hal | Default |
| --- | --- |
| Koordinator | Staf TU dan Admin (`canteen:manage`, `transport:manage`). Kepala sekolah membaca antar-jemput (`transport:read`) dan berandanya. |
| Akun kantin | Peran baru `CANTEEN` (`canteen:operate`). Pengelola kios dicatat sebagai `person` + `canteen_tenant_member`, bukan pegawai, dan diundang lewat undangan akun biasa ([ADR 0008](0008-email-undangan-akun.md)). Akun hanya berlaku selama anggota aktif, tenant aktif, dan tanggal hari ini di dalam masa kerja sama. Batas ini diperiksa di layanan, sehingga akun yang lewat masa kerja sama tetap bisa masuk tetapi melihat penjelasan, bukan data. |
| Data yang dilihat kantin | Nomor pesanan, nama siswa, rombel, jendela ambil, isi pesanan. Tanpa kontak wali atau data siswa lain. |
| Menu | Foto opsional (JPG/PNG ≤ 2 MB, file privat) diunggah kantin pemilik atau koordinator tanpa persetujuan ulang; foto menu yang belum disetujui hanya terlihat kantin pemilik dan koordinator. Item baru dari kantin berstatus menunggu sampai disetujui koordinator. Item yang dibuat koordinator langsung disetujui. Harga diubah kantin langsung; riwayatnya di `menu_price_version`, pesanan menyimpan harga saat dipesan. Habis hari ini = baris `menu_sold_out` per tanggal. Alergen sebagai kode teks (kacang, susu, telur, gluten, makanan laut, kedelai). |
| Jendela ambil | Data per sekolah, default Istirahat 1 (batas pesan 08:00, ambil 09:30–10:00) dan Istirahat 2 (batas 10:30, ambil 12:00–12:30), hanya pada hari sekolah. |
| Pesanan | Siswa untuk dirinya; wali terverifikasi untuk anaknya (ruang lingkup yang sama dengan absensi). Satu pesanan aktif per siswa per jendela per tenant, maks. 5 item. Nomor pesanan = kode tenant + urutan harian (A-017). Kunci idempotensi dari perangkat mencegah pesanan ganda saat tombol ditekan dua kali. Bayar tunai di kios; Elvara tidak mencatat uang. |
| Status pesanan | Dipesan → Siap → Diambil; dibatalkan pemesan sampai batas pesan, atau oleh kantin dengan alasan (pemesan diberi tahu). Belum diambil saat jendela berakhir → Tidak diambil (job), tanpa sanksi. |
| Pendaftaran antar-jemput | Hanya wali terverifikasi. Kursi dihitung dari pendaftaran disetujui (termasuk yang berakhir tetapi tanggal akhirnya belum lewat) terhadap kapasitas kendaraan bawaan rute, dikunci per rute (`FOR UPDATE`) agar dua persetujuan bersamaan tidak melebihi kapasitas. Penuh → daftar tunggu; kursi kosong otomatis dinaikkan dari daftar tunggu (wali dan koordinator diberi tahu). Pindah rute/halte = pengajuan baru yang menggantikan pendaftaran lama saat disetujui. |
| Rute | Versi rute tidak diubah setelah dibuat; versi baru berlaku mulai hari ini atau sesudahnya. Versi yang belum dipakai perjalanan pada tanggal yang sama ditimpa. Pendamping punya tanggal berlaku; satu pegawai tidak boleh mendampingi dua penugasan yang tanggalnya tumpang tindih (rute mana pun). |
| Perjalanan | Pagi dan pulang per rute pada setiap hari sekolah. Dibuat job pukul 18:00 untuk hari sekolah berikutnya (dan hari ini bila belum ada), sebagai snapshot dari pendaftaran aktif dan pemberitahuan tidak ikut. Perubahan setelahnya mencatat pelaku dan alasan. Kendaraan tidak layak (ditandai manual atau ada tiket perbaikan terbuka) tidak bisa ditugaskan. |
| Tidak ikut | Wali menandai paling lambat 06:00 (pagi) atau 12:00 (pulang). |
| Pengemudi | Nama pengemudi teks bebas (akun tidak wajib). Bila pengemudi pegawai, rute dan perjalanan dapat menautkan `driverEmployeeId`: ia melihat manifest perjalanannya di **Pendampingan antar-jemput** tanpa mencatat naik/turun. Bila rute tanpa pendamping, koordinator dapat menugaskannya juga sebagai pendamping. |
| Naik/turun | Dicatat pendamping dari ponsel, juga saat sinyal putus: catatan diantrekan di perangkat (`localStorage`) dan dikirim ulang; `clientKey` membuat kiriman ulang tidak tergandakan. Wali diberi tahu saat naik, turun, dan tidak naik. Wali dapat mematikan notifikasi naik/turun rutin per anak (`transport_notice_mute`); tidak naik pulang, pembatalan, dan keterlambatan tetap dikirim. Koreksi wajib alasan dan hanya saat tersambung. |
| Menutup perjalanan | Ditolak selama masih ada siswa berstatus naik atau dijadwalkan. Perjalanan berjalan yang lewat 60 menit dari perkiraan halte terakhir memicu satu peringatan ke koordinator. |
| Serah terima | Siswa bertanda wajib diserahkan hanya bisa dicatat turun bersama penjemput berhak (`student_guardian.canPickUp`). |
| Modul lain | Izin keluar yang dilepas (R4a) → "tidak naik: izin keluar" di perjalanan pulang. Naik pagi tetapi alpa → peringatan ke koordinator dan wali kelas. Nomor polisi kendaraan sekolah tercatat di `vehicle` (R4b), sehingga pos mengenalinya. |
| Halte | Wali terverifikasi mengusulkan halte baru (nama, penanda, catatan; maks. 3 menunggu per wali). Koordinator membuat halte (nama/penanda boleh disunting) atau menolak dengan alasan; wali diberi tahu. Halte baru dipilih setelah ditambahkan ke versi rute. |
| Retensi | Pesanan kantin dihapus setelah 365 hari. Perjalanan dan catatan naik/turun disimpan sampai akhir tahun ajaran berikutnya. Sebelum dihapus, rekap jumlah disimpan di transaksi yang sama (`canteen_daily_recap` per kios per hari, `transport_daily_recap` per perjalanan), dan rekap periode menggabungkan data tersimpan dengan rekap itu. |

## Alasan

Akun kantin dibuat terpisah dari pegawai karena pengelola kios bukan karyawan sekolah dan aksesnya harus berakhir bersama kontrak. Snapshot manifest dan catatan naik/turun yang hanya ditambah membuat riwayat perjalanan bisa diperiksa walau pendaftaran berubah. Antrean offline diperlukan karena pendamping sering berada di jalan dengan sinyal lemah; idempotensi di server membuat pengiriman ulang aman.

## Konsekuensi

- Skema (migrasi `20261207090000_r3d_kantin_transportasi`): `canteen_tenant`, `canteen_tenant_member`, `menu_item`, `menu_price_version`, `menu_sold_out`, `canteen_pickup_window`, `canteen_order`, `canteen_order_line`, `school_vehicle`, `transport_stop`, `transport_route`, `transport_route_version`, `transport_route_stop`, `transport_route_staff`, `transport_enrollment`, `transport_skip`, `transport_trip`, `transport_trip_rider`, `transport_boarding_event`.
- Peran baru `CANTEEN`; izin baru `canteen:manage`, `canteen:operate`, `transport:manage`, `transport:read` (peta di `apps/api/src/auth/permissions.ts`). Pendamping tidak butuh izin khusus: aksesnya dari penugasan rute.
- Kode: `apps/api/src/canteen/`, `apps/api/src/transport/`; job `canteen-transport` setiap 5 menit (`r3d-jobs.service.ts`). Web: area `/canteen`, `/transport`, dan halaman portal `/student|guardian/canteen|transport`.
- Uji: `apps/api/test/r3d-kantin-transportasi.e2e-spec.ts`.

## Masih terbuka

Pembayaran kantin dan iuran antar-jemput (R3d-2, menunggu R3c). Foto menu, rekap tetap, notifikasi rutin yang bisa dimatikan (FR-41.1), usulan halte (FR-39.5), pengemudi berakun, dan rekap antar-jemput per periode dibangun 8 Desember 2026 (migrasi `20261208090000_r3d_r4b_lanjutan`; uji `apps/api/test/r3d-r4b-lanjutan.e2e-spec.ts`).
