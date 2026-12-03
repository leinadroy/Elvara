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
 *
 * Contoh R4b: area parkir per gedung, kendaraan pegawai (guru, kepala sekolah), dua kendaraan tamu/vendor di dalam
 * Gedung A, empat insiden (selesai, ditangani, baru tingkat tinggi, dan satu bertanda rujukan keselamatan siswa).
 *
 * Contoh R2 di 7A: nilai lengkap MTK/BIN/IPA, satu penilaian draf, tugas bernilai + latihan tanpa nilai,
 * rapor Andi menunggu persetujuan, rapor Bunga siap diajukan, rapor Citra masih kurang deskripsi IPA.
 */
import 'dotenv/config';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type RoleKey } from '../src/generated/prisma/client.js';
import { hashPassword } from '../src/auth/crypto.js';
import { addDays, atTimeIn, todayIn } from '../src/common/school-time.js';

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
  await employee('P-004', 'Wakasek Kurikulum', 'Wakil Kepala Sekolah Kurikulum', true, 'kurikulum@smartschool.test', ['CURRICULUM', 'TEACHER']);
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
            first = await prisma.workShift.create({ data: { schoolId: school.id, employeeId: sch.employeeId, scheduleId: sch.id, title: sch.title, startsAt: atTimeIn(day, sch.startTime, tz), endsAt: atTimeIn(day, sch.endTime, tz), roomId: sch.roomId, createdById: admin.id } });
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
                { schoolId: school.id, employeeId: sch.employeeId, kind: 'CHECK_IN', eventAt: checkInAt, idempotencyKey: randomUUID(), createdById: user.id },
                { schoolId: school.id, employeeId: sch.employeeId, kind: 'CHECK_OUT', eventAt: checkOutAt, idempotencyKey: randomUUID(), createdById: user.id },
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

  console.log(`Seed selesai: ${school.name}. Akun contoh memakai kata sandi dari prisma/seed.ts (DEV_PASSWORD).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
