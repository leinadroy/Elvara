/**
 * Data uji skala sekolah untuk mengukur kecepatan alur R2 (bukan data contoh harian).
 * Membuat SATU sekolah terpisah ("Sekolah Uji Skala") dengan:
 *   3 tingkat × 8 rombel = 24 rombel × 32 siswa = 768 siswa, 8 mapel, 24 guru (masing-masing 8 penugasan
 *   dan wali kelas satu rombel), skema nilai terbit per mapel × tingkat, 6 penilaian terbit per penugasan
 *   (± 37 ribu nilai), deskripsi rapor lengkap, dan 60 hari absensi (± 46 ribu catatan).
 *
 * Jalankan hanya ke database terpisah:  SCALE_DATABASE_URL=... npm run db:seed:scale -w api
 * Akun (kata sandi = DEV_PASSWORD seed contoh): guru00@skala.test (wali kelas 7-1), kurikulum@skala.test,
 * kepsek@skala.test, siswa0000@skala.test.
 */
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type AttendanceStatus, type RoleKey } from '../src/generated/prisma/client.js';
import { hashPassword } from '../src/auth/crypto.js';
import { addDays, isoDayOfWeek, todayIn } from '../src/common/school-time.js';

const url = process.env.SCALE_DATABASE_URL;
if (process.env.NODE_ENV === 'production') throw new Error('Seed skala tidak boleh dijalankan di production.');
if (!url) throw new Error('Isi SCALE_DATABASE_URL dengan database terpisah (mis. database tes).');
if (url === process.env.DATABASE_URL) throw new Error('SCALE_DATABASE_URL tidak boleh sama dengan DATABASE_URL (database development).');

const PASSWORD = process.env.SEED_PASSWORD ?? 'SmartSchool#2026';
const GRADES = ['7', '8', '9'];
const CLASSES_PER_GRADE = 8;
const STUDENTS_PER_CLASS = 32;
const SUBJECTS = ['MTK', 'BIN', 'IPA', 'IPS', 'BIG', 'PPKN', 'PJOK', 'SBD'];
const ASSESSMENTS: [string, string][] = [['FORMATIF', 'Tugas 1'], ['FORMATIF', 'Tugas 2'], ['FORMATIF', 'Kuis 1'], ['FORMATIF', 'Kuis 2'], ['STS', 'Sumatif tengah semester'], ['SAS', 'Sumatif akhir semester']];
const ATTENDANCE_DAYS = 60;

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const chunk = <T>(rows: T[], size = 2000) => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
async function insert<T>(label: string, rows: T[], create: (data: T[]) => Promise<unknown>) {
  const started = Date.now();
  for (const part of chunk(rows)) await create(part);
  console.log(`  ${label}: ${rows.length} baris (${((Date.now() - started) / 1000).toFixed(1)} dtk)`);
}

async function main() {
  if (await prisma.school.findFirst({ where: { npsn: '99999999' } })) {
    console.log('Sekolah Uji Skala sudah ada; tidak ada yang diubah.');
    return;
  }
  const passwordHash = await hashPassword(PASSWORD);
  const school = await prisma.school.create({ data: { name: 'Sekolah Uji Skala', npsn: '99999999', address: 'Data sintetis untuk uji kecepatan' } });
  const s = school.id;
  const today = todayIn(school.timezone);
  const year = await prisma.academicYear.create({ data: { schoolId: s, name: 'Uji 2026/2027', startDate: d(addDays(today, -140)), endDate: d(addDays(today, 200)), status: 'ACTIVE' } });
  const term = await prisma.term.create({ data: { academicYearId: year.id, name: 'Semester Uji', sequence: 1, startDate: d(addDays(today, -140)), endDate: d(addDays(today, 30)) } });

  const people: { id: string; schoolId: string; fullName: string; email?: string }[] = [];
  const users: { id: string; email: string; passwordHash: string; personId: string }[] = [];
  const roles: { userId: string; role: RoleKey; schoolId: string }[] = [];
  const account = (personId: string, email: string, role: RoleKey) => {
    const id = randomUUID();
    users.push({ id, email, passwordHash, personId });
    roles.push({ userId: id, role, schoolId: s });
    return id;
  };

  // Pegawai: 24 guru + kurikulum + kepala sekolah.
  const employees: { id: string; personId: string; schoolId: string; employeeNumber: string; position: string; isTeacher: boolean }[] = [];
  const teacherIds: string[] = [];
  for (let t = 0; t < GRADES.length * SUBJECTS.length; t++) {
    const personId = randomUUID();
    const email = `guru${String(t).padStart(2, '0')}@skala.test`;
    people.push({ id: personId, schoolId: s, fullName: `Guru Uji ${t}`, email });
    const id = randomUUID();
    employees.push({ id, personId, schoolId: s, employeeNumber: `SK-G${t}`, position: 'Guru', isTeacher: true });
    teacherIds.push(id);
    account(personId, email, 'TEACHER');
  }
  for (const [email, name, role] of [['kurikulum@skala.test', 'Kurikulum Uji', 'CURRICULUM'], ['kepsek@skala.test', 'Kepala Sekolah Uji', 'MANAGEMENT']] as const) {
    const personId = randomUUID();
    people.push({ id: personId, schoolId: s, fullName: name, email });
    employees.push({ id: randomUUID(), personId, schoolId: s, employeeNumber: `SK-${role}`, position: name, isTeacher: false });
    account(personId, email, role);
  }

  // Struktur: tingkat, mapel, rombel, siswa, penempatan, wali kelas, penugasan.
  const grades = GRADES.map((code, i) => ({ id: randomUUID(), schoolId: s, code, ordinal: i + 1, name: `Kelas ${code}` }));
  const subjects = SUBJECTS.map((code) => ({ id: randomUUID(), schoolId: s, code, name: `Mapel ${code}` }));
  const classes = grades.flatMap((g) => Array.from({ length: CLASSES_PER_GRADE }, (_, i) => ({ id: randomUUID(), schoolId: s, academicYearId: year.id, gradeLevelId: g.id, code: `${g.code}-${i + 1}`, capacity: STUDENTS_PER_CLASS })));
  const students: { id: string; personId: string; schoolId: string; nis: string }[] = [];
  const enrollments: { id: string; studentId: string; classGroupId: string; validFrom: Date }[] = [];
  classes.forEach((c, ci) => {
    for (let k = 0; k < STUDENTS_PER_CLASS; k++) {
      const n = ci * STUDENTS_PER_CLASS + k;
      const personId = randomUUID();
      const email = `siswa${String(n).padStart(4, '0')}@skala.test`;
      people.push({ id: personId, schoolId: s, fullName: `Siswa Uji ${String(n).padStart(4, '0')}`, email });
      const id = randomUUID();
      students.push({ id, personId, schoolId: s, nis: `SK${String(n).padStart(5, '0')}` });
      enrollments.push({ id: randomUUID(), studentId: id, classGroupId: c.id, validFrom: term.startDate });
      if (n === 0) account(personId, email, 'STUDENT');
    }
  });
  // Guru t: mapel (t mod 8) di semua rombel tingkat floor(t/8); wali kelas rombel ke-t.
  const assignments = classes.flatMap((c) => {
    const g = grades.findIndex((x) => x.id === c.gradeLevelId);
    return subjects.map((sub, si) => ({ id: randomUUID(), schoolId: s, termId: term.id, classGroupId: c.id, subjectId: sub.id, employeeId: teacherIds[g * SUBJECTS.length + si]! }));
  });
  const homerooms = classes.map((c, i) => ({ classGroupId: c.id, employeeId: teacherIds[i]!, validFrom: term.startDate }));

  console.log('Membuat Sekolah Uji Skala…');
  await insert('person', people, (data) => prisma.person.createMany({ data }));
  await insert('employee', employees, (data) => prisma.employee.createMany({ data }));
  await insert('user', users, (data) => prisma.user.createMany({ data }));
  await insert('user_role_assignment', roles, (data) => prisma.userRole.createMany({ data }));
  await insert('grade_level', grades, (data) => prisma.gradeLevel.createMany({ data }));
  await insert('subject', subjects, (data) => prisma.subject.createMany({ data }));
  await insert('class_group', classes, (data) => prisma.classGroup.createMany({ data }));
  await insert('student', students, (data) => prisma.student.createMany({ data }));
  await insert('enrollment', enrollments, (data) => prisma.enrollment.createMany({ data }));
  await insert('homeroom_assignment', homerooms, (data) => prisma.homeroomAssignment.createMany({ data }));
  await insert('teaching_assignment', assignments, (data) => prisma.teachingAssignment.createMany({ data }));

  // Skema nilai terbit per mapel × tingkat (FORMATIF 30 / STS 30 / SAS 40, KKTP 75).
  const curriculumUser = users.find((u) => u.email === 'kurikulum@skala.test')!.id;
  const componentOf = new Map<string, string>(); // `${subjectId}:${gradeId}:${code}` → componentId
  const schemes = [];
  const components = [];
  for (const g of grades) {
    for (const sub of subjects) {
      const schemeVersionId = randomUUID();
      schemes.push({ id: schemeVersionId, schoolId: s, termId: term.id, subjectId: sub.id, gradeLevelId: g.id, versionNo: 1, status: 'PUBLISHED' as const, passingScore: 75, publishedAt: new Date(), publishedById: curriculumUser, createdById: curriculumUser });
      for (const [i, [code, name, weight]] of ([['FORMATIF', 'Formatif', 30], ['STS', 'Sumatif tengah semester', 30], ['SAS', 'Sumatif akhir semester', 40]] as const).entries()) {
        const id = randomUUID();
        components.push({ id, schemeVersionId, code, name, weight, sortOrder: i });
        componentOf.set(`${sub.id}:${g.id}:${code}`, id);
      }
    }
  }
  await insert('grade_scheme_version', schemes, (data) => prisma.gradeSchemeVersion.createMany({ data }));
  await insert('grade_component', components, (data) => prisma.gradeComponent.createMany({ data }));

  // Penilaian terbit dan nilai: skor deterministik 55–99; sebagian kecil "tidak mengumpulkan".
  const teacherUser = new Map(employees.map((e) => [e.id, users.find((u) => u.personId === e.personId)?.id]));
  const studentsOf = new Map(classes.map((c) => [c.id, enrollments.filter((e) => e.classGroupId === c.id).map((e) => e.studentId)]));
  const assessments = [];
  const entries = [];
  for (const ta of assignments) {
    const gradeId = classes.find((c) => c.id === ta.classGroupId)!.gradeLevelId;
    const userId = teacherUser.get(ta.employeeId)!;
    for (const [i, [code, title]] of ASSESSMENTS.entries()) {
      const id = randomUUID();
      assessments.push({ id, schoolId: s, teachingAssignmentId: ta.id, componentId: componentOf.get(`${ta.subjectId}:${gradeId}:${code}`)!, title, assessedOn: d(addDays(today, -120 + i * 20)), status: 'PUBLISHED' as const, publishedAt: new Date(), publishedById: userId, createdById: userId });
      for (const [k, studentId] of studentsOf.get(ta.classGroupId)!.entries()) {
        const seed = (k * 31 + i * 17 + ta.subjectId.charCodeAt(0)) % 45;
        entries.push(seed === 3 ? { assessmentId: id, studentId, state: 'MISSING' as const, updatedById: userId } : { assessmentId: id, studentId, state: 'SCORED' as const, score: 55 + seed, updatedById: userId });
      }
    }
  }
  await insert('assessment', assessments, (data) => prisma.assessment.createMany({ data }));
  await insert('grade_entry', entries, (data) => prisma.gradeEntry.createMany({ data }));

  // Rapor draf dengan deskripsi lengkap untuk semua siswa × mapel.
  const cards = enrollments.map((e) => ({ id: randomUUID(), schoolId: s, studentId: e.studentId, termId: term.id, classGroupId: e.classGroupId }));
  const cardSubjects = cards.flatMap((c) => subjects.map((sub) => ({ reportCardId: c.id, subjectId: sub.id, highestAchievement: `Menguasai materi utama ${sub.code}.`, needsImprovement: `Latihan soal lanjutan ${sub.code}.` })));
  await insert('report_card', cards, (data) => prisma.reportCard.createMany({ data }));
  await insert('report_card_subject', cardSubjects, (data) => prisma.reportCardSubject.createMany({ data }));

  // Absensi: satu sesi per rombel per hari sekolah (Senin–Jumat), 60 hari terakhir.
  const statuses: AttendanceStatus[] = ['PRESENT', 'PRESENT', 'PRESENT', 'PRESENT', 'PRESENT', 'PRESENT', 'PRESENT', 'PRESENT', 'LATE', 'SICK', 'EXCUSED', 'ABSENT'];
  const sessions = [];
  const records = [];
  const enrollmentOf = new Map(enrollments.map((e) => [e.studentId, e.id]));
  for (let back = 1, made = 0; made < ATTENDANCE_DAYS; back++) {
    const day = addDays(today, -back);
    if (isoDayOfWeek(day) > 5) continue;
    made++;
    for (const [ci, c] of classes.entries()) {
      const id = randomUUID();
      sessions.push({ id, schoolId: s, classGroupId: c.id, sessionDate: d(day), kind: 'AD_HOC' as const, reason: 'Data uji skala', status: 'CLOSED' as const, takenById: teacherIds[ci]!, closedAt: new Date() });
      for (const [k, studentId] of studentsOf.get(c.id)!.entries()) records.push({ sessionId: id, studentId, enrollmentId: enrollmentOf.get(studentId)!, status: statuses[(k + back) % statuses.length]!, finalizedAt: new Date() });
    }
  }
  await insert('student_attendance_session', sessions, (data) => prisma.studentAttendanceSession.createMany({ data }));
  await insert('student_attendance_record', records, (data) => prisma.studentAttendanceRecord.createMany({ data }));
  console.log('Selesai.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
