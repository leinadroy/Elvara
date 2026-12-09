# PRD lanjutan: R3d Kantin dan Transportasi

Rincian kebutuhan tahap **R3d** untuk Elvara School Ecosystem: menu dan pesan-ambil kantin, serta antar-jemput sekolah dengan pencatatan naik/turun siswa. Dokumen ini melanjutkan [PRD R3](prd-r3.md) bagian 2. Dasar rancangan: modul [kantin dan layanan](canteen_school_services.md), [transportasi](transportation_management.md), [keuangan](finance_payment_management.md) (hanya untuk R3d-2), `architecture_blueprint/04_dashboards_roles.md` (beranda 13 Transportasi dan 14 Kantin) dan `06_database_domain_tables.md` bagian B–C.

- **Status:** R3d-1 sudah dibangun dengan default D17 ([ADR 0011](adr/0011-r3d-kantin-transportasi.md)), termasuk lanjutan 8 Desember 2026: foto menu, rekap yang tetap setelah retensi, notifikasi naik/turun yang bisa dimatikan wali (FR-41.1), usulan halte (FR-39.5), dan pengemudi berakun. R3d-2 (pembayaran) dibangun 9 Desember 2026 dengan [ADR 0014](adr/0014-r3d2-saldo-kantin-tagihan-antar-jemput.md): saldo kantin prabayar dan tagihan antar-jemput bulanan.
- **Tanggal:** 3 Desember 2026
- **Syarat mulai:** D14 diputuskan: sekolah pilot memakai kantin dan antar-jemput (3 Desember 2026). **R3d-1** dapat dimulai dengan default D17 di bagian 3. **R3d-2** (pembayaran) dapat dirinci setelah R3c dibangun 9 Desember 2026 (D5: pembayaran manual, [ADR 0013](adr/0013-d5-keuangan-manual.md)).

## 1. Tujuan R3d

1. Siswa dan wali melihat **menu kantin hari ini** beserta harga dan label alergen, dan siswa dapat **memesan lebih dulu lalu mengambil** saat istirahat tanpa antre panjang.
2. Kantin dan koordinator layanan mengelola menu dan pesanan dari tablet atau ponsel, tanpa akses ke data siswa di luar nama dan rombel pemesan.
3. Sekolah mengelola **rute antar-jemput, halte, kendaraan, dan pendamping**, serta pendaftaran siswa dengan kapasitas kursi yang dijaga.
4. Pendamping mencatat **naik dan turun setiap siswa** dari ponsel; wali tahu anaknya sudah naik dan sudah turun, dan **tidak ada perjalanan yang ditutup selama masih ada siswa yang belum turun**.

**Di luar R3d:** pembayaran online lewat gateway (saldo kantin dan tagihan antar-jemput ada di R3d-2, bagian 5); pelacakan GPS kendaraan (D7, D10); aplikasi pengemudi native; stok bahan dan pembukuan kantin; katalog permintaan layanan nonakademik (`service_request`); data alergi atau kesehatan siswa (UKS, R4d). R3d tidak menggantikan SOP darurat: siswa hilang, kecelakaan, atau kendaraan mogok tetap ditangani lewat telepon dan prosedur sekolah lebih dulu, lalu dicatat.

## 2. Tahap R3d

| Tahap | Isi | Syarat |
| --- | --- | --- |
| **R3d-1 Operasional** | Tenant dan menu kantin, pesan-ambil dengan bayar tunai di kios; kendaraan sekolah, rute, pendamping, pendaftaran antar-jemput, perjalanan harian, naik/turun, notifikasi wali | D14 (diputuskan), default D17 |
| R3d-2 Pembayaran | Biaya antar-jemput sebagai komponen tagihan; pembayaran pesanan kantin non-tunai; refund pesanan batal | R3c selesai (D5) |

Pembagian ini membuat R3d-1 tidak menyimpan atau memindahkan uang: harga kantin dicatat sebagai snapshot untuk rekap, dan pembayaran terjadi tunai di kios seperti sekarang.

## 3. Default sementara (D17)

Dipakai sampai sekolah memutuskan lain; semua bisa diubah lewat data atau satu tempat di kode. Dicatat di [ADR 0011](adr/0011-r3d-kantin-transportasi.md).

### 3.1 Kantin

| Hal | Default |
| --- | --- |
| Pengelola | **Staf TU sebagai koordinator layanan** dan Admin: mendaftarkan tenant, menyetujui menu baru, menyembunyikan menu, melihat rekap. |
| Tenant | Setiap kios adalah satu tenant dengan nama, ruang/lokasi, kontak kerja, dan masa kerja sama. Pengelola kios mendapat akun peran baru **Kantin**, terikat ke satu tenant dan hanya aktif selama masa kerja sama. |
| Data yang dilihat kantin | Hanya menu dan pesanan tenantnya. Untuk pesanan: nomor pesanan, nama siswa, rombel, jendela ambil, isi pesanan. Tanpa kontak wali, foto, atau data lain. |
| Menu | Nama, kategori (makanan, minuman, camilan), uraian singkat, harga rupiah, foto opsional, label alergen (kacang, susu, telur, gandum/gluten, makanan laut, kedelai), status tersedia/habis per hari. |
| Persetujuan menu | Item **baru** disetujui koordinator sekali. Harga dan ketersediaan harian diubah kantin langsung; harga baru berlaku untuk pesanan berikutnya, pesanan lama memakai harga saat dipesan. |
| Jendela ambil | Data per sekolah. Default: **Istirahat 1** (batas pesan 08:00) dan **Istirahat 2** (batas pesan 10:30), hanya pada hari sekolah di kalender akademik. |
| Pemesan | Siswa untuk dirinya sendiri; wali terverifikasi untuk anaknya. Satu pesanan per siswa per jendela per tenant, maksimal 5 item. |
| Pembayaran | **Tunai di kios saat mengambil** (R3d-1). Kantin menandai pesanan **diambil**. Elvara tidak mencatat uang yang diterima. |
| Pembatalan | Pemesan membatalkan sampai batas pesan. Kantin membatalkan dengan alasan (mis. habis); pemesan diberi tahu. |
| Tidak diambil | Saat jendela berakhir, pesanan yang belum diambil menjadi **tidak diambil**. Tidak ada sanksi otomatis; koordinator melihat rekapnya. |
| Retensi | Pesanan disimpan 1 tahun, lalu dihapus; rekap jumlah per hari tetap. |

### 3.2 Antar-jemput

| Hal | Default |
| --- | --- |
| Koordinator | **Staf TU sebagai koordinator transportasi** dan Admin: kendaraan, rute, halte, pendamping, persetujuan pendaftaran, perjalanan. Kepala sekolah membaca semua. |
| Pendamping | Pegawai yang ditugaskan ke rute (berlaku mulai–sampai). Pendamping mencatat naik/turun dari ponsel dan hanya melihat manifest perjalanan rutenya. |
| Pengemudi | Dicatat nama dan nomor telepon per rute; akun tidak wajib. Bila pengemudi adalah pegawai dan rute tanpa pendamping, ia dapat ditugaskan sebagai pendamping. |
| Perjalanan | Dua perjalanan per rute pada setiap hari sekolah: **pagi** (halte → sekolah) dan **pulang** (sekolah → halte). Hari libur kalender akademik tidak punya perjalanan. Koordinator dapat membatalkan atau menambah perjalanan per tanggal dengan alasan. |
| Halte | Titik bersama (nama jalan atau penanda), bukan alamat rumah. Wali dapat mengusulkan halte baru; koordinator yang membuatnya. |
| Rute | Kode, nama, kendaraan bawaan, pengemudi, urutan halte dengan perkiraan waktu pagi dan pulang. Perubahan halte atau urutan membuat **versi baru** yang berlaku mulai tanggal tertentu; perjalanan lama tidak berubah. |
| Pendaftaran | Wali terverifikasi mendaftarkan anak: rute, halte naik, halte turun, arah (pagi, pulang, keduanya), hari (default Senin–Jumat), mulai tanggal. Koordinator menyetujui; kursi tidak melebihi kapasitas kendaraan; bila penuh masuk **daftar tunggu**. Wali menghentikan pendaftaran dengan tanggal akhir. |
| Tidak ikut hari ini | Wali menandai anak tidak ikut paling lambat **06:00** (pagi) atau **12:00** (pulang). Setelah itu wali menghubungi pendamping; pendamping yang mencatat. |
| Manifest | Dibuat otomatis pukul **18:00 sehari sebelumnya** dari pendaftaran aktif, lalu dikunci sebagai snapshot. Perubahan setelahnya (tambah, hapus, ganti halte) dicatat dengan pelaku dan alasan. |
| Status siswa per perjalanan | Dijadwalkan → **naik** → **turun**; atau **tidak naik** dengan alasan (tidak hadir, dijemput sendiri, izin keluar, lainnya); atau **tidak ikut** (diberitahukan wali). |
| Menutup perjalanan | Hanya bila **setiap siswa yang naik sudah turun**. Siswa yang belum tercatat turun memblokir penutupan dan memicu peringatan ke koordinator. |
| Siswa wajib diserahkan | Koordinator dapat menandai siswa (mis. kelas bawah) **wajib diserahkan**: pada perjalanan pulang, turun dicatat bersama nama penjemput yang berhak (`canPickUp`); bila tidak ada penjemput, siswa tetap di kendaraan dan pendamping mengikuti SOP. |
| Kaitan dengan modul lain | Siswa yang dilepas lewat **izin keluar** (R4a) otomatis "tidak naik: izin keluar" di perjalanan pulang. Siswa yang tercatat **naik pagi** tetapi **alpa** di sesi absensi pertama memicu peringatan ke koordinator dan wali kelas. Siswa yang alpa, sakit, atau izin sepanjang hari diberi keterangan di manifest pulang. |
| Kendaraan sekolah | Nomor polisi, jenis, kapasitas kursi siswa, status layak/tidak layak, aset terkait (R3b) opsional. Kendaraan dengan tiket perbaikan "tidak aman dipakai" yang masih terbuka menjadi tidak layak dan tidak dapat ditugaskan. Pos jaga mengenalinya sebagai **kendaraan sekolah** saat mencari nomor polisi (R4b FR-32.5). |
| Keterlambatan | Pendamping menekan **terlambat** dengan perkiraan menit; wali siswa di perjalanan itu diberi tahu. |
| Lokasi | Tanpa GPS. Status perjalanan berasal dari catatan naik/turun pendamping, bukan posisi kendaraan. |
| Retensi | Catatan naik/turun dan manifest disimpan sampai akhir tahun ajaran berikutnya, lalu dihapus; rekap jumlah tetap. |

## 4. Kebutuhan fungsional R3d-1

### E36. Tenant dan menu kantin

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-36.1 | Koordinator layanan mengelola **tenant**: nama, ruang/lokasi, kontak kerja, masa kerja sama, status. Tenant tidak dihapus; tenant berakhir dinonaktifkan. | Must |
| FR-36.2 | Koordinator mengundang pengelola kios sebagai pengguna peran **Kantin** yang terikat ke satu tenant (undangan email R0). Akun nonaktif otomatis saat masa kerja sama berakhir. | Must |
| FR-36.3 | Kantin mengelola **menu**: nama, kategori, uraian, harga, foto opsional, label alergen. Item baru berstatus **menunggu persetujuan** sampai disetujui koordinator; koordinator dapat menyembunyikan item dengan alasan. | Must |
| FR-36.4 | Harga **berversi**: mengubah harga membuat versi baru mulai saat itu; pesanan menyimpan harga saat dipesan. | Must |
| FR-36.5 | Kantin menandai item **tersedia/habis** untuk hari ini dari tablet atau ponsel dengan satu ketukan. | Must |
| FR-36.6 | **Menu hari ini** untuk semua pengguna: per tenant dan kategori, harga, label alergen sebagai teks, status habis; filter di URL. | Must |
| FR-36.7 | Koordinator mengelola **jendela ambil** (nama, batas pesan, jam ambil mulai–selesai). | Must |

### E37. Pesan-ambil kantin

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-37.1 | Siswa memesan dari menu hari ini untuk satu jendela ambil sebelum batasnya; wali terverifikasi memesan untuk anaknya. Satu pesanan per siswa per jendela per tenant, maksimal 5 item; kiriman ulang tidak membuat pesanan ganda (idempotency key). | Should |
| FR-37.2 | Pesanan mendapat nomor pendek per tenant per hari (mis. A-017) dan total dari harga snapshot. Item yang habis atau tenant nonaktif ditolak API. | Should |
| FR-37.3 | Pemesan membatalkan sampai batas pesan. Kantin membatalkan dengan alasan; pemesan dan wali yang memesan diberi tahu. | Should |
| FR-37.4 | **Antrean kantin** per jendela: daftar pesanan dengan nomor, nama, rombel, isi; kantin menandai **siap** dan **diambil**. Tampilan besar yang nyaman di tablet. | Should |
| FR-37.5 | Saat jendela berakhir, pesanan yang belum diambil menjadi **tidak diambil** (job idempoten). | Should |
| FR-37.6 | Siswa melihat riwayat pesanannya; wali melihat pesanan anaknya (termasuk yang dipesan anak). | Should |
| FR-37.7 | **Rekap kantin** untuk koordinator dan kantin (tenantnya saja): jumlah pesanan, item terlaris, nilai pesanan diambil (referensi, bukan pembukuan), tidak diambil, per hari dan periode. Angka mengikuti FR-8.8. | Could |

### E38. Kendaraan, rute, dan pendamping

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-38.1 | Koordinator transportasi mengelola **kendaraan sekolah**: nomor polisi, jenis, kapasitas kursi siswa, status layak/tidak layak, aset terkait opsional. Nomor polisi tercatat di daftar kendaraan R4b sebagai kendaraan sekolah. | Must |
| FR-38.2 | Tiket perbaikan R3b pada aset kendaraan dengan tanda "tidak aman dipakai" membuat kendaraan **tidak layak** sampai tiket ditutup; kendaraan tidak layak tidak dapat ditugaskan ke perjalanan. | Should |
| FR-38.3 | Koordinator mengelola **halte**: nama, keterangan penanda, urutan pada rute. | Must |
| FR-38.4 | Koordinator membuat **rute**: kode, nama, kendaraan bawaan, pengemudi (nama, telepon), halte berurutan dengan perkiraan waktu pagi dan pulang. Rute diterbitkan sebagai versi; perubahan membuat versi baru yang berlaku mulai tanggal tertentu tanpa mengubah perjalanan sebelumnya. | Must |
| FR-38.5 | Koordinator menugaskan **pendamping** (pegawai) ke rute dengan tanggal berlaku. Penugasan bentrok dengan rute lain pada jam yang sama ditolak. | Must |

### E39. Pendaftaran antar-jemput

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-39.1 | Wali terverifikasi mendaftarkan anak: rute, halte naik dan turun, arah, hari, mulai tanggal, catatan untuk pendamping (opsional, maks. 200 karakter). Satu pendaftaran aktif per siswa (dijaga basis data). | Must |
| FR-39.2 | Koordinator menyetujui atau menolak dengan alasan. Persetujuan melebihi kapasitas kendaraan pada arah dan hari mana pun tidak mungkin (atomik); bila penuh masuk **daftar tunggu**, dan berhentinya peserta lain menaikkan antrean pertama dengan notifikasi ke koordinator. | Must |
| FR-39.3 | Wali menghentikan pendaftaran dengan tanggal akhir, atau mengajukan pindah halte/rute (pendaftaran baru yang menggantikan saat disetujui). | Must |
| FR-39.4 | Wali menandai anak **tidak ikut** untuk tanggal dan arah tertentu sebelum batas waktu (bagian 3.2). | Must |
| FR-39.5 | Wali mengusulkan halte baru (nama dan penanda); koordinator membuat halte atau menolak dengan alasan. | Could |
| FR-39.6 | Koordinator menandai siswa **wajib diserahkan** (bagian 3.2). | Should |

### E40. Perjalanan harian dan naik/turun

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-40.1 | Job pukul 18:00 membuat perjalanan pagi dan pulang hari sekolah berikutnya untuk setiap rute aktif, beserta **manifest** dari pendaftaran aktif dan tanda tidak ikut. Aman diulang; hari libur dilewati. | Must |
| FR-40.2 | Koordinator mengganti kendaraan, pengemudi, atau pendamping untuk satu perjalanan, membatalkan perjalanan dengan alasan (wali diberi tahu), atau menambah/menghapus siswa dari manifest dengan alasan. | Must |
| FR-40.3 | **Manifest pendamping** di ponsel: siswa dikelompokkan per halte sesuai urutan, nama, rombel, catatan, tanda wajib diserahkan. Satu ketukan untuk **naik** dan **turun**; **tidak naik** wajib alasan. Setiap catatan menyimpan waktu, halte, dan pencatat; kiriman ulang tidak menggandakan; koreksi wajib alasan dan diaudit. | Must |
| FR-40.4 | Pada perjalanan pulang, manifest menampilkan siswa yang sudah dilepas lewat izin keluar (R4a) sebagai "tidak naik: izin keluar", dan keterangan siswa yang alpa/sakit/izin hari itu. | Must |
| FR-40.5 | Siswa wajib diserahkan: catatan turun pulang memilih penjemput dari daftar wali/penjemput berhak siswa itu. | Should |
| FR-40.6 | Pendamping menandai perjalanan **berangkat**, **terlambat** (perkiraan menit), dan **selesai**. Selesai ditolak API selama ada siswa berstatus naik yang belum turun. | Must |
| FR-40.7 | Perjalanan yang belum selesai 60 menit setelah perkiraan tiba di halte terakhir memicu peringatan ke koordinator. | Must |
| FR-40.8 | Siswa yang naik pagi tetapi alpa di sesi absensi pertama hari itu memicu peringatan ke koordinator dan wali kelas (sekali per siswa per hari). | Should |
| FR-40.9 | Bila koneksi putus, catatan naik/turun disimpan di perangkat dan dikirim saat tersambung, dengan status "belum terkirim" yang jelas; waktu yang disimpan adalah waktu ketukan. | Should |
| FR-40.10 | **Daftar perjalanan** koordinator per tanggal dan rute: status, jumlah naik/turun/tidak naik, keterlambatan; detail perjalanan menampilkan linimasa. Filter di URL. | Must |

### E41. Notifikasi dan beranda R3d

Semua notifikasi dalam aplikasi (ADR 0003). Notifikasi ke wali hanya tentang anaknya sendiri.

| ID | Kejadian | Penerima | Prioritas |
| --- | --- | --- | --- |
| FR-41.1 | Anak naik dan turun (pagi dan pulang) | Wali terverifikasi siswa itu; wali dapat mematikan notifikasi rutin ini | Should |
| FR-41.2 | Anak tidak naik pada perjalanan pulang tanpa tanda tidak ikut atau izin keluar | Wali dan koordinator (tidak dapat dimatikan) | Must |
| FR-41.3 | Perjalanan terlambat atau dibatalkan | Wali siswa di perjalanan itu | Must |
| FR-41.4 | Perjalanan belum selesai melewati batas, atau ada siswa belum turun | Koordinator | Must |
| FR-41.5 | Pendaftaran baru, keputusan pendaftaran, daftar tunggu naik | Koordinator; wali saat diputuskan | Should |
| FR-41.6 | Pesanan kantin dibatalkan kantin | Pemesan dan wali yang memesan | Should |
| FR-41.7 | Menu baru menunggu persetujuan | Koordinator layanan | Should |

| ID | Beranda | Prioritas |
| --- | --- | --- |
| FR-41.8 | **Pendamping:** perjalanan hari ini dengan tombol buka manifest, jumlah siswa per halte. | Must |
| FR-41.9 | **Koordinator transportasi:** perjalanan berjalan, siswa belum turun, perjalanan terlambat, pendaftaran menunggu, kendaraan tidak layak. | Must |
| FR-41.10 | **Wali:** status antar-jemput anak hari ini (dijadwalkan, naik, turun, tidak ikut) dan menu kantin hari ini. | Must |
| FR-41.11 | **Siswa:** pesanan kantin hari ini dan jadwal antar-jemputnya. | Should |
| FR-41.12 | **Kantin:** pesanan per jendela (menunggu, siap, diambil), item habis. | Should |
| FR-41.13 | **Kepala sekolah:** siswa terdaftar antar-jemput, perjalanan hari ini, kejadian siswa belum turun dalam 30 hari. | Could |

Semua angka mengikuti FR-8.8 (definisi, sumber, waktu pembaruan) dan dapat diklik ke daftar asalnya.

## 5. Kebutuhan R3d-2 (pembayaran)

Diputuskan 9 Desember 2026 di atas R3c ([ADR 0014](adr/0014-r3d2-saldo-kantin-tagihan-antar-jemput.md)): saldo kantin prabayar, tarif antar-jemput pulang-pergi dan satu arah, dan tagihan penuh bila aktif minimal satu hari sekolah dalam bulan itu.

| ID | Kebutuhan | Prioritas |
| --- | --- | --- |
| FR-42.1 | Koordinator transportasi mengisi **tarif bulanan** pulang-pergi dan satu arah per rute. Wali melihat tarif saat mendaftar. | Must |
| FR-42.2 | TU menerbitkan **tagihan antar-jemput** per bulan dengan pratinjau: siswa dengan pendaftaran disetujui yang aktif minimal satu hari sekolah di bulan itu, tarif menurut arah (tertinggi bila lebih dari satu pendaftaran), keringanan R3c diterapkan, satu tagihan per siswa per bulan. Rute tanpa tarif dan siswa yang sudah ditagih dilewati dengan alasan. | Must |
| FR-42.3 | **Saldo kantin**: wali berhak mengirim konfirmasi transfer isi saldo (diverifikasi TU) dan TU dapat mencatat isi saldo tunai; keduanya bernomor kuitansi dan tidak dipakai untuk tagihan. | Must |
| FR-42.4 | Pemesan memilih **bayar tunai di kios** atau **saldo kantin**. Saldo dipotong saat memesan; saldo kurang atau melewati batas harian ditolak API. Kios melihat pesanan yang sudah dibayar dengan saldo. | Must |
| FR-42.5 | Pesanan saldo yang **dibatalkan** pemesan atau kios otomatis dikembalikan ke saldo; pesanan tidak diambil tetap terpotong. | Must |
| FR-42.6 | Wali berhak melihat saldo dan riwayat mutasi anak, serta menetapkan **batas belanja harian** untuk pesanan yang dibuat siswa sendiri. Siswa melihat saldonya. | Should |
| FR-42.7 | **Refund saldo** dan pembatalan isi saldo lewat alur persetujuan kepala sekolah R3c; nominal tidak melebihi saldo. | Must |
| FR-42.8 | TU membuat **setoran ke kios** untuk pesanan saldo per tenant sampai tanggal tertentu dan menandainya dibayarkan; kios melihat setoran dan nilai yang belum disetor. | Must |
| FR-42.9 | Laporan keuangan menampilkan isi saldo diterima, saldo kantin beredar, setoran dibayarkan, dan nilai belum disetor, dengan definisi tiap angka. | Should |

## 6. Hak akses

| Izin | Peran | Untuk |
| --- | --- | --- |
| `canteen:manage` | Staf, Admin | Tenant, akun kantin, persetujuan dan penyembunyian menu, jendela ambil, rekap semua tenant |
| `canteen:operate` | Kantin (baru) | Menu, ketersediaan, antrean, dan rekap **tenantnya sendiri** |
| `transport:manage` | Staf, Admin | Kendaraan sekolah, halte, rute, pendamping, pendaftaran, perjalanan |
| `transport:read` | Manajemen, Admin | Membaca semua rute, perjalanan, dan rekap |

Siswa memesan untuk dirinya dan wali terverifikasi memesan serta mendaftarkan antar-jemput untuk anaknya tanpa izin tambahan. Pendamping mendapat akses lewat penugasan rute (bukan izin peran) dan hanya membaca manifest perjalanan rutenya pada tanggal penugasan berlaku. Peran Kantin tidak membuka data siswa, pegawai, atau wali selain nama dan rombel pemesan pada pesanan tenantnya. Backend memeriksa izin, sekolah, tenant, penugasan, dan hubungan wali di setiap endpoint.

## 7. Tabel (blueprint 06 bagian B–C)

- Baru, kantin: `canteen_tenant`, `canteen_tenant_member` (pengguna ↔ tenant, berlaku mulai–sampai), `menu_item`, `menu_price_version`, `menu_daily_availability`, `canteen_pickup_window`, `canteen_order` (nomor, siswa, pemesan, tenant, tanggal, jendela, status, total snapshot, idempotency key), `canteen_order_line` (item, jumlah, harga satuan snapshot).
- Baru, transportasi: `school_vehicle` (tautan ke `vehicle` R4b, kapasitas, status layak, aset opsional), `transport_stop`, `transport_route`, `transport_route_version`, `transport_route_stop` (urutan, perkiraan waktu pagi/pulang), `transport_route_staff` (pendamping, berlaku mulai–sampai), `transport_enrollment` (siswa, rute, halte naik/turun, arah, hari, status, mulai–akhir, wajib diserahkan), `transport_skip` (tidak ikut per tanggal/arah), `transport_trip` (tanggal, arah, versi rute, kendaraan, pengemudi, pendamping, status, terlambat), `transport_trip_rider` (manifest snapshot dan status siswa), `transport_boarding_event` (naik/turun/tidak naik, halte, waktu ketukan, waktu diterima, pencatat, penjemput, koreksi).
- Dipakai ulang: `vehicle` (R4b), `asset` dan `maintenance_ticket` (R3b), `student_guardian` (verifikasi dan `canPickUp`), kalender akademik (R2), absensi siswa (R1), izin keluar (R4a), notifikasi (R1), undangan akun, file privat, dan audit (R0).
- Peran baru `CANTEEN` pada `RoleKey`.

Rincian kolom ditulis di [model data](r0-data-model.md) saat pembangunan.

## 8. Kriteria penerimaan R3d-1

1. Akun Kantin hanya membaca dan mengubah menu serta pesanan tenantnya; permintaan ke tenant lain atau data siswa lain ditolak API; akun nonaktif setelah masa kerja sama berakhir.
2. Pesanan menyimpan harga saat dipesan; mengubah harga tidak mengubah pesanan lama; kiriman ulang tidak membuat pesanan ganda; pesanan setelah batas waktu, untuk item habis, atau melebihi batas per siswa ditolak API.
3. Wali hanya memesan, mendaftarkan, menandai tidak ikut, dan menerima notifikasi untuk anak yang hubungannya terverifikasi.
4. Pendaftaran yang disetujui tidak pernah melebihi kapasitas kendaraan pada arah dan hari mana pun, termasuk saat dua persetujuan dikirim bersamaan.
5. Perjalanan dan manifest dibuat sekali per rute, tanggal, dan arah walau job diulang; hari libur tidak punya perjalanan; perubahan rute tidak mengubah perjalanan yang sudah dibuat.
6. Pendamping hanya membaca manifest perjalanan rutenya pada tanggal penugasan; catatan naik/turun yang dikirim ulang tidak tergandakan; koreksi tersimpan dengan nilai lama, alasan, dan pelaku.
7. Perjalanan tidak dapat ditutup selama ada siswa berstatus naik yang belum turun; perjalanan yang melewati batas memicu satu peringatan ke koordinator.
8. Siswa yang dilepas lewat izin keluar tidak muncul sebagai "belum naik" di perjalanan pulang; siswa yang tidak naik tanpa alasan sah memicu notifikasi ke wali dan koordinator.
9. Kendaraan tidak layak tidak dapat ditugaskan; pos jaga mengenali nomor polisi kendaraan sekolah.
10. Semua alur lapangan (antrean kantin di tablet 768 px, manifest pendamping di ponsel 390 px) dapat dipakai dengan satu tangan, status ditulis dengan teks, dan kontras memenuhi 4,5:1.

## 9. Keputusan terbuka R3d

| ID | Keputusan | Memblokir | Status |
| --- | --- | --- | --- |
| D14 | Apakah kantin dan transportasi dipakai sekolah pilot | R3d | Diputuskan 3 Desember 2026: keduanya dipakai |
| D17 | SOP kantin dan antar-jemput: pengelola, akun tenant, jendela ambil, cara bayar R3d-1, rute dan halte, pendamping, batas tidak ikut, serah terima siswa, retensi | R3d-1 | Default sementara di bagian 3 (ADR 0011 saat dibangun) |
| D5 | Struktur biaya, gateway pembayaran, rekonsiliasi, refund | R3d-2 (lewat R3c) | Diputuskan: pembayaran manual ([ADR 0013](adr/0013-d5-keuangan-manual.md)); bayar kantin non-tunai butuh gateway |
| D7, D10 | GPS kendaraan, aplikasi native/offline penuh | Di luar R3d | Terbuka |

Pertanyaan untuk sekolah di D17: berapa kios dan apakah dikelola pihak luar; apakah pesan-ambil dibutuhkan atau cukup menu; jam istirahat dan batas pesan; apakah kantin boleh menerima pesanan dari wali; label alergen apa yang wajib; berapa rute, kendaraan milik sekolah atau sewa, dan siapa pendampingnya; halte bersama atau jemput di rumah; kelas mana yang wajib diserahkan ke penjemput; jam batas tidak ikut; apa yang dilakukan bila siswa tidak ada di halte; apakah wali perlu notifikasi naik/turun setiap hari; berapa lama data naik/turun disimpan.

## 10. Urutan pembangunan R3d-1

1. ADR 0011 (default D17), model data, peran `CANTEEN`, izin `canteen:*` dan `transport:*`.
2. Tenant, akun kantin, menu, harga berversi, ketersediaan, jendela ambil, menu hari ini (E36).
3. Pesan-ambil, antrean kantin, job tidak diambil, riwayat, rekap (E37).
4. Kendaraan sekolah dengan tautan ke `vehicle` R4b dan aset R3b, halte, rute berversi, pendamping (E38).
5. Pendaftaran, kapasitas atomik, daftar tunggu, tidak ikut, wajib diserahkan (E39).
6. Job perjalanan dan manifest, manifest pendamping di ponsel, naik/turun idempoten, aturan menutup perjalanan, kaitan izin keluar dan absensi, peringatan (E40).
7. Notifikasi dan beranda pendamping, koordinator, wali, siswa, kantin, kepala sekolah (E41).
8. Seed contoh (dua tenant, menu dengan alergen, pesanan berbagai status, dua rute dengan halte, kendaraan, pendamping, pendaftaran termasuk daftar tunggu, perjalanan hari ini sedang berjalan dengan satu siswa belum turun), tes e2e lintas peran untuk kriteria 1–10, uji tablet dan ponsel di browser, panduan pengguna (Staf, Wali, Siswa, Kepala Sekolah, dan panduan baru Kantin dan Pendamping).
