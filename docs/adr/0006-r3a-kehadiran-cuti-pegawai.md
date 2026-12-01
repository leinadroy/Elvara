# ADR 0006: Default kehadiran pegawai, cuti, dan pola kerja (R3a)

- **Status:** Diterima sebagai default sementara (keputusan D12 belum ditetapkan sekolah)
- **Tanggal:** 30 November 2026
- **Diputuskan oleh:** pemilik produk ("mulai R3")

## Konteks

R3a ([PRD R3](../prd-r3.md)) membutuhkan aturan jam kerja, keterlambatan, cuti, dan persetujuan. Sekolah belum menetapkannya (D12). Agar R3a bisa dibangun dan dicoba, dipakai default yang umum di sekolah Indonesia, yang dapat diubah lewat data tanpa mengubah skema.

## Keputusan

| Hal | Default |
| --- | --- |
| Pola kerja | Mingguan per pegawai: hari kerja, jam mulai–selesai, lokasi; berversi (berlaku mulai–sampai). Pola menghasilkan `work_shift` per tanggal (ADR 0004 tetap berlaku). |
| Pencatatan kehadiran | Web (tombol masuk/pulang) oleh pegawai sendiri. Perangkat (QR/fingerprint) menyusul. |
| Hari kerja | Hari pada pola kerja pegawai; tanpa pola = Senin–Jumat. Libur = agenda kalender akademik kategori libur (audiens semua atau guru & staf) yang terbit. |
| Terlambat | Masuk lebih dari **10 menit** setelah jam mulai tugas pertama hari itu. |
| Alpa | Hari yang sudah lewat, ada tugas terjadwal, tanpa catatan masuk dan tanpa cuti disetujui. Difinalisasi otomatis tiap 30 menit untuk 7 hari terakhir. |
| Koreksi | Pegawai mengajukan; admin kepegawaian memutuskan; tidak boleh memutuskan koreksi sendiri. |
| Jenis cuti awal | Cuti tahunan 12 hari, izin pribadi 3 hari, sakit dan dinas luar tanpa kuota. Kuota per tahun ajaran aktif. |
| Persetujuan cuti | Satu tingkat: pimpinan atau admin; tidak boleh memutuskan pengajuan sendiri. |
| Lampiran bukti | Pegawai mengunggah PDF/JPG/PNG (maks. 3 per pengajuan) selama pengajuan menunggu. Admin menandai jenis yang **wajib lampiran**; default: **Sakit**. Jenis wajib lampiran tidak dapat disetujui tanpa lampiran. Lampiran privat, dibuka pemilik dan pemberi persetujuan, setiap pembukaan dicatat. |

## Alasan

Aturan ini cukup untuk pilot dan sederhana dijelaskan. Semua angka (toleransi, kuota, jenis) disimpan sebagai data atau konstanta yang satu tempat, jadi mudah disesuaikan setelah sekolah memutuskan.

## Konsekuensi

- Skema: `work_schedule`, `staff_attendance_event`, `staff_attendance_record`, `staff_attendance_correction`, `leave_type`, `leave_request`; `work_shift` mendapat kolom `scheduleId` (tautan ke pola).
- Toleransi terlambat ada di `apps/api/src/staff/staff-attendance.rules.ts`.
- Jenis cuti diatur admin di aplikasi; seed membuat empat jenis awal (Sakit wajib lampiran).
- Lampiran: tabel `leave_attachment`, kolom `leave_type.requiresAttachment`.

## Masih terbuka

Toleransi dan jam kerja per unit/jenis pegawai, dua tingkat persetujuan, batas hari sakit tanpa surat dokter, kehadiran mengajar per sesi untuk guru, saldo cuti yang terbawa ke tahun berikutnya.
