# PRD lanjutan: R3c Keuangan

Rincian kebutuhan tahap **R3c Keuangan** dari rilis R3 ([PRD R3](prd-r3.md) bagian 2). Dasar rancangan: modul [keuangan](finance_payment_management.md), `architecture_blueprint/06_database_domain_tables.md` bagian A, dan keputusan D5 di [ADR 0013](adr/0013-d5-keuangan-manual.md).

- **Status:** Dibangun 9 Desember 2026 dengan keputusan D5 (pembayaran manual dulu).
- **Tanggal:** 9 Desember 2026
- **Syarat mulai:** D5 diputuskan pemilik produk pada 9 Desember 2026: pembayaran manual (tunai dan transfer ke rekening sekolah), pembayaran parsial boleh, lebih bayar menjadi saldo siswa, tanpa prorata, dan keringanan/pembatalan/refund disetujui kepala sekolah.

## 1. Tujuan R3c

1. Tagihan siswa (SPP, kegiatan, dan biaya lain) diterbitkan dari rencana biaya tanpa spreadsheet, tanpa tagihan ganda, dengan nomor dan isi yang tidak berubah setelah terbit.
2. Setiap rupiah yang diterima tercatat sebagai pembayaran, dialokasikan ke tagihan, dan bisa dicocokkan dengan mutasi rekening sekolah.
3. Wali yang diberi hak keuangan melihat tagihan dan pembayaran anaknya, mengonfirmasi transfer, dan mengunduh kuitansi.
4. Keringanan, pembatalan, pengurangan, pembatalan pembayaran, dan refund tidak menghapus catatan lama dan selalu disetujui orang yang berbeda dari pengaju.

**Di luar R3c:** payment gateway (kartu, VA, QRIS) — rancangan data menyisakan tempatnya; buku besar akuntansi, pajak, dan penggajian; prorata otomatis; saldo lintas anak; pembayaran kantin dan iuran antar-jemput (R3d-2).

## 2. Peran

| Peran | Pekerjaan |
| --- | --- |
| Staf TU / bendahara (`STAFF`), Admin | Mengatur jenis biaya dan rencana biaya, menerbitkan tagihan, mencatat pembayaran, memverifikasi konfirmasi transfer, rekonsiliasi, mengajukan keringanan/penyesuaian/pembatalan/refund |
| Kepala sekolah (`MANAGEMENT`) | Menyetujui atau menolak keringanan, penyesuaian dan pembatalan tagihan, pembatalan pembayaran, dan refund; menutup periode; membaca laporan |
| Wali terverifikasi dengan hak keuangan (`canViewFinance`) | Melihat tagihan, pembayaran, dan saldo anak; mengirim konfirmasi transfer; mengunduh kuitansi |

Siswa tidak melihat tagihan.

## 3. Kebutuhan fungsional

### E43. Jenis biaya, rencana biaya, dan pengaturan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-43.1 | Petugas keuangan mengelola jenis biaya: kode unik per sekolah, nama, kategori (SPP, pendaftaran, kegiatan, ujian, transportasi, lainnya), uraian, aktif/nonaktif. Jenis biaya yang sudah dipakai tagihan tidak dihapus, hanya dinonaktifkan. | Must |
| FR-43.2 | Petugas membuat rencana biaya: nama, jenis biaya, tahun ajaran, frekuensi (sekali, bulanan, per semester), nominal rupiah, dan tingkat sasaran (kosong = semua tingkat). Rencana tidak dapat diubah setelah dibuat; mengganti nominal = menghentikan rencana lama dan membuat rencana baru. Tagihan yang sudah terbit tidak ikut berubah. | Must |
| FR-43.3 | Admin keuangan mengatur rekening tujuan transfer (bank, nomor, atas nama), petunjuk pembayaran untuk wali, dan jumlah hari pengingat sebelum jatuh tempo. | Must |

### E44. Penerbitan tagihan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-44.1 | Petugas memilih rencana biaya, periode (bulan `YYYY-MM` untuk bulanan, `S1`/`S2` untuk semester, satu kali untuk sekali), dan tanggal jatuh tempo, lalu melihat **pratinjau**: siswa sasaran, nominal, keringanan yang diterapkan, siswa yang dilewati karena sudah ditagih, dan siswa yang dibebaskan penuh. | Must |
| FR-44.2 | Sasaran: siswa aktif yang ditempatkan pada tanggal acuan periode di rombel tahun ajaran rencana dengan tingkat yang cocok. Tanggal acuan: tanggal 1 bulan itu (bulanan) atau tanggal jatuh tempo (lainnya). Tanpa prorata: siswa yang masuk di tengah periode ditagih penuh bila ditempatkan pada tanggal acuan. | Must |
| FR-44.3 | Menerbitkan batch membuat satu tagihan per siswa dalam satu transaksi, dengan nomor unik `TG-<tahun>-<urut>`, baris biaya, dan total yang menjadi snapshot. Menerbitkan ulang rencana dan periode yang sama tidak membuat tagihan ganda (dijaga basis data). | Must |
| FR-44.4 | Petugas menerbitkan tagihan satuan untuk satu siswa (jenis biaya, uraian, nominal, jatuh tempo), mis. denda atau biaya kegiatan tertentu. | Must |
| FR-44.5 | Status tagihan: terbit, sebagian dibayar, lunas, dibatalkan. "Lewat jatuh tempo" adalah tanda turunan untuk tagihan belum lunas yang tanggal jatuh temponya sudah lewat. Daftar tagihan dapat disaring menurut status, lewat jatuh tempo, periode, jenis biaya, rombel, dan nama/NIS, dengan halaman. | Must |
| FR-44.6 | Saldo siswa (lebih bayar) otomatis dipakai untuk tagihan yang baru terbit, mulai dari pembayaran tertua. | Must |

### E45. Keringanan, penyesuaian, dan pembatalan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-45.1 | Petugas mengajukan keringanan untuk siswa: jenis biaya (atau semua), persentase atau nominal tetap, berlaku mulai–sampai, alasan internal. Kepala sekolah menyetujui atau menolak dengan catatan; pengaju tidak dapat memutuskan pengajuannya sendiri. Keringanan yang disetujui dapat dicabut dengan alasan. | Must |
| FR-45.2 | Keringanan disetujui diterapkan saat tagihan terbit bila tanggal acuan masuk masa berlakunya: persentase lebih dulu, lalu nominal tetap, tidak melebihi nilai baris. Tagihan yang sudah terbit tidak dihitung ulang. Wali hanya melihat potongan pada baris tagihan, tidak alasan keringanan. | Must |
| FR-45.3 | Petugas mengajukan **pengurangan** tagihan (nominal dan alasan) atau **pembatalan** tagihan (alasan). Keduanya berlaku setelah disetujui kepala sekolah. Pengurangan tidak boleh membuat total di bawah jumlah yang sudah dibayar. | Must |
| FR-45.4 | Pembatalan yang disetujui melepas alokasi pembayaran tagihan itu menjadi saldo siswa (alokasi lama tetap tercatat sebagai dilepas) dan membuka kembali rencana dan periode itu untuk diterbitkan ulang. | Must |

### E46. Pembayaran dan alokasi

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-46.1 | Petugas mencatat pembayaran tunai atau transfer untuk satu siswa: nominal, tanggal bayar, referensi bank (wajib untuk transfer), nama penyetor, catatan, dan tagihan yang dituju (opsional). Pembayaran yang dicatat petugas langsung terkonfirmasi dan mendapat nomor kuitansi `KW-<tahun>-<urut>`. Kunci idempotensi mencegah pembayaran ganda saat tombol ditekan dua kali. | Must |
| FR-46.2 | Alokasi otomatis: tagihan yang dituju lebih dulu, lalu tagihan belum lunas dengan jatuh tempo paling awal. Pembayaran parsial diperbolehkan. Lebih bayar menjadi saldo siswa. Total alokasi dan refund satu pembayaran tidak pernah melebihi nominalnya (dijaga dalam transaksi yang mengunci data keuangan siswa). | Must |
| FR-46.3 | Wali mengirim **konfirmasi transfer**: anak, tagihan (opsional), nominal, tanggal transfer, bank/nama pengirim, referensi, dan bukti (JPG/PNG/PDF ≤ 5 MB). Konfirmasi berstatus menunggu verifikasi dan tidak mengubah tagihan. | Must |
| FR-46.4 | Petugas memverifikasi konfirmasi (setelah melihat dana masuk) sehingga terkonfirmasi dan dialokasikan, atau menolak dengan alasan. Wali diberi tahu. Nominal konfirmasi tidak diubah diam-diam; bila dana yang masuk berbeda, konfirmasi ditolak dan petugas mencatat pembayaran sesuai dana. | Must |
| FR-46.5 | Kuitansi pembayaran terkonfirmasi dapat dicetak oleh petugas dan wali yang berhak: nomor, siswa, tanggal, nominal, saluran, dan alokasi ke tagihan. | Must |
| FR-46.6 | Pembayaran yang salah dicatat dibatalkan lewat pengajuan dengan alasan yang disetujui kepala sekolah. Pembayaran tetap ada berstatus dibatalkan; alokasinya dilepas dan tagihan dihitung ulang. Pembayaran yang sudah direfund tidak dapat dibatalkan. | Must |
| FR-46.7 | Kartu keuangan siswa menampilkan semua tagihan, pembayaran, saldo, keringanan, dan refund satu siswa. | Must |

### E47. Rekonsiliasi, refund, dan tutup periode

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-47.1 | Petugas mengimpor mutasi rekening (CSV: tanggal, uraian, nominal, referensi). Hanya dana masuk yang dibaca; baris yang sama persis dengan impor sebelumnya dilewati. | Must |
| FR-47.2 | Sistem mencocokkan setiap baris dengan pembayaran transfer: referensi sama, atau nominal sama dan tanggal ±3 hari dengan tepat satu kandidat. Status baris: cocok, belum ditemukan, nominal berbeda, ganda, diabaikan. Konfirmasi wali yang cocok tetap menunggu verifikasi petugas. | Must |
| FR-47.3 | Petugas memutuskan baris secara manual: tautkan ke pembayaran, catat sebagai pembayaran baru untuk seorang siswa, atau abaikan (bukan dana sekolah) dengan catatan. Keputusan tidak mengubah data baris mutasi. | Must |
| FR-47.4 | Refund hanya dari saldo pembayaran (bagian yang tidak teralokasi): petugas mengajukan nominal, alasan, dan cara pengembalian; kepala sekolah menyetujui atau menolak; petugas menandai sudah dibayarkan dengan tanggal dan referensi. Nominal refund yang diajukan langsung dicadangkan agar tidak terpakai tagihan lain. | Must |
| FR-47.5 | Kepala sekolah menutup periode bulanan. Pembayaran, refund, dan pengurangan bertanggal pada bulan yang ditutup ditolak; koreksi dilakukan di periode yang masih terbuka. | Should |

### E48. Portal wali, pengingat, dan laporan

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-48.1 | Wali dengan hak keuangan aktif melihat per anak: tagihan belum lunas dan riwayat, detail baris, pembayaran (termasuk konfirmasi yang menunggu atau ditolak dan alasannya), saldo, serta rekening dan petunjuk pembayaran. Anak lain atau hubungan tanpa hak keuangan ditolak di API, termasuk file bukti dan kuitansi. | Must |
| FR-48.2 | Notifikasi dalam aplikasi ke wali berhak saat tagihan terbit, pembayaran dikonfirmasi, konfirmasi ditolak, dan refund dibayarkan; ke petugas keuangan saat ada konfirmasi transfer baru; ke kepala sekolah saat ada pengajuan yang perlu disetujui; ke pengaju saat diputuskan. | Must |
| FR-48.3 | Pengingat otomatis ke wali berhak N hari sebelum jatuh tempo (pengaturan, bawaan 3) dan sehari setelah lewat jatuh tempo, hanya untuk tagihan yang masih belum lunas saat job berjalan; tidak terkirim dua kali. | Should |
| FR-48.4 | Beranda: petugas keuangan melihat konfirmasi transfer menunggu verifikasi, baris mutasi belum cocok, tagihan lewat jatuh tempo; kepala sekolah melihat pengajuan menunggu persetujuan dan piutang. | Must |
| FR-48.5 | Laporan per periode: ditagihkan, dana terkonfirmasi, konfirmasi menunggu (pembayaran dimulai), refund, piutang dan umurnya (belum jatuh tempo, 1–30, 31–60, > 60 hari), per jenis biaya; ekspor CSV daftar tagihan (tercatat di audit). Setiap angka menyebut definisinya. | Must |

Semua angka mengikuti aturan FR-8.8 (definisi, sumber, waktu pembaruan).

## 4. Hak akses

| Izin | Peran | Untuk |
| --- | --- | --- |
| `finance:read` | Admin, Staf TU, Kepala sekolah | Membaca tagihan, pembayaran, kartu siswa, laporan |
| `finance:manage` | Admin, Staf TU | Jenis dan rencana biaya, penerbitan, pembayaran, verifikasi, rekonsiliasi, pengajuan |
| `finance:approve` | Kepala sekolah | Memutuskan keringanan, penyesuaian, pembatalan, refund; menutup periode |

Wali tidak memegang izin: aksesnya lewat hubungan wali `VERIFIED` yang berlaku dengan `canViewFinance`, diperiksa di service.

## 5. Tabel (blueprint 06 bagian A)

`fee_item`, `fee_plan_version`, `billing_batch`, `fee_assessment`, `discount_grant`, `invoice`, `invoice_line`, `invoice_adjustment`, `payment`, `payment_allocation`, `refund`, `bank_statement`, `reconciliation_match`, `finance_period_close`, `finance_setting`, `finance_sequence`. `payment_intent` dan `payment_event` belum dibuat karena gateway belum dipakai. Rincian kolom ada di [model data](r0-data-model.md).

## 6. Kriteria penerimaan R3c

1. Pratinjau batch menampilkan siswa dan nominal; menerbitkan dua kali tidak membuat tagihan ganda.
2. Tagihan terbit memiliki nomor unik dan total tetap; perubahan hanya lewat penyesuaian atau pembatalan yang disetujui.
3. Pembayaran parsial menghitung sisa dengan tepat; total alokasi + refund tidak melebihi pembayaran terkonfirmasi, juga untuk permintaan bersamaan.
4. Konfirmasi transfer wali tidak membuat tagihan lunas sebelum diverifikasi petugas.
5. Pembatalan, pengurangan, keringanan, pembatalan pembayaran, dan refund tidak menghapus catatan awal, punya alasan, dan diputuskan orang yang berbeda dari pengaju.
6. Wali hanya melihat tagihan anak dengan hak keuangan aktif; API, bukti transfer, dan kuitansi anak lain ditolak.
7. Keringanan diterapkan sesuai masa berlaku dan urutan aturan.
8. Laporan membedakan ditagihkan, konfirmasi menunggu, dana terkonfirmasi, dan hasil rekonsiliasi.
9. Pembayaran dan refund bertanggal di periode tertutup ditolak.

## 7. Urutan pembangunan R3c

1. PRD, ADR 0013, model data.
2. Jenis dan rencana biaya, pengaturan, penerbitan batch dan tagihan satuan (E43–E44).
3. Pembayaran, alokasi, saldo, kuitansi, konfirmasi transfer (E46).
4. Keringanan, penyesuaian, pembatalan, pembatalan pembayaran, refund, persetujuan (E45, E47.4).
5. Rekonsiliasi mutasi, tutup periode (E47).
6. Portal wali, notifikasi, pengingat, beranda, laporan (E48); seed contoh, tes e2e lintas peran, uji browser.
