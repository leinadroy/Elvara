# ADR 0014: Saldo kantin prabayar dan tagihan antar-jemput (R3d-2)

- **Status:** Diterima
- **Tanggal:** 9 Desember 2026
- **Diputuskan oleh:** pemilik produk (tiga pilihan pokok untuk [PRD R3d](../prd-r3d.md) bagian 5); rincian operasional di bawah adalah default yang dapat diubah sekolah

## Konteks

R3d-1 berjalan tanpa uang tercatat: kantin dibayar tunai di kios dan antar-jemput belum ditagih. R3c ([ADR 0013](0013-d5-keuangan-manual.md)) memutuskan pembayaran manual tanpa gateway. R3d-2 menyambungkan keduanya: iuran antar-jemput sebagai tagihan, pembayaran kantin non-tunai, dan pengembalian dana pesanan batal (FR-42.1–42.3).

## Keputusan

| Hal | Keputusan |
| --- | --- |
| Bayar kantin non-tunai (diputuskan) | **Saldo kantin prabayar** per siswa. Wali mengisi saldo lewat transfer yang diverifikasi TU, atau TU mencatat setoran tunai. Saldo terpotong saat pesanan dibuat. Tunai di kios tetap tersedia. |
| Tagihan antar-jemput tanpa prorata (diputuskan) | Bulan ditagih **penuh** bila pendaftaran yang disetujui aktif minimal **satu hari sekolah** pada bulan itu (hari sekolah = hari pilihan pendaftaran, Senin–Jumat, bukan libur siswa). |
| Tarif (diputuskan) | Setiap rute punya **tarif bulanan pulang-pergi** dan **tarif satu arah** (pagi saja atau pulang saja). |
| Isi saldo | Pembayaran R3c dengan tujuan `CANTEEN_TOPUP`: bernomor kuitansi KW, tunduk pada tutup periode dan pembatalan R3c, tetapi **tidak** dialokasikan ke tagihan dan tidak menjadi saldo tagihan. Minimal Rp10.000 per isi ulang. |
| Buku saldo | `canteen_wallet` (saldo, batas harian) dan `canteen_wallet_entry` (isi, pesanan, pengembalian, refund, pembatalan) dengan saldo sesudah. Saldo tidak pernah negatif (CHECK). Mutasi dikunci per siswa seperti R3c. |
| Pesanan batal | Dibatalkan pemesan sebelum batas pesan atau oleh kios (mis. habis): nominal **otomatis kembali ke saldo** di transaksi yang sama. Pesanan **tidak diambil** tetap terpotong karena makanan sudah disiapkan. |
| Siapa memakai saldo | Siswa untuk dirinya; wali yang punya `canViewFinance` untuk anaknya. Wali lain tetap bisa memesan dengan bayar tunai. Wali berhak dapat menetapkan **batas belanja harian** yang berlaku untuk pesanan yang dibuat siswa sendiri. |
| Refund saldo | Lewat alur refund R3c pada pembayaran isi saldo (diajukan TU, disetujui kepala sekolah). Nominal maksimal = sisa pembayaran itu dan saldo saat ini; nominal dipotong dari saldo sejak diajukan dan kembali bila ditolak. |
| Pembatalan isi saldo | Alur pembatalan pembayaran R3c. Saat disetujui, saldo harus masih cukup; nominalnya dipotong dari saldo. |
| Setoran ke kios | TU membuat **setoran** per tenant untuk pesanan saldo yang diambil atau tidak diambil sampai tanggal tertentu, lalu menandainya dibayarkan (tanggal dan referensi). Setoran yang belum dibayarkan dapat dibatalkan. Kios melihat setoran dan nilai yang belum disetor untuk tenantnya. |
| Retensi pesanan | Pesanan saldo yang belum masuk setoran tidak ikut dihapus retensi 1 tahun. Mutasi saldo tidak dihapus. |
| Penagihan antar-jemput | TU menerbitkan tagihan antar-jemput per bulan dengan pratinjau, memakai jenis biaya kategori Transportasi. Satu tagihan per siswa per bulan (`transport_charge` unik); bila ada beberapa pendaftaran di bulan itu, dipakai tarif tertinggi. Rute tanpa tarif dilewati dan ditampilkan. Keringanan R3c berlaku seperti biasa. Tagihan yang dibatalkan membuka bulan itu untuk ditagih ulang. |
| Hak | `finance:manage` (TU, Admin): isi saldo tunai, verifikasi, tagihan antar-jemput, setoran. `transport:manage`: tarif rute. `canteen:operate`: membaca setoran tenantnya. Kepala sekolah menyetujui refund dan pembatalan seperti R3c. |

## Alasan

Saldo prabayar tidak membuat siswa berutang kepada kios dan tidak membutuhkan gateway: uang masuk lewat jalur R3c yang sudah diverifikasi dan bernomor kuitansi. Buku saldo terpisah dari saldo tagihan agar uang jajan tidak terpakai untuk SPP atau sebaliknya. Tarif penuh untuk satu hari aktif menghindari aturan prorata yang sudah ditolak di D5 dan tidak membiarkan layanan terpakai tanpa tagihan.

## Konsekuensi

- Skema (migrasi `20261209150000_r3d2_pembayaran`): `canteen_wallet`, `canteen_wallet_entry`, `canteen_settlement`, `transport_charge`; kolom `payment.purpose`, `canteen_order.paymentMethod` dan `settlementId`, `transport_route.feeRoundTrip` dan `feeOneWay`; `billing_batch.planId` menjadi opsional dengan `feeItemId` dan `label` untuk batch antar-jemput.
- Kode: `apps/api/src/finance/wallet.service.ts`, `transport-billing.service.ts`; perubahan di `canteen.service.ts` dan alur pembayaran/refund R3c.
- Uji: `apps/api/test/r3d2-pembayaran.e2e-spec.ts`.

## Masih terbuka

Payment gateway untuk isi saldo instan, notifikasi saldo menipis, saldo antar-saudara, potongan biaya layanan kios, dan pembayaran kantin untuk pegawai.
