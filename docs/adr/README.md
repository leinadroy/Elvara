# Catatan keputusan (ADR)

Keputusan produk dan arsitektur yang mengubah skema, API, atau aturan data dicatat di sini (lihat [PRD](../prd.md) bagian 12 dan `architecture_blueprint/08_open_decisions.md`). Satu file per keputusan. Keputusan yang berubah tidak ditimpa: buat ADR baru yang menggantikan, lalu ubah status ADR lama menjadi *Digantikan*.

| ADR | Keputusan PRD | Judul | Status |
| --- | --- | --- | --- |
| [0001](0001-d1-struktur-kelas.md) | D1 | Tingkat, program/jurusan, dan rombel diatur sekolah | Diterima |
| [0002](0002-d4-aturan-absensi.md) | D4 | Batas ubah absensi hari yang sama, sesudahnya koreksi | Diterima |
| [0003](0003-d8-kanal-notifikasi.md) | D8 | Notifikasi dalam aplikasi dulu | Diterima |
| [0004](0004-jadwal-tugas-staf.md) | (FR-8.5) | Jadwal tugas staf sederhana sebelum modul kehadiran pegawai | Diterima |
| [0005](0005-d11-penilaian-rapor.md) | D11 | Penilaian dan rapor Kurikulum Merdeka | Diterima |
| [0006](0006-r3a-kehadiran-cuti-pegawai.md) | D12 | Default kehadiran pegawai, cuti, dan pola kerja (R3a) | Diterima (default sementara) |
| [0007](0007-r3b-layanan-sekolah.md) | D13 | Default perpustakaan, peminjaman ruang, aset dan tiket, ekstrakurikuler (R3b) | Diterima (default sementara) |
| [0008](0008-email-undangan-akun.md) | (D8) | Email hanya untuk undangan akun; SMTP atau outbox lokal | Diterima |
| [0009](0009-r4a-keamanan-dasar.md) | D15 | Default tamu, izin keluar, hak jemput, dan penugasan pos (R4a) | Diterima (default sementara) |
| [0010](0010-r4b-insiden-kendaraan.md) | D16 | Default insiden keamanan, kendaraan, dan laporan keamanan (R4b) | Diterima (default sementara) |
| [0011](0011-r3d-kantin-transportasi.md) | D17 | Default kantin (akun kios, menu, pesan-ambil tunai) dan antar-jemput (rute berversi, manifest, naik/turun) (R3d-1) | Diterima (default sementara) |
| [0012](0012-r4d-keselamatan-siswa.md) | D18 | Default keselamatan siswa (laporan rahasia, kasus, akses darurat), SOS, UKS, dan konseling (R4d) | Diterima (default sementara) |
| [0013](0013-d5-keuangan-manual.md) | D5 | Keuangan dengan pembayaran manual: saldo lebih bayar, tanpa prorata, persetujuan kepala sekolah (R3c) | Diterima |
| [0014](0014-r3d2-saldo-kantin-tagihan-antar-jemput.md) | D5 (R3d-2) | Saldo kantin prabayar, setoran ke kios, dan tagihan antar-jemput bulanan tanpa prorata (R3d-2) | Diterima |
| [0015](0015-r4c-gerbang-kartu-akses.md) | D19 | Default gerbang dan kartu akses: kartu QR, pindai di tablet pos, API perangkat, anomali, perkiraan di dalam kampus (R4c-1) | Diterima (default sementara) |
| [0016](0016-r4c2-alarm-cctv.md) | D19 (R4c-2) | Alarm dengan pengakuan dan eskalasi 2 menit, referensi kamera, permintaan rekaman CCTV disetujui kepala sekolah, bukan pengaju (R4c-2) | Diterima (default sementara) |

**Format:** konteks, keputusan, alasan, konsekuensi (termasuk tempatnya di kode), dan hal yang masih terbuka.
