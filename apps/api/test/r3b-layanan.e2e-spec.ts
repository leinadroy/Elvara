import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { addDays } from '../src/common/school-time.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { createApp, createPrisma, loginAs, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, setupClass, today, type School } from './school-fixture.js';

vi.setConfig({ testTimeout: 120_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let s: School;
let roomId: string;
let otherRoomId: string;
const d = (x: string) => new Date(`${x}T00:00:00.000Z`);
const personOf = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).personId!;

beforeAll(async () => {
  prisma = createPrisma();
  app = await createApp();
});
beforeEach(async () => {
  await resetDb(prisma);
  fx = await seedFixture(prisma);
  s = await seedSchool(prisma, fx);
  await createUser(prisma, fx, 'Staf Tata Usaha', 'staf@tes.test', 'STAFF', 'employee');
  const b = await prisma.building.create({ data: { schoolId: fx.schoolId, code: 'A', name: 'Gedung A' } });
  const f = await prisma.floor.create({ data: { buildingId: b.id, level: 1, name: 'Lantai 1' } });
  roomId = (await prisma.room.create({ data: { buildingId: b.id, floorId: f.id, code: 'A-AULA', name: 'Aula', type: 'HALL', capacity: 50 } })).id;
  otherRoomId = (await prisma.room.create({ data: { buildingId: b.id, floorId: f.id, code: 'A-101', name: 'Kelas 101', capacity: 32 } })).id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('R3b perpustakaan (E21)', () => {
  it('kuota, satu pinjaman aktif per eksemplar, terlambat menjadi denda, denda diselesaikan', async () => {
    const staff = await loginAs(app, 'staf@tes.test');
    const teacher = await loginAs(app, fx.emails.teacher);
    await staff.put(api('/library/policies')).send({ borrowerKind: 'STUDENT', maxLoans: 1, loanDays: 7, maxRenewals: 1, finePerDay: 1000 }).expect(204);
    const item = await staff.post(api('/library/items')).send({ title: 'Laskar Pelangi', author: 'Andrea Hirata', isbn: '978-979-3062-79-1', category: 'Novel' }).expect(201);
    expect((await staff.post(api('/library/items')).send({ title: 'Laskar Pelangi (cetak ulang)', isbn: '9789793062791' }).expect(201)).body.duplicateIsbn).toBe(true);
    await staff.post(api(`/library/items/${item.body.id}/copies`)).send({ barcode: 'BK-0001', location: 'Rak A1' }).expect(201);
    await staff.post(api(`/library/items/${item.body.id}/copies`)).send({ barcode: 'BK-0001' }).expect(409);
    await staff.post(api(`/library/items/${item.body.id}/copies`)).send({ barcode: 'BK-0002' }).expect(201);
    await teacher.post(api(`/library/items/${item.body.id}/copies`)).send({ barcode: 'BK-0003' }).expect(403);

    const student = await personOf(s.studentEmail);
    const other = await personOf(s.otherStudentEmail);
    expect((await staff.get(api('/library/borrowers?q=Siswa')).expect(200)).body).toContainEqual(expect.objectContaining({ personId: student, kind: 'STUDENT', maxLoans: 1 }));
    await teacher.post(api('/library/loans')).send({ barcode: 'BK-0001', borrowerPersonId: student }).expect(403);
    const loan = await staff.post(api('/library/loans')).send({ barcode: 'BK-0001', borrowerPersonId: student }).expect(201);
    expect(loan.body.dueOn).toBe(addDays(today(), 7));
    await staff.post(api('/library/loans')).send({ barcode: 'BK-0001', borrowerPersonId: other }).expect(409);
    await staff.post(api('/library/loans')).send({ barcode: 'BK-0002', borrowerPersonId: student }).expect(422);

    // Dua peminjaman serentak untuk eksemplar yang sama: hanya satu berhasil.
    await prisma.libraryPolicy.updateMany({ data: { maxLoans: 5 } });
    const teacherPerson = await personOf(fx.emails.teacher);
    const race = await Promise.all([
      staff.post(api('/library/loans')).send({ barcode: 'BK-0002', borrowerPersonId: other }),
      staff.post(api('/library/loans')).send({ barcode: 'BK-0002', borrowerPersonId: teacherPerson }),
    ]);
    expect(race.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);

    const catalog = (await teacher.get(api('/library/items?q=laskar')).expect(200)).body;
    expect(catalog.items.find((i: { id: string }) => i.id === item.body.id)).toMatchObject({ copies: 2, available: 0 });
    const studentAgent = await loginAs(app, s.studentEmail);
    expect((await studentAgent.get(api('/library/me')).expect(200)).body.loans).toEqual([expect.objectContaining({ id: loan.body.id, item: expect.objectContaining({ title: 'Laskar Pelangi' }) })]);
    await studentAgent.get(api('/library/loans')).expect(403);

    // Terlambat 3 hari: tidak bisa diperpanjang, dikembalikan dengan denda 3 × Rp1.000.
    await prisma.loan.update({ where: { id: loan.body.id }, data: { dueOn: d(addDays(today(), -3)) } });
    expect((await staff.get(api('/library/loans?status=OVERDUE')).expect(200)).body).toContainEqual(expect.objectContaining({ id: loan.body.id, overdueDays: 3 }));
    await staff.post(api(`/library/loans/${loan.body.id}/renew`)).expect(422);
    const ret = await staff.post(api(`/library/loans/${loan.body.id}/return`)).send({ condition: 'DAMAGED' }).expect(201);
    expect(ret.body).toEqual({ lateDays: 3, fine: 3000, reserved: false });
    await staff.post(api(`/library/loans/${loan.body.id}/return`)).send({}).expect(409);
    expect((await prisma.bookCopy.findFirstOrThrow({ where: { barcode: 'BK-0001' } })).condition).toBe('DAMAGED');
    const fines = (await staff.get(api('/library/fines')).expect(200)).body;
    const fineId = fines[0].fine.id as string;
    await staff.post(api(`/library/fines/${fineId}/settle`)).send({ action: 'WAIVED' }).expect(422);
    await staff.post(api(`/library/fines/${fineId}/settle`)).send({ action: 'PAID' }).expect(204);
    await staff.post(api(`/library/fines/${fineId}/settle`)).send({ action: 'PAID' }).expect(409);
    expect((await studentAgent.get(api('/library/me')).expect(200)).body).toMatchObject({ loans: [], unpaidFines: 0 });
  });
});

describe('R3b peminjaman ruang (E22)', () => {
  it('benturan dicek saat pengajuan dan persetujuan; penutupan dan jadwal pelajaran menghalangi', async () => {
    const admin = await loginAs(app, fx.emails.admin);
    const teacher = await loginAs(app, fx.emails.teacher);
    const homeroom = await loginAs(app, s.homeroomEmail);
    const tomorrow = addDays(today(), 1);
    const slot = (startTime: string, endTime: string, extra: Record<string, unknown> = {}) => ({ roomId, date: tomorrow, startTime, endTime, title: 'Rapat orang tua', ...extra });
    await teacher.post(api('/facilities/bookings')).send(slot('09:00', '10:00')).expect(422);
    await teacher.put(api(`/facilities/rooms/${roomId}/bookable`)).send({ bookable: true }).expect(403);
    await admin.put(api(`/facilities/rooms/${roomId}/bookable`)).send({ bookable: true }).expect(204);
    await teacher.post(api('/facilities/bookings')).send(slot('09:00', '10:00', { participants: 80 })).expect(422);
    const a = await teacher.post(api('/facilities/bookings')).send(slot('09:00', '10:00')).expect(201);
    const b = await homeroom.post(api('/facilities/bookings')).send(slot('09:30', '10:30')).expect(201);
    expect((await admin.get(api('/notifications')).expect(200)).body.items).toContainEqual(expect.objectContaining({ eventType: 'room_booking.requested' }));
    expect((await teacher.get(api('/facilities/bookings')).expect(200)).body.map((x: { id: string }) => x.id)).toEqual([a.body.id]);
    await teacher.post(api(`/facilities/bookings/${a.body.id}/decision`)).send({ approve: true }).expect(403);
    await admin.post(api(`/facilities/bookings/${a.body.id}/decision`)).send({ approve: true }).expect(204);
    const pending = (await admin.get(api('/facilities/bookings?status=PENDING')).expect(200)).body;
    expect(pending[0].conflicts[0]).toContain('Rapat orang tua');
    await admin.post(api(`/facilities/bookings/${b.body.id}/decision`)).send({ approve: true }).expect(409);
    await teacher.post(api('/facilities/bookings')).send(slot('09:45', '11:00')).expect(409);
    await homeroom.post(api(`/facilities/bookings/${a.body.id}/cancel`)).expect(403);

    // Penutupan ruang: pemesanan disetujui terdampak diberi tahu; pengajuan baru di rentang itu ditolak.
    await admin.post(api('/facilities/blocks')).send({ roomId, startDate: tomorrow, startTime: '08:00', endDate: tomorrow, endTime: '15:00', reason: 'Pengecatan aula' }).expect(201);
    const blocks = (await teacher.get(api('/facilities/blocks')).expect(200)).body;
    expect(blocks[0].affectedBookings).toEqual([expect.objectContaining({ id: a.body.id })]);
    expect((await teacher.get(api('/notifications')).expect(200)).body.items).toContainEqual(expect.objectContaining({ eventType: 'room_block.created' }));
    await teacher.post(api('/facilities/bookings')).send(slot('13:30', '14:00')).expect(409);
    await teacher.post(api(`/facilities/bookings/${a.body.id}/cancel`)).expect(204);

    // Jadwal pelajaran terbit di ruang utama rombel (07:00–08:20 setiap hari) menghalangi pemesanan.
    const c = await setupClass(app, fx, s);
    await prisma.classGroup.update({ where: { id: c.cls }, data: { mainRoomId: otherRoomId } });
    await c.cur.post(api(`/timetable/versions/${c.draft}/publish`)).send({ effectiveFrom: addDays(today(), -100) }).expect(204);
    await admin.put(api(`/facilities/rooms/${otherRoomId}/bookable`)).send({ bookable: true }).expect(204);
    const lesson = await teacher.post(api('/facilities/bookings')).send({ ...slot('07:30', '08:00'), roomId: otherRoomId }).expect(409);
    expect(lesson.body.message).toContain('Pelajaran 7A');
    await teacher.post(api('/facilities/bookings')).send({ ...slot('08:20', '09:00'), roomId: otherRoomId }).expect(201);
    const agenda = (await teacher.get(api(`/facilities/agenda?from=${tomorrow}&roomId=${otherRoomId}`)).expect(200)).body;
    expect(agenda.items.some((i: { kind: string; date: string }) => i.kind === 'LESSON' && i.date === tomorrow)).toBe(true);
  });
});

describe('R3b aset dan tiket (E23)', () => {
  it('tiket ruang tidak aman menutup ruang; hanya petugas yang ditugaskan mengubah pekerjaan', async () => {
    const staff = await loginAs(app, 'staf@tes.test');
    const teacher = await loginAs(app, fx.emails.teacher);
    const homeroom = await loginAs(app, s.homeroomEmail);
    const admin = await loginAs(app, fx.emails.admin);

    const asset = await staff.post(api('/assets')).send({ assetTag: 'PRJ-001', name: 'Proyektor Epson', category: 'Elektronik', roomId }).expect(201);
    await staff.post(api('/assets')).send({ assetTag: 'PRJ-001', name: 'Proyektor lain', category: 'Elektronik' }).expect(409);
    await teacher.get(api('/assets')).expect(403);
    await staff.post(api(`/assets/${asset.body.id}/move`)).send({ toRoomId: roomId }).expect(422);
    await staff.post(api(`/assets/${asset.body.id}/move`)).send({ toRoomId: otherRoomId, note: 'Dipindah untuk kelas' }).expect(204);
    const detail = (await staff.get(api(`/assets/${asset.body.id}`)).expect(200)).body;
    expect(detail.movements.map((m: { to: string }) => m.to)).toEqual(['A-101', 'A-AULA']);

    await admin.put(api(`/facilities/rooms/${roomId}/bookable`)).send({ bookable: true }).expect(204);
    const t = await teacher.post(api('/maintenance/tickets')).send({ roomId, title: 'Plafon aula retak', description: 'Retakan besar di plafon dekat panggung, ada serpihan jatuh.', roomUnsafe: true }).expect(201);
    expect(t.body.ticketNo).toMatch(/^TKT-\d{4}-0001$/);
    const t2 = await teacher.post(api('/maintenance/tickets')).send({ roomId: otherRoomId, assetId: asset.body.id, title: 'Proyektor mati', description: 'Lampu proyektor tidak menyala sama sekali.' }).expect(201);
    expect(t2.body.ticketNo).toMatch(/-0002$/);
    expect(await prisma.roomBlock.findFirst({ where: { ticketId: t.body.id, endsAt: null } })).not.toBeNull();
    await teacher.post(api('/facilities/bookings')).send({ roomId, date: addDays(today(), 1), startTime: '09:00', endTime: '10:00', title: 'Latihan paduan suara' }).expect(409);
    expect((await staff.get(api('/notifications')).expect(200)).body.items).toContainEqual(expect.objectContaining({ eventType: 'ticket.reported' }));

    // Pelapor tidak menugaskan; staf menugaskan wali kelas; hanya dia yang memperbarui pekerjaan.
    await teacher.post(api(`/maintenance/tickets/${t.body.id}/assign`)).send({ priority: 'HIGH', assigneeEmployeeId: s.homeroomEmployeeId }).expect(403);
    await staff.post(api(`/maintenance/tickets/${t.body.id}/assign`)).send({ priority: 'URGENT', assigneeEmployeeId: s.homeroomEmployeeId }).expect(204);
    expect((await homeroom.get(api('/maintenance/tickets')).expect(200)).body.map((x: { id: string }) => x.id)).toEqual([t.body.id]);
    await teacher.post(api(`/maintenance/tickets/${t.body.id}/progress`)).send({ status: 'IN_PROGRESS' }).expect(403);
    await teacher.post(api(`/maintenance/tickets/${t.body.id}/close`)).send({ action: 'CLOSE' }).expect(409);
    await homeroom.post(api(`/maintenance/tickets/${t.body.id}/progress`)).send({ status: 'IN_PROGRESS', note: 'Area dipasang garis pembatas.' }).expect(204);
    await homeroom.post(api(`/maintenance/tickets/${t.body.id}/progress`)).send({ status: 'RESOLVED', note: 'Plafon diganti.' }).expect(204);
    expect((await teacher.get(api('/notifications')).expect(200)).body.items).toContainEqual(expect.objectContaining({ eventType: 'ticket.resolved' }));
    await teacher.post(api(`/maintenance/tickets/${t.body.id}/close`)).send({ action: 'REOPEN' }).expect(422);
    await teacher.post(api(`/maintenance/tickets/${t.body.id}/close`)).send({ action: 'CLOSE' }).expect(204);
    expect((await prisma.roomBlock.findFirstOrThrow({ where: { ticketId: t.body.id } })).endsAt).not.toBeNull();
    await teacher.post(api('/facilities/bookings')).send({ roomId, date: addDays(today(), 1), startTime: '09:00', endTime: '10:00', title: 'Latihan paduan suara' }).expect(201);
    const timeline = (await teacher.get(api(`/maintenance/tickets/${t.body.id}`)).expect(200)).body.events;
    expect(timeline.map((e: { toStatus: string }) => e.toStatus)).toEqual(['SUBMITTED', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']);
    // Pegawai lain yang bukan pelapor/petugas tidak melihat tiket.
    await (await loginAs(app, fx.emails.curriculum)).get(api(`/maintenance/tickets/${t.body.id}`)).expect(404);
  });
});

describe('R3b ekstrakurikuler (E24)', () => {
  it('pendaftaran unik, kapasitas dan daftar tunggu, pembina terbatas, kehadiran latihan', async () => {
    const cur = await loginAs(app, fx.emails.curriculum);
    const coach = await loginAs(app, s.homeroomEmail);
    const teacher = await loginAs(app, fx.emails.teacher);
    const ex = await cur.post(api('/extracurriculars')).send({ code: 'pmr', name: 'Palang Merah Remaja', category: 'Sosial', capacity: 1, scheduleText: 'Jumat 14.00–16.00', roomId }).expect(201);
    await cur.post(api('/extracurriculars')).send({ code: 'PMR', name: 'PMR lagi', category: 'Sosial', capacity: 5 }).expect(409);
    await teacher.post(api('/extracurriculars')).send({ code: 'X', name: 'Tidak boleh', category: 'X', capacity: 5 }).expect(403);
    await cur.post(api(`/extracurriculars/${ex.body.id}/coaches`)).send({ employeeId: s.homeroomEmployeeId }).expect(204);

    const s1 = await loginAs(app, s.studentEmail);
    const s2 = await loginAs(app, s.otherStudentEmail);
    await s1.post(api(`/extracurriculars/${ex.body.id}/apply`)).expect(409);
    await cur.post(api(`/extracurriculars/${ex.body.id}/status`)).send({ status: 'OPEN' }).expect(204);
    const m1 = await s1.post(api(`/extracurriculars/${ex.body.id}/apply`)).expect(201);
    await s1.post(api(`/extracurriculars/${ex.body.id}/apply`)).expect(409);
    const m2 = await s2.post(api(`/extracurriculars/${ex.body.id}/apply`)).expect(201);
    expect((await coach.get(api('/notifications')).expect(200)).body.items).toContainEqual(expect.objectContaining({ eventType: 'extracurricular.applied' }));

    await teacher.get(api(`/extracurriculars/${ex.body.id}`)).expect(404);
    expect((await coach.get(api('/extracurriculars')).expect(200)).body).toEqual([expect.objectContaining({ id: ex.body.id, myRole: 'COACH' })]);
    expect((await coach.post(api(`/extracurricular-members/${m1.body.id}/decision`)).send({ accept: true }).expect(201)).body.status).toBe('ACCEPTED');
    expect((await coach.post(api(`/extracurricular-members/${m2.body.id}/decision`)).send({ accept: true }).expect(201)).body.status).toBe('WAITLISTED');
    await coach.post(api(`/extracurricular-members/${m1.body.id}/decision`)).send({ accept: false }).expect(409);

    // Wali melihat ekskul anaknya.
    const guardian = await loginAs(app, s.guardianEmail);
    expect((await guardian.get(api('/me/extracurriculars')).expect(200)).body.mine).toEqual([expect.objectContaining({ status: 'ACCEPTED', extracurricular: expect.objectContaining({ name: 'Palang Merah Remaja' }) })]);

    // Sesi dan kehadiran: hanya peserta diterima.
    const sess = await coach.post(api(`/extracurriculars/${ex.body.id}/sessions`)).send({ date: today(), startTime: '14:00', endTime: '16:00', topic: 'Pertolongan pertama' }).expect(201);
    await coach.put(api(`/extracurricular-sessions/${sess.body.id}/attendance`)).send({ entries: [{ studentId: fx.studentIds[3], status: 'PRESENT' }] }).expect(422);
    await coach.put(api(`/extracurricular-sessions/${sess.body.id}/attendance`)).send({ entries: [{ studentId: fx.studentIds[2], status: 'PRESENT' }] }).expect(204);
    expect((await coach.get(api(`/extracurricular-sessions/${sess.body.id}`)).expect(200)).body.canRecord).toBe(true);
    // Sesi mendatang: kehadiran belum bisa dicatat; sesi yang sudah ada kehadirannya tidak bisa dipindah ke depan.
    const future = await coach.post(api(`/extracurriculars/${ex.body.id}/sessions`)).send({ date: addDays(today(), 7), startTime: '14:00', endTime: '16:00' }).expect(201);
    expect((await coach.get(api(`/extracurricular-sessions/${future.body.id}`)).expect(200)).body.canRecord).toBe(false);
    await coach.put(api(`/extracurricular-sessions/${future.body.id}/attendance`)).send({ entries: [{ studentId: fx.studentIds[2], status: 'PRESENT' }] }).expect(422);
    await coach.put(api(`/extracurricular-sessions/${sess.body.id}`)).send({ date: addDays(today(), 7), startTime: '15:00', endTime: '16:00' }).expect(422);
    expect(await prisma.studentAttendanceRecord.count()).toBe(0);

    // Siswa 1 mundur → siswa 2 naik dari daftar tunggu.
    await s2.post(api(`/extracurricular-members/${m1.body.id}/withdraw`)).expect(404);
    await s1.post(api(`/extracurricular-members/${m1.body.id}/withdraw`)).expect(204);
    expect((await prisma.extracurricularMember.findUniqueOrThrow({ where: { id: m2.body.id } })).status).toBe('ACCEPTED');
    const mine2 = (await s2.get(api('/me/extracurriculars')).expect(200)).body;
    expect(mine2.open).toEqual([expect.objectContaining({ id: ex.body.id, myStatus: 'ACCEPTED' })]);
    const det = (await cur.get(api(`/extracurriculars/${ex.body.id}`)).expect(200)).body;
    expect(det.extracurricular.counts).toEqual({ accepted: 1, applied: 0, waitlisted: 0 });
    expect(det.members.find((m: { id: string }) => m.id === m1.body.id)).toMatchObject({ status: 'WITHDRAWN', attendance: { present: 1, total: 1 } });
  });
});
