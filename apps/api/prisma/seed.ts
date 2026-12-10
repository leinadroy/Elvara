/**
 * Data contoh untuk development lokal. Semua nama dan email sintetis; jangan dijalankan di production.
 * Jalankan: npm run db:seed -w api   (aman diulang: memakai upsert)
 *
 * Akun contoh (kata sandi sama untuk semua, lihat DEV_PASSWORD):
 *   admin@smartschool.test   — Admin sekolah
 *   kepsek@smartschool.test  — Manajemen
 *   guru@smartschool.test    — Guru (wali kelas 7A, Matematika)
 *   kurikulum@smartschool.test — Kurikulum (juga guru IPA)
 *   staf@smartschool.test    — Staf tata usaha
 *   siswa@smartschool.test   — Siswa (Andi Pratama, 7A)
 *   wali@smartschool.test    — Orang tua/wali dari Andi Pratama (terverifikasi, boleh menjemput)
 *   keamanan@smartschool.test  — Petugas keamanan, jaga Pos Gerbang Utama (Gedung A) setiap hari 06:00–22:00
 *   keamanan2@smartschool.test — Petugas keamanan, jaga Pos Gerbang Belakang (Gedung B) 06:00–14:00
 *   siswa2@smartschool.test  — Siswa (Bunga Lestari, 7A)
 *   kantin@smartschool.test  — Akun kantin Kios Bu Sari (kode A)
 *   kantin2@smartschool.test — Akun kantin Kios Pak Darto (kode B)
 *   bk@smartschool.test      — Konselor BK (triase laporan keselamatan, kasus, SOS, konseling)
 *   uks@smartschool.test     — Petugas UKS
 *
 * Contoh R3d-1: dua kios dengan menu beralergen (Mie ayam habis hari ini, Siomay ikan menunggu persetujuan), jendela
 * Istirahat 1 (batas 08:00) dan Istirahat 2 (batas 10:30), pesanan hari ini dan kemarin di berbagai status. Antar-jemput:
 * Rute Utara (Bus Sekolah 1, pendamping staf, versi baru minggu depan) dan Rute Selatan (Minibus 2 kursi penuh, Fajar di
 * daftar tunggu, pendamping guru), pengajuan pindah halte dari wali Andi, dan pada hari sekolah perjalanan hari ini:
 * pagi selesai, pulang Rute Utara sedang jalan dengan Andi belum turun (wajib serah terima).
 *
 * Contoh R4b: area parkir per gedung, kendaraan pegawai (guru, kepala sekolah), dua kendaraan tamu/vendor di dalam
 * Gedung A, empat insiden (selesai, ditangani, baru tingkat tinggi, dan satu bertanda rujukan keselamatan siswa).
 *
 * Contoh R4d: nomor bantuan terisi (SOS masih nonaktif), satu laporan di antrean triase (nama dirahasiakan), satu kasus
 * ditangani dengan wali kelas di tim dan permintaan informasi ke pelapor, satu laporan di luar lingkup, satu siswa di UKS,
 * satu kunjungan UKS selesai, permintaan konseling baru dan satu janji besok.
 *
 * Contoh R2 di 7A: nilai lengkap MTK/BIN/IPA, satu penilaian draf, tugas bernilai + latihan tanpa nilai,
 * rapor Andi menunggu persetujuan, rapor Bunga siap diajukan, rapor Citra masih kurang deskripsi IPA.
 */
import 'dotenv/config';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type RoleKey } from '../src/generated/prisma/client.js';
import { hashPassword } from '../src/auth/crypto.js';
import { base32Encode, sealSecret } from '../src/auth/totp.js';
import { validateEnv } from '../src/config/env.js';
import { addDays, atTimeIn, isoDayOfWeek, todayIn } from '../src/common/school-time.js';

const DEV_PASSWORD = process.env.SEED_PASSWORD ?? 'SmartSchool#2026';

if (process.env.NODE_ENV === 'production') {
  console.error('Seed contoh tidak boleh dijalankan di production.');
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function main() {
  const school =
    (await prisma.school.findFirst({ where: { npsn: '00000000' } })) ??
    (await prisma.school.create({ data: { name: 'Sekolah Contoh Smart School', npsn: '00000000', address: 'Jl. Contoh No. 1' } }));

  // Dua gedung, lantai, dan beberapa ruang.
  const layout = [
    { code: 'A', name: 'Gedung A', floors: [{ level: 1, rooms: [['A101', 'Kelas 7A'], ['A102', 'Kelas 7B'], ['A-TU', 'Ruang Tata Usaha', 'OFFICE'], ['A-POS', 'Pos Gerbang Utama', 'OTHER']] }, { level: 2, rooms: [['A201', 'Kelas 8A'], ['A-LAB', 'Lab IPA', 'LAB']] }] },
    { code: 'B', name: 'Gedung B', floors: [{ level: 1, rooms: [['B-PUS', 'Perpustakaan', 'LIBRARY'], ['B-AULA', 'Aula', 'HALL'], ['B-POS', 'Pos Gerbang Belakang', 'OTHER']] }, { level: 2, rooms: [['B201', 'Kelas 9A']] }, { level: 3, rooms: [['B-KOM', 'Lab Komputer', 'LAB']] }] },
  ] as const;
  for (const b of layout) {
    const building = await prisma.building.upsert({
      where: { schoolId_code: { schoolId: school.id, code: b.code } },
      create: { schoolId: school.id, code: b.code, name: b.name },
      update: {},
    });
    for (const f of b.floors) {
      const floor = await prisma.floor.upsert({
        where: { buildingId_level: { buildingId: building.id, level: f.level } },
        create: { buildingId: building.id, level: f.level, name: `Lantai ${f.level}` },
        update: {},
      });
      for (const [code, name, type] of f.rooms as readonly (readonly string[])[]) {
        await prisma.room.upsert({
          where: { buildingId_code: { buildingId: building.id, code: code! } },
          create: { buildingId: building.id, floorId: floor.id, code: code!, name: name!, type: (type ?? 'CLASSROOM') as never, capacity: type ? null : 32 },
          update: {},
        });
      }
    }
  }

  // Tahun ajaran aktif.
  const activeYear = await prisma.academicYear.findFirst({ where: { schoolId: school.id, status: 'ACTIVE' } });
  if (!activeYear) {
    await prisma.academicYear.upsert({
      where: { schoolId_name: { schoolId: school.id, name: '2026/2027' } },
      create: {
        schoolId: school.id,
        name: '2026/2027',
        startDate: d('2026-07-13'),
        endDate: d('2027-06-26'),
        status: 'ACTIVE',
        terms: {
          create: [
            { name: 'Semester Ganjil', sequence: 1, startDate: d('2026-07-13'), endDate: d('2026-12-19') },
            { name: 'Semester Genap', sequence: 2, startDate: d('2027-01-04'), endDate: d('2027-06-26') },
          ],
        },
      },
      update: { status: 'ACTIVE' },
    });
  }

  const passwordHash = await hashPassword(DEV_PASSWORD);

  async function account(personId: string, email: string, roles: RoleKey[]) {
    const user = await prisma.user.upsert({ where: { email }, create: { email, passwordHash, personId }, update: {} });
    for (const role of roles) {
      await prisma.userRole.upsert({
        where: { userId_role_schoolId: { userId: user.id, role, schoolId: school.id } },
        create: { userId: user.id, role, schoolId: school.id },
        update: {},
      });
    }
    return user;
  }

  async function employee(employeeNumber: string, fullName: string, position: string, isTeacher: boolean, email: string, roles: RoleKey[]) {
    let e = await prisma.employee.findUnique({ where: { schoolId_employeeNumber: { schoolId: school.id, employeeNumber } } });
    if (!e) {
      const person = await prisma.person.create({ data: { schoolId: school.id, fullName, email } });
      e = await prisma.employee.create({ data: { schoolId: school.id, personId: person.id, employeeNumber, position, isTeacher } });
    }
    await account(e.personId, email, roles);
  }

  await employee('P-001', 'Admin Sekolah', 'Operator Tata Usaha', false, 'admin@smartschool.test', ['ADMIN']);
  await employee('P-002', 'Kepala Sekolah Contoh', 'Kepala Sekolah', true, 'kepsek@smartschool.test', ['MANAGEMENT', 'TEACHER']);
  await employee('P-003', 'Guru Contoh', 'Guru Matematika', true, 'guru@smartschool.test', ['TEACHER']);

  const students = [
    ['2026001', 'Andi Pratama', 'MALE'],
    ['2026002', 'Bunga Lestari', 'FEMALE'],
    ['2026003', 'Citra Ayu', 'FEMALE'],
    ['2026004', 'Dimas Saputra', 'MALE'],
    ['2026005', 'Eka Wulandari', 'FEMALE'],
    ['2026006', 'Fajar Nugroho', 'MALE'],
  ] as const;
  const studentIds: string[] = [];
  for (const [nis, fullName, gender] of students) {
    let s = await prisma.student.findUnique({ where: { schoolId_nis: { schoolId: school.id, nis } } });
    if (!s) {
      const person = await prisma.person.create({ data: { schoolId: school.id, fullName, gender } });
      s = await prisma.student.create({ data: { schoolId: school.id, personId: person.id, nis, enrolledAt: d('2026-07-13') } });
    }
    studentIds.push(s.id);
  }

  // Wali terverifikasi untuk Andi Pratama.
  let guardian = await prisma.guardian.findFirst({ where: { schoolId: school.id, person: { email: 'wali@smartschool.test' } } });
  if (!guardian) {
    const person = await prisma.person.create({ data: { schoolId: school.id, fullName: 'Wali Contoh', email: 'wali@smartschool.test', phone: '081200000000' } });
    guardian = await prisma.guardian.create({ data: { schoolId: school.id, personId: person.id } });
  }
  await prisma.studentGuardian.upsert({
    where: { studentId_guardianId: { studentId: studentIds[0]!, guardianId: guardian.id } },
    create: { studentId: studentIds[0]!, guardianId: guardian.id, relationship: 'FATHER', status: 'VERIFIED', verifiedAt: new Date(), isPrimaryContact: true, canPickUp: true },
    update: {},
  });
  await account(guardian.personId, 'wali@smartschool.test', ['GUARDIAN']);

  // ───────────── R1: kurikulum, siswa, struktur kelas, jadwal ─────────────
  await employee('P-004', 'Wakil Kurikulum Contoh', 'Wakil Kepala Sekolah Kurikulum', true, 'kurikulum@smartschool.test', ['CURRICULUM', 'TEACHER']);
  const andi = await prisma.student.findUniqueOrThrow({ where: { id: studentIds[0]! } });
  await prisma.person.update({ where: { id: andi.personId }, data: { email: 'siswa@smartschool.test' } });
  await account(andi.personId, 'siswa@smartschool.test', ['STUDENT']);

  const emp = async (no: string) => (await prisma.employee.findUniqueOrThrow({ where: { schoolId_employeeNumber: { schoolId: school.id, employeeNumber: no } } })).id;
  const guruId = await emp('P-003');
  const kepsekId = await emp('P-002');
  const kurikulumId = await emp('P-004');
  const year = await prisma.academicYear.findFirstOrThrow({ where: { schoolId: school.id, status: 'ACTIVE' }, include: { terms: { orderBy: { sequence: 'asc' } } } });
  const term = year.terms[0]!;

  const grades: Record<string, string> = {};
  for (const [code, ordinal, name] of [['7', 1, 'Kelas 7'], ['8', 2, 'Kelas 8'], ['9', 3, 'Kelas 9']] as const) {
    grades[code] = (await prisma.gradeLevel.upsert({ where: { schoolId_code: { schoolId: school.id, code } }, create: { schoolId: school.id, code, ordinal, name }, update: {} })).id;
  }
  const roomId = async (code: string) => (await prisma.room.findFirstOrThrow({ where: { code, floor: { building: { schoolId: school.id } } } })).id;
  const classes: Record<string, string> = {};
  for (const [code, grade, room] of [['7A', '7', 'A101'], ['7B', '7', 'A102'], ['8A', '8', 'A201']] as const) {
    classes[code] = (
      await prisma.classGroup.upsert({
        where: { academicYearId_code: { academicYearId: year.id, code } },
        create: { schoolId: school.id, academicYearId: year.id, gradeLevelId: grades[grade]!, code, capacity: 32, mainRoomId: await roomId(room) },
        update: {},
      })
    ).id;
  }
  for (const [cls, employeeId] of [['7A', guruId], ['7B', kurikulumId]] as const) {
    if (!(await prisma.homeroomAssignment.findFirst({ where: { classGroupId: classes[cls]!, validTo: null } }))) {
      await prisma.homeroomAssignment.create({ data: { classGroupId: classes[cls]!, employeeId, validFrom: year.startDate } });
    }
  }
  for (const [i, id] of studentIds.entries()) {
    if (!(await prisma.enrollment.findFirst({ where: { studentId: id } }))) {
      await prisma.enrollment.create({ data: { studentId: id, classGroupId: classes[i < 3 ? '7A' : '7B']!, validFrom: year.startDate } });
    }
  }

  const subjects: Record<string, string> = {};
  for (const [code, name, groupCode] of [['MTK', 'Matematika', 'Umum'], ['BIN', 'Bahasa Indonesia', 'Umum'], ['IPA', 'Ilmu Pengetahuan Alam', 'Umum'], ['IPS', 'Ilmu Pengetahuan Sosial', 'Umum'], ['PJOK', 'Pendidikan Jasmani', 'Umum']] as const) {
    subjects[code] = (await prisma.subject.upsert({ where: { schoolId_code: { schoolId: school.id, code } }, create: { schoolId: school.id, code, name, groupCode }, update: {} })).id;
  }

  const periods = [['07:00', '07:40'], ['07:40', '08:20'], ['08:20', '09:00'], ['09:00', '09:40'], ['10:00', '10:40'], ['10:40', '11:20'], ['11:20', '12:00'], ['12:30', '13:10']];
  for (const [i, [startTime, endTime]] of periods.entries()) {
    await prisma.lessonPeriod.upsert({ where: { schoolId_sequence: { schoolId: school.id, sequence: i + 1 } }, create: { schoolId: school.id, sequence: i + 1, startTime: startTime!, endTime: endTime! }, update: {} });
  }

  async function assignment(cls: string, subject: string, employeeId: string, weeklyPeriods: number) {
    const key = { termId: term.id, classGroupId: classes[cls]!, subjectId: subjects[subject]!, employeeId };
    return (await prisma.teachingAssignment.upsert({ where: { termId_classGroupId_subjectId_employeeId: key }, create: { ...key, schoolId: school.id, weeklyPeriods }, update: {} })).id;
  }
  // Jadwal terbit Senin–Sabtu supaya guru contoh selalu punya jadwal "hari ini".
  const plan: Record<string, [string, string, string, string][]> = {
    '7A': [['MTK', guruId, '07:00', '08:20'], ['BIN', kepsekId, '08:20', '09:40'], ['IPA', kurikulumId, '10:00', '11:20']],
    '7B': [['MTK', guruId, '08:20', '09:40'], ['IPA', kurikulumId, '07:00', '08:20'], ['BIN', kepsekId, '10:00', '11:20']],
  };
  for (const [cls, rows] of Object.entries(plan)) {
    if (await prisma.timetableVersion.findFirst({ where: { termId: term.id, classGroupId: classes[cls]! } })) continue;
    const slots = [];
    for (const [subject, employeeId, startTime, endTime] of rows) {
      const teachingAssignmentId = await assignment(cls, subject, employeeId, 6);
      for (let weekday = 1; weekday <= 6; weekday++) slots.push({ teachingAssignmentId, weekday, startTime, endTime });
    }
    await prisma.timetableVersion.create({
      data: { schoolId: school.id, termId: term.id, classGroupId: classes[cls]!, versionNo: 1, status: 'PUBLISHED', effectiveFrom: term.startDate, publishedAt: new Date(), slots: { create: slots } },
    });
  }

  const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@smartschool.test' } });

  // Skema nilai terbit untuk mapel kelas 7 semester ganjil + capaian pembelajaran contoh (R2 E11).
  for (const code of ['MTK', 'BIN', 'IPA']) {
    const where = { termId: term.id, subjectId: subjects[code]!, gradeLevelId: grades['7']! };
    if (await prisma.gradeSchemeVersion.findFirst({ where })) continue;
    await prisma.gradeSchemeVersion.create({
      data: {
        ...where,
        schoolId: school.id,
        versionNo: 1,
        status: 'PUBLISHED',
        passingScore: 75,
        publishedAt: new Date(),
        publishedById: admin.id,
        createdById: admin.id,
        components: {
          create: [
            { code: 'FORMATIF', name: 'Formatif (tugas & kuis)', weight: 30, sortOrder: 0 },
            { code: 'STS', name: 'Sumatif tengah semester', weight: 30, sortOrder: 1 },
            { code: 'SAS', name: 'Sumatif akhir semester', weight: 40, sortOrder: 2 },
          ],
        },
      },
    });
  }
  const outcomes: [string, string, string][] = [
    ['MTK', 'CP-1', 'Menyelesaikan persamaan dan pertidaksamaan linear satu variabel.'],
    ['MTK', 'CP-2', 'Menyajikan dan menafsirkan data dalam tabel dan diagram.'],
    ['BIN', 'CP-1', 'Menulis teks deskripsi dengan struktur dan kebahasaan yang tepat.'],
    ['IPA', 'CP-1', 'Menjelaskan klasifikasi makhluk hidup berdasarkan ciri-cirinya.'],
  ];
  for (const [subject, code, description] of outcomes) {
    await prisma.learningOutcome.upsert({
      where: { subjectId_gradeLevelId_code: { subjectId: subjects[subject]!, gradeLevelId: grades['7']!, code } },
      create: { schoolId: school.id, subjectId: subjects[subject]!, gradeLevelId: grades['7']!, code, description },
      update: {},
    });
  }

  // ───────────── R2 contoh: penilaian, tugas, rapor 7A ─────────────
  // Idempoten per bagian: aman diulang dan melengkapi database yang sudah berisi sebagian data contoh.
  const userOf = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
  const teacherUser: Record<string, string> = { MTK: await userOf('guru@smartschool.test'), BIN: await userOf('kepsek@smartschool.test'), IPA: await userOf('kurikulum@smartschool.test') };
  const sevenA = studentIds.slice(0, 3); // Andi, Bunga, Citra
  const today = todayIn(school.timezone);
  // Nilai per mapel × komponen untuk Andi, Bunga, Citra. 'MISSING' = tidak mengumpulkan (dihitung 0).
  const scores: Record<string, Record<string, (number | 'MISSING')[]>> = {
    MTK: { FORMATIF: [85, 'MISSING', 78], STS: [80, 72, 90], SAS: [82, 70, 88] },
    BIN: { FORMATIF: [88, 80, 76], STS: [84, 78, 80], SAS: [86, 74, 82] },
    IPA: { FORMATIF: [79, 83, 90], STS: [76, 81, 85], SAS: [80, 77, 92] },
  };
  const titles: Record<string, [string, number]> = { FORMATIF: ['Tugas 1', -60], STS: ['Sumatif tengah semester', -30], SAS: ['Sumatif akhir semester', -2] };
  for (const code of ['MTK', 'BIN', 'IPA']) {
    const ta = await prisma.teachingAssignment.findFirst({ where: { termId: term.id, classGroupId: classes['7A']!, subjectId: subjects[code]! } });
    const scheme = await prisma.gradeSchemeVersion.findFirst({ where: { termId: term.id, subjectId: subjects[code]!, gradeLevelId: grades['7']!, status: 'PUBLISHED' }, include: { components: true } });
    if (!ta || !scheme) continue;
    for (const component of scheme.components) {
      if (await prisma.assessment.findFirst({ where: { teachingAssignmentId: ta.id, componentId: component.id, status: 'PUBLISHED' } })) continue;
      const [title, offset] = titles[component.code]!;
      await prisma.assessment.create({
        data: {
          schoolId: school.id, teachingAssignmentId: ta.id, componentId: component.id, title, assessedOn: d(addDays(today, offset)),
          status: 'PUBLISHED', publishedAt: new Date(), publishedById: teacherUser[code]!, createdById: teacherUser[code]!,
          entries: {
            create: sevenA.map((studentId, i) => {
              const v = scores[code]![component.code]![i]!;
              return v === 'MISSING' ? { studentId, state: 'MISSING' as const, updatedById: teacherUser[code]! } : { studentId, state: 'SCORED' as const, score: v, updatedById: teacherUser[code]! };
            }),
          },
        },
      });
    }
    // Satu penilaian draf di Matematika: belum terlihat siswa dan wali.
    if (code === 'MTK' && !(await prisma.assessment.findFirst({ where: { teachingAssignmentId: ta.id, status: 'DRAFT', activityId: null } }))) {
      const formatif = scheme.components.find((c) => c.code === 'FORMATIF')!;
      await prisma.assessment.create({
        data: {
          schoolId: school.id, teachingAssignmentId: ta.id, componentId: formatif.id, title: 'Kuis 2: diagram batang', assessedOn: d(addDays(today, -3)), createdById: teacherUser.MTK!,
          entries: { create: [{ studentId: sevenA[0]!, state: 'SCORED', score: 88, updatedById: teacherUser.MTK! }, { studentId: sevenA[2]!, state: 'SCORED', score: 70, updatedById: teacherUser.MTK! }] },
        },
      });
    }
    // Tugas Matematika: satu bernilai (tertaut ke formatif, Bunga sudah mengumpulkan) dan satu latihan tanpa nilai.
    if (code === 'MTK') {
      const formatif = scheme.components.find((c) => c.code === 'FORMATIF')!;
      if (!(await prisma.learningActivity.findFirst({ where: { teachingAssignmentId: ta.id, assessment: { isNot: null } } }))) {
        const act = await prisma.learningActivity.create({
          data: {
            schoolId: school.id, teachingAssignmentId: ta.id, kind: 'ASSIGNMENT', title: 'Tugas 3: tabel frekuensi',
            instructions: 'Buat tabel frekuensi dari data tinggi badan teman sekelas (minimal 15 data), lalu jelaskan kelas dengan frekuensi terbanyak.',
            opensAt: new Date(Date.now() - 86_400_000), dueAt: new Date(Date.now() + 3 * 86_400_000), allowLate: true, status: 'PUBLISHED', publishedAt: new Date(), createdById: teacherUser.MTK!,
          },
        });
        await prisma.assessment.create({ data: { schoolId: school.id, teachingAssignmentId: ta.id, componentId: formatif.id, activityId: act.id, title: act.title, createdById: teacherUser.MTK! } });
        await prisma.submission.create({
          data: {
            activityId: act.id, studentId: sevenA[1]!, status: 'ON_TIME', submittedAt: new Date(), latestVersionNo: 1,
            versions: { create: { versionNo: 1, text: 'Kelas 150–154 cm memiliki frekuensi terbanyak (6 siswa).', late: false, idempotencyKey: '00000000-0000-4000-8000-0000000000b1' } },
          },
        });
      }
      if (!(await prisma.learningActivity.findFirst({ where: { teachingAssignmentId: ta.id, assessment: { is: null } } }))) {
        await prisma.learningActivity.create({
          data: {
            schoolId: school.id, teachingAssignmentId: ta.id, kind: 'PRACTICE', title: 'Latihan soal persamaan linear',
            instructions: 'Kerjakan 10 soal latihan di buku paket halaman 42. Latihan ini tidak dinilai; gunakan untuk persiapan kuis.',
            opensAt: new Date(Date.now() - 3_600_000), dueAt: new Date(Date.now() + 5 * 86_400_000), status: 'PUBLISHED', publishedAt: new Date(), createdById: teacherUser.MTK!,
          },
        });
      }
    }
  }

  // Rapor 7A: Andi lengkap dan sudah diajukan (siap disetujui kepala sekolah), Bunga lengkap (siap diajukan
  // wali kelas), Citra masih kurang deskripsi IPA (tampil sebagai kekurangan).
  const descriptions: Record<string, [string, string]> = {
    MTK: ['Menyelesaikan persamaan linear satu variabel dengan tepat.', 'Menyajikan data dalam diagram batang.'],
    BIN: ['Menulis teks deskripsi dengan struktur yang runtut.', 'Ketepatan ejaan dan tanda baca.'],
    IPA: ['Mengklasifikasikan makhluk hidup berdasarkan ciri-cirinya.', 'Menjelaskan hasil pengamatan secara tertulis.'],
  };
  for (const [i, studentId] of sevenA.entries()) {
    const card = await prisma.reportCard.upsert({
      where: { studentId_termId: { studentId, termId: term.id } },
      create: { schoolId: school.id, studentId, termId: term.id, classGroupId: classes['7A']! },
      update: {},
    });
    for (const code of ['MTK', 'BIN', 'IPA']) {
      if (i === 2 && code === 'IPA') continue;
      const [highestAchievement, needsImprovement] = descriptions[code]!;
      await prisma.reportCardSubject.upsert({
        where: { reportCardId_subjectId: { reportCardId: card.id, subjectId: subjects[code]! } },
        create: { reportCardId: card.id, subjectId: subjects[code]!, highestAchievement, needsImprovement, updatedById: teacherUser[code]! },
        update: {},
      });
    }
    if (i === 0 && card.status === 'DRAFT' && !card.submittedAt) {
      await prisma.reportCard.update({
        where: { id: card.id },
        data: { status: 'SUBMITTED', submittedAt: new Date(), submittedById: teacherUser.MTK!, homeroomNote: card.homeroomNote ?? 'Aktif bertanya dan membantu teman. Pertahankan semangat belajar.' },
      });
    }
  }

  // Agenda akademik contoh (R2 E10): terbit, kecuali satu draf.
  if (!(await prisma.academicCalendarEvent.findFirst({ where: { schoolId: school.id } }))) {
    const base = todayIn(school.timezone);
    const events: [string, 'EXAM' | 'HOLIDAY' | 'REPORT_DAY' | 'ACTIVITY', number, number, 'DRAFT' | 'PUBLISHED'][] = [
      ['Sumatif akhir semester ganjil', 'EXAM', 14, 19, 'PUBLISHED'],
      ['Libur akhir semester', 'HOLIDAY', 28, 40, 'PUBLISHED'],
      ['Pembagian rapor semester ganjil', 'REPORT_DAY', 26, 26, 'PUBLISHED'],
      ['Pentas seni kelas 7', 'ACTIVITY', 7, 7, 'DRAFT'],
    ];
    for (const [title, category, from, to, status] of events) {
      await prisma.academicCalendarEvent.create({
        data: { schoolId: school.id, title, category, startsOn: d(addDays(base, from)), endsOn: d(addDays(base, to)), status, publishedAt: status === 'PUBLISHED' ? new Date() : null, createdById: admin.id },
      });
    }
  }

  // Staf non-guru dengan jadwal tugas hari kerja (Senin–Jumat) selama 7 hari mulai hari ini (ADR 0004).
  await employee('P-005', 'Staf Tata Usaha', 'Staf Tata Usaha', false, 'staf@smartschool.test', ['STAFF']);
  const stafId = await emp('P-005');
  if (!(await prisma.workShift.findFirst({ where: { employeeId: stafId } }))) {
    const tz = school.timezone;
    const start = todayIn(tz);
    const gate = await prisma.room.findFirst({ where: { code: 'A-TU', floor: { building: { schoolId: school.id } } } });
    const lib = await prisma.room.findFirst({ where: { code: 'B-PUS', floor: { building: { schoolId: school.id } } } });
    for (let i = 0; i < 7; i++) {
      const day = addDays(start, i);
      if (new Date(`${day}T12:00:00Z`).getUTCDay() % 6 === 0) continue; // Sabtu/Minggu libur
      const shifts: [string, string, string, string | null][] = [
        ['Layanan tata usaha', '07:00', '12:00', gate?.id ?? null],
        ['Jaga perpustakaan', '12:30', '15:00', lib?.id ?? null],
      ];
      for (const [title, from, to, roomId] of shifts) {
        await prisma.workShift.create({ data: { schoolId: school.id, employeeId: stafId, title, startsAt: atTimeIn(day, from, tz), endsAt: atTimeIn(day, to, tz), roomId, createdById: admin.id } });
      }
    }
    // Guru piket gerbang pada hari kerja terdekat.
    let piket = start;
    while (new Date(`${piket}T12:00:00Z`).getUTCDay() % 6 === 0) piket = addDays(piket, 1);
    await prisma.workShift.create({ data: { schoolId: school.id, employeeId: guruId, title: 'Piket gerbang pagi', startsAt: atTimeIn(piket, '06:30', tz), endsAt: atTimeIn(piket, '07:00', tz), roomId: null, createdById: admin.id } });
  }
  if (!(await prisma.announcement.findFirst({ where: { schoolId: school.id } }))) {
    await prisma.announcement.create({
      data: {
        schoolId: school.id,
        title: 'Selamat datang di Elvara',
        body: 'Jadwal pelajaran, absensi, dan pengumuman sekolah kini bisa dilihat di satu aplikasi. Hubungi tata usaha bila ada data yang belum sesuai.',
        audienceKind: 'ALL',
        status: 'PUBLISHED',
        publishAt: new Date(),
        publishedAt: new Date(),
        createdById: admin.id,
      },
    });
  }

  // ───────────── R3a contoh: jenis cuti, pola kerja, pengajuan cuti (ADR 0006) ─────────────
  for (const [code, name, annualQuotaDays] of [['CUTI_TAHUNAN', 'Cuti tahunan', 12], ['IZIN_PRIBADI', 'Izin pribadi', 3], ['SAKIT', 'Sakit', null], ['DINAS_LUAR', 'Dinas luar', null]] as const) {
    await prisma.leaveType.upsert({ where: { schoolId_code: { schoolId: school.id, code } }, create: { schoolId: school.id, code, name, annualQuotaDays }, update: {} });
  }
  if (!(await prisma.workSchedule.findFirst({ where: { schoolId: school.id } }))) {
    const base = todayIn(school.timezone);
    const tu = await prisma.room.findFirst({ where: { code: 'A-TU', floor: { building: { schoolId: school.id } } } });
    await prisma.workSchedule.create({ data: { schoolId: school.id, employeeId: stafId, title: 'Layanan tata usaha', weekdays: [1, 2, 3, 4, 5], startTime: '07:00', endTime: '15:00', roomId: tu?.id ?? null, validFrom: d(addDays(base, -30)), createdById: admin.id } });
    await prisma.workSchedule.create({ data: { schoolId: school.id, employeeId: guruId, title: 'Jam kerja guru', weekdays: [1, 2, 3, 4, 5], startTime: '06:45', endTime: '14:00', validFrom: d(addDays(base, -30)), createdById: admin.id } });
  }
  if (!(await prisma.leaveRequest.findFirst({ where: { schoolId: school.id } }))) {
    // Pengajuan cuti tahunan guru 2 hari kerja pekan depan, menunggu persetujuan kepala sekolah.
    let start = addDays(todayIn(school.timezone), 7);
    while (new Date(`${start}T12:00:00Z`).getUTCDay() % 6 === 0) start = addDays(start, 1);
    let end = addDays(start, 1);
    while (new Date(`${end}T12:00:00Z`).getUTCDay() % 6 === 0) end = addDays(end, 1);
    const annual = await prisma.leaveType.findFirstOrThrow({ where: { schoolId: school.id, code: 'CUTI_TAHUNAN' } });
    const guruUser = await prisma.user.findUniqueOrThrow({ where: { email: 'guru@smartschool.test' } });
    const days = 2; // start dan end selalu dua hari kerja berurutan
    await prisma.leaveRequest.create({ data: { schoolId: school.id, employeeId: guruId, leaveTypeId: annual.id, academicYearId: year.id, startDate: d(start), endDate: d(end), days, reason: 'Menghadiri pernikahan saudara di luar kota.', requestedById: guruUser.id } });
  }

  // ───────────── R3b contoh: perpustakaan, ruang, aset dan tiket, ekskul (ADR 0007) ─────────────
  for (const [borrowerKind, maxLoans, loanDays, finePerDay] of [['STUDENT', 3, 7, 500], ['EMPLOYEE', 5, 14, 0]] as const) {
    await prisma.libraryPolicy.upsert({ where: { schoolId_borrowerKind: { schoolId: school.id, borrowerKind } }, create: { schoolId: school.id, borrowerKind, maxLoans, loanDays, maxRenewals: 1, finePerDay }, update: {} });
  }
  const roomByCode = async (code: string) => prisma.room.findFirstOrThrow({ where: { code, floor: { building: { schoolId: school.id } } } });
  if (!(await prisma.catalogItem.findFirst({ where: { schoolId: school.id } }))) {
    const books: [string, string, string, string, number][] = [
      ['Matematika untuk SMP Kelas VII', 'Tim Penulis', 'Buku pelajaran', '9786022440001', 4],
      ['Ilmu Pengetahuan Alam Kelas VII', 'Tim Penulis', 'Buku pelajaran', '9786022440002', 3],
      ['Bahasa Indonesia Kelas VII', 'Tim Penulis', 'Buku pelajaran', '9786022440003', 3],
      ['Kumpulan Cerita Rakyat Nusantara', 'Penyusun Sekolah', 'Cerita rakyat', '9786022440004', 2],
      ['Atlas Indonesia dan Dunia', 'Tim Kartografi', 'Referensi', '9786022440005', 1],
      ['Ensiklopedia Sains Remaja', 'Tim Penulis', 'Referensi', '9786022440006', 2],
    ];
    let n = 0;
    for (const [title, author, category, isbn, copies] of books) {
      const item = await prisma.catalogItem.create({ data: { schoolId: school.id, title, author, category, isbn, publisher: 'Penerbit Contoh', publishedYear: 2024, createdById: admin.id } });
      for (let i = 0; i < copies; i++) {
        await prisma.bookCopy.create({ data: { schoolId: school.id, catalogItemId: item.id, barcode: `BK-${String(++n).padStart(4, '0')}`, location: `Rak ${String.fromCharCode(65 + (n % 4))}${1 + (n % 3)}` } });
      }
    }
    const tz = school.timezone;
    const t0 = todayIn(tz);
    // Siswa Andi meminjam satu buku (aktif) dan guru satu buku yang sudah terlambat.
    const andiPerson = (await prisma.student.findUniqueOrThrow({ where: { id: studentIds[0]! } })).personId;
    const guruPerson = (await prisma.employee.findUniqueOrThrow({ where: { id: guruId } })).personId;
    const c1 = await prisma.bookCopy.findFirstOrThrow({ where: { schoolId: school.id, barcode: 'BK-0011' } });
    const c2 = await prisma.bookCopy.findFirstOrThrow({ where: { schoolId: school.id, barcode: 'BK-0014' } });
    await prisma.loan.create({ data: { schoolId: school.id, copyId: c1.id, borrowerPersonId: andiPerson, borrowerKind: 'STUDENT', dueOn: d(addDays(t0, 4)), loanDaysSnapshot: 7, maxRenewalsSnapshot: 1, finePerDaySnapshot: 500, lentById: admin.id, borrowedAt: atTimeIn(addDays(t0, -3), '09:00', tz) } });
    await prisma.loan.create({ data: { schoolId: school.id, copyId: c2.id, borrowerPersonId: guruPerson, borrowerKind: 'EMPLOYEE', dueOn: d(addDays(t0, -2)), loanDaysSnapshot: 14, maxRenewalsSnapshot: 1, finePerDaySnapshot: 0, lentById: admin.id, borrowedAt: atTimeIn(addDays(t0, -16), '10:00', tz) } });
  }
  // Ruang yang dapat dipesan: aula, lab, lab komputer.
  await prisma.room.updateMany({ where: { code: { in: ['B-AULA', 'A-LAB', 'B-KOM'] }, floor: { building: { schoolId: school.id } } }, data: { bookable: true } });
  if (!(await prisma.roomBooking.findFirst({ where: { schoolId: school.id } }))) {
    const tz = school.timezone;
    let day = addDays(todayIn(tz), 1);
    while (new Date(`${day}T12:00:00Z`).getUTCDay() % 6 === 0) day = addDays(day, 1);
    const aula = await roomByCode('B-AULA');
    const guruUser = await prisma.user.findUniqueOrThrow({ where: { email: 'guru@smartschool.test' } });
    await prisma.roomBooking.create({ data: { schoolId: school.id, roomId: aula.id, requestedById: guruUser.id, title: 'Rapat orang tua kelas 7A', participants: 35, startsAt: atTimeIn(day, '13:00', tz), endsAt: atTimeIn(day, '15:00', tz) } });
  }
  if (!(await prisma.asset.findFirst({ where: { schoolId: school.id } }))) {
    const assets: [string, string, string, string, 'GOOD' | 'FAIR' | 'POOR' | 'BROKEN'][] = [
      ['PRJ-001', 'Proyektor ruang 7A', 'Elektronik', 'A101', 'GOOD'],
      ['PRJ-002', 'Proyektor aula', 'Elektronik', 'B-AULA', 'FAIR'],
      ['MKR-001', 'Mikroskop binokuler', 'Alat lab', 'A-LAB', 'GOOD'],
      ['PC-001', 'Komputer siswa 01', 'Komputer', 'B-KOM', 'GOOD'],
      ['AC-001', 'AC ruang tata usaha', 'Elektronik', 'A-TU', 'POOR'],
    ];
    for (const [assetTag, name, category, code, condition] of assets) {
      const room = await roomByCode(code);
      const a = await prisma.asset.create({ data: { schoolId: school.id, assetTag, name, category, roomId: room.id, condition, createdById: admin.id } });
      await prisma.assetMovement.create({ data: { assetId: a.id, toRoomId: room.id, movedById: admin.id, note: 'Lokasi awal' } });
    }
  }
  if (!(await prisma.maintenanceTicket.findFirst({ where: { schoolId: school.id } }))) {
    const guruUser = await prisma.user.findUniqueOrThrow({ where: { email: 'guru@smartschool.test' } });
    const prj = await prisma.asset.findFirstOrThrow({ where: { schoolId: school.id, assetTag: 'PRJ-002' } });
    const year4 = todayIn(school.timezone).slice(0, 4);
    const t = await prisma.maintenanceTicket.create({ data: { schoolId: school.id, ticketNo: `TKT-${year4}-0001`, roomId: prj.roomId!, assetId: prj.id, title: 'Proyektor aula redup', description: 'Gambar proyektor aula sangat redup dan berkedip saat dipakai rapat.', reportedById: guruUser.id } });
    await prisma.ticketEvent.create({ data: { ticketId: t.id, actorId: guruUser.id, action: 'Dilaporkan', toStatus: 'SUBMITTED' } });
  }
  if (!(await prisma.extracurricular.findFirst({ where: { schoolId: school.id } }))) {
    const lapangan = await roomByCode('B-AULA');
    const pramuka = await prisma.extracurricular.create({ data: { schoolId: school.id, academicYearId: year.id, code: 'PRAMUKA', name: 'Pramuka', category: 'Kepanduan', description: 'Latihan kepramukaan, tali-temali, dan perkemahan.', scheduleText: 'Jumat 14.00–16.00', roomId: lapangan.id, capacity: 40, status: 'OPEN', createdById: admin.id } });
    await prisma.extracurricular.create({ data: { schoolId: school.id, academicYearId: year.id, code: 'PMR', name: 'Palang Merah Remaja', category: 'Sosial', description: 'Pertolongan pertama dan kesehatan remaja.', scheduleText: 'Rabu 14.00–15.30', capacity: 25, status: 'OPEN', createdById: admin.id } });
    await prisma.extracurricular.create({ data: { schoolId: school.id, academicYearId: year.id, code: 'BASKET', name: 'Bola basket', category: 'Olahraga', scheduleText: 'Selasa 15.00–17.00', capacity: 20, status: 'DRAFT', createdById: admin.id } });
    await prisma.extracurricularCoach.create({ data: { extracurricularId: pramuka.id, employeeId: guruId } });
    // Andi diterima di Pramuka; satu siswa lain menunggu keputusan pembina.
    await prisma.extracurricularMember.create({ data: { extracurricularId: pramuka.id, studentId: studentIds[0]!, status: 'ACCEPTED', decidedAt: new Date(), decidedById: admin.id } });
    if (studentIds[1]) await prisma.extracurricularMember.create({ data: { extracurricularId: pramuka.id, studentId: studentIds[1], status: 'APPLIED' } });
    let last = addDays(todayIn(school.timezone), -1);
    while (new Date(`${last}T12:00:00Z`).getUTCDay() !== 5) last = addDays(last, -1);
    const session = await prisma.extracurricularSession.create({ data: { extracurricularId: pramuka.id, date: d(last), startTime: '14:00', endTime: '16:00', topic: 'Tali-temali dasar', createdById: admin.id } });
    await prisma.extracurricularAttendance.create({ data: { sessionId: session.id, studentId: studentIds[0]!, status: 'PRESENT', recordedById: admin.id } });
  }

  // ───────────── Riwayat kehadiran pegawai 2 pekan terakhir (contoh rekap; ADR 0006) ─────────────
  {
    const tz = school.timezone;
    const t0 = todayIn(tz);
    {
      const schedules = await prisma.workSchedule.findMany({ where: { employeeId: { in: [stafId, guruId] }, validTo: null } });
      for (const sch of schedules) {
        const user = await prisma.user.findFirstOrThrow({ where: { person: { employee: { id: sch.employeeId } } } });
        let i = 0;
        for (let back = 14; back >= 1; back--) {
          const day = addDays(t0, -back);
          const wd = ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
          if (!sch.weekdays.includes(wd)) continue;
          i++;
          const existing = await prisma.staffAttendanceRecord.findUnique({ where: { employeeId_workDate: { employeeId: sch.employeeId, workDate: d(day) } } });
          if (existing?.corrected) continue;
          const dayStart = atTimeIn(day, '00:00', tz);
          const dayEnd = atTimeIn(addDays(day, 1), '00:00', tz);
          // Hari yang sudah punya catatan masuk/pulang tidak diubah (seed aman diulang).
          if (await prisma.staffAttendanceEvent.findFirst({ where: { employeeId: sch.employeeId, eventAt: { gte: dayStart, lt: dayEnd } } })) continue;
          const leave = await prisma.leaveRequest.findFirst({ where: { employeeId: sch.employeeId, status: 'APPROVED', startDate: { lte: d(day) }, endDate: { gte: d(day) } } });
          let first = await prisma.workShift.findFirst({ where: { employeeId: sch.employeeId, status: 'SCHEDULED', startsAt: { gte: dayStart, lt: dayEnd } }, orderBy: { startsAt: 'asc' } });
          if (!first && !leave) {
            first = await prisma.workShift.create({ data: { schoolId: school.id, employeeId: sch.employeeId, scheduleId: sch.id, title: sch.title, startsAt: atTimeIn(day, sch.startTime, tz), endsAt: atTimeIn(sch.endTime <= sch.startTime ? addDays(day, 1) : day, sch.endTime, tz), roomId: sch.roomId, createdById: admin.id } });
          }
          let status: 'PRESENT' | 'LATE' | 'ABSENT' | 'LEAVE' = 'ABSENT';
          let checkInAt: Date | null = null;
          let checkOutAt: Date | null = null;
          let lateMinutes = 0;
          if (leave) status = 'LEAVE';
          else if (first && i % 7 !== 4) {
            // Pola contoh: kebanyakan tepat waktu, sesekali terlambat 25 menit, satu hari alpa per pekan kedua.
            const offset = i % 5 === 2 ? 25 : -((i % 4) * 4);
            checkInAt = new Date(first.startsAt.getTime() + offset * 60_000);
            const lastEnd = (await prisma.workShift.findFirst({ where: { employeeId: sch.employeeId, status: 'SCHEDULED', startsAt: { gte: dayStart, lt: dayEnd } }, orderBy: { endsAt: 'desc' } }))!.endsAt;
            checkOutAt = new Date(lastEnd.getTime() + (i % 3) * 10 * 60_000);
            lateMinutes = offset > 10 ? offset : 0;
            status = lateMinutes ? 'LATE' : 'PRESENT';
            await prisma.staffAttendanceEvent.createMany({
              data: [
                { schoolId: school.id, employeeId: sch.employeeId, kind: 'CHECK_IN', eventAt: checkInAt, workDate: d(day), idempotencyKey: randomUUID(), createdById: user.id },
                { schoolId: school.id, employeeId: sch.employeeId, kind: 'CHECK_OUT', eventAt: checkOutAt, workDate: d(day), idempotencyKey: randomUUID(), createdById: user.id },
              ],
            });
          }
          if (!first && !leave) continue;
          const data = { status, checkInAt, checkOutAt, expectedStartAt: first?.startsAt ?? null, lateMinutes, leaveRequestId: leave?.id ?? null, finalizedAt: new Date() };
          await prisma.staffAttendanceRecord.upsert({
            where: { employeeId_workDate: { employeeId: sch.employeeId, workDate: d(day) } },
            create: { schoolId: school.id, employeeId: sch.employeeId, workDate: d(day), ...data },
            update: data,
          });
        }
      }
    }
  }

  // ───────────── R3b lanjutan contoh: reservasi, materi digital, pemeliharaan rutin, material (ADR 0007) ─────────────
  if (!(await prisma.reservationRequest.findFirst({ where: { schoolId: school.id } }))) {
    // Atlas (satu eksemplar) dipinjam staf TU; siswa Andi mengantre.
    const atlas = await prisma.catalogItem.findFirst({ where: { schoolId: school.id, title: 'Atlas Indonesia dan Dunia' }, include: { copies: true } });
    const copy = atlas?.copies[0];
    if (atlas && copy && !(await prisma.loan.findFirst({ where: { copyId: copy.id, returnedAt: null } }))) {
      const t0 = todayIn(school.timezone);
      const stafPerson = (await prisma.employee.findUniqueOrThrow({ where: { id: stafId } })).personId;
      const andiPerson = (await prisma.student.findUniqueOrThrow({ where: { id: studentIds[0]! } })).personId;
      await prisma.loan.create({ data: { schoolId: school.id, copyId: copy.id, borrowerPersonId: stafPerson, borrowerKind: 'EMPLOYEE', dueOn: d(addDays(t0, 6)), loanDaysSnapshot: 14, maxRenewalsSnapshot: 1, finePerDaySnapshot: 0, lentById: admin.id, borrowedAt: atTimeIn(addDays(t0, -8), '10:00', school.timezone) } });
      await prisma.reservationRequest.create({ data: { schoolId: school.id, catalogItemId: atlas.id, borrowerPersonId: andiPerson, borrowerKind: 'STUDENT' } });
    }
  }
  if (!(await prisma.digitalResource.findFirst({ where: { schoolId: school.id } }))) {
    // PDF contoh kecil buatan sendiri, disimpan dengan skema kunci yang sama dengan StorageService.
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
    const dir = process.env.STORAGE_DIR ?? './storage';
    const root = isAbsolute(dir) ? dir : resolve(process.cwd(), dir);
    const ipa = await prisma.catalogItem.findFirst({ where: { schoolId: school.id, title: 'Ilmu Pengetahuan Alam Kelas VII' } });
    for (const [title, audience, catalogItemId] of [['Ringkasan materi IPA kelas VII', 'STUDENTS', ipa?.id ?? null], ['Panduan penyusunan modul ajar', 'STAFF', null]] as const) {
      const key = randomUUID();
      await mkdir(join(root, key.slice(0, 2)), { recursive: true });
      await writeFile(join(root, key.slice(0, 2), key), pdf, { mode: 0o600 });
      await prisma.digitalResource.create({
        data: { schoolId: school.id, catalogItemId, title, audience, rightsNote: 'Milik sekolah, hanya untuk kalangan sendiri.', fileName: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`, mimeType: 'application/pdf', sizeBytes: pdf.length, sha256: createHash('sha256').update(pdf).digest('hex'), storageKey: key, createdById: admin.id },
      });
    }
  }
  if (!(await prisma.maintenancePlan.findFirst({ where: { schoolId: school.id } }))) {
    const t0 = todayIn(school.timezone);
    const stafUser = await prisma.user.findUniqueOrThrow({ where: { email: 'staf@smartschool.test' } });
    const ac = await prisma.asset.findFirst({ where: { schoolId: school.id, assetTag: 'AC-001' } });
    const prj = await prisma.asset.findFirst({ where: { schoolId: school.id, assetTag: 'PRJ-001' } });
    if (ac) await prisma.maintenancePlan.create({ data: { schoolId: school.id, assetId: ac.id, title: 'Servis AC berkala', checklist: 'Bersihkan filter dan evaporator, cek tekanan freon, cek kebocoran air.', intervalDays: 90, nextDueOn: d(addDays(t0, -1)), assigneeEmployeeId: stafId, createdById: stafUser.id } });
    if (prj) await prisma.maintenancePlan.create({ data: { schoolId: school.id, assetId: prj.id, title: 'Bersihkan proyektor', checklist: 'Bersihkan filter debu dan lensa, cek jam lampu.', intervalDays: 30, nextDueOn: d(addDays(t0, 10)), createdById: stafUser.id } });
    const ticket = await prisma.maintenanceTicket.findFirst({ where: { schoolId: school.id, ticketNo: { endsWith: '-0001' } } });
    if (ticket && !(await prisma.ticketMaterial.findFirst({ where: { ticketId: ticket.id } }))) {
      await prisma.ticketMaterial.create({ data: { ticketId: ticket.id, name: 'Lampu proyektor', quantity: 1, unit: 'pcs', unitCost: 450000, recordedById: stafUser.id } });
    }
  }

  // ───────────── Lampiran cuti dan ekskul contoh: wajib lampiran, persetujuan wali, prestasi (ADR 0006/0007) ─────────────
  await prisma.leaveType.updateMany({ where: { schoolId: school.id, code: 'SAKIT' }, data: { requiresAttachment: true } });
  {
    const pramuka = await prisma.extracurricular.findFirst({ where: { schoolId: school.id, code: 'PRAMUKA' } });
    if (pramuka && !pramuka.requiresConsent) {
      // Pramuka berkemah: wajib persetujuan wali. Andi sudah disetujui ayahnya; pendaftar lain menunggu wali.
      await prisma.extracurricular.update({ where: { id: pramuka.id }, data: { requiresConsent: true } });
      const andi = await prisma.extracurricularMember.findFirst({ where: { extracurricularId: pramuka.id, studentId: studentIds[0]! } });
      const wali = await prisma.guardian.findFirst({ where: { schoolId: school.id, person: { user: { email: 'wali@smartschool.test' } } } });
      if (andi && wali) {
        await prisma.extracurricularMember.update({ where: { id: andi.id }, data: { consentStatus: 'GIVEN' } });
        await prisma.guardianConsent.create({ data: { memberId: andi.id, guardianId: wali.id, decision: 'GIVEN' } });
      }
      await prisma.extracurricularMember.updateMany({ where: { extracurricularId: pramuka.id, status: 'APPLIED' }, data: { consentStatus: 'PENDING' } });
    }
    if (pramuka && !(await prisma.achievement.findFirst({ where: { schoolId: school.id } }))) {
      const guruUser = await prisma.user.findUniqueOrThrow({ where: { email: 'guru@smartschool.test' } });
      const andiUser = await prisma.user.findUniqueOrThrow({ where: { email: 'siswa@smartschool.test' } });
      const t0 = todayIn(school.timezone);
      await prisma.achievement.create({ data: { schoolId: school.id, studentId: studentIds[0]!, extracurricularId: pramuka.id, title: 'Lomba Tali-temali Penggalang', level: 'REGENCY', result: 'Juara 2', organizer: 'Kwartir Cabang', eventDate: d(addDays(t0, -20)), status: 'VERIFIED', submittedById: guruUser.id, verifiedById: guruUser.id, verifiedAt: new Date() } });
      await prisma.achievement.create({ data: { schoolId: school.id, studentId: studentIds[0]!, extracurricularId: pramuka.id, title: 'Jambore Ranting', level: 'DISTRICT', result: 'Peserta terbaik', eventDate: d(addDays(t0, -5)), status: 'SUBMITTED', submittedById: andiUser.id } });
    }
  }

  // ───────────── Ruang berulang dan garansi contoh (ADR 0007) ─────────────
  {
    const t0 = todayIn(school.timezone);
    for (const [assetTag, warranty, vendor, price] of [['AC-001', 20, 'CV Sejuk Selalu', 4500000], ['PRJ-001', -30, 'Toko Elektronik Maju', 6200000], ['PRJ-002', 200, 'Toko Elektronik Maju', 7800000]] as const) {
      await prisma.asset.updateMany({ where: { schoolId: school.id, assetTag, warrantyUntil: null }, data: { warrantyUntil: d(addDays(t0, warranty)), vendor, purchasePrice: price } });
    }
    if (!(await prisma.roomBooking.findFirst({ where: { schoolId: school.id, seriesId: { not: null } } }))) {
      const tz = school.timezone;
      let mon = addDays(t0, 1);
      while (new Date(`${mon}T12:00:00Z`).getUTCDay() !== 1) mon = addDays(mon, 1);
      const aula = await roomByCode('B-AULA');
      const lab = await roomByCode('A-LAB');
      const guruUser = await prisma.user.findUniqueOrThrow({ where: { email: 'guru@smartschool.test' } });
      const kurUser = await prisma.user.findUniqueOrThrow({ where: { email: 'kurikulum@smartschool.test' } });
      const seriesId = randomUUID();
      for (let w = 0; w < 4; w++) {
        const day = addDays(mon, w * 7);
        await prisma.roomBooking.create({ data: { schoolId: school.id, roomId: aula.id, requestedById: guruUser.id, title: 'Rapat guru mingguan', participants: 30, seriesId, startsAt: atTimeIn(day, '14:30', tz), endsAt: atTimeIn(day, '15:30', tz) } });
      }
      await prisma.roomBooking.create({ data: { schoolId: school.id, roomId: lab.id, requestedById: kurUser.id, title: 'Ujian praktik IPA kelas 7', participants: 32, category: 'ACADEMIC', startsAt: atTimeIn(addDays(mon, 2), '08:00', tz), endsAt: atTimeIn(addDays(mon, 2), '10:00', tz) } });
    }
  }

  // R4a keamanan (ADR 0009): dua pos jaga, dua petugas dengan tugas jaga 7 hari, contoh tamu dan izin keluar.
  {
    const tz = school.timezone;
    const t0 = todayIn(tz);
    const posA = await roomByCode('A-POS');
    const posB = await roomByCode('B-POS');
    const postA = await prisma.securityPost.upsert({ where: { roomId: posA.id }, create: { schoolId: school.id, roomId: posA.id }, update: {} });
    await prisma.securityPost.upsert({ where: { roomId: posB.id }, create: { schoolId: school.id, roomId: posB.id }, update: {} });
    await employee('P-006', 'Petugas Keamanan Contoh', 'Petugas Keamanan', false, 'keamanan@smartschool.test', ['SECURITY']);
    await employee('P-007', 'Petugas Keamanan Dua', 'Petugas Keamanan', false, 'keamanan2@smartschool.test', ['SECURITY']);
    const satpam1 = await emp('P-006');
    const satpam2 = await emp('P-007');
    if (!(await prisma.workShift.findFirst({ where: { employeeId: satpam1 } }))) {
      for (let i = 0; i < 7; i++) {
        const day = addDays(t0, i);
        const rows: [string, string, string, string, string][] = [
          [satpam1, 'Jaga pos pagi', '06:00', '14:00', posA.id],
          [satpam1, 'Jaga pos siang', '14:00', '22:00', posA.id],
          [satpam2, 'Jaga pos pagi', '06:00', '14:00', posB.id],
        ];
        for (const [employeeId, title, from, to, roomId] of rows) {
          await prisma.workShift.create({ data: { schoolId: school.id, employeeId, title, startsAt: atTimeIn(day, from, tz), endsAt: atTimeIn(day, to, tz), roomId, createdById: admin.id } });
        }
      }
    }
    if (!(await prisma.visit.findFirst({ where: { schoolId: school.id } }))) {
      const gedungA = (await prisma.building.findFirstOrThrow({ where: { schoolId: school.id, code: 'A' } })).id;
      const guruEmp = await emp('P-003');
      const kepsekEmp = await emp('P-002');
      const guard = await prisma.user.findUniqueOrThrow({ where: { email: 'keamanan@smartschool.test' } });
      const guruUser = await prisma.user.findUniqueOrThrow({ where: { email: 'guru@smartschool.test' } });
      const v1 = await prisma.visitor.create({ data: { schoolId: school.id, fullName: 'Budi Santoso', organization: 'CV Kertas Jaya', phone: '081300000001' } });
      const v2 = await prisma.visitor.create({ data: { schoolId: school.id, fullName: 'Rina Wulandari', organization: 'Dinas Pendidikan Kota', phone: '081300000002' } });
      const v3 = await prisma.visitor.create({ data: { schoolId: school.id, fullName: 'Dedi Kurniawan', organization: 'Teknisi AC', phone: null } });
      const base = { schoolId: school.id, buildingId: gedungA };
      await prisma.visit.create({ data: { ...base, visitorId: v1.id, hostEmployeeId: guruEmp, purpose: 'Pengantaran buku latihan kelas 7', plannedStart: atTimeIn(t0, '10:00', tz), plannedEnd: atTimeIn(t0, '11:00', tz), createdById: guruUser.id } });
      await prisma.visit.create({ data: { ...base, visitorId: v2.id, hostEmployeeId: kepsekEmp, purpose: 'Monitoring program sekolah', plannedStart: atTimeIn(t0, '08:00', tz), plannedEnd: atTimeIn(t0, '09:00', tz), status: 'INSIDE', idChecked: true, badgeNo: 'T-01', checkInAt: atTimeIn(t0, '08:05', tz), checkInById: guard.id, checkInPostId: postA.id, arrivalNotifiedAt: atTimeIn(t0, '06:00', tz), createdById: guard.id } });
      const y = addDays(t0, -1);
      await prisma.visit.create({ data: { ...base, visitorId: v3.id, hostEmployeeId: guruEmp, purpose: 'Servis AC ruang guru', plannedStart: atTimeIn(y, '09:00', tz), plannedEnd: atTimeIn(y, '10:00', tz), status: 'COMPLETED', idChecked: true, badgeNo: 'T-02', checkInAt: atTimeIn(y, '09:02', tz), checkInById: guard.id, checkInPostId: postA.id, checkOutAt: atTimeIn(y, '10:10', tz), checkOutById: guard.id, checkOutPostId: postA.id, createdById: guard.id } });
    }
    if (!(await prisma.studentExitPermit.findFirst({ where: { schoolId: school.id } }))) {
      const waliUser = await prisma.user.findUniqueOrThrow({ where: { email: 'wali@smartschool.test' } });
      const guruUser = await prisma.user.findUniqueOrThrow({ where: { email: 'guru@smartschool.test' } });
      const wali = await prisma.guardian.findFirstOrThrow({ where: { schoolId: school.id, person: { user: { email: 'wali@smartschool.test' } } } });
      const [andiId, bungaId] = sevenA;
      await prisma.studentExitPermit.create({ data: { schoolId: school.id, studentId: andiId!, permitDate: d(t0), plannedTime: '13:00', reasonCategory: 'APPOINTMENT', reasonNote: 'Kontrol gigi', requestedById: waliUser.id, pickupGuardianId: wali.id } });
      await prisma.studentExitPermit.create({ data: { schoolId: school.id, studentId: bungaId!, permitDate: d(t0), plannedTime: '11:00', reasonCategory: 'FAMILY', reasonNote: 'Acara keluarga', requestedById: guruUser.id, pickupName: 'Joko Lestari', pickupRelation: 'Paman', exitPostId: postA.id, status: 'APPROVED', decidedById: admin.id, decidedAt: new Date(), version: 2 } });
    }
  }

  // R4b (ADR 0010): area parkir, kendaraan pegawai, kendaraan tamu/vendor di dalam, insiden di berbagai status.
  {
    const tz = school.timezone;
    const t0 = todayIn(tz);
    const y = addDays(t0, -1);
    const [gA, gB] = await Promise.all(['A', 'B'].map((code) => prisma.building.findFirstOrThrow({ where: { schoolId: school.id, code } })));
    const postA = await prisma.securityPost.findUniqueOrThrow({ where: { roomId: (await roomByCode('A-POS')).id } });
    const user = (email: string) => prisma.user.findUniqueOrThrow({ where: { email } });
    const [guard, guard2, kepsekU, stafU] = await Promise.all(['keamanan@smartschool.test', 'keamanan2@smartschool.test', 'kepsek@smartschool.test', 'staf@smartschool.test'].map(user));
    const areaA = await prisma.parkingArea.upsert({ where: { buildingId_name: { buildingId: gA.id, name: 'Parkir tamu depan' } }, create: { schoolId: school.id, buildingId: gA.id, name: 'Parkir tamu depan', capacity: 12 }, update: {} });
    await prisma.parkingArea.upsert({ where: { buildingId_name: { buildingId: gB.id, name: 'Parkir motor belakang' } }, create: { schoolId: school.id, buildingId: gB.id, name: 'Parkir motor belakang', capacity: 40 }, update: {} });
    const vehicle = (plate: string, type: 'MOTORCYCLE' | 'CAR' | 'TRUCK', ownerEmployeeId: string | null = null) => {
      const plateNormalized = plate.replace(/[^A-Z0-9]/g, '');
      return prisma.vehicle.upsert({ where: { schoolId_plateNormalized: { schoolId: school.id, plateNormalized } }, create: { schoolId: school.id, plate, plateNormalized, type, ownerEmployeeId }, update: {} });
    };
    await vehicle('B 4821 KTA', 'MOTORCYCLE', await emp('P-003'));
    await vehicle('B 1907 SKL', 'CAR', await emp('P-002'));
    if (!(await prisma.vehicleVisit.findFirst({ where: { schoolId: school.id } }))) {
      const tamu = await vehicle('B 2210 DKP', 'CAR');
      const galon = await vehicle('B 9134 JX', 'TRUCK');
      const kurir = await vehicle('D 3307 RA', 'MOTORCYCLE');
      const inside = await prisma.visit.findFirst({ where: { schoolId: school.id, status: 'INSIDE', visitor: { fullName: 'Rina Wulandari' } } });
      const base = { schoolId: school.id, buildingId: gA.id, entryById: guard.id, entryPostId: postA.id };
      await prisma.vehicleVisit.create({ data: { ...base, vehicleId: tamu.id, visitId: inside?.id ?? null, category: 'GUEST', purpose: 'Monitoring program sekolah', parkingAreaId: areaA.id, entryAt: atTimeIn(t0, '08:04', tz) } });
      await prisma.vehicleVisit.create({ data: { ...base, vehicleId: galon.id, category: 'VENDOR', purpose: 'Kirim galon air', driverName: 'Sopir Galon', parkingAreaId: areaA.id, entryAt: atTimeIn(t0, '09:15', tz) } });
      await prisma.vehicleVisit.create({ data: { ...base, vehicleId: kurir.id, category: 'VENDOR', purpose: 'Antar paket', status: 'EXITED', entryAt: atTimeIn(y, '13:20', tz), exitAt: atTimeIn(y, '13:35', tz), exitById: guard.id, exitPostId: postA.id } });
    }
    if (!(await prisma.securityIncident.findFirst({ where: { schoolId: school.id } }))) {
      const yr = t0.slice(0, 4);
      const lab = await roomByCode('A-LAB');
      const at = (date: string, time: string) => atTimeIn(date, time, tz);
      const inc = async (n: number, data: Omit<Parameters<typeof prisma.securityIncident.create>[0]['data'], 'schoolId' | 'incidentNo'>, events: { actorId: string; action: string; fromStatus?: 'REPORTED' | 'TRIAGED' | 'IN_PROGRESS' | 'RESOLVED' | 'REOPENED'; toStatus?: 'REPORTED' | 'TRIAGED' | 'IN_PROGRESS' | 'RESOLVED' | 'REOPENED'; note?: string; at: Date }[]) => {
        const r = await prisma.securityIncident.create({ data: { ...data, schoolId: school.id, incidentNo: `INS-${yr}-${String(n).padStart(4, '0')}` } as never });
        for (const e of events) await prisma.securityIncidentEvent.create({ data: { incidentId: r.id, actorId: e.actorId, action: e.action, fromStatus: e.fromStatus ?? null, toStatus: e.toStatus ?? null, note: e.note ?? null, occurredAt: e.at } });
        return r;
      };
      await inc(1, {
        category: 'THEFT', level: 'LOW', status: 'RESOLVED', occurredAt: at(addDays(t0, -6), '12:30'), createdAt: at(addDays(t0, -6), '12:45'), buildingId: gB.id, locationNote: 'Parkir motor belakang',
        title: 'Helm siswa hilang di parkir motor', description: 'Siswa melapor helm hitam hilang dari motor yang diparkir sejak pagi.', initialAction: 'Mencatat ciri helm dan memeriksa area parkir.',
        reportedById: guard2.id, handlerUserId: guard2.id, triageDueAt: at(addDays(t0, -3), '12:45'), triagedAt: at(addDays(t0, -6), '13:30'), resolvedAt: at(addDays(t0, -5), '10:00'),
        resolutionSummary: 'Helm ditemukan tertukar dengan milik siswa lain dan sudah dikembalikan.', version: 3,
      }, [
        { actorId: guard2.id, action: 'REPORTED', toStatus: 'REPORTED', at: at(addDays(t0, -6), '12:45') },
        { actorId: admin.id, action: 'TRIAGED', fromStatus: 'REPORTED', toStatus: 'TRIAGED', at: at(addDays(t0, -6), '13:30') },
        { actorId: admin.id, action: 'RESOLVED', fromStatus: 'TRIAGED', toStatus: 'RESOLVED', note: 'Helm ditemukan tertukar dengan milik siswa lain dan sudah dikembalikan.', at: at(addDays(t0, -5), '10:00') },
      ]);
      await inc(2, {
        category: 'VANDALISM', level: 'MEDIUM', status: 'IN_PROGRESS', occurredAt: at(y, '15:10'), createdAt: at(y, '15:20'), buildingId: gA.id, roomId: lab.id,
        title: 'Kaca jendela lab IPA retak', description: 'Kaca jendela sisi lorong retak memanjang, diduga terkena bola saat jam pulang.', initialAction: 'Area di bawah jendela dipasang tanda hati-hati.',
        reportedById: guard.id, handlerUserId: stafU.id, triageDueAt: at(t0, '15:20'), triagedAt: at(y, '16:00'), version: 2,
      }, [
        { actorId: guard.id, action: 'REPORTED', toStatus: 'REPORTED', at: at(y, '15:20') },
        { actorId: admin.id, action: 'TRIAGED', fromStatus: 'REPORTED', toStatus: 'TRIAGED', at: at(y, '16:00') },
        { actorId: stafU.id, action: 'NOTE', fromStatus: 'TRIAGED', toStatus: 'IN_PROGRESS', note: 'Sudah dicek, perlu penggantian kaca. Menunggu tiket perbaikan.', at: at(t0, '07:30') },
      ]);
      const now = new Date();
      const recent = new Date(now.getTime() - 50 * 60 * 1000);
      await inc(3, {
        category: 'INTRUDER', level: 'HIGH', status: 'REPORTED', occurredAt: recent, createdAt: recent, buildingId: gA.id, locationNote: 'Pagar samping dekat kantin',
        title: 'Orang tidak dikenal memanjat pagar samping', description: 'Seorang pria tanpa badge terlihat memanjat pagar samping lalu pergi ke arah jalan saat ditegur.', initialAction: 'Ditegur dari pos, area pagar diperiksa.',
        reportedById: guard.id, triageDueAt: new Date(recent.getTime() + 15 * 60 * 1000),
      }, [{ actorId: guard.id, action: 'REPORTED', toStatus: 'REPORTED', at: recent }]);
      const r4 = await inc(4, {
        category: 'VIOLENCE', level: 'MEDIUM', status: 'TRIAGED', occurredAt: at(y, '10:05'), createdAt: at(y, '10:20'), buildingId: gA.id, locationNote: 'Kantin',
        title: 'Perkelahian siswa di kantin', description: 'Dua siswa saling dorong saat istirahat; satu siswa lecet di siku dan dibawa ke ruang guru.', initialAction: 'Dipisahkan, siswa yang lecet diobati.',
        reportedById: guard.id, handlerUserId: kepsekU.id, referral: true, triageDueAt: at(t0, '10:20'), triagedAt: at(y, '11:00'), version: 1,
      }, [
        { actorId: guard.id, action: 'REPORTED', toStatus: 'REPORTED', note: 'Ditandai perlu rujukan keselamatan siswa.', at: at(y, '10:20') },
        { actorId: admin.id, action: 'TRIAGED', fromStatus: 'REPORTED', toStatus: 'TRIAGED', at: at(y, '11:00') },
      ]);
      await prisma.securityIncidentParty.create({ data: { incidentId: r4.id, kind: 'STUDENT', role: 'VICTIM', studentId: sevenA[1]!, createdById: guard.id } });
      await prisma.securityIncidentParty.create({ data: { incidentId: r4.id, kind: 'OTHER', role: 'WITNESS', name: 'Penjaga kantin', createdById: guard.id } });
    }
  }

  // R3d-1 (ADR 0011): kantin (dua kios, menu, jendela ambil, pesanan) dan antar-jemput (halte, rute berversi,
  // kendaraan, pendamping, pendaftaran termasuk daftar tunggu, perjalanan hari ini dengan satu siswa belum turun).
  {
    const tz = school.timezone;
    const t0 = todayIn(tz);
    const y = addDays(t0, -1);
    const at = (date: string, time: string) => atTimeIn(date, time, tz);
    const user = (email: string) => prisma.user.findUniqueOrThrow({ where: { email } });
    const [siswaU, waliU, stafU] = await Promise.all(['siswa@smartschool.test', 'wali@smartschool.test', 'staf@smartschool.test'].map(user));
    const [andiId, bungaId, citraId, dimasId, ekaId, fajarId] = studentIds as [string, string, string, string, string, string];

    // Akun siswa kedua (Bunga) agar antrean kantin berisi pesanan dari lebih dari satu akun.
    const bunga = await prisma.student.findUniqueOrThrow({ where: { id: bungaId } });
    await prisma.person.update({ where: { id: bunga.personId }, data: { email: 'siswa2@smartschool.test' } });
    const bungaU = await account(bunga.personId, 'siswa2@smartschool.test', ['STUDENT']);

    // Kantin.
    const tenant = (code: string, name: string, location: string, contactName: string) =>
      prisma.canteenTenant.upsert({
        where: { schoolId_code: { schoolId: school.id, code } },
        create: { schoolId: school.id, code, name, location, contactName, contactPhone: '081300000000', contractFrom: d('2026-07-13'), contractUntil: d('2027-06-30') },
        update: {},
      });
    const kiosA = await tenant('A', 'Kios Bu Sari', 'Kantin Gedung A, kios 1', 'Sari Rahayu');
    const kiosB = await tenant('B', 'Kios Pak Darto', 'Kantin Gedung A, kios 2', 'Darto Wibowo');
    const member = async (tenantId: string, fullName: string, email: string) => {
      let p = await prisma.person.findFirst({ where: { schoolId: school.id, email } });
      if (!p) p = await prisma.person.create({ data: { schoolId: school.id, fullName, email } });
      await prisma.canteenTenantMember.upsert({ where: { personId: p.id }, create: { tenantId, personId: p.id, createdById: admin.id }, update: {} });
      return account(p.id, email, ['CANTEEN']);
    };
    const kantinU = await member(kiosA.id, 'Sari Rahayu', 'kantin@smartschool.test');
    await member(kiosB.id, 'Darto Wibowo', 'kantin2@smartschool.test');
    const pickupWindow = (name: string, orderCutoff: string, pickupStart: string, pickupEnd: string) =>
      prisma.canteenPickupWindow.upsert({ where: { schoolId_name: { schoolId: school.id, name } }, create: { schoolId: school.id, name, orderCutoff, pickupStart, pickupEnd }, update: {} });
    const ist1 = await pickupWindow('Istirahat 1', '08:00', '09:30', '10:00');
    const ist2 = await pickupWindow('Istirahat 2', '10:30', '12:00', '12:30');
    const item = async (tenantId: string, name: string, category: 'FOOD' | 'DRINK' | 'SNACK', price: number, allergens: string[], description: string | null, status: 'APPROVED' | 'PENDING', createdById: string) => {
      const existing = await prisma.menuItem.findUnique({ where: { tenantId_name: { tenantId, name } } });
      if (existing) return existing;
      return prisma.menuItem.create({
        data: {
          tenantId, name, category, price, allergens, description, status, createdById,
          ...(status === 'APPROVED' ? { decidedById: stafU.id, decidedAt: at(addDays(t0, -30), '09:00') } : {}),
          prices: { create: { price, createdById } },
        },
      });
    };
    const nasgor = await item(kiosA.id, 'Nasi goreng ayam', 'FOOD', 12000, ['EGG', 'SOY'], 'Dengan telur dadar dan kerupuk', 'APPROVED', stafU.id);
    const mie = await item(kiosA.id, 'Mie ayam', 'FOOD', 11000, ['GLUTEN', 'SOY'], null, 'APPROVED', stafU.id);
    const esteh = await item(kiosA.id, 'Es teh manis', 'DRINK', 3000, [], null, 'APPROVED', stafU.id);
    await item(kiosA.id, 'Susu cokelat', 'DRINK', 5000, ['MILK'], 'Kemasan 200 ml', 'APPROVED', stafU.id);
    const uduk = await item(kiosB.id, 'Nasi uduk', 'FOOD', 10000, ['EGG', 'PEANUT'], 'Dengan telur balado dan sambal kacang', 'APPROVED', stafU.id);
    const roti = await item(kiosB.id, 'Roti bakar', 'SNACK', 7000, ['GLUTEN', 'MILK'], 'Cokelat keju', 'APPROVED', stafU.id);
    const pisang = await item(kiosB.id, 'Pisang goreng', 'SNACK', 2000, ['GLUTEN'], null, 'APPROVED', stafU.id);
    const jus = await item(kiosB.id, 'Jus jeruk', 'DRINK', 6000, [], null, 'APPROVED', stafU.id);
    await item(kiosA.id, 'Siomay ikan', 'FOOD', 8000, ['SEAFOOD', 'PEANUT', 'GLUTEN'], 'Menu baru, menunggu persetujuan', 'PENDING', kantinU.id);
    await prisma.menuSoldOut.upsert({ where: { menuItemId_date: { menuItemId: mie.id, date: d(t0) } }, create: { menuItemId: mie.id, date: d(t0), createdById: kantinU.id }, update: {} });

    if (!(await prisma.canteenOrder.findFirst({ where: { schoolId: school.id } }))) {
      const seq = new Map<string, number>();
      const order = async (o: { tenantId: string; studentId: string; by: string; date: string; windowId: string; status: 'PLACED' | 'READY' | 'PICKED_UP' | 'CANCELLED' | 'NOT_PICKED_UP'; createdAt: Date; lines: { m: { id: string; name: string; price: number }; q: number }[]; cancelReason?: string }) => {
        const k = `${o.tenantId}:${o.date}`;
        const n = (seq.get(k) ?? 0) + 1;
        seq.set(k, n);
        await prisma.canteenOrder.create({
          data: {
            schoolId: school.id, tenantId: o.tenantId, studentId: o.studentId, orderedById: o.by, date: d(o.date), windowId: o.windowId, seq: n, status: o.status,
            total: o.lines.reduce((s, l) => s + l.m.price * l.q, 0), createdAt: o.createdAt,
            readyAt: ['READY', 'PICKED_UP'].includes(o.status) ? new Date(o.createdAt.getTime() + 90 * 60_000) : null,
            pickedUpAt: o.status === 'PICKED_UP' ? new Date(o.createdAt.getTime() + 110 * 60_000) : null,
            cancelledAt: o.status === 'CANCELLED' ? new Date(o.createdAt.getTime() + 20 * 60_000) : null,
            cancelReason: o.cancelReason ?? null, cancelledById: o.status === 'CANCELLED' ? o.by : null,
            lines: { create: o.lines.map((l) => ({ menuItemId: l.m.id, name: l.m.name, unitPrice: l.m.price, quantity: l.q })) },
          },
        });
      };
      // Kemarin: diambil, tidak diambil, dibatalkan.
      await order({ tenantId: kiosA.id, studentId: andiId, by: siswaU.id, date: y, windowId: ist1.id, status: 'PICKED_UP', createdAt: at(y, '07:10'), lines: [{ m: nasgor, q: 1 }, { m: esteh, q: 1 }] });
      await order({ tenantId: kiosB.id, studentId: andiId, by: waliU.id, date: y, windowId: ist2.id, status: 'NOT_PICKED_UP', createdAt: at(y, '06:30'), lines: [{ m: roti, q: 1 }] });
      await order({ tenantId: kiosA.id, studentId: bungaId, by: bungaU.id, date: y, windowId: ist2.id, status: 'CANCELLED', createdAt: at(y, '08:40'), lines: [{ m: mie, q: 1 }], cancelReason: 'Membawa bekal dari rumah' });
      // Hari ini: antrean Kios Bu Sari dan Kios Pak Darto.
      await order({ tenantId: kiosA.id, studentId: andiId, by: siswaU.id, date: t0, windowId: ist1.id, status: 'READY', createdAt: at(t0, '06:45'), lines: [{ m: nasgor, q: 1 }, { m: esteh, q: 1 }] });
      await order({ tenantId: kiosA.id, studentId: bungaId, by: bungaU.id, date: t0, windowId: ist1.id, status: 'PLACED', createdAt: at(t0, '07:20'), lines: [{ m: nasgor, q: 2 }] });
      await order({ tenantId: kiosA.id, studentId: bungaId, by: bungaU.id, date: t0, windowId: ist2.id, status: 'PLACED', createdAt: at(t0, '07:25'), lines: [{ m: esteh, q: 1 }] });
      await order({ tenantId: kiosB.id, studentId: andiId, by: waliU.id, date: t0, windowId: ist2.id, status: 'PLACED', createdAt: at(t0, '06:10'), lines: [{ m: uduk, q: 1 }, { m: jus, q: 1 }] });
      await order({ tenantId: kiosB.id, studentId: bungaId, by: bungaU.id, date: t0, windowId: ist1.id, status: 'PICKED_UP', createdAt: at(t0, '06:55'), lines: [{ m: pisang, q: 3 }] });
    }

    // Antar-jemput: kendaraan sekolah (nomor polisi masuk tabel vehicle agar dikenali pos).
    const schoolVehicle = async (plate: string, label: string, seatCapacity: number) => {
      const plateNormalized = plate.replace(/[^A-Z0-9]/g, '');
      const v = await prisma.vehicle.upsert({ where: { schoolId_plateNormalized: { schoolId: school.id, plateNormalized } }, create: { schoolId: school.id, plate, plateNormalized, type: 'OTHER' }, update: {} });
      return prisma.schoolVehicle.upsert({ where: { vehicleId: v.id }, create: { schoolId: school.id, vehicleId: v.id, label, seatCapacity }, update: {} });
    };
    const bus1 = await schoolVehicle('B 7720 SKA', 'Bus Sekolah 1', 20);
    const elf2 = await schoolVehicle('B 7721 SKA', 'Minibus Sekolah 2', 2);
    const stop = (name: string, landmark: string) => prisma.transportStop.upsert({ where: { schoolId_name: { schoolId: school.id, name } }, create: { schoolId: school.id, name, landmark }, update: {} });
    const sTaman = await stop('Halte Taman Kota', 'Depan gerbang taman, sisi timur');
    const sPasar = await stop('Halte Pasar Baru', 'Seberang pintu utama pasar');
    const sGriya = await stop('Halte Griya Asri', 'Pos satpam perumahan');
    const sMasjid = await stop('Halte Masjid Al-Ikhlas', 'Halaman parkir masjid');
    const sPuskes = await stop('Halte Puskesmas Sukamaju', 'Depan puskesmas');
    const [stafEmp, guruEmp] = [await emp('P-005'), await emp('P-003')];
    const route = async (code: string, name: string, defaultVehicleId: string, driverName: string, escortId: string, versions: { from: string; stops: [string, string, string][] }[]) => {
      const r = await prisma.transportRoute.upsert({
        where: { schoolId_code: { schoolId: school.id, code } },
        create: { schoolId: school.id, code, name, defaultVehicleId, driverName, driverPhone: '081400000000' },
        update: {},
      });
      for (const [i, v] of versions.entries()) {
        if (await prisma.transportRouteVersion.findUnique({ where: { routeId_versionNo: { routeId: r.id, versionNo: i + 1 } } })) continue;
        await prisma.transportRouteVersion.create({
          data: { routeId: r.id, versionNo: i + 1, effectiveFrom: d(v.from), createdById: admin.id, stops: { create: v.stops.map(([stopId, morningTime, afternoonTime], n) => ({ stopId, stopOrder: n + 1, morningTime, afternoonTime })) } },
        });
      }
      if (!(await prisma.transportRouteStaff.findFirst({ where: { routeId: r.id } }))) {
        await prisma.transportRouteStaff.create({ data: { routeId: r.id, employeeId: escortId, validFrom: d('2026-07-13'), createdById: admin.id } });
      }
      return r;
    };
    // Rute Utara punya versi baru minggu depan (tambah Halte Griya Asri).
    const rUtara = await route('U1', 'Rute Utara', bus1.id, 'Pak Slamet', stafEmp, [
      { from: '2026-07-13', stops: [[sTaman.id, '06:20', '14:45'], [sPasar.id, '06:35', '14:30']] },
      { from: addDays(t0, 7), stops: [[sGriya.id, '06:10', '14:55'], [sTaman.id, '06:20', '14:45'], [sPasar.id, '06:35', '14:30']] },
    ]);
    const rSelatan = await route('S1', 'Rute Selatan', elf2.id, 'Pak Herman', guruEmp, [
      { from: '2026-07-13', stops: [[sMasjid.id, '06:15', '14:50'], [sPuskes.id, '06:30', '14:35']] },
    ]);

    if (!(await prisma.transportEnrollment.findFirst({ where: { schoolId: school.id } }))) {
      const weekdays = [1, 2, 3, 4, 5];
      const enroll = (data: { studentId: string; routeId: string; pickupStopId?: string; dropoffStopId?: string; direction: 'MORNING' | 'AFTERNOON' | 'BOTH'; status: 'APPLIED' | 'ACCEPTED' | 'WAITLISTED'; handover?: boolean; note?: string; replacesId?: string; startDate?: string; appliedAt: Date }) =>
        prisma.transportEnrollment.create({
          data: {
            schoolId: school.id, studentId: data.studentId, routeId: data.routeId, pickupStopId: data.pickupStopId ?? null, dropoffStopId: data.dropoffStopId ?? null, direction: data.direction,
            weekdays, startDate: d(data.startDate ?? '2026-07-20'), status: data.status, handover: data.handover ?? false, note: data.note ?? null, replacesId: data.replacesId ?? null,
            appliedById: waliU.id, appliedAt: data.appliedAt,
            ...(data.status === 'APPLIED' ? {} : { decidedById: stafU.id, decidedAt: new Date(data.appliedAt.getTime() + 86_400_000) }),
          },
        });
      const applied = at('2026-07-15', '19:00');
      const andiE = await enroll({ studentId: andiId, routeId: rUtara.id, pickupStopId: sTaman.id, dropoffStopId: sTaman.id, direction: 'BOTH', status: 'ACCEPTED', handover: true, note: 'Diserahkan ke ayah atau paman di halte', appliedAt: applied });
      await enroll({ studentId: bungaId, routeId: rUtara.id, pickupStopId: sPasar.id, dropoffStopId: sPasar.id, direction: 'BOTH', status: 'ACCEPTED', appliedAt: applied });
      await enroll({ studentId: citraId, routeId: rUtara.id, dropoffStopId: sTaman.id, direction: 'AFTERNOON', status: 'ACCEPTED', appliedAt: applied });
      await enroll({ studentId: dimasId, routeId: rSelatan.id, pickupStopId: sMasjid.id, dropoffStopId: sMasjid.id, direction: 'BOTH', status: 'ACCEPTED', appliedAt: applied });
      await enroll({ studentId: ekaId, routeId: rSelatan.id, pickupStopId: sPuskes.id, dropoffStopId: sPuskes.id, direction: 'BOTH', status: 'ACCEPTED', appliedAt: applied });
      // Minibus 2 kursi sudah penuh → Fajar di daftar tunggu.
      await enroll({ studentId: fajarId, routeId: rSelatan.id, pickupStopId: sMasjid.id, dropoffStopId: sMasjid.id, direction: 'BOTH', status: 'WAITLISTED', appliedAt: at('2026-07-16', '20:00') });
      // Wali Andi mengajukan pindah halte turun ke Pasar Baru (menunggu keputusan koordinator).
      await enroll({ studentId: andiId, routeId: rUtara.id, pickupStopId: sTaman.id, dropoffStopId: sPasar.id, direction: 'BOTH', status: 'APPLIED', handover: true, replacesId: andiE.id, startDate: addDays(t0, 7), note: 'Pulang ke rumah nenek mulai minggu depan', appliedAt: at(y, '20:15') });
      // Wali memberitahukan Eka tidak ikut pulang besok.
      await prisma.transportSkip.create({ data: { studentId: ekaId, date: d(addDays(t0, 1)), direction: 'AFTERNOON', createdById: waliU.id } });
    }

    // Perjalanan hari ini (hanya hari sekolah): pagi selesai; pulang Rute Utara sedang jalan dengan Andi belum turun.
    if (isoDayOfWeek(t0) <= 5 && !(await prisma.transportTrip.findFirst({ where: { schoolId: school.id, date: d(t0) } }))) {
      const stafUserId = stafU.id;
      const guruU = await user('guru@smartschool.test');
      type Rider = { studentId: string; stopId: string; status: 'SCHEDULED' | 'BOARDED' | 'ALIGHTED' | 'NOT_BOARDED'; boarded?: string; alighted?: string; reason?: 'OWN_PICKUP'; handover?: boolean; handoverTo?: string };
      const trip = async (routeId: string, versionNo: number, direction: 'MORNING' | 'AFTERNOON', vehicleId: string, escortEmployeeId: string, actorId: string, status: 'SCHEDULED' | 'DEPARTED' | 'COMPLETED', departed: string | null, completed: string | null, riders: Rider[]) => {
        const version = await prisma.transportRouteVersion.findUniqueOrThrow({ where: { routeId_versionNo: { routeId, versionNo } } });
        const r = await prisma.transportRoute.findUniqueOrThrow({ where: { id: routeId } });
        const t = await prisma.transportTrip.create({
          data: {
            schoolId: school.id, routeId, versionId: version.id, date: d(t0), direction, vehicleId, driverName: r.driverName, escortEmployeeId, status,
            departedAt: departed ? at(t0, departed) : null, completedAt: completed ? at(t0, completed) : null, version: status === 'SCHEDULED' ? 1 : status === 'DEPARTED' ? 2 : 3,
          },
        });
        for (const x of riders) {
          const enrollment = await prisma.transportEnrollment.findFirst({ where: { studentId: x.studentId, routeId, status: 'ACCEPTED' } });
          const rider = await prisma.transportTripRider.create({
            data: {
              tripId: t.id, studentId: x.studentId, enrollmentId: enrollment?.id ?? null, stopId: x.stopId, status: x.status, notBoardedReason: x.reason ?? null,
              handover: x.handover ?? false, handoverTo: x.handoverTo ?? null, boardedAt: x.boarded ? at(t0, x.boarded) : null, alightedAt: x.alighted ? at(t0, x.alighted) : null,
              version: 1 + (x.boarded ? 1 : 0) + (x.alighted ? 1 : 0) + (x.reason ? 1 : 0),
            },
          });
          const ev = (kind: 'BOARDED' | 'ALIGHTED' | 'NOT_BOARDED', time: string, fromStatus: 'SCHEDULED' | 'BOARDED', toStatus: 'BOARDED' | 'ALIGHTED' | 'NOT_BOARDED', note?: string) =>
            prisma.transportBoardingEvent.create({ data: { riderId: rider.id, kind, stopId: x.stopId, occurredAt: at(t0, time), receivedAt: at(t0, time), actorId, clientKey: `seed-${rider.id}-${kind}`, fromStatus, toStatus, note: note ?? null } });
          if (x.boarded) await ev('BOARDED', x.boarded, 'SCHEDULED', 'BOARDED');
          if (x.alighted) await ev('ALIGHTED', x.alighted, 'BOARDED', 'ALIGHTED', x.handoverTo ? `Diserahkan ke ${x.handoverTo}` : undefined);
          if (x.reason) await ev('NOT_BOARDED', departed ?? '14:30', 'SCHEDULED', 'NOT_BOARDED', 'Dijemput orang tua sendiri');
        }
      };
      await trip(rUtara.id, 1, 'MORNING', bus1.id, stafEmp, stafUserId, 'COMPLETED', '06:10', '06:58', [
        { studentId: andiId, stopId: sTaman.id, status: 'ALIGHTED', boarded: '06:21', alighted: '06:57' },
        { studentId: bungaId, stopId: sPasar.id, status: 'ALIGHTED', boarded: '06:36', alighted: '06:57' },
      ]);
      await trip(rSelatan.id, 1, 'MORNING', elf2.id, guruEmp, guruU.id, 'COMPLETED', '06:05', '06:50', [
        { studentId: dimasId, stopId: sMasjid.id, status: 'ALIGHTED', boarded: '06:16', alighted: '06:49' },
        { studentId: ekaId, stopId: sPuskes.id, status: 'ALIGHTED', boarded: '06:31', alighted: '06:49' },
      ]);
      await trip(rUtara.id, 1, 'AFTERNOON', bus1.id, stafEmp, stafUserId, 'DEPARTED', '14:15', null, [
        { studentId: andiId, stopId: sTaman.id, status: 'BOARDED', boarded: '14:12', handover: true },
        { studentId: bungaId, stopId: sPasar.id, status: 'ALIGHTED', boarded: '14:12', alighted: '14:31' },
        { studentId: citraId, stopId: sTaman.id, status: 'NOT_BOARDED', reason: 'OWN_PICKUP' },
      ]);
      await trip(rSelatan.id, 1, 'AFTERNOON', elf2.id, guruEmp, guruU.id, 'SCHEDULED', null, null, [
        { studentId: dimasId, stopId: sMasjid.id, status: 'SCHEDULED' },
        { studentId: ekaId, stopId: sPuskes.id, status: 'SCHEDULED' },
      ]);
    }
  }

  // R4d (ADR 0012): konselor, UKS, pengaturan keselamatan, laporan/kasus, kunjungan UKS, konseling.
  await employee('P-008', 'Konselor Contoh', 'Guru bimbingan konseling', true, 'bk@smartschool.test', ['COUNSELOR']);
  await employee('P-009', 'Petugas Kesehatan Contoh', 'Petugas ruang kesehatan', false, 'uks@smartschool.test', ['HEALTH']);
  if (!(await prisma.safetyReport.findFirst({ where: { schoolId: school.id } }))) {
    const tz = school.timezone;
    const t0 = todayIn(tz);
    const year = t0.slice(0, 4);
    const now = new Date();
    const ago = (min: number) => new Date(now.getTime() - min * 60_000);
    const user = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
    const [bk, uks, siswa, wali, guru] = await Promise.all(['bk', 'uks', 'siswa', 'wali', 'guru'].map((x) => user(`${x}@smartschool.test`)));
    const [andi, bunga, citra, dimas] = studentIds as [string, string, string, string];
    let nextDay = addDays(t0, 1);
    while (isoDayOfWeek(nextDay) > 5) nextDay = addDays(nextDay, 1);
    await prisma.safetySetting.upsert({
      where: { schoolId: school.id },
      create: { schoolId: school.id, sosEnabled: false, helpContacts: 'Ruang bimbingan konseling (Gedung A lantai 1): 0812-0000-1111\nPos Gerbang Utama: 0812-0000-2222\nDarurat umum: 112', updatedById: admin.id },
      update: {},
    });
    // 1) Di antrean triase: siswa melapor perundungan, nama dirahasiakan dari tim.
    await prisma.safetyReport.create({
      data: {
        schoolId: school.id, reportNo: `LK-${year}-0001`, category: 'BULLYING', narrative: 'Beberapa kakak kelas sering mengambil uang jajan saya di dekat kantin waktu istirahat kedua. Sudah tiga kali minggu ini.',
        whenText: 'Minggu ini, istirahat kedua', placeText: 'Dekat kantin', identityMode: 'HIDDEN', contactMode: 'APP_ONLY', reporterUserId: siswa, reporterRole: 'STUDENT', studentId: andi,
        triageDueAt: atTimeIn(nextDay, '09:00', tz), idempotencyKey: 'seed-lk-1', createdAt: ago(90),
      },
    });
    // 2) Kasus ditangani: wali melaporkan ancaman lewat pesan; wali kelas di tim, satu tugas, permintaan informasi.
    const r2 = await prisma.safetyReport.create({
      data: {
        schoolId: school.id, reportNo: `LK-${year}-0002`, category: 'VERBAL_THREAT', narrative: 'Anak saya menerima pesan bernada ancaman dari teman sekelas di grup kelas. Ia jadi takut berangkat sekolah.',
        whenText: 'Sejak Senin', identityMode: 'SHOWN', contactMode: 'CALL_OK', reporterUserId: wali, reporterRole: 'GUARDIAN', studentId: andi, status: 'CASE_OPENED', urgency: 'MEDIUM',
        triageNote: 'Perlu bicara dengan siswa dan wali kelas.', triagedById: bk, triagedAt: ago(60 * 24 * 2 - 30), triageDueAt: ago(60 * 24), infoRequestedAt: ago(60 * 5), idempotencyKey: 'seed-lk-2', version: 1, createdAt: ago(60 * 24 * 2),
      },
    });
    const c2 = await prisma.safetyCase.create({ data: { schoolId: school.id, reportId: r2.id, urgency: 'MEDIUM', status: 'IN_PROGRESS', ownerUserId: bk, openedAt: ago(60 * 24 * 2 - 30), version: 1 } });
    await prisma.safetyCaseMember.create({ data: { caseId: c2.id, userId: guru, roleLabel: 'Wali kelas', addedById: bk, startAt: ago(60 * 24) } });
    for (const [kind, content, actorId, min] of [
      ['SYSTEM', 'Kasus dibuka oleh Konselor Contoh. Urgensi sedang, penanggung jawab Konselor Contoh.', bk, 60 * 24 * 2 - 30],
      ['CONTACT', 'Menelepon wali; wali bersedia datang Kamis.', bk, 60 * 24 * 2 - 20],
      ['SYSTEM', 'Guru Contoh ditambahkan ke tim sebagai Wali kelas.', bk, 60 * 24],
      ['OBSERVATION', 'Siswa tampak lebih pendiam di kelas dua hari terakhir.', guru, 60 * 20],
      ['SYSTEM', 'Meminta informasi tambahan dari pelapor.', bk, 60 * 5],
    ] as const) await prisma.safetyCaseEvent.create({ data: { caseId: c2.id, kind, content, actorId, createdAt: ago(min) } });
    await prisma.safetyCaseTask.create({ data: { caseId: c2.id, title: 'Bicara dengan siswa yang mengirim pesan', assigneeUserId: guru, dueDate: d(nextDay), createdById: bk } });
    await prisma.safetyMessage.create({ data: { reportId: r2.id, fromReporter: false, authorId: bk, body: 'Terima kasih sudah melapor. Boleh kirimkan tangkapan layar pesan tersebut lewat lampiran di laporan ini?', requestsInfo: true, createdAt: ago(60 * 5) } });
    // 3) Di luar lingkup dengan saran rujukan.
    await prisma.safetyReport.create({
      data: {
        schoolId: school.id, reportNo: `LK-${year}-0003`, category: 'OTHER', narrative: 'Bunga sering terlambat mengumpulkan tugas dan tampak lelah; mungkin perlu bantuan belajar.', identityMode: 'SHOWN', reporterUserId: guru, reporterRole: 'TEACHER',
        studentId: bunga, status: 'OUT_OF_SCOPE', urgency: 'LOW', outOfScopeReason: 'Bukan masalah keselamatan. Silakan ajukan konseling belajar lewat menu Konseling.', triagedById: bk, triagedAt: ago(60 * 24 * 3), triageDueAt: ago(60 * 24 * 3), idempotencyKey: 'seed-lk-3', version: 1, createdAt: ago(60 * 24 * 4),
      },
    });
    // UKS: Citra masih di UKS, Dimas sudah kembali ke kelas.
    await prisma.healthVisit.create({ data: { schoolId: school.id, studentId: citra, arrivedAt: ago(25), complaint: 'ILLNESS', complaintNote: 'Pusing dan mual sejak jam ke-3.', actionNote: 'Istirahat, minum air hangat.', recordedById: uks } });
    await prisma.healthVisit.create({ data: { schoolId: school.id, studentId: dimas, arrivedAt: ago(150), complaint: 'MINOR_INJURY', complaintNote: 'Lutut lecet jatuh saat olahraga.', actionNote: 'Dibersihkan dan diplester.', outcome: 'BACK_TO_CLASS', leftAt: ago(135), recordedById: uks, closedById: uks, version: 1 } });
    // Konseling: permintaan baru dari Andi; janji besok untuk Bunga dari guru.
    await prisma.counselingRequest.create({ data: { schoolId: school.id, studentId: andi, requesterUserId: siswa, requesterRole: 'STUDENT', topic: 'CAREER', note: 'Bingung memilih SMA.', preferredText: 'Setelah pulang sekolah', createdAt: ago(120) } });
    const cr = await prisma.counselingRequest.create({ data: { schoolId: school.id, studentId: bunga, requesterUserId: guru, requesterRole: 'TEACHER', topic: 'LEARNING', note: 'Sering terlambat mengumpulkan tugas.', status: 'SCHEDULED', counselorUserId: bk, version: 1, createdAt: ago(60 * 24) } });
    const bkRoom = await prisma.room.findFirst({ where: { isActive: true, floor: { building: { schoolId: school.id } } }, orderBy: { code: 'asc' } });
    await prisma.counselingAppointment.create({ data: { requestId: cr.id, counselorUserId: bk, startsAt: atTimeIn(nextDay, '10:00', tz), endsAt: atTimeIn(nextDay, '10:45', tz), roomId: bkRoom?.id ?? null } });
  }

  // R3c (ADR 0013): keuangan. Rekening di bawah ini nomor contoh, bukan rekening sungguhan.
  await prisma.studentGuardian.updateMany({ where: { studentId: studentIds[0]!, guardian: { person: { email: 'wali@smartschool.test' } } }, data: { canViewFinance: true } });
  if (!(await prisma.feeItem.findFirst({ where: { schoolId: school.id } }))) {
    const t0 = todayIn(school.timezone);
    const yr = Number(t0.slice(0, 4));
    const month = t0.slice(0, 7);
    const prevMonth = addDays(`${month}-01`, -1).slice(0, 7);
    const user = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
    const [stafU, waliU] = await Promise.all([user('staf@smartschool.test'), user('wali@smartschool.test')]);
    const fy = await prisma.academicYear.findFirstOrThrow({ where: { schoolId: school.id, status: 'ACTIVE' } });
    await prisma.financeSetting.upsert({
      where: { schoolId: school.id },
      create: { schoolId: school.id, bankName: 'Bank Contoh', accountNumber: '0000-1111-2222', accountHolder: 'Yayasan Sekolah Contoh', instructions: 'Cantumkan NIS siswa pada berita transfer. Konfirmasi transfer lewat menu Keuangan.', reminderDaysBefore: 3, updatedById: admin.id },
      update: {},
    });
    const fee = (code: string, name: string, category: 'TUITION' | 'ACTIVITY' | 'EXAM', description: string) => prisma.feeItem.create({ data: { schoolId: school.id, code, name, category, description } });
    const spp = await fee('SPP', 'SPP', 'TUITION', 'Iuran bulanan sekolah.');
    await fee('KEG', 'Kegiatan siswa', 'ACTIVITY', 'Kegiatan per semester (study tour, pentas seni).');
    await fee('UJIAN', 'Ujian', 'EXAM', 'Biaya ujian akhir semester.');
    const plan = await prisma.feePlanVersion.create({ data: { schoolId: school.id, feeItemId: spp.id, academicYearId: fy.id, name: 'SPP 2026/2027', frequency: 'MONTHLY', amount: 350000, gradeLevelIds: [], createdById: stafU } });
    let tg = 0;
    let kw = 0;
    const num = (k: 'TG' | 'KW') => `${k}-${yr}-${String(k === 'TG' ? ++tg : ++kw).padStart(5, '0')}`;
    const periodName = (pd: string) => `${['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'][Number(pd.slice(5, 7)) - 1]} ${pd.slice(0, 4)}`;
    const invoices: Record<string, string> = {};
    for (const pd of [prevMonth, month]) {
      const due = `${pd}-10`;
      const batch = await prisma.billingBatch.create({ data: { schoolId: school.id, planId: plan.id, period: pd, dueDate: d(due), invoiceCount: studentIds.length, totalAmount: 350000 * studentIds.length, createdById: stafU } });
      for (const sid of studentIds) {
        const title = `SPP 2026/2027 · ${periodName(pd)}`;
        const inv = await prisma.invoice.create({
          data: { schoolId: school.id, number: num('TG'), studentId: sid, batchId: batch.id, title, period: pd, dueDate: d(due), total: 350000, createdById: stafU, issuedAt: d(`${pd}-01`), lines: { create: { feeItemId: spp.id, description: title, quantity: 1, unitPrice: 350000, discount: 0, lineTotal: 350000 } } },
        });
        await prisma.feeAssessment.create({ data: { planId: plan.id, studentId: sid, period: pd, amount: 350000, invoiceId: inv.id } });
        invoices[`${sid}:${pd}`] = inv.id;
      }
    }
    // Bulan lalu: semua lunas tunai kecuali siswa terakhir (lewat jatuh tempo).
    for (const sid of studentIds.slice(0, -1)) {
      const p = await prisma.payment.create({ data: { schoolId: school.id, number: num('KW'), studentId: sid, channel: 'CASH', source: 'STAFF', status: 'CONFIRMED', amount: 350000, paidOn: d(`${prevMonth}-08`), submittedById: stafU, confirmedById: stafU, confirmedAt: d(`${prevMonth}-08`), idempotencyKey: `seed-pay-${sid}` } });
      await prisma.paymentAllocation.create({ data: { paymentId: p.id, invoiceId: invoices[`${sid}:${prevMonth}`]!, amount: 350000 } });
      await prisma.invoice.update({ where: { id: invoices[`${sid}:${prevMonth}`]! }, data: { paid: 350000, status: 'PAID' } });
    }
    // Bulan ini: Andi transfer, menunggu verifikasi tata usaha.
    await prisma.payment.create({ data: { schoolId: school.id, studentId: studentIds[0]!, channel: 'BANK_TRANSFER', source: 'GUARDIAN', status: 'PENDING', amount: 350000, paidOn: d(t0), externalRef: 'TRF-CONTOH-0001', payerName: 'Wali Contoh', preferredInvoiceId: invoices[`${studentIds[0]}:${month}`]!, submittedById: waliU, idempotencyKey: 'seed-transfer-1' } });
    // Pengajuan keringanan 50% untuk Bunga, menunggu kepala sekolah.
    await prisma.discountGrant.create({ data: { schoolId: school.id, studentId: studentIds[1]!, feeItemId: spp.id, kind: 'PERCENT', value: 50, validFrom: d(addDays(`${month}-01`, 31).slice(0, 7) + '-01'), reason: 'Orang tua terdampak PHK; surat keterangan dari kelurahan terlampir di arsip TU.', requestedById: stafU } });
    await prisma.financeSequence.createMany({ data: [{ schoolId: school.id, kind: 'TG', year: yr, last: tg }, { schoolId: school.id, kind: 'KW', year: yr, last: kw }] });
  }

  // R3d-2 (ADR 0014): tarif antar-jemput, jenis biaya antar-jemput, dan saldo kantin Andi (isi tunai + satu pesanan saldo).
  if (!(await prisma.canteenWallet.findFirst({ where: { schoolId: school.id } }))) {
    const t0 = todayIn(school.timezone);
    const yr = Number(t0.slice(0, 4));
    const stafId = (await prisma.user.findUniqueOrThrow({ where: { email: 'staf@smartschool.test' } })).id;
    await prisma.transportRoute.updateMany({ where: { schoolId: school.id, code: 'U1', feeRoundTrip: null }, data: { feeRoundTrip: 450000, feeOneWay: 275000 } });
    await prisma.transportRoute.updateMany({ where: { schoolId: school.id, code: { not: 'U1' }, feeRoundTrip: null }, data: { feeRoundTrip: 400000, feeOneWay: 250000 } });
    if (!(await prisma.feeItem.findFirst({ where: { schoolId: school.id, category: 'TRANSPORT' } }))) {
      await prisma.feeItem.create({ data: { schoolId: school.id, code: 'ANTAR', name: 'Antar-jemput', category: 'TRANSPORT', description: 'Iuran bulanan antar-jemput sekolah, menurut rute dan arah.' } });
    }
    const andi = studentIds[0]!;
    const seqRow = await prisma.financeSequence.upsert({ where: { schoolId_kind_year: { schoolId: school.id, kind: 'KW', year: yr } }, create: { schoolId: school.id, kind: 'KW', year: yr, last: 1 }, update: { last: { increment: 1 } } });
    const topupOn = addDays(t0, -6);
    const topup = await prisma.payment.create({
      data: { schoolId: school.id, purpose: 'CANTEEN_TOPUP', number: `KW-${yr}-${String(seqRow.last).padStart(5, '0')}`, studentId: andi, channel: 'CASH', source: 'STAFF', status: 'CONFIRMED', amount: 100000, paidOn: d(topupOn), payerName: 'Wali Contoh', submittedById: stafId, confirmedById: stafId, confirmedAt: d(topupOn), idempotencyKey: 'seed-topup-andi' },
    });
    let balance = 100000;
    await prisma.canteenWalletEntry.create({ data: { schoolId: school.id, studentId: andi, kind: 'TOPUP', amount: 100000, balanceAfter: balance, paymentId: topup.id, createdById: stafId, createdAt: d(topupOn) } });
    // Pesanan Andi kemarin yang sudah diambil dibayar dengan saldo.
    const paid = await prisma.canteenOrder.findFirst({ where: { schoolId: school.id, studentId: andi, status: 'PICKED_UP', date: { lt: d(t0) } }, orderBy: { date: 'desc' } });
    if (paid) {
      await prisma.canteenOrder.update({ where: { id: paid.id }, data: { paymentMethod: 'WALLET' } });
      balance -= paid.total;
      await prisma.canteenWalletEntry.create({ data: { schoolId: school.id, studentId: andi, kind: 'ORDER', amount: -paid.total, balanceAfter: balance, orderId: paid.id, createdById: paid.orderedById, createdAt: paid.createdAt } });
    }
    await prisma.canteenWallet.create({ data: { studentId: andi, schoolId: school.id, balance, dailyLimit: 25000 } });
  }

  // R4c-1 (ADR 0015): dua titik akses, satu perangkat, kartu QR untuk siswa dan pegawai aktif, contoh event hari ini.
  if (!(await prisma.accessPoint.findFirst({ where: { schoolId: school.id } }))) {
    const tz = school.timezone;
    const t0 = todayIn(tz);
    const secret = validateEnv(process.env).APP_SECRET;
    const sha = (v: string) => createHash('sha256').update(v).digest('hex');
    const [gA, gB] = await Promise.all(['A', 'B'].map((code) => prisma.building.findFirstOrThrow({ where: { schoolId: school.id, code } })));
    const postA = await prisma.securityPost.findUniqueOrThrow({ where: { roomId: (await roomByCode('A-POS')).id } });
    const guard = await prisma.user.findUniqueOrThrow({ where: { email: 'keamanan@smartschool.test' } });
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@smartschool.test' } });
    const main = await prisma.accessPoint.create({ data: { schoolId: school.id, buildingId: gA.id, code: 'A-GERBANG', name: 'Gerbang depan', direction: 'BOTH', opensAt: '05:30', closesAt: '18:00', postId: postA.id } });
    const side = await prisma.accessPoint.create({ data: { schoolId: school.id, buildingId: gB.id, code: 'B-SAMPING', name: 'Pintu samping gedung B', direction: 'BOTH', opensAt: '06:00', closesAt: '16:00' } });
    // Kunci perangkat contoh tidak disimpan di mana pun; admin menggantinya di menu Titik akses sebelum dipakai.
    const reader = await prisma.accessDevice.create({ data: { schoolId: school.id, accessPointId: side.id, name: 'Pembaca kartu samping', kind: 'CARD_READER', deviceRef: 'CONTOH-001', secretHash: sha(randomBytes(32).toString('base64url')) } });
    const holders = await prisma.person.findMany({ where: { schoolId: school.id, OR: [{ student: { status: 'ACTIVE' } }, { employee: { status: 'ACTIVE' } }] }, select: { id: true, student: { select: { id: true } } }, orderBy: { fullName: 'asc' } });
    const cards = new Map<string, string>();
    for (const h of holders) {
      const token = base32Encode(randomBytes(16));
      const c = await prisma.credential.create({ data: { schoolId: school.id, personId: h.id, tokenHash: sha(token), tokenSealed: sealSecret(token, secret), issuedById: admin.id } });
      cards.set(h.id, c.id);
    }
    const students = holders.filter((h) => h.student).slice(0, 4);
    const staff = holders.filter((h) => !h.student).slice(0, 2);
    const ev = (personId: string, kind: 'STUDENT' | 'EMPLOYEE', time: string, extra: Partial<{ accessPointId: string; buildingId: string; source: 'TABLET' | 'DEVICE'; deviceId: string; externalEventId: string }> = {}) =>
      prisma.accessEvent.create({ data: { schoolId: school.id, accessPointId: main.id, buildingId: gA.id, source: 'TABLET', recordedById: extra.source === 'DEVICE' ? null : guard.id, credentialId: cards.get(personId) ?? null, personId, subjectKind: kind, direction: 'IN', decision: 'GRANTED', occurredAt: atTimeIn(t0, time, tz), receivedAt: atTimeIn(t0, time, tz), ...extra } });
    for (const [i, s] of students.entries()) await ev(s.id, 'STUDENT', `06:${String(40 + i * 3).padStart(2, '0')}`);
    for (const [i, e] of staff.entries()) await ev(e.id, 'EMPLOYEE', `06:${String(30 + i * 5).padStart(2, '0')}`, { accessPointId: side.id, buildingId: gB.id, source: 'DEVICE', deviceId: reader.id, externalEventId: `seed-${i}` });
    await prisma.accessEvent.create({ data: { schoolId: school.id, accessPointId: main.id, buildingId: gA.id, source: 'TABLET', recordedById: guard.id, direction: 'IN', decision: 'UNKNOWN', reason: 'Kartu tidak terdaftar.', occurredAt: atTimeIn(t0, '06:52', tz), receivedAt: atTimeIn(t0, '06:52', tz) } });
    await prisma.accessAnomaly.create({ data: { schoolId: school.id, kind: 'CLOCK_SKEW', accessPointId: side.id, buildingId: gB.id, deviceId: reader.id, detail: 'Jam Pembaca kartu samping selisih 185 detik dari server.', dedupeKey: `cs:${reader.id}:${t0}` } });
  }

  // R4c-2 (ADR 0016): kamera, panel alarm, contoh alarm (satu uji), permintaan rekaman.
  if (!(await prisma.cameraReference.findFirst({ where: { schoolId: school.id } }))) {
    const tz = school.timezone;
    const t0 = todayIn(tz);
    const sha = (v: string) => createHash('sha256').update(v).digest('hex');
    const [gA, gB] = await Promise.all(['A', 'B'].map((code) => prisma.building.findFirstOrThrow({ where: { schoolId: school.id, code } })));
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@smartschool.test' } });
    const guard = await prisma.user.findUniqueOrThrow({ where: { email: 'keamanan@smartschool.test' } });
    const head = await prisma.user.findUniqueOrThrow({ where: { email: 'kepsek@smartschool.test' } });
    const [cGate] = await Promise.all([
      prisma.cameraReference.create({ data: { schoolId: school.id, buildingId: gA.id, name: 'CAM-01 Gerbang depan', coverage: 'Gerbang depan dan area antar-jemput', operator: 'Tim sarpras', systemRef: 'NVR1-CH01' } }),
      prisma.cameraReference.create({ data: { schoolId: school.id, buildingId: gA.id, name: 'CAM-02 Lobi gedung A', coverage: 'Lobi dan meja resepsionis', operator: 'Tim sarpras', systemRef: 'NVR1-CH02' } }),
      prisma.cameraReference.create({ data: { schoolId: school.id, buildingId: gB.id, name: 'CAM-05 Pintu samping B', coverage: 'Pintu samping dan lorong lantai 1', operator: 'Tim sarpras', systemRef: 'NVR2-CH01', status: 'BROKEN' } }),
    ]);
    const side = await prisma.accessPoint.findFirst({ where: { schoolId: school.id, code: 'B-SAMPING' } });
    const panel = side ? await prisma.accessDevice.create({ data: { schoolId: school.id, accessPointId: side.id, name: 'Panel alarm gedung B', kind: 'ALARM_PANEL', deviceRef: 'CONTOH-ALARM', secretHash: sha(randomBytes(32).toString('base64url')) } }) : null;
    const y = addDays(t0, -1);
    const at = (d: string, t: string) => atTimeIn(d, t, tz);
    await prisma.securitySignal.create({ data: { schoolId: school.id, kind: 'FORCED_DOOR', buildingId: gB.id, accessPointId: side?.id, deviceId: panel?.id, externalEventId: panel ? 'seed-alarm-1' : null, source: 'DEVICE', note: 'Pintu samping terbuka di luar jam.', occurredAt: at(y, '19:12'), receivedAt: at(y, '19:12'), status: 'CLOSED', acknowledgedAt: at(y, '19:13'), acknowledgedById: guard.id, closedAt: at(y, '19:25'), closedById: guard.id, outcome: 'FALSE_ALARM', closeNote: 'Pintu tidak terkunci rapat tertiup angin; sudah dikunci.' } });
    await prisma.securitySignal.create({ data: { schoolId: school.id, kind: 'FIRE', buildingId: gA.id, source: 'GUARD', isTest: true, note: 'Uji rutin bulanan.', occurredAt: at(t0, '07:30'), receivedAt: at(t0, '07:30'), reportedById: admin.id, status: 'CLOSED', acknowledgedAt: at(t0, '07:31'), acknowledgedById: admin.id, closedAt: at(t0, '07:35'), closedById: admin.id, outcome: 'HANDLED', closeNote: 'Uji selesai, sirene berbunyi normal.' } });
    await prisma.footageRequest.create({ data: { schoolId: school.id, cameraId: cGate.id, fromAt: at(y, '15:00'), toAt: at(y, '15:30'), reason: 'Memastikan kendaraan yang menyerempet pagar saat jam pulang.', requestedById: head.id } });
  }

  console.log(`Seed selesai: ${school.name}. Akun contoh memakai kata sandi dari prisma/seed.ts (DEV_PASSWORD).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
