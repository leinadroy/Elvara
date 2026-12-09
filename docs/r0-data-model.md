# Model data Elvara (R0 + R1 + R2 + R3a + R3b)

Tabel Elvara School Ecosystem untuk rilis **R0 Fondasi**, **R1 MVP Operasional** ([PRD](prd.md) bagian 7), dan **R2 Akademik** ([PRD R2](prd-r2.md)). Nama tabel tunggal snake_case mengikuti `architecture_blueprint/05_database_core_tables.md`; kolom memakai nama camelCase dari Prisma. Sumber kebenarannya [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma) dan migrasi di `apps/api/prisma/migrations/`. Dokumen ini adalah ringkasan untuk dibaca.

**Konvensi semua tabel**
- Primary key UUID (`id`). NIS, NIP, dan nomor pegawai adalah identifier bisnis, bukan primary key.
- `createdAt`/`updatedAt` disimpan dalam UTC dan ditampilkan dalam zona waktu sekolah (`school.timezone`, default `Asia/Jakarta`).
- Kolom tanggal tanpa jam (lahir, mulai/selesai) memakai tipe `date`.
- Data tidak dihapus untuk mengubah status: pakai kolom status dan tanggal berlaku.

## R0 Fondasi: 21 tabel dalam 5 kelompok

| Kelompok | Tabel | Isi |
| --- | --- | --- |
| Identitas & akses | `user_account`, `user_role_assignment`, `session`, `account_invitation`, `mfa_challenge` | Akun login (termasuk rahasia MFA terenkripsi), peran per sekolah, sesi aktif, undangan akun/wali, tahap kedua login MFA |
| Audit | `audit_event` | Jejak tindakan penting; hanya bisa ditambah |
| Sekolah | `school`, `building`, `floor`, `room`, `academic_year`, `term` | Profil sekolah, dua gedung beserta lantai dan ruang, tahun ajaran dan semester |
| Orang | `person`, `student`, `employee`, `guardian`, `student_guardian`, `person_document`, `profile_correction_request` | Profil orang, peran sebagai siswa/pegawai/wali, hubungan wali–siswa, dokumen pribadi, pengajuan koreksi data diri |
| Impor | `import_batch`, `import_row_result` | Riwayat impor CSV/Excel dan hasil per baris |

### Tambahan R0 (FR-1.6, FR-3.6, FR-3.7)

| Tabel / kolom | Isi dan aturan |
| --- | --- |
| `user_account.mfaSecret`, `mfaPendingSecret`, `mfaEnabledAt` | Rahasia TOTP terenkripsi AES-256-GCM dengan `APP_SECRET`; `mfaPendingSecret` menunggu kode pertama yang benar |
| `mfa_challenge` | Tantangan tahap kedua login: hash token, berlaku 5 menit, maks. 5 percobaan, sekali pakai |
| `person_document` | Kategori, judul, nama file aman, tipe (dikenali dari byte awal: PDF/JPG/PNG), ukuran, SHA-256, `storageKey` (file di penyimpanan privat), pengunggah. Dihapus lunak; isi file ikut dihapus dari penyimpanan |
| `profile_correction_request` | `changes` JSON `{field: {from, to}}`, alasan, status `PENDING`/`APPROVED`/`REJECTED`/`CANCELLED`, peninjau dan catatan. **Satu pengajuan menunggu per orang** (partial unique index). Persetujuan ditolak bila data resmi sudah berubah sejak diajukan |

```mermaid
erDiagram
  school ||--o{ building : memiliki
  building ||--o{ floor : memiliki
  floor ||--o{ room : memiliki
  school ||--o{ academic_year : memiliki
  academic_year ||--o{ term : terdiri
  school ||--o{ person : mendata
  person ||--o| student : "sebagai"
  person ||--o| employee : "sebagai"
  person ||--o| guardian : "sebagai"
  person ||--o| user_account : "login dengan"
  student ||--o{ student_guardian : ""
  guardian ||--o{ student_guardian : ""
  user_account ||--o{ user_role_assignment : memegang
  user_account ||--o{ session : membuka
  person ||--o{ account_invitation : menerima
  student_guardian ||--o{ account_invitation : diverifikasi
  school ||--o{ import_batch : ""
  import_batch ||--o{ import_row_result : ""
```

## 1. Identitas & akses

### `user_account`: akun login
| Kolom | Tipe | Keterangan |
| --- | --- | --- |
| `email` | text, unik | Selalu huruf kecil (CHECK) |
| `passwordHash` | text, null | scrypt dengan salt; null untuk akun yang belum mengatur kata sandi |
| `status` | `ACTIVE` / `DISABLED` | Akun dinonaktifkan, bukan dihapus |
| `personId` | FK `person`, unik | Satu akun untuk satu orang |
| `lastLoginAt` | timestamp | |

### `user_role_assignment`: peran per sekolah
`userId`, `role` (`ADMIN`, `MANAGEMENT`, `CURRICULUM`, `TEACHER`, `STAFF`, `STUDENT`, `GUARDIAN`), `schoolId`. Unik untuk kombinasi (user, peran, sekolah). Satu orang bisa memegang beberapa peran, misalnya guru yang juga wali murid. Daftar izin setiap peran ada di kode (`apps/api/src/auth/permissions.ts`).

### `session`: sesi aktif
`tokenHash` (SHA-256, unik; token asli hanya ada di cookie `HttpOnly`), `userId`, `activeRole`, `expiresAt` (12 jam), `lastSeenAt`, `ip`, `userAgent`. Logout atau penonaktifan akun menghapus baris sesi.

### `account_invitation`: undangan akun dan verifikasi wali
`personId`, `email`, `role` yang akan diberikan, `studentGuardianId` (terisi bila undangan memverifikasi hubungan wali), `tokenHash` (unik), `expiresAt` (7 hari), `acceptedAt`, `revokedAt`, `createdById`. Undangan hanya bisa dipakai sekali. Membuat undangan baru membatalkan undangan lama yang belum dipakai.

## 2. Audit

### `audit_event`
`action` (mis. `auth.login`, `student.create`, `guardian_link.revoke`, `academic_year.activate`), `entityType`, `entityId`, `actorUserId`, `schoolId`, `requestId`, `ip`, `metadata` (JSON: ringkasan perubahan, tanpa kata sandi atau token), `createdAt`.
**Trigger database menolak `UPDATE` dan `DELETE`**, sehingga catatan audit tidak bisa diubah dari mana pun, termasuk UI operasional (FR-9.2).

## 3. Sekolah

| Tabel | Kolom penting | Aturan |
| --- | --- | --- |
| `school` | `name`, `npsn` (unik), `address`, `timezone` | |
| `building` | `schoolId`, `code`, `name` | Kode unik per sekolah (mis. `A`, `B`) |
| `floor` | `buildingId`, `level` (1 = lantai dasar), `name` | Satu baris per lantai per gedung |
| `room` | `buildingId`, `floorId`, `code`, `name`, `type`, `capacity`, `isActive` | Kode unik per gedung. FK gabungan memastikan lantai berada di gedung yang sama. Jenis: kelas, lab, perpustakaan, kantor, olahraga, aula, lainnya. |
| `academic_year` | `name` (`2026/2027`), `startDate`, `endDate`, `status` | Status `DRAFT`, `ACTIVE`, atau `CLOSED`. **Hanya satu `ACTIVE` per sekolah** (partial unique index). Tanggal selesai ≥ tanggal mulai. |
| `term` | `academicYearId`, `name`, `sequence`, `startDate`, `endDate` | Urutan unik per tahun ajaran; aplikasi menolak semester yang tumpang tindih atau keluar dari rentang tahun ajaran |

## 4. Orang

Profil orang (`person`) terpisah dari akun login (`user_account`). Satu orang bisa sekaligus siswa, pegawai, atau wali, dan bisa belum punya akun.

| Tabel | Kolom penting | Aturan |
| --- | --- | --- |
| `person` | `fullName`, `gender`, `birthDate`, `birthPlace`, `phone`, `email`, `address`, `createdById`, `updatedById` | Indeks pada nama untuk pencarian |
| `student` | `personId`, `nis`, `nisn`, `status`, `enrolledAt`, `exitedAt` | **NIS unik per sekolah**, termasuk siswa yang sudah tidak aktif. NISN unik bila diisi. Status: aktif, lulus, pindah, keluar. |
| `employee` | `personId`, `employeeNumber`, `nip`, `position`, `employmentType`, `isTeacher`, `status`, `joinedAt` | Nomor pegawai wajib dan unik. NIP opsional (tidak semua pegawai punya), tetapi unik bila diisi. |
| `guardian` | `personId`, `occupation` | |
| `student_guardian` | `studentId`, `guardianId`, `relationship`, `status`, `isPrimaryContact`, `canViewAcademic`, `canViewAttendance`, `canViewFinance`, `canPickUp` (R4a), `validFrom`, `validUntil`, `verifiedAt`, `revokedAt` | Unik per pasangan siswa–wali. Status `PENDING`, `VERIFIED`, atau `REVOKED`. **Wali hanya bisa melihat data anak saat `VERIFIED` dan masih dalam rentang berlaku.** |

## 5. Impor

| Tabel | Kolom penting |
| --- | --- |
| `import_batch` | `kind` (`STUDENTS`), `fileName`, `checksum` (SHA-256 isi file, untuk menandai unggahan ulang), `totalRows`, `createdCount`, `skippedCount`, `errorCount`, `createdById` |
| `import_row_result` | `batchId`, `rowNumber`, `status` (`CREATED` / `SKIPPED` / `ERROR`), `message`, `entityId` |

Impor aman diulang: baris dengan NIS dan nama yang sama dengan data yang ada ditandai `SKIPPED`, tidak dibuat ganda.

## R1 MVP Operasional (20 tabel)

Ditambahkan setelah keputusan D1 (tingkat dan program diatur sekolah), D4 (guru bebas mengubah absensi sampai 23.59 hari sesi, sesudahnya lewat koreksi), dan D8 (notifikasi dalam aplikasi dulu). Nama dan pembagian mengikuti `architecture_blueprint/05_database_core_tables.md` bagian B–E.

```mermaid
erDiagram
  academic_year ||--o{ class_group : memiliki
  grade_level ||--o{ class_group : ""
  program |o--o{ class_group : ""
  room |o--o{ class_group : "ruang utama"
  class_group ||--o{ enrollment : ""
  student ||--o{ enrollment : ""
  class_group ||--o{ homeroom_assignment : ""
  employee ||--o{ homeroom_assignment : ""
  term ||--o{ teaching_assignment : ""
  class_group ||--o{ teaching_assignment : ""
  subject ||--o{ teaching_assignment : ""
  employee ||--o{ teaching_assignment : ""
  class_group ||--o{ timetable_version : ""
  timetable_version ||--o{ timetable_slot : ""
  teaching_assignment ||--o{ timetable_slot : ""
  timetable_slot ||--o{ schedule_exception : ""
  timetable_slot |o--o{ student_attendance_session : ""
  student_attendance_session ||--o{ student_attendance_record : ""
  enrollment ||--o{ student_attendance_record : "peserta saat sesi dibuka"
  student_attendance_record ||--o{ attendance_correction : ""
  notification_event ||--o{ notification : ""
  notification ||--o{ delivery_attempt : ""
```

### B. Struktur kelas

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `grade_level` | `code`, `ordinal`, `name` | Kode dan urutan unik per sekolah |
| `program` | `code`, `name`, `status` | Program/jurusan, opsional menurut jenjang |
| `class_group` | `academicYearId`, `gradeLevelId`, `programId`, `code`, `capacity`, `mainRoomId`, `status` | Kode unik per tahun ajaran; kapasitas > 0 dan tidak bisa diturunkan di bawah jumlah siswa yang sedang ditempatkan |
| `enrollment` | `studentId`, `classGroupId`, `validFrom`, `validTo`, `status` (`ACTIVE`/`MOVED`/`ENDED`), `reason` | **Satu penempatan terbuka per siswa** (partial unique index). Pindah kelas menutup penempatan lama sehari sebelumnya (`MOVED`) dan membuat yang baru; riwayat tidak ditimpa |
| `homeroom_assignment` | `classGroupId`, `employeeId`, `validFrom`, `validTo` | **Satu wali kelas terbuka per rombel.** Mengganti wali kelas menutup yang lama sehari sebelum tanggal mulai |

### C. Mata pelajaran, penugasan, jadwal

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `subject` | `code`, `name`, `groupCode`, `status` | Mapel nonaktif tidak bisa dipakai penugasan baru |
| `teaching_assignment` | `termId`, `classGroupId`, `subjectId`, `employeeId`, `teachingRole` (`MAIN`/`ASSISTANT`), `weeklyPeriods` | Unik per semester–rombel–mapel–guru; satu guru utama per mapel per rombel. Guru hanya mengisi absensi untuk penugasannya |
| `lesson_period` | `sequence`, `startTime`, `endTime` | Bel sekolah, pilihan cepat saat menyusun jadwal. Slot menyimpan jamnya sendiri, jadi mengubah bel tidak menggeser jadwal lama |
| `timetable_version` | `termId`, `classGroupId`, `versionNo`, `status` (`DRAFT`/`PUBLISHED`/`SUPERSEDED`), `effectiveFrom`, `publishedAt` | **Paling banyak satu draf dan satu versi terbit** per rombel per semester. Draf baru menyalin versi terbit. Penerbitan ditolak bila ada benturan guru, rombel, atau ruang; versi lama menjadi `SUPERSEDED` |
| `timetable_slot` | `versionId`, `teachingAssignmentId`, `roomId`, `weekday` (1 = Senin … 7 = Minggu), `startTime`, `endTime` | Jam `HH:MM` zona waktu sekolah; mulai < selesai (CHECK) |
| `schedule_exception` | `timetableSlotId`, `exceptionDate`, `kind` (`CANCELLED`/`SUBSTITUTED`), `substituteEmployeeId`, `roomId`, `reason` | Mengubah satu pertemuan pada satu tanggal tanpa mengubah jadwal mingguan. Satu perubahan per pertemuan per tanggal; pengganti tidak boleh bentrok; tidak bisa dibuat/dihapus setelah sesi absensinya dibuka |

### D. Absensi siswa

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `student_attendance_session` | `classGroupId`, `timetableSlotId`, `teachingAssignmentId`, `sessionDate`, `kind` (`SCHEDULED`/`AD_HOC`), `reason`, `status` (`OPEN`/`CLOSED`/`CANCELLED`), `takenById`, `closedAt` | Satu sesi per pertemuan per tanggal. Sesi tambahan dibuka wali kelas dengan alasan. Pertemuan yang dibatalkan tidak bisa dibuka; bila diganti, pengisinya guru pengganti. Sesi dibatalkan tidak dihitung rekap |
| `student_attendance_record` | `sessionId`, `studentId`, `enrollmentId`, `status` (`PRESENT`/`EXCUSED`/`SICK`/`ABSENT`/`LATE`, null = belum diisi), `note`, `versionNo`, `finalizedAt` | Gabungan `session_participant` dan `student_attendance_record` pada blueprint: peserta diambil dari penempatan yang berlaku saat sesi dibuka. `versionNo` naik setiap status berubah. Guru bebas mengubah sampai akhir hari sesi (zona waktu sekolah) |
| `attendance_correction` | `recordId`, `oldStatus`, `proposedStatus`, `reason`, `requestedById`, `decision` (`PENDING`/`APPROVED`/`REJECTED`), `decidedById`, `decisionNote` | Hanya setelah batas hari. **Satu koreksi menunggu per catatan.** Diputuskan wali kelas rombel atau admin; koreksi milik sendiri diputuskan admin |

**Finalisasi dan notifikasi alpa (FR-7.3).** Status dianggap final saat sesi ditutup, saat catatan pada sesi yang sudah ditutup diubah, saat koreksi disetujui, atau saat batas hari lewat. Untuk yang terakhir, job terjadwal (tiap 10 menit) memberi `finalizedAt` pada sesi yang belum ditutup. Notifikasi alpa dikirim pada saat final itu ke akun wali dengan hubungan `VERIFIED`, masih berlaku, dan `canViewAttendance`; `sourceEventId` = `attendance.absent:<recordId>` sehingga setiap catatan hanya memicu satu notifikasi.

### Pekerjaan pegawai (FR-8.5, [ADR 0004](adr/0004-jadwal-tugas-staf.md))

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `work_shift` | `employeeId`, `title`, `startsAt`, `endsAt`, `roomId` (lokasi), `status` (`SCHEDULED`/`CANCELLED`), `note`, `cancelReason` | Tugas staf per waktu dan lokasi, diisi admin. Disimpan sebagai instan UTC, ditampilkan dalam jam sekolah. Tugas terjadwal yang bentrok untuk pegawai yang sama ditolak; selesai > mulai dan alasan wajib saat dibatalkan (CHECK). R3 menambah `work_schedule` (pola mingguan) yang menghasilkan baris ini |

### E. Komunikasi

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `announcement` | `title`, `body`, `audienceKind` (`ALL`/`STAFF`/`STUDENTS`/`GUARDIANS`/`CLASS_GROUP`/`BUILDING`/`ROLE`), `classGroupId`, `buildingId`, `audienceRole`, `status` (`SCHEDULED`/`PUBLISHED`/`WITHDRAWN`), `publishAt`, `publishedAt`, `withdrawnAt` | Kolom sasaran wajib sesuai jenis audiens (CHECK). Audiens diperiksa saat dibaca, jadi siswa yang pindah kelas tidak lagi melihat pengumuman rombel lamanya. Pengumuman terjadwal terbit saat waktunya tiba |
| `notification_event` | `sourceEventId` (unik), `eventType`, `payload` | Kejadian sumber; proses yang diulang tidak menggandakan notifikasi |
| `notification` | `eventId`, `recipientId`, `channel` (`IN_APP`/`EMAIL`/`PUSH`), `status`, `title`, `body`, `link`, `readAt` | Unik per kejadian–penerima–kanal. Terkirim ≠ dibaca |
| `delivery_attempt` | `notificationId`, `result` (`SENT`/`FAILED`/`SKIPPED`), `providerRef`, `detail` | Satu baris per percobaan per kanal; adapter email/push nanti cukup menambah baris |
| `read_receipt` | `userId`, `itemKind`, `itemId`, `readAt` | Tanda baca pengumuman per pengguna (baca ≠ persetujuan) |

### Angka beranda (FR-8.8)

Angka di beranda dihitung langsung dari tabel di atas (tanpa cache) dan dikirim bersama definisi, sumber tabel, dan waktu perhitungan (`generatedAt`). Contoh: tingkat kehadiran = (Hadir + Terlambat) ÷ catatan terisi pada sesi yang tidak dibatalkan, 7 hari terakhir.

## R2 Akademik (13 tabel)

Ditambahkan setelah keputusan D11 ([ADR 0005](adr/0005-d11-penilaian-rapor.md)): Kurikulum Merdeka, bobot komponen per mapel × tingkat × semester, nilai terlihat per penilaian yang diterbitkan, rapor disusun wali kelas dan disetujui kepala sekolah. Rincian kebutuhan di [PRD R2](prd-r2.md).

```mermaid
erDiagram
  term ||--o{ grade_scheme_version : ""
  grade_scheme_version ||--o{ grade_component : ""
  teaching_assignment ||--o{ assessment : ""
  grade_component ||--o{ assessment : ""
  assessment ||--o{ grade_entry : ""
  grade_entry ||--o{ grade_change : ""
  teaching_assignment ||--o{ learning_activity : ""
  learning_activity |o--o| assessment : "penilaian tertaut"
  learning_activity ||--o{ submission : ""
  submission ||--o{ submission_version : ""
  student ||--o{ report_card : "satu per semester"
  report_card ||--o{ report_card_subject : ""
  report_card ||--o{ report_card_version : ""
```

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `academic_calendar_event` | `title`, `category` (`SEMESTER`/`EXAM`/`HOLIDAY`/`REPORT_DAY`/`DEADLINE`/`ACTIVITY`), `startsOn`, `endsOn`, `audience` (`ALL`/`STAFF`/`STUDENTS_GUARDIANS`/`GRADE_LEVEL`), `gradeLevelId`, `location`, `description`, `status` (`DRAFT`/`PUBLISHED`/`CANCELLED`), `publishedAt` | Selesai ≥ mulai dan tingkat wajib untuk audiens tingkat (CHECK). Audiens diperiksa saat dibaca. Ujian dan libur yang beririsan ditandai saat disimpan |
| `grade_scheme_version` | `termId`, `subjectId`, `gradeLevelId`, `versionNo`, `passingScore` (KKTP, opsional), `roundingRule` (`HALF_UP_INTEGER`), `status` (`DRAFT`/`PUBLISHED`/`SUPERSEDED`) | **Paling banyak satu draf dan satu terbit** per mapel × tingkat × semester (partial unique). Terbit hanya bila bobot berjumlah 100; versi terbit tidak diubah, revisi = versi baru |
| `grade_component` | `schemeVersionId`, `code`, `name`, `weight`, `sortOrder` | Bobot 0–100 (CHECK). Kode unik per versi |
| `learning_outcome` | `subjectId`, `gradeLevelId`, `code`, `description`, `status` | Capaian pembelajaran; dipakai guru saat menulis deskripsi rapor |
| `assessment` | `teachingAssignmentId`, `componentId`, `activityId`, `title`, `assessedOn`, `status` (`DRAFT`/`PUBLISHED`), `publishedAt` | Komponen harus dari skema terbit yang berlaku; penilaian tetap menunjuk versi skema saat dibuat. Hanya penilaian terbit yang terlihat siswa/wali dan dihitung nilai akhir. Boleh terbit walau ada nilai kosong: peserta tanpa isian dicatat "belum dinilai" dan nilai akhirnya "belum lengkap" |
| `grade_entry` | `assessmentId`, `studentId`, `state` (`PENDING`/`SCORED`/`MISSING`/`EXCUSED`), `score`, `feedback`, `versionNo` | Skor wajib bila `SCORED` dan kosong untuk keadaan lain; 0–100 (CHECK). Belum dinilai ≠ nol; tidak mengumpulkan dihitung 0; tidak berlaku tidak dihitung. `versionNo` mencegah timpa-menimpa |
| `grade_change` | `gradeEntryId`, `oldState`, `oldScore`, `newState`, `newScore`, `reason`, `actorId` | Riwayat perubahan nilai yang sudah terbit; alasan wajib |
| `learning_activity` | `teachingAssignmentId`, `kind`, `title`, `instructions`, `opensAt`, `dueAt`, `allowLate`, `allowResubmit`, `acceptsSubmissions`, `status` (`DRAFT`/`PUBLISHED`/`CLOSED`/`CANCELLED`) | Tenggat > dibuka (CHECK). Setiap kegiatan dibuat bersama penilaian tertaut pada satu komponen skema |
| `submission` | `activityId`, `studentId`, `status` (`ON_TIME`/`LATE`), `submittedAt`, `latestVersionNo` | Satu per siswa per tugas |
| `submission_version` | `submissionId`, `versionNo`, `text`, `storageKey`, `originalName`, `mimeType`, `sizeBytes`, `sha256`, `late`, `idempotencyKey`, `submittedAt` | Kiriman tidak ditimpa; kunci idempoten mencegah kiriman ganda saat koneksi putus. Berkas privat, unduhan tercatat |
| `report_card` | `studentId`, `termId`, `classGroupId`, `status` (`DRAFT`/`SUBMITTED`/`RETURNED`/`PUBLISHED`), `homeroomNote`, `submittedAt`, `decidedAt`, `returnNote`, `currentVersionNo` | **Satu rapor per siswa per semester**, dibuat saat deskripsi pertama ditulis. Diajukan wali kelas hanya bila tanpa kekurangan (nilai akhir tiap mapel lengkap, deskripsi terisi); disetujui atau dikembalikan pemegang `report-cards:approve`. Revisi setelah terbit: peninjau membuka kembali dengan alasan (status dikembalikan), wali kelas mengajukan ulang, dan persetujuan berikutnya wajib beralasan |
| `report_card_subject` | `reportCardId`, `subjectId`, `highestAchievement`, `needsImprovement`, `updatedById` | Deskripsi capaian per mapel, ditulis guru mapel; terkunci setelah diajukan |
| `report_card_version` | `reportCardId`, `versionNo`, `snapshot` (JSON), `storageKey` (PDF), `sha256`, `revisionReason`, `publishedAt`, `publishedById` | **Tidak pernah diubah.** Dibuat saat disetujui: isi rapor disalin utuh sehingga rapor terbit tetap sama walau nilai sumber berubah. Versi lama tetap dapat diunduh; setiap unduhan tercatat |

**Nilai akhir.** Rata-rata nilai per komponen dikali bobot, dihitung per versi skema dari penilaian terbit, dibulatkan sekali di akhir (setengah ke atas). Tidak mengumpulkan dihitung 0; tidak berlaku dikeluarkan dari rata-rata dan bobotnya. Nilai akhir belum lengkap bila masih ada nilai belum dinilai atau komponen tanpa penilaian. Di bawah KKTP ditandai "perlu tindak lanjut". Aturan yang sama dipakai buku nilai, portal, dan rapor.

**Angka beranda R2 (E16).** Mengikuti aturan FR-8.8. Guru: kiriman belum dinilai, penilaian draf, deskripsi rapor belum diisi; wali kelas: rapor siap atau terbit dibanding peserta rombel binaan. Kurikulum: skema nilai belum terbit dan status rapor per rombel. Pimpinan: rapor menunggu persetujuan. Siswa dan wali: agenda tujuh hari, tugas belum dikumpulkan dengan tenggat tujuh hari, nilai terbit terbaru.

## R3a Pegawai (6 tabel baru + 1 kolom)

Ditambahkan untuk [PRD R3](prd-r3.md) tahap R3a dengan aturan default [ADR 0006](adr/0006-r3a-kehadiran-cuti-pegawai.md).

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `work_schedule` | `employeeId`, `title`, `weekdays` (1 = Senin … 7 = Minggu), `startTime`, `endTime`, `roomId`, `validFrom`, `validTo` | Pola mingguan berversi: mengganti = mengakhiri pola lama (`validTo`) lalu membuat yang baru. Jam selesai > mulai; hari 1–7 dan tidak kosong (CHECK) |
| `work_shift` (+`scheduleId`) | kolom R1 + `scheduleId` | Tugas yang dibuat dari pola menyimpan tautan ke pola; unik per pola dan jam mulai, sehingga pembuatan ulang tidak menggandakan. Libur sekolah, cuti disetujui, dan bentrok dilewati |
| `staff_attendance_event` | `employeeId`, `kind` (`CHECK_IN`/`CHECK_OUT`), `eventAt`, `source` (`WEB`/`ADMIN`), `idempotencyKey`, `createdById` | Kejadian mentah, tidak pernah diubah. Unik per pegawai dan kunci idempoten |
| `staff_attendance_record` | `employeeId`, `workDate`, `status` (`PENDING`/`PRESENT`/`LATE`/`LEAVE`/`ABSENT`), `checkInAt`, `checkOutAt`, `expectedStartAt`, `lateMinutes`, `leaveRequestId`, `corrected`, `finalizedAt` | Satu hasil per pegawai per hari, dihitung dari kejadian, tugas pertama hari itu (acuan terlambat, toleransi 10 menit), dan cuti disetujui. Hari lewat dengan tugas tanpa masuk dan tanpa cuti difinalisasi menjadi alpa |
| `staff_attendance_correction` | `employeeId`, `workDate`, `proposedCheckIn/Out`, `reason`, `oldStatus/CheckIn/CheckOut`, `newStatus`, `decision`, `decidedById`, `decisionNote` | Satu koreksi menunggu per pegawai per tanggal (partial unique). Pengaju tidak memutuskan koreksinya sendiri; kejadian mentah tetap |
| `leave_type` | `code`, `name`, `annualQuotaDays` (kosong = tanpa kuota), `isActive` | Kode unik per sekolah |
| `leave_request` | `employeeId`, `leaveTypeId`, `academicYearId`, `startDate`, `endDate`, `days`, `reason`, `status` (`PENDING`/`APPROVED`/`REJECTED`/`CANCELLED`), keputusan dan pembatalan | `days` = hari kerja pegawai di luar libur sekolah. Tidak boleh tumpang tindih dengan pengajuan menunggu/disetujui; tidak boleh melebihi kuota tahun ajaran. Disetujui → kehadiran hari itu menjadi cuti/izin |

**Angka beranda R3a (E20).** Pegawai: kehadiran hari ini, sisa cuti tahunan, pengajuan menunggu. Pimpinan: cuti menunggu persetujuan, pegawai bertugas yang belum masuk/terlambat hari ini. Admin: koreksi kehadiran menunggu.

## R3b Layanan sekolah (17 tabel baru + 1 kolom)

Ditambahkan untuk [PRD R3](prd-r3.md) tahap R3b dengan aturan default [ADR 0007](adr/0007-r3b-layanan-sekolah.md).

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `library_policy` | `borrowerKind` (`STUDENT`/`EMPLOYEE`), `maxLoans`, `loanDays`, `maxRenewals`, `finePerDay` | Satu per jenis peminjam per sekolah; nilai positif (CHECK). Nilainya disalin ke setiap pinjaman |
| `catalog_item` | `title`, `author`, `publisher`, `publishedYear`, `isbn`, `category`, `status` (`ACTIVE`/`WITHDRAWN`) | ISBN ganda diperingatkan, tidak ditolak. Tidak dihapus; ditarik |
| `book_copy` | `catalogItemId`, `barcode`, `location`, `condition` (`GOOD`/`DAMAGED`/`LOST`), `status` (`AVAILABLE`/`WITHDRAWN`) | Barcode unik per sekolah. "Dipinjam" diturunkan dari pinjaman aktif |
| `loan` | `copyId`, `borrowerPersonId`, `borrowerKind`, `borrowedAt`, `dueOn`, `renewals`, salinan kebijakan (`loanDays/maxRenewals/finePerDaySnapshot`), `returnedAt`, `returnCondition`, `lentById`, `returnedById` | **Satu pinjaman aktif per eksemplar** (unik parsial `returnedAt IS NULL`). Kuota dihitung dengan kunci baris orang |
| `library_fine` | `loanId` (unik), `lateDays`, `amount`, `status` (`UNPAID`/`PAID`/`WAIVED`), `settledById`, `note` | Dibuat saat pengembalian terlambat: hari terlambat × denda per hari saat dipinjam |
| `room` (+`bookable`) | kolom R0 + `bookable` | Hanya ruang yang ditandai yang dapat dipesan |
| `room_booking` | `roomId`, `requestedById`, `title`, `participants`, `startsAt`, `endsAt`, `status` (`PENDING`/`APPROVED`/`REJECTED`/`CANCELLED`), keputusan | Selesai > mulai (CHECK). Benturan dengan pemesanan disetujui, penutupan, dan pelajaran terbit diperiksa saat diajukan dan ulang saat disetujui dengan kunci baris ruang |
| `room_block` | `roomId`, `startsAt`, `endsAt` (kosong = sampai tiket ditutup), `reason`, `ticketId` (unik) | Penutupan ruang manual atau dari tiket "ruang tidak aman" |
| `asset` | `assetTag`, `name`, `category`, `roomId`, `condition`, `status`, `serialNumber`, `acquiredOn`, `note` | Tag unik per sekolah; tidak dihapus |
| `asset_movement` | `assetId`, `fromRoomId`, `toRoomId`, `movedAt`, `movedById`, `note` | Riwayat lokasi, tidak diubah |
| `maintenance_ticket` | `ticketNo`, `roomId`, `assetId`, `title`, `description`, `roomUnsafe`, `priority`, `status`, `reportedById`, `assigneeEmployeeId`, `resolvedAt`, `closedAt` | Nomor unik per sekolah (`TKT-tahun-urut`). Petugas dicatat di tiket (menggantikan `work_order`) |
| `ticket_event` | `ticketId`, `actorId`, `action`, `fromStatus`, `toStatus`, `note`, `occurredAt` | Linimasa, tidak diubah |
| `extracurricular` | `academicYearId`, `code`, `name`, `category`, `description`, `scheduleText`, `roomId`, `capacity`, `status` (`DRAFT`/`OPEN`/`CLOSED`) | Kode unik per tahun ajaran; kapasitas > 0. Pengganti `activity` blueprint agar tidak tertukar dengan tugas belajar R2 |
| `extracurricular_coach` | `extracurricularId`, `employeeId` | Pembina hanya mengakses ekskul yang ditugaskan |
| `extracurricular_member` | `extracurricularId`, `studentId`, `status` (`APPLIED`/`ACCEPTED`/`WAITLISTED`/`REJECTED`/`WITHDRAWN`), keputusan | **Satu pendaftaran aktif per siswa per ekskul** (unik parsial). Penerimaan dijaga kapasitas dengan kunci baris ekskul; daftar tunggu naik otomatis |
| `extracurricular_session` | `extracurricularId`, `date`, `startTime`, `endTime`, `topic` | Unik per ekskul, tanggal, jam mulai |
| `extracurricular_attendance` | `sessionId`, `studentId`, `status` (`PRESENT`/`EXCUSED`/`ABSENT`) | Satu per peserta per sesi; terpisah dari absensi kelas |

**Tambahan R3b lanjutan (4 tabel + 1 kolom).**

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `reservation` | `catalogItemId`, `borrowerPersonId`, `borrowerKind`, `status` (`WAITING`/`READY`/`FULFILLED`/`CANCELLED`/`EXPIRED`), `queuedAt`, `copyId`, `holdUntil`, `loanId` | Satu reservasi aktif per peminjam per judul; satu eksemplar disimpan untuk paling banyak satu reservasi (unik parsial). Kedaluwarsa memindahkan eksemplar ke antrean berikutnya |
| `digital_resource` | `title`, `audience` (`ALL`/`STAFF`/`STUDENTS`), `rightsNote`, `catalogItemId`, `fileName`, `mimeType`, `sizeBytes`, `sha256`, `storageKey`, `isActive` | File privat; unduh lewat API setelah audiens diperiksa |
| `maintenance_plan` | `assetId`, `title`, `checklist`, `intervalDays` (1–3650), `nextDueOn`, `assigneeEmployeeId`, `isActive`, `postponeReason` | Satu tiket terbuka per rencana (unik parsial di `maintenance_ticket.planId`) |
| `ticket_material` | `ticketId`, `name`, `quantity` (> 0), `unit`, `unitCost` (rupiah, ≥ 0), `recordedById` | Biaya referensi, bukan transaksi keuangan |
| `maintenance_ticket` (+`planId`) | tiket yang dibuat dari rencana | Penutupan tiket menggeser `nextDueOn` rencana |

**Angka beranda R3b (E25).** Staf/admin: pinjaman terlambat, tiket terbuka (prioritas tinggi). Admin: pemesanan ruang menunggu. Petugas: tiket yang ditugaskan. Pembina/kurikulum: pendaftar ekskul menunggu. Peminjam: buku yang sedang dipinjam.

**Tambahan lampiran cuti dan ekskul lanjutan (3 tabel + 3 kolom).**

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `leave_type` (+`requiresAttachment`) | kolom R3a + penanda wajib lampiran | Pengajuan jenis ini tidak dapat disetujui tanpa lampiran |
| `leave_attachment` | `leaveRequestId`, `fileName`, `mimeType`, `sizeBytes`, `sha256`, `storageKey`, `uploadedById` | Maks. 3 per pengajuan, hanya selama menunggu; file privat |
| `extracurricular` (+`requiresConsent`), `extracurricular_member` (+`consentStatus`) | `NOT_REQUIRED`/`PENDING`/`GIVEN`/`DECLINED`/`REVOKED` | Pendaftar dengan persetujuan menunggu tidak dapat diterima |
| `guardian_consent` | `memberId`, `guardianId`, `decision` (`GIVEN`/`DECLINED`/`REVOKED`), `note`, `decidedAt` | Riwayat keputusan wali, tidak diubah |
| `achievement` | `studentId`, `extracurricularId`, `title`, `level`, `result`, `organizer`, `eventDate`, `status` (`SUBMITTED`/`VERIFIED`/`REJECTED`), verifikasi, bukti (`proof*`) | Wali hanya melihat yang terverifikasi; bukti file privat |

**Tambahan pemesanan berulang dan garansi aset (1 tabel + 5 kolom).**

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `room_booking` (+`category`, `seriesId`) | `GENERAL`/`ACADEMIC`; seri mingguan berbagi `seriesId` | Akademik menggeser pemesanan umum yang disetujui saat disetujui; seri maks. 26 pekan |
| `asset` (+`warrantyUntil`, `vendor`, `purchasePrice`) | tanggal garansi, pemasok, harga perolehan (≥ 0) | Pengingat sekali per aset per tanggal garansi (≤ 30 hari) |
| `asset_document` | `assetId`, `title`, `fileName`, `mimeType`, `sizeBytes`, `sha256`, `storageKey`, `uploadedById` | File privat, maks. 20 per aset |

## R3d-1 Kantin dan antar-jemput (19 tabel baru)

Ditambahkan untuk [PRD R3d](prd-r3d.md) dengan aturan default [ADR 0011](adr/0011-r3d-kantin-transportasi.md). Peran baru `CANTEEN` (Kantin). Izin baru `canteen:manage|operate`, `transport:manage|read`. Belum ada data pembayaran (R3d-2).

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `canteen_tenant` | `name`, `code` (unik per sekolah, awalan nomor pesanan), `location`, kontak, `contractFrom`, `contractUntil`, `isActive` | Tidak dihapus. Akun kantinnya hanya berlaku dalam masa kerja sama |
| `canteen_tenant_member` | `tenantId`, `personId` (unik), `isActive`, `createdById` | Pengelola kios di luar data pegawai; akunnya berperan `CANTEEN` |
| `menu_item` | `tenantId`, `name` (unik per tenant), `category` (`FOOD`/`DRINK`/`SNACK`), `description`, `allergens` (kode teks), `price`, `photoKey`/`photoMime` (foto opsional), `status` (`PENDING`/`APPROVED`/`REJECTED`/`HIDDEN`), keputusan, `version` | Item baru dari kantin menunggu persetujuan koordinator |
| `menu_price_version` | `menuItemId`, `price`, `validFrom`, `createdById` | Riwayat harga; hanya ditambah |
| `menu_sold_out` | `menuItemId`, `date` (unik bersama) | Tanpa baris = tersedia pada tanggal itu |
| `canteen_pickup_window` | `name` (unik per sekolah), `orderCutoff`, `pickupStart`, `pickupEnd` ("HH:MM"), `isActive` | Hanya hari sekolah |
| `canteen_order` | `tenantId`, `studentId`, `orderedById`, `date`, `windowId`, `seq` (unik per tenant per tanggal), `status` (`PLACED`/`READY`/`PICKED_UP`/`CANCELLED`/`NOT_PICKED_UP`), `total`, `idempotencyKey` (unik per pemesan), pembatalan, waktu siap/diambil | Satu pesanan aktif per siswa per jendela per tenant. Lewat jendela → tidak diambil. Dihapus setelah 365 hari |
| `canteen_order_line` | `orderId`, `menuItemId`, `name`, `unitPrice`, `quantity` | Nama dan harga saat dipesan; maks. 5 item per pesanan |
| `school_vehicle` | `vehicleId` (unik, ke `vehicle` R4b), `label`, `seatCapacity`, `assetId` (opsional, unik), `outOfService`, `serviceNote`, `isActive` | Tidak layak bila ditandai manual atau ada tiket perbaikan terbuka pada asetnya |
| `transport_stop` | `name` (unik per sekolah), `landmark`, `isActive` | Titik bersama, bukan alamat rumah |
| `transport_route` | `code` (unik per sekolah), `name`, `defaultVehicleId`, `driverName`, `driverPhone`, `driverEmployeeId` (pengemudi pegawai, opsional), `isActive` | Kapasitas pendaftaran dari kursi kendaraan bawaan |
| `transport_route_version` | `routeId`, `versionNo`, `effectiveFrom` (unik per rute) | Tidak diubah setelah dipakai perjalanan; versi baru berlaku mulai tanggal tertentu |
| `transport_route_stop` | `versionId`, `stopId`, `stopOrder`, `morningTime`, `afternoonTime` | Urutan dan perkiraan waktu per versi |
| `transport_route_staff` | `routeId`, `employeeId`, `validFrom`, `validUntil` | Pendamping; satu pegawai tidak boleh punya penugasan yang tanggalnya tumpang tindih |
| `transport_enrollment` | `studentId`, `routeId`, `pickupStopId`, `dropoffStopId`, `direction` (`MORNING`/`AFTERNOON`/`BOTH`), `weekdays`, `startDate`, `endDate`, `status` (`APPLIED`/`ACCEPTED`/`WAITLISTED`/`REJECTED`/`ENDED`/`CANCELLED`), `handover`, `replacesId`, keputusan, `version` | Diajukan wali terverifikasi. Kursi dijaga dengan kunci baris rute; penuh → daftar tunggu |
| `transport_skip` | `studentId`, `date`, `direction` (unik bersama) | Tidak ikut; batas 06:00 (pagi) dan 12:00 (pulang) |
| `transport_trip` | `routeId`, `versionId`, `date`, `direction` (unik bersama), `vehicleId`, `driverName`, `driverEmployeeId`, `escortEmployeeId`, `status` (`SCHEDULED`/`DEPARTED`/`COMPLETED`/`CANCELLED`), `delayMinutes`, waktu berangkat/selesai, `overdueNotifiedAt`, `version` | Dibuat job 18:00 untuk hari sekolah berikutnya. Selesai ditolak selama ada siswa naik/dijadwalkan. Disimpan sampai akhir tahun ajaran berikutnya |
| `transport_trip_rider` | `tripId`, `studentId` (unik bersama), `enrollmentId`, `stopId`, `status` (`SCHEDULED`/`BOARDED`/`ALIGHTED`/`NOT_BOARDED`/`SKIPPED`/`REMOVED`), `notBoardedReason`, `handover`, `handoverTo`, waktu naik/turun, `changeReason`, `version` | Snapshot manifest; perubahan setelah dibuat wajib alasan |
| `transport_boarding_event` | `riderId`, `kind` (`BOARDED`/`ALIGHTED`/`NOT_BOARDED`/`CORRECTED`), `stopId`, `occurredAt` (perangkat), `receivedAt`, `actorId`, `clientKey` (unik), status lama/baru, `note` | Hanya ditambah; `clientKey` membuat kiriman ulang dari antrean offline tidak tergandakan |

### Lanjutan R3d-1 dan R4b (4 tabel baru + 6 kolom, 8 Desember 2026)

| Tabel / kolom | Kolom utama | Aturan |
| --- | --- | --- |
| `canteen_daily_recap` | `tenantId`, `date` (unik bersama), `orders`, `pickedUp`, `notPickedUp`, `cancelled`, `valuePickedUp`, `items` (JSON nama + jumlah) | Ditulis saat pesanan > 365 hari dihapus, di transaksi yang sama; rekap kantin menjumlahkannya dengan pesanan tersimpan |
| `transport_daily_recap` | `routeId`, `routeCode`, `date`, `direction` (unik bersama), `status`, `riders`, `boarded`, `alighted`, `notBoarded`, `skipped`, `overdue` | Ditulis saat perjalanan lama dihapus (retensi tahun ajaran) |
| `transport_notice_mute` | `userId` + `studentId` (kunci) | Wali mematikan notifikasi naik/turun rutin untuk satu anak (FR-41.1) |
| `transport_stop_proposal` | `studentId`, `proposedById`, `name`, `landmark`, `note`, `status` (`PENDING`/`APPROVED`/`REJECTED`), `decisionNote`, `stopId`, keputusan | Usulan halte dari wali (FR-39.5); maks. 3 menunggu per wali |
| `transport_trip.driverEmployeeId`, `transport_route.driverEmployeeId` | pegawai | Pengemudi berakun hanya membaca manifest |
| `menu_item.photoKey`, `photoMime` | file privat | Foto menu JPG/PNG ≤ 2 MB |
| `security_incident_party.guardiansNotifiedAt`, `guardiansNotifiedById`, `guardiansNotice` | pemberitahuan wali | Sekali per pihak siswa |
| `staff_attendance_event.workDate` | tanggal hari kerja | Diisi dari waktu kejadian; pulang jaga malam setelah tengah malam ikut hari mulai tugas (FR-35.1). `work_schedule` kini menerima jam selesai ≤ jam mulai (selesai keesokan hari) |

## R4a Keamanan kampus (5 tabel baru + 1 kolom)

Ditambahkan untuk [PRD R4a](prd-r4a.md) dengan aturan default [ADR 0009](adr/0009-r4a-keamanan-dasar.md). Peran baru `SECURITY` (Keamanan).

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `security_post` | `roomId` (unik), `isActive` | Ruang yang ditandai sebagai pos; menjaga gedung ruang itu. Petugas bertugas lewat `work_shift` dengan `roomId` = ruang pos yang sedang berlangsung |
| `visitor` | `fullName`, `organization`, `phone`, `anonymizedAt` | Data diri minimum; disamarkan 12 bulan setelah kunjungan terakhir |
| `visit` | `visitorId`, `hostEmployeeId`, `purpose`, `buildingId`, `roomId`, `plannedStart`, `plannedEnd`, `status` (`SCHEDULED`/`INSIDE`/`COMPLETED`/`CANCELLED`/`NO_SHOW`), `badgeNo`, `idChecked`, check-in/out (waktu, petugas, pos), `arrivalNotifiedAt`, `overdueNotifiedAt` | Tidak dihapus. Perubahan status memakai kondisi status lama sehingga dua petugas tidak memproses kunjungan yang sama. Pengingat masing-masing sekali |
| `student_exit_permit` | `studentId`, `permitDate`, `plannedTime`, `reasonCategory`, `reasonNote`, `requestedById`, penjemput (`pickupGuardianId` atau `pickupName` + `pickupRelation`), `exitPostId`, `status` (`SUBMITTED`/`APPROVED`/`REJECTED`/`CANCELLED`/`RELEASED`/`NEEDS_REVIEW`/`EXPIRED`), keputusan, `reviewNote`, `version` | Berlaku satu hari; satu izin berjalan per siswa per tanggal. Keputusan memakai `version` (optimistic lock). Penjemput wali harus tautan terverifikasi dengan `canPickUp` |
| `student_release_event` | `permitId` (unik), `guardUserId`, `postId`, `pickupDescription`, `releasedAt` | Satu pelepasan per izin |
| `student_guardian` (+`canPickUp`) | boleh menjemput | Terpisah dari hak portal. Default saat menautkan: ya untuk Ayah/Ibu; migrasi memberi hak jemput ke tautan Ayah/Ibu yang ada |

## R4b Insiden keamanan dan kendaraan (7 tabel baru)

Ditambahkan untuk [PRD R4b](prd-r4b.md) dengan aturan default [ADR 0010](adr/0010-r4b-insiden-kendaraan.md). Izin baru `security-incidents:report|manage|read`, `parking:manage`, `vehicles:register`, `security-reports:read|export`.

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `security_incident` | `incidentNo` (unik per sekolah, `INS-YYYY-NNNN`), `category`, `level` (`LOW`/`MEDIUM`/`HIGH`/`EMERGENCY`), `status` (`REPORTED`/`TRIAGED`/`IN_PROGRESS`/`RESOLVED`/`REOPENED`), `occurredAt`, `buildingId`, `roomId`, `locationNote`, `title`, `description`, `initialAction`, `reportedById`, `handlerUserId`, `referral`, `resolutionSummary`, `triageDueAt`, `triagedAt`, `resolvedAt`, `triageOverdueNotifiedAt`, `maintenanceTicketId` (unik), `version` | Tidak dihapus. Perubahan status memakai `version` (409 bila berbeda). Target triase: darurat/tinggi 15 menit, sedang 1 hari sekolah, rendah 3 hari sekolah. Bertanda `referral`: uraian, bukti, dan pihak hanya untuk pelapor, koordinator, dan kepala sekolah |
| `security_incident_event` | `incidentId`, `action`, `fromStatus`, `toStatus`, `note`, `actorId`, `occurredAt` | Jejak setiap perubahan; hanya ditambah |
| `security_incident_party` | `incidentId`, `kind` (`STUDENT`/`EMPLOYEE`/`VISITOR`/`OTHER`), `studentId`/`employeeId`/`visitId` atau `name`, `role` (`VICTIM`/`SUSPECT`/`WITNESS`/`INVOLVED`), `note` | Hanya terlihat oleh yang boleh membaca uraian |
| `security_incident_attachment` | `incidentId`, `fileName`, `mimeType`, `sizeBytes`, `sha256`, `storageKey`, `uploadedById` | File privat, maks. 5 per insiden, 5 MB; setiap unduhan diaudit |
| `parking_area` | `buildingId`, `name` (unik per gedung), `capacity`, `isActive` | Keterisian dihitung dari kendaraan berstatus di dalam (perkiraan) |
| `vehicle` | `plate`, `plateNormalized` (unik per sekolah), `type`, `ownerEmployeeId`, `anonymizedAt` | Kendaraan pegawai maks. 5 per orang, dilepas saat pegawai nonaktif. Pencarian petugas hanya menampilkan nama pemilik dan jenis |
| `vehicle_visit` | `vehicleId`, `visitId`, `category` (`GUEST`/`VENDOR`/`OTHER`), `purpose`, `driverName`, `buildingId`, `parkingAreaId`, `status` (`INSIDE`/`EXITED`), masuk/keluar (waktu, petugas, pos), `notExitedAt` | Kendaraan pegawai terdaftar tidak dicatat harian. Satu kunjungan berjalan per kendaraan. Masih di dalam setelah shift pos terakhir hari itu → `notExitedAt` + notifikasi sekali. Nomor polisi dan nama pengemudi disamarkan sesuai retensi tamu (12 bulan) tanpa menghapus baris |

## R4d Keselamatan siswa, UKS, dan konseling (16 tabel baru)

Ditambahkan untuk [PRD R4d](prd-r4d.md) dengan aturan default [ADR 0012](adr/0012-r4d-keselamatan-siswa.md) (migrasi `20261208120000_r4d_keselamatan_siswa`). Peran baru `COUNSELOR` dan `HEALTH`; izin baru `safety:report|triage|oversee|settings`, `sos:send|respond`, `health:record`, `counseling:request|manage`. Isi laporan, kasus, kunjungan UKS, dan catatan konseling tidak pernah dihapus atau diekspor sampai retensi D18 diputuskan.

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `safety_setting` | `schoolId` (PK), `sosEnabled`, `helpContacts`, `updatedById` | Satu baris per sekolah. SOS awalnya mati; menyalakannya wajib nomor bantuan. Hanya Admin |
| `safety_report` | `reportNo` (unik per sekolah, `LK-YYYY-NNNN`), `category`, `narrative`, `whenText`, `placeText`, `dangerNow`, `identityMode` (`SHOWN`/`HIDDEN`), `contactMode`, `reporterUserId`, `reporterRole`, `studentId`, `status` (`RECEIVED`/`OUT_OF_SCOPE`/`CASE_OPENED`), `urgency`, `triageNote`, `outOfScopeReason`, `triagedById`, `triagedAt`, `triageDueAt`, `overdueNotifiedAt`, `infoRequestedAt`, `idempotencyKey` (unik per pelapor), `version` | Pelapor melihat status ringkas (diterima, ditangani, perlu informasi, selesai), tidak melihat urgensi atau catatan triase. Target triase 15 menit (bahaya sekarang) atau 1 hari sekolah; lewat target → notifikasi sekali |
| `safety_report_mention` | `reportId`, `employeeId` (PK gabungan) | Pegawai yang disebut dikecualikan dari notifikasi, antrean, tim, dan pengawasan |
| `safety_message` | `reportId`, `fromReporter`, `authorId`, `body`, `requestsInfo` | Satu-satunya jalur percakapan dengan pelapor. `requestsInfo` mengisi `safety_report.infoRequestedAt`; balasan pelapor mengosongkannya |
| `safety_attachment` | `reportId`, `fileName`, `mimeType`, `sizeBytes`, `sha256`, `storageKey` | JPG/PNG/PDF, maks. 5 MB, 5 per laporan, file privat. Diunggah terpisah dari laporan. Setiap pembukaan diaudit |
| `safety_case` | `reportId` (unik), `urgency`, `status` (`ASSIGNED`/`IN_PROGRESS`/`MONITORING`/`CLOSED`), `ownerUserId`, `closeSummary`, `openedAt`, `closedAt`, `guardiansNotifiedAt`, `version` | Akses per catatan: penanggung jawab, anggota aktif, atau akses darurat berlaku; selain itu 404. Selesai ditolak bila ada tugas terbuka. Wali diberi tahu sekali per kasus |
| `safety_case_member` | `caseId`, `userId`, `roleLabel`, `addedById`, `startAt`, `endAt`, `endedById` | Pegawai yang disebut ditolak. Akses berakhir saat `endAt` diisi |
| `safety_case_event` | `caseId`, `kind` (fakta, observasi, tindakan, kontak, rujukan, keputusan, koreksi, sistem), `content`, `correctsId`, `actorId` | Hanya ditambah. Koreksi menautkan catatan lama. Peristiwa SISTEM untuk triase, perubahan tim, status, dan akses darurat |
| `safety_case_task` | `caseId`, `title`, `assigneeUserId`, `dueDate`, `doneAt`, `doneById`, `createdById` | Penerima tugas harus punya akses kasus. Tugas lewat tenggat dihitung di beranda |
| `safety_access_grant` | `caseId`, `userId`, `reason`, `expiresAt` | Manajemen, alasan wajib, 60 menit, baca saja. Penanggung jawab diberi tahu; diaudit |
| `emergency_request` | `requestNo` (`SOS-YYYY-NNNN`), `requesterUserId`, `kind` (`MEDICAL`/`DANGER`/`OTHER`), `buildingId`/`placeText`, `note`, `drill`, `status` (`SENT`/`ACKNOWLEDGED`/`RESPONDING`/`RESOLVED`/`CANCELLED`), waktu diakui/ditangani/ditutup, `acknowledgedById`, `closedById`, `outcome`, `cancelRequestedAt`, `escalatedAt`, `idempotencyKey`, `version` | Satu SOS aktif per pengirim. Belum diakui 120 detik → eskalasi sekali. Latihan tidak masuk statistik |
| `emergency_event` | `requestId`, `action`, `note`, `actorId` | Jejak kirim, diakui, ditangani, minta batal, eskalasi, selesai |
| `health_visit` | `studentId`, `arrivedAt`, `complaint`, `complaintNote`, `actionNote`, `outcome` (`BACK_TO_CLASS`/`REST`/`SENT_HOME`/`REFERRED`), `referralTarget`, `leftAt`, `recordedById`, `closedById`, `guardianNotifiedAt`, `version` | Hanya peran UKS. Satu kunjungan terbuka per siswa. Notifikasi wali tanpa keluhan atau tindakan |
| `counseling_request` | `studentId`, `requesterUserId`, `requesterRole`, `topic`, `note`, `preferredText`, `status` (`REQUESTED`/`SCHEDULED`/`DONE`/`DECLINED`/`CANCELLED`), `counselorUserId`, `declineReason`, `safetyCaseId`, `version` | `note` hanya untuk konselor. Satu permintaan menunggu per pengaju dan siswa |
| `counseling_appointment` | `requestId`, `counselorUserId`, `startsAt`, `endsAt`, `roomId`, `status` (`SCHEDULED`/`DONE`/`NO_SHOW`/`CANCELLED`), `cancelReason` | Tidak boleh bentrok dengan janji konselor yang sama atau ruang yang sama. Tidak hadir/batal mengembalikan permintaan ke antrean |
| `counseling_note` | `appointmentId`, `versionNo` (unik per janji), `content`, `authorId` | Berversi; hanya konselor janji itu. Setiap pembukaan diaudit |

## R3c Keuangan (16 tabel baru)

Ditambahkan untuk [PRD R3c](prd-r3c.md) dengan keputusan D5 di [ADR 0013](adr/0013-d5-keuangan-manual.md) (migrasi `20261209090000_r3c_keuangan`). Izin baru `finance:read|manage|approve`: Admin dan Staf TU `read+manage`, kepala sekolah (`MANAGEMENT`) `read+approve`. Semua nominal rupiah bulat (`Int`). Tagihan, pembayaran, dan alokasi tidak pernah dihapus; koreksi lewat penyesuaian, pelepasan alokasi, atau pembatalan yang disetujui. Wali melihat data keuangan anak hanya bila `student_guardian.canViewFinance` bernilai benar.

| Tabel | Kolom utama | Aturan |
| --- | --- | --- |
| `fee_item` | `code` (unik per sekolah), `name`, `category` (`TUITION`/`REGISTRATION`/`ACTIVITY`/`EXAM`/`TRANSPORT`/`OTHER`), `description`, `isActive` | Jenis biaya. Tidak dihapus; dinonaktifkan |
| `fee_plan_version` | `feeItemId`, `academicYearId`, `name`, `frequency` (`ONCE`/`MONTHLY`/`SEMESTER`), `amount`, `gradeLevelIds` (kosong = semua tingkat), `isActive`, `retiredAt`, `retiredById`, `createdById` | Tidak diubah setelah dibuat. Tarif baru = rencana baru, yang lama dihentikan |
| `billing_batch` | `planId`, `period` (`YYYY-MM`/`S1`/`S2`/`ONCE`), `dueDate`, `invoiceCount`, `totalAmount`, `createdById` | Satu penerbitan massal; jumlah dicocokkan dengan pratinjau |
| `fee_assessment` | `planId`, `studentId`, `period` (unik bersama), `amount`, `invoiceId` (unik) | Mencegah tagihan ganda. Dihapus saat tagihannya dibatalkan agar periode itu dapat ditagih ulang |
| `discount_grant` | `studentId`, `feeItemId` (kosong = semua), `kind` (`PERCENT`/`FIXED`), `value`, `validFrom`, `validTo`, `reason`, `status` (`PENDING`/`APPROVED`/`REJECTED`/`REVOKED`), keputusan, pencabutan | Persen ≤ 100. Berlaku setelah disetujui kepala sekolah, hanya pada tagihan yang terbit sesudahnya. Persen dijumlah (maks. 100%) lalu nominal tetap |
| `invoice` | `number` (unik per sekolah, `TG-YYYY-NNNNN`), `studentId`, `batchId`, `title`, `period`, `issuedAt`, `dueDate`, `status` (`ISSUED`/`PARTIAL`/`PAID`/`CANCELLED`), `total`, `reduction`, `paid`, `cancelledAt`, `version` | CHECK `paid + reduction ≤ total`. `paid` dan `reduction` dihitung ulang dari alokasi aktif dan pengurangan disetujui |
| `invoice_line` | `invoiceId`, `feeItemId`, `description`, `quantity`, `unitPrice`, `discount`, `lineTotal`, `discountGrantIds` | CHECK `lineTotal = quantity × unitPrice − discount` |
| `invoice_adjustment` | `invoiceId`, `kind` (`REDUCTION`/`CANCELLATION`), `amount`, `reason`, `status`, peminta, pemutus, `decisionNote` | Satu pengajuan menunggu per tagihan. Pengaju tidak dapat memutuskan |
| `payment` | `number` (`KW-YYYY-NNNNN`, diisi saat terkonfirmasi), `studentId`, `channel` (`CASH`/`BANK_TRANSFER`), `source` (`STAFF`/`GUARDIAN`/`STATEMENT`), `status` (`PENDING`/`CONFIRMED`/`REJECTED`/`VOIDED`), `amount`, `paidOn`, `externalRef`, `payerName`, `note`, `preferredInvoiceId`, bukti (`proofKey`/`proofMime`/`proofName`), `submittedById`, `idempotencyKey` (unik per pengirim), konfirmasi, penolakan, pengajuan dan keputusan pembatalan | Konfirmasi wali menunggu verifikasi dan tidak dihitung sebagai dana diterima. Bukti JPG/PNG/PDF ≤ 5 MB, file privat, pembukaan diaudit |
| `payment_allocation` | `paymentId`, `invoiceId`, `amount`, `releasedAt`, `releasedReason` | Tagihan pilihan lalu jatuh tempo paling awal, di bawah kunci baris siswa. Dilepas (tidak dihapus) saat tagihan atau pembayaran dibatalkan |
| `refund` | `paymentId`, `amount`, `reason`, `method`, `status` (`PENDING`/`APPROVED`/`REJECTED`/`PAID`), keputusan, `paidOn`, `paidRef`, `paidById` | Hanya dari saldo satu pembayaran. Pembayaran yang punya refund tidak dapat dibatalkan |
| `bank_statement` | `fileName`, `lineCount`, `skippedCount`, `importedById`, `importedAt` | Satu impor CSV mutasi |
| `reconciliation_match` | `statementId`, `txDate`, `description`, `amount`, `sourceRef`, `fingerprint` (unik per sekolah), `status` (`UNMATCHED`/`AMOUNT_DIFF`/`DUPLICATE`/`MATCHED`/`IGNORED`), `paymentId`, `auto`, `note`, pemutus | Baris yang sama tidak diimpor ulang. Cocok otomatis lewat referensi atau nominal sama ±3 hari dengan satu kandidat |
| `finance_period_close` | `period` (`YYYY-MM`, unik per sekolah), `note`, `closedById`, `closedAt` | Kepala sekolah; hanya bulan yang sudah berakhir dan tanpa konfirmasi menunggu. Pembayaran, refund, dan pembatalan bertanggal di dalamnya ditolak |
| `finance_setting` | `schoolId` (PK), `bankName`, `accountNumber`, `accountHolder`, `instructions`, `reminderDaysBefore` (0–30, bawaan 3) | Petunjuk bayar di portal wali. Job `finance-reminders` (60 menit) mengirim pengingat sekali sebelum dan sekali setelah jatuh tempo |
| `finance_sequence` | `schoolId`, `kind` (`TG`/`KW`), `year` (PK gabungan), `last` | Penomoran tagihan dan kuitansi tanpa celah per tahun |

## R3d-2 Pembayaran kantin dan antar-jemput (4 tabel baru + 9 kolom)

Ditambahkan untuk [PRD R3d](prd-r3d.md) bagian 5 dengan keputusan di [ADR 0014](adr/0014-r3d2-saldo-kantin-tagihan-antar-jemput.md) (migrasi `20261209150000_r3d2_pembayaran`). Saldo kantin adalah uang wali yang dititipkan, terpisah dari saldo lebih bayar tagihan: isi saldo tidak pernah dialokasikan ke tagihan.

| Tabel / kolom | Kolom utama | Aturan |
| --- | --- | --- |
| `payment.purpose` | `INVOICE` (bawaan) / `CANTEEN_TOPUP` | Isi saldo minimal Rp10.000, tetap mendapat nomor kuitansi, menambah saldo kantin saat terkonfirmasi. Refund isi saldo ≤ min(sisa pembayaran, saldo kantin); pembatalan isi saldo butuh saldo yang cukup |
| `canteen_wallet` | `studentId` (PK), `balance`, `dailyLimit` | CHECK `balance ≥ 0`, `dailyLimit > 0`. Diubah hanya lewat `UPDATE … balance + x ≥ 0` di bawah kunci baris siswa. Batas harian hanya untuk pesanan yang dibuat siswa sendiri |
| `canteen_wallet_entry` | `studentId`, `kind` (`TOPUP`/`ORDER`/`ORDER_RETURN`/`REFUND`/`REFUND_RETURN`/`VOID`), `amount` (≠ 0, bertanda), `balanceAfter` (≥ 0), `orderId`, `paymentId`, `refundId`, `note`, `createdById` | Buku besar saldo; tidak diubah atau dihapus. Refund memotong saat diajukan dan mengembalikan bila ditolak |
| `canteen_order.paymentMethod`, `settlementId` | `CASH` (bawaan) / `WALLET`; setoran yang memuat pesanan | Pesanan saldo dipotong saat dipesan, kembali bila dibatalkan, tetap menjadi hak kios bila tidak diambil. Retensi tidak menghapus pesanan saldo yang belum disetor dan dibayarkan |
| `canteen_settlement` | `tenantId`, `untilDate`, `orderCount`, `amount`, `note`, `createdById`, `paidOn`, `paidRef`, `paidById` | Pesanan saldo diambil/tidak diambil s.d. tanggal itu. Tanggal bayar mengikuti tutup periode. Setoran yang belum dibayarkan dapat dibatalkan (pesanan dilepas) |
| `transport_route.feeRoundTrip`, `feeOneWay` | Tarif bulanan (kosong = belum ditagih), CHECK > 0 | Ditampilkan ke wali saat mendaftar |
| `transport_charge` | `studentId`, `period` (unik bersama), `routeId`, `enrollmentId`, `direction`, `amount`, `invoiceId` (unik) | Mencegah tagihan antar-jemput ganda; dihapus saat tagihannya dibatalkan. Ditagih bila pendaftaran diterima/berakhir punya ≥ 1 hari sekolah aktif di bulan itu; beberapa pendaftaran → tarif tertinggi |
| `billing_batch.planId` (kini opsional), `feeItemId`, `label` | Penerbitan antar-jemput memakai jenis biaya berkategori `TRANSPORT` | CHECK `planId` atau `feeItemId` terisi |
