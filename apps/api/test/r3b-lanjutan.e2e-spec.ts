import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { addDays } from '../src/common/school-time.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { createApp, createPrisma, loginAs, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, today, type School } from './school-fixture.js';

vi.setConfig({ testTimeout: 120_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let s: School;
let roomId: string;
const d = (x: string) => new Date(`${x}T00:00:00.000Z`);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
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
  roomId = (await prisma.room.create({ data: { buildingId: b.id, floorId: f.id, code: 'A-LAB', name: 'Lab IPA', type: 'LAB' } })).id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('R3b lanjutan: reservasi buku (FR-21.8)', () => {
  it('antrean, eksemplar disimpan untuk antrean terdepan, perpanjangan ditolak, kedaluwarsa', async () => {
    const staff = await loginAs(app, 'staf@tes.test');
    const item = await staff.post(api('/library/items')).send({ title: 'Atlas Dunia' }).expect(201);
    await staff.post(api(`/library/items/${item.body.id}/copies`)).send({ barcode: 'AT-1' }).expect(201);
    const s1 = await personOf(s.studentEmail);
    const s2Agent = await loginAs(app, s.otherStudentEmail);
    const teacher = await loginAs(app, fx.emails.teacher);
    const s2 = await personOf(s.otherStudentEmail);
    const t = await personOf(fx.emails.teacher);

    await s2Agent.post(api(`/library/items/${item.body.id}/reservations`)).send({}).expect(422); // masih tersedia
    const loan = await staff.post(api('/library/loans')).send({ barcode: 'AT-1', borrowerPersonId: s1 }).expect(201);
    expect((await s2Agent.post(api(`/library/items/${item.body.id}/reservations`)).send({}).expect(201)).body.position).toBe(1);
    await s2Agent.post(api(`/library/items/${item.body.id}/reservations`)).send({}).expect(409);
    expect((await teacher.post(api(`/library/items/${item.body.id}/reservations`)).send({}).expect(201)).body.position).toBe(2);
    await (await loginAs(app, s.studentEmail)).post(api(`/library/items/${item.body.id}/reservations`)).send({}).expect(422); // sedang meminjam
    await teacher.post(api(`/library/items/${item.body.id}/reservations`)).send({ borrowerPersonId: s1 }).expect(403);
    await staff.post(api(`/library/loans/${loan.body.id}/renew`)).expect(422);

    // Kembali → disimpan untuk siswa 2; orang lain tidak bisa meminjamnya.
    expect((await staff.post(api(`/library/loans/${loan.body.id}/return`)).send({}).expect(201)).body.reserved).toBe(true);
    const detail = (await s2Agent.get(api(`/library/items/${item.body.id}`)).expect(200)).body;
    expect(detail).toMatchObject({ item: { available: 0 }, queue: 1, myReservation: { status: 'READY', holdUntil: addDays(today(), 3) }, canReserve: false });
    expect((await s2Agent.get(api('/notifications')).expect(200)).body.items).toContainEqual(expect.objectContaining({ eventType: 'library.reservation_ready' }));
    expect((await staff.post(api('/library/loans')).send({ barcode: 'AT-1', borrowerPersonId: t }).expect(409)).body.message).toContain('disimpan untuk reservasi');
    const loan2 = await staff.post(api('/library/loans')).send({ barcode: 'AT-1', borrowerPersonId: s2 }).expect(201);
    expect((await s2Agent.get(api('/library/me')).expect(200)).body.reservations).toEqual([]);

    // Kembali lagi → guru siap ambil; lewat batas → kedaluwarsa, eksemplar tersedia lagi.
    await staff.post(api(`/library/loans/${loan2.body.id}/return`)).send({}).expect(201);
    const mineT = (await teacher.get(api('/library/me')).expect(200)).body.reservations;
    expect(mineT).toEqual([expect.objectContaining({ status: 'READY', copy: expect.objectContaining({ barcode: 'AT-1' }) })]);
    await prisma.reservationRequest.updateMany({ where: { status: 'READY' }, data: { holdUntil: d(addDays(today(), -1)) } });
    expect((await staff.get(api('/library/reservations')).expect(200)).body).toEqual([]);
    expect((await prisma.reservationRequest.findMany({ orderBy: { queuedAt: 'asc' } })).map((r) => r.status)).toEqual(['FULFILLED', 'EXPIRED']);
    expect((await teacher.get(api(`/library/items/${item.body.id}`)).expect(200)).body.item.available).toBe(1);
  });
});

describe('R3b lanjutan: materi digital (FR-21.7)', () => {
  it('unggah oleh pustakawan, audiens dibatasi per peran, unduhan diaudit', async () => {
    const staff = await loginAs(app, 'staf@tes.test');
    const student = await loginAs(app, s.studentEmail);
    const teacher = await loginAs(app, fx.emails.teacher);
    await student.post(api('/library/digital')).field('title', 'Tidak boleh').attach('file', PDF, 'x.pdf').expect(403);
    await staff.post(api('/library/digital')).field('title', 'Bukan PDF').attach('file', Buffer.from('halo'), 'x.pdf').expect(422);
    const up = await staff.post(api('/library/digital')).field('title', 'Panduan guru kurikulum').field('audience', 'STAFF').field('rightsNote', 'Hanya untuk kalangan sendiri').attach('file', PDF, 'panduan.pdf').expect(201);
    expect((await student.get(api('/library/digital')).expect(200)).body).toEqual([]);
    await student.get(api(`/library/digital/${up.body.id}/content`)).expect(404);
    const dl = await teacher.get(api(`/library/digital/${up.body.id}/content`)).expect(200);
    expect(dl.headers['content-type']).toContain('application/pdf');
    expect(dl.headers['cache-control']).toContain('no-store');
    await staff.put(api(`/library/digital/${up.body.id}`)).send({ title: 'Panduan guru kurikulum', audience: 'ALL' }).expect(204);
    expect((await student.get(api('/library/digital')).expect(200)).body).toEqual([expect.objectContaining({ title: 'Panduan guru kurikulum', audience: 'ALL' })]);
    await staff.put(api(`/library/digital/${up.body.id}`)).send({ title: 'Panduan guru kurikulum', audience: 'ALL', isActive: false }).expect(204);
    await student.get(api(`/library/digital/${up.body.id}/content`)).expect(404);
    expect(await prisma.auditEvent.count({ where: { action: 'library.digital_download' } })).toBe(1);
  });
});

describe('R3b lanjutan: pemeliharaan rutin dan material (FR-23.6, FR-23.7)', () => {
  it('tiket dibuat saat jatuh tempo sekali saja; material dicatat petugas; penutupan menggeser jatuh tempo', async () => {
    const staff = await loginAs(app, 'staf@tes.test');
    const homeroom = await loginAs(app, s.homeroomEmail);
    const teacher = await loginAs(app, fx.emails.teacher);
    const asset = await staff.post(api('/assets')).send({ assetTag: 'AC-01', name: 'AC lab', category: 'Elektronik', roomId }).expect(201);
    const noRoom = await staff.post(api('/assets')).send({ assetTag: 'GEN-01', name: 'Genset', category: 'Listrik' }).expect(201);
    await teacher.post(api('/maintenance/plans')).send({ assetId: asset.body.id, title: 'Servis AC', checklist: 'Bersihkan filter', intervalDays: 90, nextDueOn: today() }).expect(403);
    const plan = await staff.post(api('/maintenance/plans')).send({ assetId: asset.body.id, title: 'Servis AC', checklist: 'Bersihkan filter dan cek freon.', intervalDays: 90, nextDueOn: today(), assigneeEmployeeId: s.homeroomEmployeeId }).expect(201);
    await staff.post(api('/maintenance/plans')).send({ assetId: noRoom.body.id, title: 'Cek genset', checklist: 'Cek oli dan aki.', intervalDays: 30, nextDueOn: addDays(today(), -1) }).expect(201);

    const gen = (await staff.post(api('/maintenance/plans/generate')).expect(201)).body;
    expect(gen).toEqual({ created: 1, skipped: [expect.objectContaining({ plan: 'Cek genset' })] });
    expect((await staff.post(api('/maintenance/plans/generate')).expect(201)).body.created).toBe(0);
    const ticket = await prisma.maintenanceTicket.findFirstOrThrow({ where: { planId: plan.body.id } });
    expect(ticket).toMatchObject({ status: 'ASSIGNED', assigneeEmployeeId: s.homeroomEmployeeId, priority: 'MEDIUM' });
    expect((await staff.get(api('/maintenance/plans')).expect(200)).body.find((p: { id: string }) => p.id === plan.body.id)).toMatchObject({ overdue: false, openTicket: { id: ticket.id } });

    // Material: petugas mencatat; bukan petugas ditolak; total dihitung.
    await homeroom.post(api(`/maintenance/tickets/${ticket.id}/materials`)).send({ name: 'Freon R32', quantity: 2, unit: 'kg', unitCost: 150000 }).expect(201);
    const extra = await staff.post(api(`/maintenance/tickets/${ticket.id}/materials`)).send({ name: 'Filter', quantity: 1, unit: 'pcs', unitCost: 50000 }).expect(201);
    await teacher.post(api(`/maintenance/tickets/${ticket.id}/materials`)).send({ name: 'Kabel', quantity: 1, unit: 'pcs', unitCost: 1 }).expect(404);
    await staff.delete(api(`/maintenance/materials/${extra.body.id}`)).expect(204);
    expect((await homeroom.get(api(`/maintenance/tickets/${ticket.id}`)).expect(200)).body).toMatchObject({ materialsTotal: 300000, ticket: { plan: { title: 'Servis AC' } } });

    // Selesai dan ditutup → jatuh tempo berikutnya = hari ini + 90; tiket lama tertutup, materi tidak bisa ditambah lagi.
    await homeroom.post(api(`/maintenance/tickets/${ticket.id}/progress`)).send({ status: 'RESOLVED' }).expect(204);
    await staff.post(api(`/maintenance/tickets/${ticket.id}/close`)).send({ action: 'CLOSE' }).expect(204);
    expect((await prisma.maintenancePlan.findUniqueOrThrow({ where: { id: plan.body.id } })).nextDueOn).toEqual(d(addDays(today(), 90)));
    await homeroom.post(api(`/maintenance/tickets/${ticket.id}/materials`)).send({ name: 'Selang', quantity: 1, unit: 'pcs', unitCost: 1 }).expect(403);

    // Tunda: harus lebih akhir, alasan tercatat.
    await staff.post(api(`/maintenance/plans/${plan.body.id}/postpone`)).send({ nextDueOn: addDays(today(), 30), reason: 'Ruang dipakai ujian.' }).expect(422);
    await staff.post(api(`/maintenance/plans/${plan.body.id}/postpone`)).send({ nextDueOn: addDays(today(), 120), reason: 'Menunggu anggaran semester.' }).expect(204);
    expect(await prisma.maintenancePlan.findUniqueOrThrow({ where: { id: plan.body.id } })).toMatchObject({ postponeReason: 'Menunggu anggaran semester.' });
    await staff.put(api(`/maintenance/plans/${plan.body.id}`)).send({ title: 'Servis AC berkala', checklist: 'Bersihkan filter, cek freon, cek kebocoran.', intervalDays: 60, isActive: false }).expect(204);
  });
});
