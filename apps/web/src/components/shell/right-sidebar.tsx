"use client";

import { usePathname } from "next/navigation";
import { Widget } from "./widget";

type Guide = { title: string; points: string[] };

/** Panduan singkat per halaman. Pola dicocokkan berurutan; yang pertama cocok dipakai. */
const GUIDES: [RegExp, Guide][] = [
  [/^\/([a-z]+\/)?dashboard$/, { title: "Beranda", points: ["Widget di beranda menyesuaikan peran aktif.", "Angka dihitung langsung dari data saat halaman dibuka.", "Klik angka untuk membuka daftar terkait; buka Definisi untuk cara hitung dan sumbernya."] }],
  [/^\/security\/incidents\/new/, { title: "Lapor insiden", points: ["Keadaan darurat ditangani dulu sesuai SOP sekolah, lalu dicatat.", "Pilih kategori dan tingkat; tinggi dan darurat langsung diberitahukan ke koordinator dan kepala sekolah.", "Isi gedung atau keterangan lokasi, judul singkat, dan uraian; waktu kejadian kosong berarti sekarang.", "Draf tersimpan di perangkat ini bila koneksi putus.", "Centang rujukan keselamatan siswa untuk kekerasan terhadap siswa, perundungan, atau cedera siswa."] }],
  [/^\/security\/incidents\/./, { title: "Rincian insiden", points: ["Koordinator mentriase: menetapkan tingkat akhir dan penangan. Penangan diberi tahu.", "Catatan pertama penangan mengubah status menjadi ditangani.", "Menyelesaikan wajib ringkasan tindakan; membuka kembali wajib alasan.", "Bila data berubah oleh orang lain, muat ulang halaman lalu ulangi.", "Bukti: JPG, PNG, PDF maks. 5 MB, 5 berkas; setiap unduhan tercatat."] }],
  [/^\/security\/incidents/, { title: "Insiden keamanan", points: ["Petugas melihat insiden yang ia laporkan atau tangani, dan insiden terbuka di gedung tugasnya hari ini.", "Koordinator dan kepala sekolah melihat semua insiden.", "Filter tersimpan di alamat halaman sehingga bisa dibagikan.", "Insiden bertanda rujukan hanya menampilkan nomor, kategori, tingkat, lokasi, dan status bagi yang tidak berhak."] }],
  [/^\/security\/vehicles/, { title: "Kendaraan di pos", points: ["Catat kendaraan tamu, vendor, dan pengiriman saat masuk dan keluar.", "Ketik nomor polisi: kendaraan pegawai terdaftar dan kunjungan sebelumnya muncul otomatis.", "Kendaraan tamu yang check-in lewat Tamu di pos dicatat di form tamu; saat check-out tamu, kendaraannya ikut dicatat keluar.", "Kendaraan yang masih di dalam saat pos tutup masuk antrean belum keluar dan diberitahukan."] }],
  [/^\/security\/parking/, { title: "Area parkir", points: ["Area parkir per gedung dengan kapasitas opsional; angka terisi hanya perkiraan dari catatan pos.", "Area nonaktif tidak dapat dipilih petugas.", "Kendaraan pegawai didaftarkan sekali dan tidak dicatat harian."] }],
  [/^\/security\/reports/, { title: "Laporan keamanan", points: ["Pilih periode (maks. 1 tahun) dan gedung; alamat halaman menyimpan pilihan.", "Setiap angka disertai definisi dan sumber; angka bertaut membuka daftar asalnya.", "Insiden bertanda rujukan keselamatan siswa hanya dihitung per kategori.", "Ekspor CSV hanya untuk koordinator; identitas disamarkan kecuali disertakan dengan alasan, dan setiap ekspor tercatat."] }],
  [/^\/security\/visits/, { title: "Tamu di pos", points: ["Check-in hanya setelah identitas tamu diperiksa; tamu belum \"di dalam\" sebelum check-in.", "Tamu datang langsung: isi nama (atau pilih tamu yang pernah datang), pegawai yang dituju, lalu daftarkan dan check-in sekaligus.", "Check-out saat tamu keluar dan badge dikembalikan; boleh di pos mana pun yang sedang Anda jaga.", "Tamu yang lewat 30 menit dari jam selesai tampil sebagai belum check-out dan diingatkan ke petugas."] }],
  [/^\/security\/exit-permits/, { title: "Pelepasan siswa", points: ["Hanya izin yang disetujui untuk hari ini yang dapat dilepas.", "Cocokkan siswa dan penjemput dengan izin, periksa identitas penjemput, lalu catat siapa yang datang.", "Bila penjemput berbeda, pilih Penjemput tidak sesuai: siswa tidak dilepas dan koordinator serta wali kelas diberi tahu.", "Wali mendapat notifikasi saat anak dilepas."] }],
  [/^\/security\/posts/, { title: "Pos jaga", points: ["Pos adalah ruang yang ditandai admin; pos menjaga gedung tempat ruangnya berada.", "Petugas ditugaskan lewat Jadwal tugas staf dengan lokasi ruang pos.", "Petugas hanya mengoperasikan data saat tugas jaganya berlangsung.", "Pos tanpa petugas pada jam jaga diberitahukan ke koordinator."] }],
  [/^\/visits/, { title: "Tamu saya", points: ["Daftarkan tamu yang akan menemui Anda: nama, tanggal, jam, gedung, dan keperluan.", "Petugas pos gedung tujuan diberi tahu pada hari kunjungan.", "Anda mendapat notifikasi saat tamu check-in di pos.", "Batalkan bila kunjungan tidak jadi; riwayat tetap tersimpan."] }],
  [/^\/(guardian\/|student\/)?exit-permits/, { title: "Izin keluar siswa", points: ["Izin berlaku satu hari dan diputuskan wali kelas siswa atau admin; pengaju tidak memutuskan pengajuannya sendiri.", "Penjemput harus wali yang berhak menjemput, atau orang lain dengan nama dan hubungan yang dicantumkan.", "Petugas pos hanya melepas siswa dengan izin yang disetujui dan penjemput yang sesuai.", "Izin yang tidak dilepas sampai akhir hari menjadi kedaluwarsa."] }],
  [/^\/teacher\/attendance\/sessions\//, { title: "Pengisian absensi", points: ["Ketuk H/I/S/A/T untuk tiap siswa; ketuk lagi untuk mengosongkan.", "Simpan kapan saja; catatan bisa diubah sampai pukul 23.59 hari sesi.", "Tutup sesi setelah semua terisi. Notifikasi alpa ke wali dikirim saat status final.", "Sesudah batas hari, ajukan koreksi beralasan untuk disetujui wali kelas."] }],
  [/^\/teacher\/attendance\/corrections/, { title: "Koreksi absensi", points: ["Wali kelas memutuskan koreksi rombel binaannya; admin untuk semua rombel.", "Koreksi yang Anda ajukan sendiri diputuskan admin.", "Nilai lama, nilai baru, pengaju, dan pemutus tercatat."] }],
  [/^\/teacher\/assessments\/[^/]+$/, { title: "Lembar nilai", points: ["Pilih keadaan tiap siswa: Dinilai (isi 0–100), Belum dinilai, Tidak mengumpulkan, atau Tidak berlaku.", "Nilai kosong tidak sama dengan nol; nilai akhir siswa itu berstatus belum lengkap.", "Terbitkan bila sudah siap: siswa dan wali melihat nilai sesudah terbit.", "Sesudah terbit, perubahan nilai lewat koreksi beralasan dan riwayatnya tercatat."] }],
  [/^\/teacher\/assessments/, { title: "Penilaian", points: ["Pilih kelas dan mata pelajaran, lalu buat penilaian draf pada komponen nilai (formatif, STS, SAS).", "Komponen dan bobot ditetapkan kurikulum; guru tidak mengubahnya.", "Buka judul penilaian untuk mengisi nilai dan menerbitkannya.", "Draf hanya terlihat oleh Anda sampai diterbitkan."] }],
  [/^\/teacher\/reports/, { title: "Rapor rombel", points: ["Halaman ini untuk wali kelas: rapor siswa rombel binaan Anda pada semester terpilih.", "Rapor siap diajukan bila nilai akhir, deskripsi capaian, dan catatan wali kelas lengkap.", "Ajukan ke kepala sekolah; rapor terbit sesudah disetujui.", "Koreksi sesudah terbit membuat versi baru, bukan menimpa versi lama."] }],
  [/^\/teacher\/attendance$/, { title: "Absensi hari ini", points: ["Daftar mengikuti jadwal terbit, termasuk pertemuan yang Anda gantikan.", "Pertemuan yang dibatalkan atau digantikan guru lain tidak bisa dibuka.", "Sesi tambahan dibuka wali kelas dari rombel binaannya."] }],
  [/^\/academics\/report-review\/[^/]+$/, { title: "Tinjau rapor", points: ["Baca kehadiran, catatan wali kelas, nilai, dan deskripsi capaian sebelum memutuskan.", "Rapor pertama kali: Setujui dan terbitkan. Rapor revisi wajib diisi alasan penerbitan.", "Bila ada yang perlu diperbaiki, Kembalikan ke wali kelas dengan catatan.", "Rapor terbit tersimpan sebagai versi yang tidak berubah."] }],
  [/^\/academics\/report-review/, { title: "Peninjauan rapor", points: ["Rapor masuk antrean setelah wali kelas mengajukannya.", "Rapor pertama kali bisa disetujui sekaligus per rombel; rapor revisi satu per satu dengan alasan.", "Klik nama siswa untuk membaca rapornya sebelum memutuskan.", "Tab Sudah terbit: Mulai revisi bila ditemukan kesalahan; versi lama tetap tersimpan."] }],
  [/^\/academics\/report-progress/, { title: "Progres rapor", points: ["Status rapor tiap rombel: terbit, diajukan, draf, dikembalikan, belum dimulai.", "Klik rombel untuk melihat status dan kekurangan rapor tiap siswa.", "Halaman ini hanya baca; penyusunan oleh wali kelas, persetujuan oleh kepala sekolah."] }],
  [/^\/academics\/grade-recap/, { title: "Rekap nilai sekolah", points: ["Pilih penugasan (rombel, mapel, guru), lalu Tampilkan.", "Nilai akhir dihitung dari bobot skema nilai yang berlaku.", "Status dibandingkan dengan KKTP; nilai kosong membuat status Belum lengkap, tidak dianggap nol."] }],
  [/^\/academics\/calendar/, { title: "Kalender akademik", points: ["Agenda baru tersimpan sebagai draf; hanya yang terbit tampil untuk siswa, wali, dan guru.", "Agenda yang beririsan dengan ujian atau libur ditandai untuk ditinjau.", "Agenda dibatalkan, bukan dihapus; perubahan agenda terbit tercatat di log audit."] }],
  [/^\/academics\/grading/, { title: "Skema nilai", points: ["Satu skema per mapel dan tingkat untuk satu semester; berlaku untuk semua guru mapel itu.", "Jumlah bobot harus tepat 100% sebelum terbit.", "Skema terbit tidak diubah. Untuk mengubah, buat versi baru; penilaian lama tetap memakai versi saat dibuat.", "Capaian pembelajaran dipakai guru untuk deskripsi rapor."] }],
  [/^\/academics\/setup/, { title: "Pengaturan akademik", points: ["Tingkat dan program diatur sekolah.", "Mapel nonaktif tidak bisa dipakai penugasan baru.", "Mengubah jam bel tidak menggeser jadwal yang sudah tersusun.", "Kolom terjadwal/target menunjukkan penugasan yang slotnya belum cukup."] }],
  [/^\/academics\/classes\/[^/]+$/, { title: "Data rombel", points: ["Header selalu terbuka; simpan lewat toolbar.", "Pindah kelas menutup penempatan lama sehari sebelumnya; riwayat tidak ditimpa.", "Ganti wali kelas dengan tanggal mulai; wali lama berakhir otomatis."] }],
  [/^\/academics\/classes$/, { title: "Rombel", points: ["Filter tingkat atau rombel tanpa wali kelas, lalu Terapkan.", "Klik judul kolom untuk mengurutkan.", "Satu siswa hanya punya satu rombel yang berlaku pada satu tanggal."] }],
  [/^\/academics\/timetable/, { title: "Jadwal pelajaran", points: ["Ubah jadwal lewat draf; jadwal terbit tetap berlaku sampai draf diterbitkan.", "Penerbitan ditolak selama masih ada benturan guru, rombel, atau ruang.", "Batal atau ganti guru untuk satu tanggal lewat Perubahan pertemuan, bukan dengan mengubah jadwal mingguan."] }],
  [/^\/academics\/attendance-recap/, { title: "Rekap absensi", points: ["Persentase = (Hadir + Terlambat) dibagi catatan yang sudah terisi.", "Sesi yang dibatalkan tidak dihitung.", "Wali kelas hanya melihat rombel binaannya."] }],
  [/^\/staff\/attendance/, { title: "Kehadiran saya", points: ["Catat masuk saat tiba dan pulang saat selesai bekerja.", "Terlambat bila masuk lebih dari 10 menit setelah jam mulai tugas pertama.", "Hari kerja yang lewat tanpa catatan masuk dan tanpa cuti menjadi alpa.", "Salah atau lupa catat? Ajukan koreksi; catatan asli tetap tersimpan."] }],
  [/^\/staff\/leave/, { title: "Cuti dan izin", points: ["Jumlah hari dihitung dari hari kerja Anda di luar libur sekolah.", "Pengajuan yang tumpang tindih atau melebihi kuota ditolak.", "Pengajuan yang menunggu bisa Anda batalkan sendiri.", "Cuti disetujui tercatat di kehadiran sebagai cuti/izin, bukan alpa."] }],
  [/^\/admin\/staff-attendance/, { title: "Kehadiran pegawai", points: ["Rekap dihitung dari catatan masuk/pulang, tugas terjadwal, dan cuti disetujui.", "Klik nama pegawai untuk rekap bulanannya.", "Koreksi tidak boleh diputuskan oleh pengajunya sendiri.", "Catatan masuk/pulang asli tidak pernah diubah."] }],
  [/^\/admin\/work-schedules/, { title: "Pola kerja", points: ["Pola mingguan: hari kerja, jam, lokasi, berlaku mulai.", "Mengganti pola = akhiri pola lama, buat pola baru.", "Buat tugas dari pola untuk rentang tanggal; libur, cuti, dan bentrok dilewati.", "Jam mulai tugas menjadi acuan terlambat."] }],
  [/^\/academics\/substitutes/, { title: "Guru pengganti", points: ["Daftar berisi pertemuan pada hari cuti guru, mulai hari ini.", "Pilih guru pengganti lalu Tetapkan, atau Tiadakan pertemuan.", "Guru pengganti yang sedang mengajar pada jam itu ditolak.", "Pengaturan tampil di jadwal rombel dan portal siswa/guru."] }],
  [/^\/management\/leave/, { title: "Persetujuan cuti", points: ["Periksa jumlah hari kerja dan alasan.", "Untuk guru, jumlah pertemuan terdampak ditampilkan; kurikulum menetapkan pengganti.", "Pengajuan yang melebihi kuota ditolak sistem.", "Cuti disetujui hanya dibatalkan dengan alasan."] }],
  [/^\/library\/digital/, { title: "Materi digital", points: ["Unduh materi sesuai peran Anda.", "File privat: tidak ada tautan publik, setiap unduhan tercatat.", "Pustakawan mengatur audiens dan hak distribusi."] }],
  [/^\/library\/circulation/, { title: "Sirkulasi", points: ["Pindai barcode eksemplar lalu cari peminjam.", "Kuota dan lama pinjam mengikuti kebijakan per jenis peminjam.", "Terlambat saat kembali otomatis menjadi denda.", "Denda ditandai lunas atau dihapuskan dengan alasan."] }],
  [/^\/library\/my/, { title: "Pinjaman saya", points: ["Kembalikan buku paling lambat tanggal jatuh tempo.", "Perpanjangan dilakukan pustakawan, sebelum terlambat.", "Denda dibayar di meja perpustakaan."] }],
  [/^\/library/, { title: "Katalog", points: ["Cari judul, penulis, ISBN, atau kategori.", "Angka tersedia = eksemplar yang bisa dipinjam sekarang.", "Pinjam dan kembalikan di meja perpustakaan."] }],
  [/^\/facilities\/bookings/, { title: "Pemesanan ruang", points: ["Pilih ruang yang dapat dipesan, tanggal, dan jam.", "Benturan dengan pemesanan lain, penutupan, dan jadwal pelajaran ditolak.", "Pemesanan berlaku setelah disetujui admin.", "Batalkan bila tidak jadi dipakai."] }],
  [/^\/facilities\/agenda/, { title: "Agenda ruang", points: ["Satu pekan per halaman, Senin sampai Minggu.", "Pelajaran berasal dari jadwal terbit dan perubahan jadwal.", "Klik kode ruang untuk melihat satu ruang saja."] }],
  [/^\/facilities\/rooms/, { title: "Pengaturan ruang", points: ["Izinkan pemesanan hanya untuk ruang yang memang dipinjamkan.", "Penutupan menghalangi pemesanan baru di rentang itu.", "Pemesanan disetujui yang terdampak tidak dibatalkan otomatis; pemohon diberi tahu.", "Penutupan dari tiket berakhir saat tiket ditutup."] }],
  [/^\/maintenance\/plans/, { title: "Pemeliharaan rutin", points: ["Satu rencana per aset dengan interval hari.", "Saat jatuh tempo tiket dibuat otomatis (dicek tiap jam).", "Jatuh tempo berikutnya dihitung dari tanggal tiket ditutup.", "Menunda wajib dengan alasan."] }],
  [/^\/maintenance\/tickets/, { title: "Laporan kerusakan", points: ["Lokasi wajib, aset boleh dikosongkan.", "Centang \u201cruang tidak aman\u201d bila ruang harus segera ditutup.", "Petugas ditetapkan pengelola dan memperbarui progres.", "Pelapor menutup tiket setelah memeriksa hasil, atau membukanya kembali."] }],
  [/^\/maintenance\/assets/, { title: "Aset sekolah", points: ["Tag aset unik per sekolah.", "Ubah lokasi lewat Pindahkan agar riwayat tercatat.", "Aset rusak dilaporkan lewat tiket dari halaman asetnya.", "Aset tidak dihapus; ubah status menjadi dilepas atau hilang."] }],
  [/^\/extracurriculars/, { title: "Ekstrakurikuler", points: ["Koordinator membuat ekskul dan membuka pendaftaran.", "Pembina menerima pendaftar; bila penuh masuk daftar tunggu.", "Daftar tunggu naik otomatis saat ada peserta mundur.", "Kehadiran latihan terpisah dari absensi kelas."] }],
  [/^\/student\/extracurriculars/, { title: "Ekskul", points: ["Daftar ke ekskul yang membuka pendaftaran.", "Status: diajukan, diterima, daftar tunggu, atau ditolak.", "Kehadiran latihan dicatat pembina."] }],
  [/^\/guardian\/extracurriculars/, { title: "Ekskul anak", points: ["Pendaftaran dilakukan anak; halaman ini menampilkan statusnya.", "Ekskul yang wajib persetujuan wali menunggu keputusan Anda: Setujui atau Tolak dengan alasan.", "Mencabut persetujuan mengakhiri keanggotaan anak; tempatnya diberikan ke daftar tunggu.", "Prestasi yang tampil hanya yang sudah diverifikasi sekolah."] }],
  [/^\/admin\/staff-schedule/, { title: "Jadwal tugas staf", points: ["Isi tugas per tanggal, jam, dan lokasi.", "Tugas yang bentrok untuk pegawai yang sama ditolak.", "Batalkan dengan alasan; tugas tidak dihapus agar riwayat tetap utuh.", "Untuk jadwal rutin, pakai Pola kerja pegawai lalu buat tugas dari pola."] }],
  [/^\/staff\/schedule/, { title: "Jadwal tugas saya", points: ["Menampilkan tugas hari ini sampai 14 hari ke depan.", "Tugas yang dibatalkan tetap tampil dicoret beserta alasannya.", "Hubungi tata usaha bila ada tugas yang belum tercatat."] }],
  [/^\/student\//, { title: "Portal siswa", points: ["Jadwal mengikuti versi yang sudah diterbitkan sekolah.", "Bila ada catatan kehadiran yang keliru, sampaikan ke wali kelas."] }],
  [/^\/messages\/announcements/, { title: "Pengumuman", points: ["Pengumuman hanya tampil untuk penerima yang dituju, diperiksa setiap kali dibuka.", "Pengumuman terjadwal terbit otomatis pada waktunya.", "Menarik pengumuman menyembunyikannya dari penerima; riwayat tetap tersimpan."] }],
  [/^\/messages\/notifications/, { title: "Notifikasi", points: ["Notifikasi alpa dikirim ke wali setelah status kehadiran final.", "Terkirim belum tentu dibaca; tanda baca tercatat per pengguna."] }],
  [/^\/admin\/students\/new$/, { title: "Siswa baru", points: ["Isi header lalu tekan Simpan pada toolbar.", "NIS tidak bisa diubah setelah disimpan; periksa dulu.", "Tab wali, dokumen, dan akun terbuka setelah data tersimpan."] }],
  [/^\/admin\/students\/[^/]+$/, { title: "Detail siswa", points: ["Header berisi data resmi siswa dan selalu terbuka untuk diubah.", "Simpan atau Batalkan perubahan lewat toolbar di atas.", "Tab Orang tua/wali: tautkan wali, lalu kirim tautan undangan. Wali baru melihat data setelah verifikasi.", "Tab Dokumen: hanya PDF/JPG/PNG, maks. 5 MB. Setiap unduhan tercatat."] }],
  [/^\/admin\/students$/, { title: "Daftar siswa", points: ["Cari nama, NIS, atau NISN; filter status lalu Terapkan.", "Klik judul kolom untuk mengurutkan.", "Pencarian dan halaman tersimpan di URL, jadi bisa dibagikan."] }],
  [/^\/admin\/employees\/(new|[^/]+)$/, { title: "Data pegawai", points: ["Nomor pegawai wajib; NIP boleh kosong untuk honorer.", "Akun portal dibuat lewat undangan di tab Akun.", "Peran (guru, kurikulum, dst.) diatur saat undangan atau di Akun pengguna."] }],
  [/^\/admin\/employees$/, { title: "Daftar pegawai", points: ["Filter Jenis untuk memisahkan guru dan staf.", "Klik nama untuk membuka detail."] }],
  [/^\/admin\/guardians/, { title: "Orang tua / wali", points: ["Email wajib agar wali bisa diundang.", "Tautan ke siswa dilakukan dari halaman detail siswa."] }],
  [/^\/admin\/corrections/, { title: "Pengajuan koreksi", points: ["Data resmi baru berubah setelah pengajuan disetujui.", "Bila data sudah berubah sejak diajukan, persetujuan ditolak sistem; tolak dan minta ajukan ulang.", "Penolakan wajib disertai alasan."] }],
  [/^\/admin\/imports/, { title: "Impor data", points: ["Gunakan templat CSV atau file Excel (.xlsx) dengan header yang sama.", "Baris bermasalah dilaporkan per baris; baris lain tetap diproses.", "Mengunggah file yang sama dua kali tidak membuat data ganda."] }],
  [/^\/admin\/school/, { title: "Gedung & ruang", points: ["Kode ruang unik per gedung.", "Ruang yang tidak dipakai dinonaktifkan, bukan dihapus."] }],
  [/^\/admin\/academic-years/, { title: "Tahun ajaran", points: ["Hanya satu tahun ajaran aktif.", "Tutup tahun berjalan sebelum mengaktifkan yang baru; tahun yang ditutup tidak bisa diaktifkan lagi."] }],
  [/^\/admin\/accounts/, { title: "Akun pengguna", points: ["Akun dinonaktifkan, bukan dihapus, agar riwayat tetap utuh.", "Reset verifikasi dua langkah bila pengguna kehilangan ponselnya."] }],
  [/^\/admin\/audit/, { title: "Log audit", points: ["Catatan tidak dapat diubah atau dihapus.", "Pakai kelompok aksi untuk menyaring."] }],
  [/^\/guardian/, { title: "Portal wali", points: ["Hanya anak dengan hubungan wali terverifikasi yang tampil.", "Pilih anak di bagian atas bila Anda wali lebih dari satu siswa.", "Notifikasi alpa dikirim setelah guru menutup sesi atau setelah hari sekolah berakhir."] }],
  [/^\/vehicles/, { title: "Kendaraan saya", points: ["Daftarkan nomor polisi dan jenis kendaraan pribadi sekali.", "Petugas pos hanya melihat nama Anda dan jenis kendaraan saat mencari nomor polisi.", "Kendaraan terdaftar tidak dicatat masuk/keluar setiap hari."] }],
  [/^\/me\/security/, { title: "Keamanan akun", points: ["Ganti kata sandi mengakhiri sesi di perangkat lain.", "Verifikasi dua langkah memakai aplikasi autentikator (mis. Google Authenticator, Microsoft Authenticator)."] }],
  [/^\/me/, { title: "Profil saya", points: ["Data resmi diubah oleh tata usaha.", "Ajukan koreksi bila ada data yang salah; status pengajuan tampil di halaman ini."] }],
];

export function RightSidebar() {
  const pathname = usePathname();
  const guide = GUIDES.find(([re]) => re.test(pathname))?.[1];
  return (
    <div className="flex flex-col gap-3 p-3">
      <Widget id="guide" title="Panduan halaman">
        {guide ? (
          <div className="flex flex-col gap-2 px-1 text-sm">
            <p className="font-medium">{guide.title}</p>
            <ul className="flex list-disc flex-col gap-1.5 pl-4 text-muted-foreground">
              {guide.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="px-1 text-sm text-muted-foreground">Belum ada panduan untuk halaman ini.</p>
        )}
      </Widget>
      <Widget id="shortcuts" title="Pintasan keyboard" defaultOpen={false}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-1 text-sm">
          <dt>
            <kbd className="rounded border bg-muted px-1 text-xs">Ctrl K</kbd>
          </dt>
          <dd className="text-muted-foreground">Fokus ke kotak cari</dd>
          <dt>
            <kbd className="rounded border bg-muted px-1 text-xs">Esc</kbd>
          </dt>
          <dd className="text-muted-foreground">Tutup hasil cari / panel</dd>
        </dl>
      </Widget>
      <Widget id="help" title="Butuh bantuan?" defaultOpen={false}>
        <p className="px-1 text-sm text-muted-foreground">
          Hubungi tata usaha sekolah. Bila muncul pesan error, sebutkan <span className="font-medium text-foreground">kode permintaan</span> yang tertera.
        </p>
      </Widget>
    </div>
  );
}
