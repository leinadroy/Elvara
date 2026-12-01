import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { addDays, isoDayOfWeek } from '../src/common/school-time.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { MaintenanceService } from '../src/services/maintenance.service.js';
import { createApp, createPrisma, loginAs, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, today, type School } from './school-fixture.js';

vi.setConfig({ testTimeout: 120_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let s: School;
let hall: string;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const nextMonday = () => {
  let x = addDays(today(), 1);
  while (isoDayOfWeek(x) !== 1) x = addDays(x, 1);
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
  hall = (await prisma.room.create({ data: { buildingId: b.id, floorId: f.id, code: 'A-AULA', name: 'Aula', type: 'HALL', capacity: 100, bookable: true } })).id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('Pemesanan ruang berulang dan prioritas akademik (ADR 0007)', () => {
  it('seri mingguan melewati tanggal bentrok; keputusan dan pembatalan per seri; akademik menggeser pemesanan umum', async () => {
    const admin = await loginAs(app, fx.emails.admin);
    const teacher = await loginAs(app, fx.emails.teacher);
    const homeroom = await loginAs(app, s.homeroomEmail);
    const cur = await loginAs(app, fx.emails.curriculum);
    const mon = nextMonday();

    // Pekan ke-3 sudah ditutup → dilewati.
    await admin.post(api('/facilities/blocks')).send({ roomId: hall, startDate: addDays(mon, 14), startTime: '07:00', endDate: addDays(mon, 14), endTime: '17:00', reason: 'Servis listrik' }).expect(201);
    const series = (await teacher.post(api('/facilities/bookings')).send({ roomId: hall, date: mon, startTime: '13:00', endTime: '14:00', title: 'Rapat guru mingguan', repeatUntil: addDays(mon, 21) }).expect(201)).body;
    expect(series).toMatchObject({ created: 3, skipped: [expect.objectContaining({ date: addDays(mon, 14) })] });
    expect(series.seriesId).toBeTruthy();
    await teacher.post(api('/facilities/bookings')).send({ roomId: hall, date: mon, startTime: '13:00', endTime: '14:00', title: 'Terlalu panjang', repeatUntil: addDays(mon, 27 * 7) }).expect(422);
    const list = (await teacher.get(api('/facilities/bookings')).expect(200)).body;
    expect(list[0].series).toEqual({ id: series.seriesId, active: 3 });

    await teacher.post(api(`/facilities/bookings/series/${series.seriesId}/decision`)).send({ approve: true }).expect(403);
    expect((await admin.post(api(`/facilities/bookings/series/${series.seriesId}/decision`)).send({ approve: true }).expect(201)).body).toEqual({ approved: 3, rejected: 0, skipped: [] });

    // Pemesanan umum lain di jam itu ditolak; kategori akademik hanya untuk kurikulum/pengelola.
    await homeroom.post(api('/facilities/bookings')).send({ roomId: hall, date: mon, startTime: '13:30', endTime: '15:00', title: 'Latihan paduan suara' }).expect(409);
    await homeroom.post(api('/facilities/bookings')).send({ roomId: hall, date: mon, startTime: '13:30', endTime: '15:00', title: 'Ujian', category: 'ACADEMIC' }).expect(403);

    // Ujian praktik (akademik) diajukan walau ada rapat umum; saat disetujui, rapat digeser dan pemohon diberi tahu.
    const exam = await cur.post(api('/facilities/bookings')).send({ roomId: hall, date: mon, startTime: '13:00', endTime: '15:00', title: 'Ujian praktik IPA', category: 'ACADEMIC' }).expect(201);
    const pending = (await admin.get(api('/facilities/bookings?status=PENDING')).expect(200)).body;
    expect(pending[0]).toMatchObject({ category: 'ACADEMIC', conflicts: [], displaces: [expect.stringContaining('Rapat guru mingguan')] });
    await admin.post(api(`/facilities/bookings/${exam.body.id}/decision`)).send({ approve: true }).expect(204);
    const rows = await prisma.roomBooking.findMany({ where: { seriesId: series.seriesId }, orderBy: { startsAt: 'asc' } });
    expect(rows.map((r) => r.status)).toEqual(['CANCELLED', 'APPROVED', 'APPROVED']);
    expect(rows[0]!.decisionNote).toContain('Digeser kegiatan akademik');
    expect((await teacher.get(api('/notifications')).expect(200)).body.items).toContainEqual(expect.objectContaining({ eventType: 'room_booking.displaced' }));

    // Akademik lain di jam yang sama tetap bentrok (tidak saling menggeser).
    await cur.post(api('/facilities/bookings')).send({ roomId: hall, date: mon, startTime: '14:00', endTime: '14:30', title: 'Remedial', category: 'ACADEMIC' }).expect(409);

    // Batalkan sisa seri.
    await homeroom.post(api(`/facilities/bookings/series/${series.seriesId}/cancel`)).expect(403);
    expect((await teacher.post(api(`/facilities/bookings/series/${series.seriesId}/cancel`)).expect(201)).body).toEqual({ cancelled: 2 });
  });
});

describe('Garansi dan dokumen aset', () => {
  it('sisa garansi dihitung, pengingat sekali per aset, dokumen privat untuk pengelola aset', async () => {
    const staff = await loginAs(app, 'staf@tes.test');
    const teacher = await loginAs(app, fx.emails.teacher);
    const a = await staff.post(api('/assets')).send({ assetTag: 'AC-01', name: 'AC aula', category: 'Elektronik', roomId: hall, warrantyUntil: addDays(today(), 10), vendor: 'CV Sejuk', purchasePrice: 4500000 }).expect(201);
    await staff.post(api('/assets')).send({ assetTag: 'PRJ-01', name: 'Proyektor', category: 'Elektronik', warrantyUntil: addDays(today(), 90) }).expect(201);
    await staff.post(api('/assets')).send({ assetTag: 'X-01', name: 'Harga salah', category: 'Lain', purchasePrice: -5 }).expect(422);
    const list = (await staff.get(api('/assets')).expect(200)).body;
    expect(list.find((x: { assetTag: string }) => x.assetTag === 'AC-01')).toMatchObject({ warrantyDaysLeft: 10, vendor: 'CV Sejuk', purchasePrice: 4500000 });

    const summary = (await staff.get(api('/dashboard/summary')).expect(200)).body;
    expect(summary.metrics).toContainEqual(expect.objectContaining({ key: 'asset_warranty_expiring', value: 1, note: 'AC-01' }));
    const svc = app.get(MaintenanceService);
    expect(await svc.notifyWarranty(fx.schoolId)).toBeGreaterThan(0);
    expect(await svc.notifyWarranty(fx.schoolId)).toBe(0);

    const doc = await staff.post(api(`/assets/${a.body.id}/documents`)).field('title', 'Kartu garansi').attach('file', PDF, 'garansi.pdf').expect(201);
    await teacher.post(api(`/assets/${a.body.id}/documents`)).attach('file', PDF, 'x.pdf').expect(403);
    expect((await staff.get(api(`/assets/${a.body.id}`)).expect(200)).body.documents).toEqual([expect.objectContaining({ title: 'Kartu garansi', fileName: 'garansi.pdf' })]);
    await teacher.get(api(`/asset-documents/${doc.body.id}/content`)).expect(403);
    expect((await staff.get(api(`/asset-documents/${doc.body.id}/content`)).expect(200)).headers['content-type']).toContain('application/pdf');
    await staff.delete(api(`/asset-documents/${doc.body.id}`)).expect(204);
    expect((await staff.get(api(`/assets/${a.body.id}`)).expect(200)).body.documents).toEqual([]);
  });
});
