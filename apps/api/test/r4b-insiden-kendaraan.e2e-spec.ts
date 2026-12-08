import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { addDays } from '../src/common/school-time.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { SecurityJobsService } from '../src/security/security-jobs.service.js';
import { createApp, createPrisma, loginAs, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, today, type School } from './school-fixture.js';

vi.setConfig({ testTimeout: 180_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let s: School;
let bA: string;
let bB: string;
let roomPosA: string;
let roomPosB: string;
let roomLabA: string;
const HOUR = 3600_000;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const userId = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
const notes = async (email: string, eventType: string) => prisma.notification.findMany({ where: { recipientId: await userId(email), event: { eventType } } });

async function shift(employeeId: string, roomId: string, fromH: number, toH: number) {
  const now = Date.now();
  const admin = await userId(fx.emails.admin);
  return prisma.workShift.create({ data: { schoolId: fx.schoolId, employeeId, title: 'Jaga pos', startsAt: new Date(now + fromH * HOUR), endsAt: new Date(now + toH * HOUR), roomId, createdById: admin } });
}

beforeAll(async () => {
  prisma = createPrisma();
  app = await createApp();
});
beforeEach(async () => {
  await resetDb(prisma);
  fx = await seedFixture(prisma);
  s = await seedSchool(prisma, fx);
  for (const [code, name] of [['A', 'Gedung A'], ['B', 'Gedung B']] as const) {
    const b = await prisma.building.create({ data: { schoolId: fx.schoolId, code, name } });
    const f = await prisma.floor.create({ data: { buildingId: b.id, level: 1, name: 'Lantai 1' } });
    const r = await prisma.room.create({ data: { buildingId: b.id, floorId: f.id, code: `${code}-POS`, name: `Pos ${code}`, type: 'OTHER' } });
    if (code === 'A') {
      [bA, roomPosA] = [b.id, r.id];
      roomLabA = (await prisma.room.create({ data: { buildingId: b.id, floorId: f.id, code: 'A-LAB', name: 'Lab Komputer', type: 'LAB' } })).id;
    } else [bB, roomPosB] = [b.id, r.id];
  }
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

/** g1 dan g3 bertugas sekarang di Gedung A; g2 bertugas nanti di Gedung B. Kepala sekolah berperan Manajemen. */
async function setup() {
  const admin = await loginAs(app, fx.emails.admin);
  const postA = (await admin.post(api('/security/posts')).send({ roomId: roomPosA }).expect(201)).body.id as string;
  const postB = (await admin.post(api('/security/posts')).send({ roomId: roomPosB }).expect(201)).body.id as string;
  const e1 = await createUser(prisma, fx, 'Satpam Satu', 'satpam1@tes.test', 'SECURITY', 'employee');
  const e2 = await createUser(prisma, fx, 'Satpam Dua', 'satpam2@tes.test', 'SECURITY', 'employee');
  const e3 = await createUser(prisma, fx, 'Satpam Tiga', 'satpam3@tes.test', 'SECURITY', 'employee');
  await createUser(prisma, fx, 'Kepala Sekolah', 'kepsek@tes.test', 'MANAGEMENT', 'employee');
  const sh1 = await shift(e1, roomPosA, -1, 1);
  await shift(e2, roomPosB, 3, 4);
  const sh3 = await shift(e3, roomPosA, -1, 1);
  return {
    admin, postA, postB, sh1, sh3,
    g1: await loginAs(app, 'satpam1@tes.test'),
    g2: await loginAs(app, 'satpam2@tes.test'),
    g3: await loginAs(app, 'satpam3@tes.test'),
    kepsek: await loginAs(app, 'kepsek@tes.test'),
    teacher: await loginAs(app, fx.emails.teacher),
  };
}

const incident = (over: Record<string, unknown> = {}) => ({ category: 'INTRUDER', level: 'EMERGENCY', buildingId: bA, title: 'Orang asing di lab', description: 'Seseorang tanpa badge masuk ke lab komputer lewat pintu samping.', initialAction: 'Diminta keluar dan diantar ke pos.', ...over });

describe('R4b insiden keamanan (E31, E34)', () => {
  it('lapor, notifikasi sesuai tingkat, cakupan baca, alur status dengan version check', async () => {
    const { admin, g1, g2, g3, kepsek, teacher } = await setup();
    // FR-31.1/31.2 + FR-34.1: darurat → koordinator, kepala sekolah, petugas bertugas di gedung itu; pelapor tidak.
    // Wali tidak boleh melapor; pegawai (guru, staf) boleh (FR-31.9, diuji di r3d-r4b-lanjutan).
    await (await loginAs(app, s.guardianEmail)).post(api('/security/incidents')).send(incident()).expect(403);
    await g1.post(api('/security/incidents')).send(incident({ buildingId: null })).expect(422);
    const r1 = (await g1.post(api('/security/incidents')).send(incident({ roomId: roomLabA })).expect(201)).body;
    expect(r1.incidentNo).toBe(`INS-${today().slice(0, 4)}-0001`);
    expect(await notes(fx.emails.admin, 'security_incident.reported')).toHaveLength(1);
    expect(await notes('kepsek@tes.test', 'security_incident.reported')).toHaveLength(1);
    expect(await notes('satpam3@tes.test', 'security_incident.reported')).toHaveLength(1);
    expect(await notes('satpam1@tes.test', 'security_incident.reported')).toHaveLength(0);
    expect(await notes('satpam2@tes.test', 'security_incident.reported')).toHaveLength(0);
    const body = (await notes(fx.emails.admin, 'security_incident.reported'))[0];
    expect(body.body).not.toContain('pintu samping');

    // Tingkat rendah di Gedung B: hanya koordinator (admin melapor sendiri → tidak ada penerima selain koordinator lain).
    const r2 = (await admin.post(api('/security/incidents')).send(incident({ level: 'LOW', category: 'DISORDER', buildingId: bB, title: 'Parkir motor berantakan' })).expect(201)).body;
    expect(r2.incidentNo).toBe(`INS-${today().slice(0, 4)}-0002`);
    expect(await notes('kepsek@tes.test', 'security_incident.reported')).toHaveLength(1);

    // Kriteria 4: petugas hanya membaca insiden terbuka di gedung tugasnya, atau yang ia laporkan/tangani.
    const ids = (agent: typeof g1) => agent.get(api('/security/incidents')).expect(200).then((r) => r.body.map((x: { id: string }) => x.id).sort());
    expect(await ids(g1)).toEqual([r1.id]);
    expect(await ids(g2)).toEqual([r2.id]);
    await g2.get(api(`/security/incidents/${r1.id}`)).expect(404);
    expect(await ids(teacher)).toEqual([]);
    await teacher.get(api(`/security/incidents/${r1.id}`)).expect(404);
    expect(await ids(kepsek)).toEqual([r1.id, r2.id].sort());

    // FR-31.5: triase hanya koordinator, dengan versi; penangan diberi tahu.
    await kepsek.post(api(`/security/incidents/${r1.id}/triage`)).send({ version: 0, level: 'HIGH', handlerUserId: await userId(fx.emails.teacher) }).expect(403);
    await admin.post(api(`/security/incidents/${r1.id}/triage`)).send({ version: 5, level: 'HIGH', handlerUserId: await userId(fx.emails.teacher) }).expect(409);
    const teacherId = await userId(fx.emails.teacher);
    const [a, b] = await Promise.all([
      admin.post(api(`/security/incidents/${r1.id}/triage`)).send({ version: 0, level: 'HIGH', handlerUserId: teacherId }),
      admin.post(api(`/security/incidents/${r1.id}/triage`)).send({ version: 0, level: 'HIGH', handlerUserId: teacherId }),
    ]);
    expect([a.status, b.status].sort()).toEqual([204, 409]);
    expect(await notes(fx.emails.teacher, 'security_incident.assigned')).toHaveLength(1);
    expect(await ids(teacher)).toEqual([r1.id]);
    let d = (await teacher.get(api(`/security/incidents/${r1.id}`)).expect(200)).body;
    expect(d).toMatchObject({ status: 'TRIAGED', level: 'HIGH', version: 1, handler: { name: 'Pegawai teacher' }, room: { code: 'A-LAB' } });
    expect(d.can).toMatchObject({ note: true, triage: false, resolve: false });

    // Catatan penangan → ditangani. Menutup wajib ringkasan; hanya koordinator.
    await teacher.post(api(`/security/incidents/${r1.id}/notes`)).send({ version: 1, note: 'Sudah dicek CCTV bersama TU.' }).expect(204);
    d = (await admin.get(api(`/security/incidents/${r1.id}`)).expect(200)).body;
    expect(d).toMatchObject({ status: 'IN_PROGRESS', version: 2 });
    await admin.post(api(`/security/incidents/${r1.id}/resolve`)).send({ version: 2, summary: '' }).expect(422);
    await teacher.post(api(`/security/incidents/${r1.id}/resolve`)).send({ version: 2, summary: 'Selesai ditangani bersama TU.' }).expect(403);
    await admin.post(api(`/security/incidents/${r1.id}/reopen`)).send({ version: 2, reason: 'Belum selesai' }).expect(409);
    await admin.post(api(`/security/incidents/${r1.id}/resolve`)).send({ version: 2, summary: 'Pintu samping dikunci, prosedur badge diingatkan.' }).expect(204);
    await admin.post(api(`/security/incidents/${r1.id}/resolve`)).send({ version: 3, summary: 'Pintu samping dikunci lagi.' }).expect(409);
    expect(await notes('satpam1@tes.test', 'security_incident.resolved')).toHaveLength(1);
    expect(await notes(fx.emails.teacher, 'security_incident.resolved')).toHaveLength(1);
    await teacher.post(api(`/security/incidents/${r1.id}/notes`)).send({ version: 3, note: 'Tambahan' }).expect(409);
    await admin.post(api(`/security/incidents/${r1.id}/reopen`)).send({ version: 3, reason: '' }).expect(422);
    await admin.post(api(`/security/incidents/${r1.id}/reopen`)).send({ version: 3, reason: 'Orang yang sama datang lagi.' }).expect(204);
    d = (await g1.get(api(`/security/incidents/${r1.id}`)).expect(200)).body;
    expect(d.status).toBe('REOPENED');
    expect(d.events.map((e: { action: string }) => e.action)).toEqual(['REPORTED', 'TRIAGED', 'NOTE', 'RESOLVED', 'REOPENED']);
    expect(await notes(fx.emails.teacher, 'security_incident.reopened')).toHaveLength(1);

    // Filter tersimpan: status, tingkat, gedung.
    expect((await kepsek.get(api(`/security/incidents?status=OPEN&level=LOW&buildingId=${bB}`)).expect(200)).body.map((x: { id: string }) => x.id)).toEqual([r2.id]);

    // FR-34.3: belum ditriase lewat target → koordinator, sekali.
    await prisma.securityIncident.update({ where: { id: r2.id }, data: { triageDueAt: new Date(Date.now() - 60_000) } });
    const job = app.get(SecurityJobsService);
    expect((await job.run(fx.schoolId)).triageOverdue).toBe(1);
    expect((await job.run(fx.schoolId)).triageOverdue).toBe(0);
    expect(await notes(fx.emails.admin, 'security_incident.triage_overdue')).toHaveLength(1);
    expect((await admin.get(api('/security/incidents?overdue=1')).expect(200)).body.map((x: { id: string }) => x.id)).toEqual([r2.id]);

    // FR-34.7: angka beranda koordinator.
    const dash = (await admin.get(api('/dashboard/summary')).expect(200)).body.metrics;
    expect(dash.find((m: { key: string }) => m.key === 'incidents_untriaged')?.value).toBe(2);
  });

  it('tanda rujukan membatasi uraian, pihak, dan bukti; bukti diaudit', async () => {
    const { admin, g1, g3, kepsek, teacher } = await setup();
    const r = (await g1.post(api('/security/incidents')).send(incident({ category: 'VIOLENCE', level: 'MEDIUM', title: 'Perkelahian siswa di kantin', description: 'Dua siswa berkelahi saat istirahat, satu terluka ringan.', referral: true })).expect(201)).body;
    const triageDue = (await prisma.securityIncident.findUniqueOrThrow({ where: { id: r.id } })).triageDueAt;
    expect(triageDue.getTime()).toBeGreaterThan(Date.now() + 12 * HOUR);
    await g1.post(api(`/security/incidents/${r.id}/parties`)).send({ kind: 'STUDENT', role: 'VICTIM' }).expect(422);
    await g1.post(api(`/security/incidents/${r.id}/parties`)).send({ kind: 'STUDENT', role: 'VICTIM', studentId: fx.studentIds[0] }).expect(201);
    await g1.post(api(`/security/incidents/${r.id}/parties`)).send({ kind: 'OTHER', role: 'WITNESS', name: 'Penjaga kantin' }).expect(201);
    await g1.post(api(`/security/incidents/${r.id}/attachments`)).attach('file', Buffer.from('bukan gambar'), 'x.png').expect(422);
    const att = (await g1.post(api(`/security/incidents/${r.id}/attachments`)).attach('file', PNG, 'foto.png').expect(201)).body.id as string;
    await g1.post(api(`/security/incidents/${r.id}/attachments`)).attach('file', Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), 'besar.png').expect(422);

    // Petugas lain di gedung yang sama: hanya nomor, kategori, tingkat, status.
    const other = (await g3.get(api(`/security/incidents/${r.id}`)).expect(200)).body;
    expect(other).toMatchObject({ restricted: true, title: null, description: null, parties: null, attachments: null, category: 'VIOLENCE' });
    await g3.get(api(`/security/incident-attachments/${att}/content`)).expect(404);
    await g3.post(api(`/security/incidents/${r.id}/parties`)).send({ kind: 'OTHER', role: 'WITNESS', name: 'X Y' }).expect(404);

    // Kepala sekolah dan koordinator membaca semuanya; unduhan diaudit.
    const k = (await kepsek.get(api(`/security/incidents/${r.id}`)).expect(200)).body;
    expect(k).toMatchObject({ restricted: false, description: expect.stringContaining('berkelahi') });
    expect(k.parties.map((p: { role: string }) => p.role).sort()).toEqual(['VICTIM', 'WITNESS']);
    const file = await kepsek.get(api(`/security/incident-attachments/${att}/content`)).expect(200);
    expect(file.headers['cache-control']).toContain('no-store');
    expect(await prisma.auditEvent.count({ where: { action: 'security_incident.attachment_open' } })).toBe(1);

    // Penangan bukan pelapor tetap dibatasi.
    await admin.post(api(`/security/incidents/${r.id}/triage`)).send({ version: 0, level: 'MEDIUM', handlerUserId: await userId(fx.emails.teacher) }).expect(204);
    const t = (await teacher.get(api(`/security/incidents/${r.id}`)).expect(200)).body;
    expect(t).toMatchObject({ restricted: true, description: null });
    expect(t.events.every((e: { note: string | null }) => e.note === null)).toBe(true);

    // Mencabut tanda: hanya koordinator, dengan alasan.
    await g1.put(api(`/security/incidents/${r.id}/referral`)).send({ version: 1, referral: false, reason: 'Bukan kasus siswa' }).expect(403);
    await admin.put(api(`/security/incidents/${r.id}/referral`)).send({ version: 1, referral: false }).expect(422);
    await admin.put(api(`/security/incidents/${r.id}/referral`)).send({ version: 1, referral: false, reason: 'Ternyata bukan siswa sekolah ini.' }).expect(204);
    expect((await teacher.get(api(`/security/incidents/${r.id}`)).expect(200)).body.restricted).toBe(false);

    // FR-31.7: tiket perbaikan dari insiden, saling tertaut.
    const tk = (await teacher.post(api(`/security/incidents/${r.id}/ticket`)).send({ version: 2, roomId: roomLabA }).expect(201)).body;
    expect(tk.ticketNo).toMatch(/^TKT-/);
    expect((await admin.get(api(`/security/incidents/${r.id}`)).expect(200)).body.maintenanceTicket).toMatchObject({ ticketNo: tk.ticketNo });
    await teacher.post(api(`/security/incidents/${r.id}/ticket`)).send({ version: 3, roomId: roomLabA }).expect(409);
  });
});

describe('R4b kendaraan dan parkir (E32)', () => {
  it('masuk/keluar oleh petugas bertugas, tautan tamu, kendaraan pegawai, antrean belum keluar, penyamaran', async () => {
    const { admin, postA, postB, g1, g2, sh1, sh3, teacher } = await setup();
    const area = (await admin.post(api('/security/parking-areas')).send({ buildingId: bA, name: 'Parkir tamu', capacity: 10 }).expect(201)).body.id as string;
    await admin.post(api('/security/parking-areas')).send({ buildingId: bA, name: 'Parkir tamu' }).expect(409);
    await g1.post(api('/security/parking-areas')).send({ buildingId: bA, name: 'Liar' }).expect(403);

    // Kriteria 5: tidak "di dalam" sebelum dicatat masuk.
    expect((await g1.get(api('/security/vehicles/lookup?plate=b1234xyz')).expect(200)).body).toMatchObject({ inside: false, employee: null, lastVisit: null });
    await g1.post(api('/security/vehicles')).send({ postId: postA, plate: 'XYZ', type: 'CAR', category: 'VENDOR' }).expect(422);
    await g2.post(api('/security/vehicles')).send({ postId: postB, plate: 'b 1234 xyz', type: 'CAR', category: 'VENDOR' }).expect(403);
    const v1 = (await g1.post(api('/security/vehicles')).send({ postId: postA, plate: 'b-1234 xyz', type: 'TRUCK', category: 'VENDOR', driverName: 'Pak Supir', parkingAreaId: area, purpose: 'Kirim galon' }).expect(201)).body.id as string;
    await g1.post(api('/security/vehicles')).send({ postId: postA, plate: 'B1234XYZ', type: 'TRUCK', category: 'VENDOR' }).expect(409);
    const board = (await g1.get(api('/security/vehicles')).expect(200)).body;
    expect(board.inside).toEqual([expect.objectContaining({ id: v1, plate: 'B 1234 XYZ', category: 'VENDOR', parkingArea: { id: area, name: 'Parkir tamu' } })]);
    expect(board.areas[0]).toMatchObject({ occupied: 1, capacity: 10 });
    expect((await g2.get(api('/security/vehicles')).expect(200)).body.inside).toEqual([]);

    // Kriteria 6: kendaraan pegawai: petugas hanya melihat nama pemilik dan jenis.
    await teacher.post(api('/vehicles/mine')).send({ plate: 'b 777 gr', type: 'MOTORCYCLE' }).expect(201);
    await teacher.post(api('/vehicles/mine')).send({ plate: 'B777GR', type: 'MOTORCYCLE' }).expect(409);
    const look = (await g1.get(api('/security/vehicles/lookup?plate=B 777 GR')).expect(200)).body;
    expect(look.employee).toEqual({ ownerName: 'Pegawai teacher', type: 'MOTORCYCLE' });
    expect(JSON.stringify(look)).not.toContain('teacher@');
    await g1.post(api('/security/vehicles')).send({ postId: postA, plate: 'B 777 GR', type: 'MOTORCYCLE', category: 'OTHER' }).expect(409);
    expect((await teacher.get(api('/vehicles/mine')).expect(200)).body).toHaveLength(1);

    // FR-32.2/32.3: kendaraan tamu di form datang langsung; check-out menawarkan keluar kendaraan.
    const host = (await g1.get(api('/security/hosts')).expect(200)).body.find((h: { name: string }) => h.name === 'Pegawai teacher').id;
    const walk = (await g1.post(api('/security/visits')).send({ fullName: 'Tamu Bermobil', hostEmployeeId: host, postId: postA, purpose: 'Rapat', buildingId: bA, idChecked: true, vehicle: { plate: 'd 55 ab', type: 'CAR', parkingAreaId: area } }).expect(201)).body.id;
    const iv = (await g1.get(api('/security/visits?status=INSIDE')).expect(200)).body.find((v: { id: string }) => v.id === walk);
    expect(iv.vehicle).toMatchObject({ plate: 'D 55 AB', status: 'INSIDE' });
    await g1.post(api(`/security/visits/${walk}/check-out`)).send({ postId: postA, vehicleExit: true }).expect(204);
    expect((await g1.get(api('/security/vehicles')).expect(200)).body.inside.map((v: { id: string }) => v.id)).toEqual([v1]);
    expect((await g1.get(api('/security/vehicles/lookup?plate=D55AB')).expect(200)).body.lastVisit).toMatchObject({ category: 'GUEST', type: 'CAR' });

    // FR-32.4 + FR-34.5: pos tutup (tugas jaga terakhir berakhir) → antrean belum keluar, koordinator diberi tahu.
    for (const sh of [sh1, sh3]) await prisma.workShift.update({ where: { id: sh.id }, data: { startsAt: new Date(Date.now() - 3 * HOUR), endsAt: new Date(Date.now() - 60_000) } });
    const job = app.get(SecurityJobsService);
    expect((await job.run(fx.schoolId)).notExited).toBe(1);
    expect((await job.run(fx.schoolId)).notExited).toBe(0);
    expect(await notes(fx.emails.admin, 'vehicle.not_exited')).toHaveLength(1);
    const ab = (await admin.get(api('/security/vehicles')).expect(200)).body;
    expect(ab.notExited.map((v: { id: string }) => v.id)).toEqual([v1]);
    await g1.post(api(`/security/vehicles/${v1}/exit`)).send({ postId: postA }).expect(403);
    await admin.post(api(`/security/vehicles/${v1}/exit`)).send({ postId: postA }).expect(204);
    await admin.post(api(`/security/vehicles/${v1}/exit`)).send({ postId: postA }).expect(409);

    // Kriteria 8: penyamaran 12 bulan tanpa mengubah jumlah di laporan.
    const old = new Date(Date.now() - 400 * 86_400_000);
    const ov = await prisma.vehicle.create({ data: { schoolId: fx.schoolId, plate: 'F 9 OLD', plateNormalized: 'F9OLD', type: 'CAR', createdAt: old } });
    await prisma.vehicleVisit.create({ data: { schoolId: fx.schoolId, vehicleId: ov.id, category: 'GUEST', driverName: 'Sopir Lama', buildingId: bA, status: 'EXITED', entryAt: old, exitAt: old, entryById: await userId(fx.emails.admin), entryPostId: postA } });
    const oldDay = new Date(old.getTime()).toISOString().slice(0, 10);
    const range = `from=${addDays(oldDay, -1)}&to=${addDays(oldDay, 1)}`;
    const before = (await admin.get(api(`/security/reports?${range}`)).expect(200)).body.sections.find((x: { key: string }) => x.key === 'vehicles').figures[0].value;
    const r = await job.run(fx.schoolId);
    expect(r).toMatchObject({ anonymizedDrivers: 1, anonymizedPlates: 1 });
    expect(await prisma.vehicle.findUniqueOrThrow({ where: { id: ov.id } })).toMatchObject({ plate: '(disamarkan)', plateNormalized: `ANON-${ov.id}` });
    expect((await prisma.vehicleVisit.findFirstOrThrow({ where: { vehicleId: ov.id } })).driverName).toBeNull();
    const after = (await admin.get(api(`/security/reports?${range}`)).expect(200)).body.sections.find((x: { key: string }) => x.key === 'vehicles').figures[0].value;
    expect(after).toBe(before);
    expect(after).toBe(1);
  });
});

describe('R4b laporan dan ekspor (E33)', () => {
  it('laporan cocok dengan daftar asal; ekspor hanya koordinator, disamarkan, diaudit', async () => {
    const { admin, g1, kepsek } = await setup();
    await g1.post(api('/security/incidents')).send(incident()).expect(201);
    await g1.post(api('/security/incidents')).send(incident({ category: 'VIOLENCE', level: 'HIGH', title: 'Perundungan di toilet', referral: true })).expect(201);
    await admin.post(api('/security/incidents')).send(incident({ level: 'LOW', category: 'THEFT', buildingId: bB, title: 'Helm hilang di parkiran' })).expect(201);
    const range = `from=${addDays(today(), -7)}&to=${today()}`;
    await g1.get(api(`/security/reports?${range}`)).expect(403);
    await kepsek.get(api(`/security/reports?from=${addDays(today(), -400)}&to=${today()}`)).expect(422);
    const rep = (await kepsek.get(api(`/security/reports?${range}`)).expect(200)).body;
    const inc = rep.sections.find((x: { key: string }) => x.key === 'incidents');
    const total = inc.figures.find((f: { key: string }) => f.key === 'incidents.total');
    expect(total.value).toBe(3);
    expect(total.definition).toBeTruthy();
    // Kriteria 7: angka sama dengan daftar asal untuk periode yang sama.
    expect((await kepsek.get(api(`/security/incidents?${range}`)).expect(200)).body).toHaveLength(3);
    expect(inc.figures.find((f: { key: string }) => f.key === 'incidents.level.EMERGENCY').value).toBe(1);
    expect(inc.figures.find((f: { key: string }) => f.key === 'incidents.level.HIGH').value).toBe(0);
    expect(rep.referralNote).toContain('1 insiden');
    const bRep = (await kepsek.get(api(`/security/reports?${range}&buildingId=${bB}`)).expect(200)).body;
    expect(bRep.sections.find((x: { key: string }) => x.key === 'incidents').figures[0].value).toBe(1);

    // Ekspor: guru tidak; kepala sekolah boleh (diuji di r3d-r4b-lanjutan); koordinator disamarkan default; identitas wajib alasan.
    const body = { kind: 'incidents', from: addDays(today(), -7), to: today() };
    await (await loginAs(app, fx.emails.teacher)).post(api('/security/reports/export')).send(body).expect(403);
    const masked = await admin.post(api('/security/reports/export')).send(body).expect(201);
    expect(masked.headers['content-type']).toContain('text/csv');
    expect(masked.text).toContain('Bertanda rujukan (dibatasi)');
    expect(masked.text).not.toContain('Helm hilang');
    expect(masked.text).not.toContain('Perundungan');
    await admin.post(api('/security/reports/export')).send({ ...body, includeIdentity: true }).expect(422);
    const full = await admin.post(api('/security/reports/export')).send({ ...body, includeIdentity: true, reason: 'Permintaan polisi untuk kasus helm.' }).expect(201);
    expect(full.text).toContain('Helm hilang');
    expect(full.text).not.toContain('Perundungan');
    const audits = await prisma.auditEvent.findMany({ where: { action: 'security_report.export' }, orderBy: { createdAt: 'asc' } });
    expect(audits.map((x) => (x.metadata as { includeIdentity: boolean }).includeIdentity)).toEqual([false, true]);
  });
});
