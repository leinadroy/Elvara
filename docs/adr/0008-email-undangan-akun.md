# ADR 0008: Email untuk undangan akun

- **Status:** Diterima
- **Tanggal:** 2 Desember 2026
- **Diputuskan oleh:** pemilik produk ("Email undangan dulu")

## Konteks

Akun dibuat lewat undangan (siswa, pegawai, wali). Sebelumnya admin harus menyalin tautan undangan dan mengirimkannya sendiri, yang tidak praktis untuk ratusan wali. [ADR 0003](0003-d8-kanal-notifikasi.md) menetapkan notifikasi dalam aplikasi saja; undangan akun berbeda karena penerimanya belum bisa masuk aplikasi.

## Keputusan

| Hal | Keputusan |
| --- | --- |
| Cakupan | Email hanya untuk **undangan akun** (buat undangan akun, tautkan wali, buat tautan baru). Notifikasi lain tetap dalam aplikasi sesuai ADR 0003. |
| Pengiriman | Lewat SMTP bila `SMTP_HOST` diisi (`SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, pengirim `MAIL_FROM`). Library: `nodemailer`. |
| Tanpa SMTP | Development/test: email disimpan sebagai file `.eml` di `STORAGE_DIR/outbox` (tidak masuk git) agar bisa diperiksa. Production: email tidak dikirim (status "belum diatur"). |
| Waktu kirim | Sesudah transaksi pembuatan undangan selesai. Kegagalan kirim tidak menggagalkan undangan; admin tetap melihat tautan untuk disalin, dengan pesan sesuai status (terkirim, gagal, belum diatur). |
| Tautan | `APP_URL` + `/invite/<token>`; `APP_URL` default origin pertama `WEB_ORIGIN`. Token tidak disimpan, hanya hash-nya. |
| Isi email | Nama penerima, nama sekolah, peran (untuk wali: nama anak), tautan, dan batas berlaku dalam zona waktu sekolah. Tidak ada nilai, kehadiran, atau data lain. |
| Jejak | Kolom `account_invitation.emailSentAt` dan `emailError`; audit `invitation.email` dengan status dan alamat tujuan. |

## Alasan

Mengurangi kerja admin tanpa mengubah keputusan kanal notifikasi. SMTP standar bisa memakai server email sekolah atau penyedia mana pun tanpa kode khusus penyedia. Outbox lokal membuat alur bisa diuji tanpa server email.

## Konsekuensi

- Kode: `apps/api/src/mail/mail.service.ts`, `apps/api/src/accounts/invitation-mail.ts`, `InvitationsService.deliver()`.
- Migrasi `20261203100000_email_undangan`.
- Respons undangan (`InvitationCreated`) memuat `emailStatus`; layar admin menampilkan statusnya beserta tautan cadangan.
- Deployment perlu mengisi variabel SMTP dan `APP_URL`; tanpa itu admin kembali menyalin tautan.

## Masih terbuka

- Penyedia email dan alamat pengirim resmi sekolah.
- Apakah nama anak boleh disebut di email undangan wali (saat ini disebut, untuk konteks; email tidak memuat data lain).
- Email untuk notifikasi lain (FR-7.4) tetap menunggu keputusan lanjutan D8.
