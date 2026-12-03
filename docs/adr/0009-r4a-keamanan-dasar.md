# ADR 0009: Default keamanan dasar: tamu, izin keluar, penugasan pos (R4a)

- **Status:** Diterima sebagai default sementara (keputusan D15 belum ditetapkan sekolah)
- **Tanggal:** 3 Desember 2026
- **Diputuskan oleh:** pemilik produk ("Ya, mulai bangun" untuk [PRD R4a](../prd-r4a.md))

## Konteks

R4a membutuhkan aturan tamu, izin keluar siswa, hak jemput, dan penugasan petugas. Sekolah belum menetapkannya (D15). Seperti R3a/R3b, dipakai default sederhana yang bisa diubah lewat data atau satu tempat di kode.

## Keputusan

| Hal | Default |
| --- | --- |
| Peran | Peran baru **Keamanan** (`SECURITY`) untuk petugas pos, diberikan lewat Akun pengguna seperti peran pegawai lain. **Admin** bertindak sebagai koordinator keamanan. |
| Pos jaga | Ruang di Gedung & ruang yang didaftarkan sebagai pos (`security_post`). Pos menjaga gedung tempat ruangnya berada. |
| Penugasan | Tugas di Jadwal tugas staf (`work_shift`) dengan lokasi = ruang pos. Petugas **bertugas** di pos selama tugas berstatus terjadwal dan jam sekarang di antara mulai dan selesai. |
| Lingkup petugas | Petugas membaca dan mengoperasikan data gedung tempat ia punya tugas jaga **hari ini**; mengubah data (check-in/out, pelepasan) hanya saat **sedang bertugas** di pos gedung itu. Check-out tamu boleh di pos mana pun yang sedang ia jaga. |
| Data tamu | Nama, instansi, telepon (opsional), tujuan, host pegawai, gedung/ruang tujuan, badge. Tanpa foto/nomor dokumen identitas; petugas mencentang "identitas diperiksa". Data diri disamarkan 12 bulan setelah kunjungan terakhir. |
| Status kunjungan | Dijadwalkan → di dalam → selesai; dibatalkan; tidak datang (otomatis untuk kunjungan terjadwal yang lewat hari). |
| Izin keluar | Diajukan wali terverifikasi (portal) atau wali kelas/admin atas nama siswa. Disetujui wali kelas rombel siswa atau admin; pengaju tidak memutuskan pengajuannya sendiri. Berlaku satu hari (tanggal izin). Lewat hari tanpa pelepasan → kedaluwarsa. |
| Hak jemput | Kolom `student_guardian.canPickUp`, terpisah dari hak portal. Default saat menautkan: ya untuk Ayah/Ibu, tidak untuk lainnya; tautan lama Ayah/Ibu yang terverifikasi diberi hak jemput oleh migrasi. Penjemput lain dicantumkan di izin (nama dan hubungan) dan diperiksa identitasnya di pos. |
| Penjemput tidak sesuai | Petugas tidak dapat melepas; izin menjadi **perlu tinjauan**, koordinator dan wali kelas diberi tahu; penyetuju memperbarui penjemput lalu menyetujui ulang. |
| Notifikasi | Dalam aplikasi (ADR 0003). Ditujukan ke petugas yang sedang bertugas di pos gedung terkait; bila tidak ada, ke koordinator (admin). Pengingat tamu belum check-out: 30 menit setelah jam rencana selesai. |

## Alasan

Memakai jadwal tugas yang sudah ada menghindari konsep shift baru dan langsung mendapat kehadiran petugas dari R3a. Data tamu minimum mengurangi risiko privasi sebelum SOP sekolah ada. Hak jemput terpisah mencegah wali yang hanya berhak melihat portal dianggap berhak menjemput.

## Konsekuensi

- Skema: `RoleKey.SECURITY`, `security_post`, `visitor`, `visit`, `student_exit_permit`, `student_release_event`, `student_guardian.canPickUp`.
- Izin: `security:operate`, `security:coordinate`, `visits:register`, `exit-permits:request`, `exit-permits:approve` (peta di `apps/api/src/auth/permissions.ts`).
- Wali kelas memakai izin guru; cakupan rombel binaan diperiksa di service.

## Masih terbuka

Jumlah pos dan jam operasional, peran koordinator tersendiri, penyetuju lain (guru BK, wakasek kesiswaan), syarat penjemput bukan wali, data tamu wajib dan masa simpan, pemberitahuan ke wali saat orang tua berkunjung.
