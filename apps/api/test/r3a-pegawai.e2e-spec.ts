import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { addDays, isoDayOfWeek } from '../src/common/school-time.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { StaffAttendanceService } from '../src/staff/staff-attendance.service.js';
import { createApp, createPrisma, loginAs, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, setupClass, today, type School } from './school-fixture.js';

vi.setConfig({ testTimeout: 120_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let s: School;
let staffId: string;
const d = (x: string) => new Date(`${x}T00:00:00.000Z`);
/** Hari kerja (Senin–Jumat) terakhir sebelum hari ini. */
const lastWeekday = () => {
  let x = addDays(today(), -1);
  while (isoDayOfWeek(x) > 5) x = addDays(x, -1);
  return x;
};
/** n hari kerja (Senin–Jumat) berikutnya mulai besok. */
const nextWeekdays = (n: number) => {
  const out: string[] = [];
  for (let x = addDays(today(), 1); out.length < n; x = addDays(x, 1)) if (isoDayOfWeek(x) <= 5) out.push(x);
  return out;
};

beforeAll(async () => {
  prisma = createPrisma();
  app = await createApp();
});
beforeEach(async () => {
  await resetDb(prisma);
  fx = await seedFixture(prisma);
  s = await seedSchool(prisma, fx);
  staffId = await createUser(prisma, fx, 'Staf Tata Usaha', 'staf@tes.test', 'STAFF', 'employee');
  await createUser(prisma, fx, 'Kepala Sekolah', 'kepsek@tes.test', 'MANAGEMENT', 'employee');
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('R3a pola kerja (E17)', () => {
  it('membuat tugas dari pola, melewati libur, aman diulang', async () => {
    const admin = await loginAs(app, fx.emails.admin);
    const from = addDays(today(), -7);
    const to = addDays(today(), 6);
    await admin.post(api('/work-schedules')).send({ employeeId: staffId, title: 'Layanan TU', weekdays: [1, 2, 3, 4, 5], startTime: '15:00', endTime: '07:30', validFrom: from }).expect(422); // jaga malam > 16 jam
    const sched = await admin.post(api('/work-schedules')).send({ employeeId: staffId, title: 'Layanan TU', weekdays: [1, 2, 3, 4, 5], startTime: '07:00', endTime: '15:00', validFrom: from }).expect(201);
    const holiday = nextWeekdays(1)[0]!;
    await prisma.academicCalendarEvent.create({ data: { schoolId: fx.schoolId, title: 'Libur', category: 'HOLIDAY', startsOn: d(holiday), endsOn: d(holiday), audience: 'ALL', status: 'PUBLISHED', publishedAt: new Date(), createdById: (await prisma.user.findFirstOrThrow({ where: { email: fx.emails.admin } })).id } });
    const expected = [];
    for (let x = from; x <= to; x = addDays(x, 1)) if (isoDayOfWeek(x) <= 5 && x !== holiday) expected.push(x);
    const gen = await admin.post(api('/work-schedules/generate')).send({ from, to }).expect(201);
    expect(gen.body.created).toBe(expected.length);
    expect(gen.body.skipped).toEqual([expect.objectContaining({ date: holiday, reason: 'Hari libur sekolah.' })]);
    expect((await admin.post(api('/work-schedules/generate')).send({ from, to }).expect(201)).body.created).toBe(0);
    expect(await prisma.workShift.count({ where: { scheduleId: sched.body.id } })).toBe(expected.length);
    const teacher = await loginAs(app, fx.emails.teacher);
    await teacher.post(api('/work-schedules/generate')).send({ from, to }).expect(403);
    await admin.post(api(`/work-schedules/${sched.body.id}/end`)).send({ validTo: addDays(from, -1) }).expect(422);
    await admin.post(api(`/work-schedules/${sched.body.id}/end`)).send({ validTo: today() }).expect(204);
    expect((await admin.get(api('/work-schedules')).expect(200)).body[0]).toMatchObject({ validTo: today(), weekdays: [1, 2, 3, 4, 5] });
  });
});

describe('R3a kehadiran pegawai (E18)', () => {
  it('masuk/pulang idempoten, terlambat dihitung dari tugas, alpa difinalisasi, koreksi menyimpan nilai lama', async () => {
    const staff = await loginAs(app, 'staf@tes.test');
    const createdById = (await prisma.user.findFirstOrThrow({ where: { email: fx.emails.admin } })).id;
    // Tugas hari ini dimulai satu jam lagi → masuk sekarang tidak terlambat.
    await prisma.workShift.create({ data: { schoolId: fx.schoolId, employeeId: staffId, title: 'Layanan', startsAt: new Date(Date.now() + 3_600_000), endsAt: new Date(Date.now() + 7_200_000), createdById } });
    await staff.post(api('/me/staff-attendance')).send({ kind: 'CHECK_OUT', idempotencyKey: crypto.randomUUID() }).expect(409);
    const key = crypto.randomUUID();
    const first = await staff.post(api('/me/staff-attendance')).send({ kind: 'CHECK_IN', idempotencyKey: key }).expect(201);
    expect(first.body.today).toMatchObject({ status: 'PRESENT', lateMinutes: 0 });
    await staff.post(api('/me/staff-attendance')).send({ kind: 'CHECK_IN', idempotencyKey: key }).expect(201);
    await staff.post(api('/me/staff-attendance')).send({ kind: 'CHECK_IN', idempotencyKey: crypto.randomUUID() }).expect(409);
    const out = await staff.post(api('/me/staff-attendance')).send({ kind: 'CHECK_OUT', idempotencyKey: crypto.randomUUID() }).expect(201);
    expect(out.body.today.checkOut).not.toBeNull();
    expect(await prisma.staffAttendanceEvent.count({ where: { employeeId: staffId } })).toBe(2);

    // Pegawai lain: tugas dimulai dua jam lalu → terlambat.
    const teacher = await loginAs(app, fx.emails.teacher);
    await prisma.workShift.create({ data: { schoolId: fx.schoolId, employeeId: s.teacherEmployeeId, title: 'Piket', startsAt: new Date(Date.now() - 7_200_000), endsAt: new Date(Date.now() + 3_600_000), createdById } });
    const late = await teacher.post(api('/me/staff-attendance')).send({ kind: 'CHECK_IN', idempotencyKey: crypto.randomUUID() }).expect(201);
    expect(late.body.today.status).toBe('LATE');
    expect(late.body.today.lateMinutes).toBeGreaterThanOrEqual(119);

    // Hari kerja lalu dengan tugas tanpa masuk → alpa setelah finalisasi; diulang tidak berubah.
    const past = lastWeekday();
    await prisma.workShift.create({ data: { schoolId: fx.schoolId, employeeId: staffId, title: 'Layanan', startsAt: new Date(`${past}T00:00:00Z`), endsAt: new Date(`${past}T08:00:00Z`), createdById } });
    const job = app.get(StaffAttendanceService);
    await job.finalizeDue();
    await job.finalizeDue();
    const absent = await prisma.staffAttendanceRecord.findUniqueOrThrow({ where: { employeeId_workDate: { employeeId: staffId, workDate: d(past) } } });
    expect(absent).toMatchObject({ status: 'ABSENT' });
    expect(absent.finalizedAt).not.toBeNull();

    // Tugas hari lalu yang ditambahkan admin langsung dihitung; dibatalkan → hari itu tidak lagi alpa.
    let past2 = addDays(past, -1);
    while (isoDayOfWeek(past2) > 5) past2 = addDays(past2, -1);
    const adminEarly = await loginAs(app, fx.emails.admin);
    const extra = await adminEarly.post(api('/work-shifts')).send({ employeeId: staffId, title: 'Rapat', date: past2, startTime: '08:00', endTime: '10:00' }).expect(201);
    expect(await prisma.staffAttendanceRecord.findUniqueOrThrow({ where: { employeeId_workDate: { employeeId: staffId, workDate: d(past2) } } })).toMatchObject({ status: 'ABSENT' });
    await adminEarly.post(api(`/work-shifts/${extra.body.id}/cancel`)).send({ reason: 'Rapat dibatalkan.' }).expect(204);
    expect(await prisma.staffAttendanceRecord.findUnique({ where: { employeeId_workDate: { employeeId: staffId, workDate: d(past2) } } })).toBeNull();

    // Koreksi: pegawai mengajukan, admin memutuskan; kejadian mentah tidak berubah.
    await staff.post(api('/me/staff-attendance/corrections')).send({ date: past, reason: 'Lupa catat' }).expect(422);
    const corr = await staff.post(api('/me/staff-attendance/corrections')).send({ date: past, checkIn: '07:05', checkOut: '15:00', reason: 'Lupa mencatat masuk karena rapat pagi.' }).expect(201);
    await staff.post(api('/me/staff-attendance/corrections')).send({ date: past, checkIn: '07:00', reason: 'Pengajuan kedua untuk tanggal sama.' }).expect(409);
    await staff.post(api(`/staff-attendance/corrections/${corr.body.id}/decision`)).send({ approve: true }).expect(403);
    const admin = await loginAs(app, fx.emails.admin);
    expect((await admin.get(api('/staff-attendance/corrections')).expect(200)).body).toEqual([expect.objectContaining({ id: corr.body.id, current: { status: 'ABSENT', checkIn: null, checkOut: null }, proposed: { checkIn: '07:05', checkOut: '15:00' } })]);
    await admin.post(api(`/staff-attendance/corrections/${corr.body.id}/decision`)).send({ approve: true, note: 'Sesuai daftar hadir rapat.' }).expect(204);
    await admin.post(api(`/staff-attendance/corrections/${corr.body.id}/decision`)).send({ approve: false }).expect(409);
    const fixed = await prisma.staffAttendanceRecord.findUniqueOrThrow({ where: { employeeId_workDate: { employeeId: staffId, workDate: d(past) } } });
    expect(fixed).toMatchObject({ corrected: true });
    expect(['PRESENT', 'LATE']).toContain(fixed.status);
    expect((await prisma.staffAttendanceCorrection.findUniqueOrThrow({ where: { id: corr.body.id } })).newStatus).toBe(fixed.status);
    expect(await prisma.staffAttendanceEvent.count({ where: { employeeId: staffId } })).toBe(2);
    const mine = await staff.get(api(`/me/staff-attendance?month=${past.slice(0, 7)}`)).expect(200);
    expect(mine.body.days).toContainEqual(expect.objectContaining({ date: past, checkIn: '07:05', corrected: true }));
    expect((await staff.get(api('/notifications')).expect(200)).body.items).toContainEqual(expect.objectContaining({ eventType: 'staff_attendance.correction_decided' }));

    // Rekap harian: pimpinan boleh, guru tidak.
    await teacher.get(api('/staff-attendance/daily')).expect(403);
    const head = await loginAs(app, 'kepsek@tes.test');
    const daily = await head.get(api('/staff-attendance/daily')).expect(200);
    expect(daily.body.rows).toContainEqual(expect.objectContaining({ employee: expect.objectContaining({ id: staffId }), status: 'PRESENT' }));
    expect(daily.body.counts.LATE).toBe(1);
  });
});

describe('R3a cuti dan izin (E19)', () => {
  it('hari kerja dihitung, kuota dan tumpang tindih ditolak, persetujuan mengubah kehadiran', async () => {
    const annual = await prisma.leaveType.create({ data: { schoolId: fx.schoolId, code: 'CUTI_TAHUNAN', name: 'Cuti tahunan', annualQuotaDays: 2 } });
    const sick = await prisma.leaveType.create({ data: { schoolId: fx.schoolId, code: 'SAKIT', name: 'Sakit', annualQuotaDays: null } });
    const staff = await loginAs(app, 'staf@tes.test');
    const [a, b, c] = nextWeekdays(3) as [string, string, string];
    expect((await staff.get(api('/leave-types')).expect(200)).body).toHaveLength(2);
    const tooMany = await staff.post(api('/me/leave-requests')).send({ leaveTypeId: annual.id, startDate: a, endDate: c, reason: 'Acara keluarga' }).expect(422);
    expect(tooMany.body.message).toContain('Melebihi sisa kuota');
    const req = await staff.post(api('/me/leave-requests')).send({ leaveTypeId: annual.id, startDate: a, endDate: b, reason: 'Acara keluarga' }).expect(201);
    expect(req.body.days).toBe(2);
    await staff.post(api('/me/leave-requests')).send({ leaveTypeId: sick.id, startDate: b, endDate: c, reason: 'Kontrol dokter' }).expect(409);
    await staff.post(api(`/leave-requests/${req.body.id}/decision`)).send({ approve: true }).expect(403);
    const head = await loginAs(app, 'kepsek@tes.test');
    expect((await head.get(api('/notifications')).expect(200)).body.items).toContainEqual(expect.objectContaining({ eventType: 'leave.requested', link: '/management/leave' }));
    expect((await head.get(api('/leave-requests?status=PENDING')).expect(200)).body).toEqual([expect.objectContaining({ id: req.body.id, days: 2, affectedLessons: 0 })]);
    await head.post(api(`/leave-requests/${req.body.id}/decision`)).send({ approve: true, note: 'Silakan.' }).expect(204);
    await head.post(api(`/leave-requests/${req.body.id}/decision`)).send({ approve: false }).expect(409);
    const mine = (await staff.get(api('/me/leave')).expect(200)).body;
    expect(mine.balances.find((x: { type: { code: string } }) => x.type.code === 'CUTI_TAHUNAN')).toMatchObject({ used: 2, remaining: 0 });
    await staff.post(api('/me/leave-requests')).send({ leaveTypeId: annual.id, startDate: c, endDate: c, reason: 'Tambahan' }).expect(422);

    // Sakit di hari kerja lalu yang sudah alpa → menjadi cuti/izin; dibatalkan → kembali alpa.
    const past = lastWeekday();
    const createdById = (await prisma.user.findFirstOrThrow({ where: { email: fx.emails.admin } })).id;
    await prisma.workShift.create({ data: { schoolId: fx.schoolId, employeeId: staffId, title: 'Layanan', startsAt: new Date(`${past}T00:00:00Z`), endsAt: new Date(`${past}T08:00:00Z`), createdById } });
    await app.get(StaffAttendanceService).finalizeDue();
    const sickReq = await staff.post(api('/me/leave-requests')).send({ leaveTypeId: sick.id, startDate: past, endDate: past, reason: 'Demam' }).expect(201);
    await head.post(api(`/leave-requests/${sickReq.body.id}/decision`)).send({ approve: true }).expect(204);
    const rec = () => prisma.staffAttendanceRecord.findUniqueOrThrow({ where: { employeeId_workDate: { employeeId: staffId, workDate: d(past) } } });
    expect((await rec()).status).toBe('LEAVE');
    await staff.post(api(`/leave-requests/${sickReq.body.id}/cancel`)).send({ reason: 'Batal' }).expect(403);
    await head.post(api(`/leave-requests/${sickReq.body.id}/cancel`)).send({}).expect(422);
    await head.post(api(`/leave-requests/${sickReq.body.id}/cancel`)).send({ reason: 'Ternyata masuk kerja.' }).expect(204);
    expect((await rec()).status).toBe('ABSENT');

    // Pengajuan menunggu dibatalkan pegawai sendiri; pimpinan tidak bisa memutuskan pengajuannya sendiri.
    const pend = await staff.post(api('/me/leave-requests')).send({ leaveTypeId: sick.id, startDate: c, endDate: c, reason: 'Kontrol dokter' }).expect(201);
    await staff.post(api(`/leave-requests/${pend.body.id}/cancel`)).send({}).expect(204);
    const own = await head.post(api('/me/leave-requests')).send({ leaveTypeId: sick.id, startDate: c, endDate: c, reason: 'Sakit gigi' }).expect(201);
    await head.post(api(`/leave-requests/${own.body.id}/decision`)).send({ approve: true }).expect(403);
    const summary = (await head.get(api('/dashboard/summary')).expect(200)).body;
    expect(summary.metrics).toContainEqual(expect.objectContaining({ key: 'leave_pending', value: 1 }));
    expect(await prisma.auditEvent.count({ where: { action: { startsWith: 'leave.' } } })).toBeGreaterThanOrEqual(7);
  });
});

describe('R3a guru pengganti (FR-19.6)', () => {
  it('cuti guru memperlihatkan pertemuan terdampak, kurikulum diberi tahu dan menetapkan pengganti', async () => {
    const a = await setupClass(app, fx, s);
    await a.cur.post(api(`/timetable/versions/${a.draft}/publish`)).send({ effectiveFrom: addDays(today(), -100) }).expect(204);
    const annual = await prisma.leaveType.create({ data: { schoolId: fx.schoolId, code: 'CUTI_TAHUNAN', name: 'Cuti tahunan', annualQuotaDays: 12 } });
    const teacher = await loginAs(app, fx.emails.teacher);
    const [x, y] = nextWeekdays(2) as [string, string];
    const req = await teacher.post(api('/me/leave-requests')).send({ leaveTypeId: annual.id, startDate: x, endDate: y, reason: 'Pelatihan kurikulum di dinas.' }).expect(201);
    const head = await loginAs(app, 'kepsek@tes.test');
    // Slot 07:00 setiap hari; hari x..y mencakup akhir pekan bila melompati Sabtu–Minggu.
    const expected = (await head.get(api('/leave-requests?status=PENDING')).expect(200)).body[0].affectedLessons as number;
    expect(expected).toBeGreaterThanOrEqual(2);
    await teacher.get(api('/leave-requests/coverage')).expect(403);
    const before = (await a.cur.get(api('/leave-requests/coverage')).expect(200)).body;
    expect(before).toEqual([expect.objectContaining({ leave: expect.objectContaining({ id: req.body.id, status: 'PENDING' }), open: expected })]);
    await head.post(api(`/leave-requests/${req.body.id}/decision`)).send({ approve: true }).expect(204);
    expect((await a.cur.get(api('/notifications')).expect(200)).body.items).toContainEqual(expect.objectContaining({ eventType: 'leave.coverage_needed', link: '/academics/substitutes' }));
    expect((await a.cur.get(api('/dashboard/summary')).expect(200)).body.metrics).toContainEqual(expect.objectContaining({ key: 'substitutes_needed', value: expected }));

    // Pengganti untuk pertemuan pertama, sisanya ditiadakan; guru yang cuti tidak boleh jadi pengganti dirinya.
    const lessons = before[0].lessons as { slotId: string; date: string }[];
    const [first, ...rest] = lessons as [{ slotId: string; date: string }, ...{ slotId: string; date: string }[]];
    await a.cur.post(api(`/timetable/slots/${first.slotId}/exceptions`)).send({ date: first.date, kind: 'SUBSTITUTED', substituteEmployeeId: s.homeroomEmployeeId, reason: 'Guru cuti (Cuti tahunan).' }).expect(201);
    for (const l of rest) await a.cur.post(api(`/timetable/slots/${l.slotId}/exceptions`)).send({ date: l.date, kind: 'CANCELLED', reason: 'Guru cuti (Cuti tahunan).' }).expect(201);
    const after = (await a.cur.get(api('/leave-requests/coverage')).expect(200)).body;
    expect(after[0].open).toBe(0);
    expect(after[0].lessons[0].change).toMatchObject({ kind: 'SUBSTITUTED', substitute: { id: s.homeroomEmployeeId } });
    expect((await a.cur.get(api('/dashboard/summary')).expect(200)).body.metrics).toContainEqual(expect.objectContaining({ key: 'substitutes_needed', value: 0 }));
  });
});
