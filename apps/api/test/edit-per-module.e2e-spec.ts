import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { addDays, isoDayOfWeek } from '../src/common/school-time.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { createApp, createPrisma, loginAs, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, today, type School } from './school-fixture.js';

vi.setConfig({ testTimeout: 120_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let s: School;
let roomId: string;
let otherRoomId: string;
let buildingId: string;
let floorId: string;

const nextWeekday = (from = today()) => {
  let x = addDays(from, 1);
  while (isoDayOfWeek(x) > 5) x = addDays(x, 1);
  return x;
};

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
  buildingId = b.id;
  floorId = f.id;
  roomId = (await prisma.room.create({ data: { buildingId: b.id, floorId: f.id, code: 'A-AULA', name: 'Aula', type: 'HALL', capacity: 50, bookable: true } })).id;
  otherRoomId = (await prisma.room.create({ data: { buildingId: b.id, floorId: f.id, code: 'A-101', name: 'Kelas 101', capacity: 32, bookable: true } })).id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('Ubah data per modul sesuai peran', () => {
  it('data induk dan sekolah: gedung, lantai, tahun ajaran draf, wali, pengumuman', async () => {
    const admin = await loginAs(app, fx.emails.admin);
    const teacher = await loginAs(app, fx.emails.teacher);
    await teacher.patch(api(`/buildings/${buildingId}`)).send({ name: 'Gedung Utama' }).expect(403);
    await admin.patch(api(`/buildings/${buildingId}`)).send({ name: 'Gedung Utama' }).expect(204);
    await admin.patch(api(`/floors/${floorId}`)).send({ name: 'Lantai Dasar' }).expect(204);
    const b = (await admin.get(api('/buildings')).expect(200)).body.find((x: { id: string }) => x.id === buildingId);
    expect(b).toMatchObject({ name: 'Gedung Utama', floors: [expect.objectContaining({ name: 'Lantai Dasar' })] });

    // Tahun ajaran: draf boleh diubah selama semester tetap di dalam rentang; yang aktif tidak.
    const draft = await admin.post(api('/academic-years')).send({ name: '2030/2031', startDate: '2030-07-01', endDate: '2031-06-30', terms: [{ name: 'Semester 1', sequence: 1, startDate: '2030-07-15', endDate: '2030-12-20' }] }).expect(201);
    await admin.put(api(`/academic-years/${draft.body.id}`)).send({ name: '2030/2031', startDate: '2030-08-01', endDate: '2031-06-30' }).expect(422);
    expect((await admin.put(api(`/academic-years/${draft.body.id}`)).send({ name: '2030/2031', startDate: '2030-07-08', endDate: '2031-06-27' }).expect(200)).body).toMatchObject({ startDate: '2030-07-08', endDate: '2031-06-27' });
    await admin.put(api(`/academic-years/${s.yearId}`)).send({ name: '2025/2026', startDate: '2025-07-01', endDate: '2026-06-30' }).expect(409);

    // Wali.
    const g = await admin.post(api('/guardians')).send({ fullName: 'Bapak Wali', email: 'bapak@tes.test' }).expect(201);
    await teacher.patch(api(`/guardians/${g.body.id}`)).send({ phone: '0812' }).expect(403);
    await admin.patch(api(`/guardians/${g.body.id}`)).send({ fullName: 'Bapak Wali Baru', phone: '081234567890', occupation: 'Petani' }).expect(204);
    expect(await prisma.guardian.findUniqueOrThrow({ where: { id: g.body.id }, include: { person: true } })).toMatchObject({ occupation: 'Petani', person: expect.objectContaining({ fullName: 'Bapak Wali Baru', phone: '081234567890' }) });

    // Pengumuman: pembuat atau admin; yang ditarik tidak bisa diubah.
    const cur = await loginAs(app, fx.emails.curriculum);
    const a = await cur.post(api('/announcements')).send({ title: 'Ujian tengah semester', body: 'Ujian dimulai Senin depan pukul 07.00.', audienceKind: 'ALL' }).expect(201);
    await cur.put(api(`/announcements/${a.body.id}`)).send({ title: 'Ujian tengah semester (revisi)', body: 'Ujian dimulai Selasa depan pukul 07.30.' }).expect(204);
    await admin.put(api(`/announcements/${a.body.id}`)).send({ title: 'Ujian tengah semester', body: 'Diperbaiki admin: Selasa pukul 07.30.' }).expect(204);
    await cur.post(api(`/announcements/${a.body.id}/withdraw`)).expect(204);
    await cur.put(api(`/announcements/${a.body.id}`)).send({ title: 'Ujian tengah semester', body: 'Tidak boleh setelah ditarik.' }).expect(409);
  });

  it('pegawai: tugas staf, cuti menunggu; layanan: pemesanan, penutupan, tiket, sesi ekskul', async () => {
    const admin = await loginAs(app, fx.emails.admin);
    const staff = await loginAs(app, 'staf@tes.test');
    const teacher = await loginAs(app, fx.emails.teacher);
    const homeroom = await loginAs(app, s.homeroomEmail);
    const staffEmp = (await prisma.employee.findFirstOrThrow({ where: { employeeNumber: 'staf@tes.test' } })).id;
    const day = nextWeekday();

    // Tugas staf: ubah jam; bentrok dan tanggal lewat ditolak.
    const sh1 = await admin.post(api('/work-shifts')).send({ employeeId: staffEmp, title: 'Layanan TU', date: day, startTime: '07:00', endTime: '12:00' }).expect(201);
    await admin.post(api('/work-shifts')).send({ employeeId: staffEmp, title: 'Jaga perpustakaan', date: day, startTime: '13:00', endTime: '15:00' }).expect(201);
    await staff.put(api(`/work-shifts/${sh1.body.id}`)).send({ title: 'Layanan TU', date: day, startTime: '07:30', endTime: '12:00' }).expect(403);
    await admin.put(api(`/work-shifts/${sh1.body.id}`)).send({ title: 'Layanan TU pagi', date: day, startTime: '07:30', endTime: '12:00', roomId }).expect(204);
    await admin.put(api(`/work-shifts/${sh1.body.id}`)).send({ title: 'Layanan TU', date: day, startTime: '07:30', endTime: '14:00' }).expect(409);
    await admin.put(api(`/work-shifts/${sh1.body.id}`)).send({ title: 'Layanan TU', date: addDays(today(), -3), startTime: '07:30', endTime: '12:00' }).expect(409);

    // Cuti menunggu: hanya pemiliknya; kuota dihitung tanpa dirinya sendiri.
    const annual = await prisma.leaveType.create({ data: { schoolId: fx.schoolId, code: 'CUTI_TAHUNAN', name: 'Cuti tahunan', annualQuotaDays: 2 } });
    const req = await staff.post(api('/me/leave-requests')).send({ leaveTypeId: annual.id, startDate: day, endDate: day, reason: 'Acara keluarga' }).expect(201);
    await teacher.put(api(`/me/leave-requests/${req.body.id}`)).send({ leaveTypeId: annual.id, startDate: day, endDate: day, reason: 'Bukan milik saya' }).expect(404);
    const d2 = nextWeekday(day);
    expect((await staff.put(api(`/me/leave-requests/${req.body.id}`)).send({ leaveTypeId: annual.id, startDate: day, endDate: d2, reason: 'Acara keluarga dua hari' }).expect(200)).body.days).toBe(2);
    await staff.put(api(`/me/leave-requests/${req.body.id}`)).send({ leaveTypeId: annual.id, startDate: day, endDate: nextWeekday(d2), reason: 'Tiga hari' }).expect(422);

    // Pemesanan ruang: pemohon mengubah selama menunggu; benturan dicek; setelah disetujui tidak bisa.
    const bk = await teacher.post(api('/facilities/bookings')).send({ roomId, date: day, startTime: '09:00', endTime: '10:00', title: 'Rapat wali murid' }).expect(201);
    const other = await homeroom.post(api('/facilities/bookings')).send({ roomId: otherRoomId, date: day, startTime: '09:00', endTime: '10:00', title: 'Rapat guru' }).expect(201);
    await admin.post(api(`/facilities/bookings/${other.body.id}/decision`)).send({ approve: true }).expect(204);
    await homeroom.put(api(`/facilities/bookings/${bk.body.id}`)).send({ roomId, date: day, startTime: '09:00', endTime: '10:00', title: 'Bukan milik saya' }).expect(403);
    await teacher.put(api(`/facilities/bookings/${bk.body.id}`)).send({ roomId: otherRoomId, date: day, startTime: '09:30', endTime: '10:30', title: 'Rapat wali murid' }).expect(409);
    await teacher.put(api(`/facilities/bookings/${bk.body.id}`)).send({ roomId, date: day, startTime: '10:00', endTime: '11:30', title: 'Rapat wali murid kelas 7', participants: 30 }).expect(204);
    await admin.post(api(`/facilities/bookings/${bk.body.id}/decision`)).send({ approve: true }).expect(204);
    await teacher.put(api(`/facilities/bookings/${bk.body.id}`)).send({ roomId, date: day, startTime: '10:00', endTime: '12:00', title: 'Rapat wali murid kelas 7' }).expect(409);

    // Penutupan manual: pengelola mengubah alasan dan akhir.
    const blk = await admin.post(api('/facilities/blocks')).send({ roomId: otherRoomId, startDate: day, startTime: '13:00', endDate: day, endTime: '14:00', reason: 'Pengecatan' }).expect(201);
    await teacher.put(api(`/facilities/blocks/${blk.body.id}`)).send({ reason: 'Pengecatan ulang', endDate: day, endTime: '16:00' }).expect(403);
    await admin.put(api(`/facilities/blocks/${blk.body.id}`)).send({ reason: 'Pengecatan ulang', endDate: day, endTime: '16:00' }).expect(204);
    await admin.put(api(`/facilities/blocks/${blk.body.id}`)).send({ reason: 'Pengecatan ulang', endDate: day, endTime: '12:00' }).expect(422);

    // Tiket: pelapor mengubah sebelum ditugaskan; penutupan ruang ikut pindah lokasi; setelah ditugaskan hanya pengelola.
    const t = await teacher.post(api('/maintenance/tickets')).send({ roomId, title: 'Plafon bocor', description: 'Air menetes dari plafon dekat pintu.', roomUnsafe: true }).expect(201);
    await homeroom.put(api(`/maintenance/tickets/${t.body.id}`)).send({ roomId, title: 'Plafon bocor', description: 'Bukan pelapor.' }).expect(404);
    await teacher.put(api(`/maintenance/tickets/${t.body.id}`)).send({ roomId: otherRoomId, title: 'Plafon bocor parah', description: 'Air menetes deras dari plafon dekat pintu.' }).expect(204);
    expect((await prisma.roomBlock.findFirstOrThrow({ where: { ticketId: t.body.id } })).roomId).toBe(otherRoomId);
    await staff.post(api(`/maintenance/tickets/${t.body.id}/assign`)).send({ priority: 'HIGH', assigneeEmployeeId: s.homeroomEmployeeId }).expect(204);
    await teacher.put(api(`/maintenance/tickets/${t.body.id}`)).send({ roomId: otherRoomId, title: 'Plafon bocor', description: 'Pelapor tidak boleh setelah ditugaskan.' }).expect(403);
    await staff.put(api(`/maintenance/tickets/${t.body.id}`)).send({ roomId: otherRoomId, title: 'Plafon bocor (diverifikasi)', description: 'Air menetes deras dari plafon dekat pintu.' }).expect(204);

    // Sesi ekskul: pembina mengubah jadwal sesi; bukan pembina ditolak.
    const cur = await loginAs(app, fx.emails.curriculum);
    const ex = await cur.post(api('/extracurriculars')).send({ code: 'PMR', name: 'Palang Merah Remaja', category: 'Sosial', capacity: 10 }).expect(201);
    await cur.post(api(`/extracurriculars/${ex.body.id}/coaches`)).send({ employeeId: s.homeroomEmployeeId }).expect(204);
    const sess = await homeroom.post(api(`/extracurriculars/${ex.body.id}/sessions`)).send({ date: day, startTime: '14:00', endTime: '16:00' }).expect(201);
    await teacher.put(api(`/extracurricular-sessions/${sess.body.id}`)).send({ date: day, startTime: '14:30', endTime: '16:00' }).expect(404);
    await homeroom.put(api(`/extracurricular-sessions/${sess.body.id}`)).send({ date: day, startTime: '14:30', endTime: '16:30', topic: 'Pertolongan pertama' }).expect(204);
    expect(await prisma.extracurricularSession.findUniqueOrThrow({ where: { id: sess.body.id } })).toMatchObject({ startTime: '14:30', topic: 'Pertolongan pertama' });
    expect(await prisma.auditEvent.count({ where: { action: { endsWith: 'update' } } })).toBe(7);
  });
});
