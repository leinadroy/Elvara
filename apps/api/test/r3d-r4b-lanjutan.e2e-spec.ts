import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { hashPassword } from '../src/auth/crypto.js';
import { CanteenService } from '../src/canteen/canteen.service.js';
import { addDays, atTimeIn } from '../src/common/school-time.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { TransportService } from '../src/transport/transport.service.js';
import { createApp, createPrisma, loginAs, PASSWORD, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, today, type School } from './school-fixture.js';

vi.setConfig({ testTimeout: 180_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let s: School;
const TZ = 'Asia/Jakarta';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
const PDF = Buffer.from('%PDF-1.4 tes');
const d = (x: string) => new Date(`${x}T00:00:00.000Z`);
const userId = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
const notes = async (email: string, eventType: string) => prisma.notification.findMany({ where: { recipientId: await userId(email), event: { eventType } } });
let keySeq = 0;
const key = () => `kunci-lanjutan-${++keySeq}-${Date.now()}`;

beforeAll(async () => {
  prisma = createPrisma();
  app = await createApp();
});
beforeEach(async () => {
  await resetDb(prisma);
  fx = await seedFixture(prisma);
  s = await seedSchool(prisma, fx);
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('R3d-1 lanjutan: kantin', () => {
  it('foto menu: kantin pemilik/koordinator, JPG/PNG saja, menu belum disetujui tidak terlihat siswa', async () => {
    const admin = await loginAs(app, fx.emails.admin);
    const tenant = (code: string) => ({ name: `Kios ${code}`, code, location: null, contractFrom: addDays(today(), -30), contractUntil: null, isActive: true });
    const tA = (await admin.post(api('/canteen/tenants')).send(tenant('A')).expect(201)).body.id as string;
    const tB = (await admin.post(api('/canteen/tenants')).send(tenant('B')).expect(201)).body.id as string;
    const kiosk = async (tenantId: string, email: string) => {
      const person = await prisma.person.create({ data: { schoolId: fx.schoolId, fullName: email, email } });
      await prisma.user.create({ data: { email, passwordHash: await hashPassword(PASSWORD), personId: person.id, roles: { create: { role: 'CANTEEN', schoolId: fx.schoolId } } } });
      await prisma.canteenTenantMember.create({ data: { tenantId, personId: person.id, createdById: await userId(fx.emails.admin) } });
      return loginAs(app, email);
    };
    const kA = await kiosk(tA, 'kiosa@tes.test');
    const kB = await kiosk(tB, 'kiosb@tes.test');
    const student = await loginAs(app, s.studentEmail);
    const approved = (await admin.post(api('/canteen/items')).send({ tenantId: tA, name: 'Bakso', category: 'FOOD', allergens: [], price: 10000 }).expect(201)).body.id as string;
    const pending = (await kA.post(api('/canteen/items')).send({ name: 'Siomay', category: 'FOOD', allergens: ['SEAFOOD'], price: 8000 }).expect(201)).body.id as string;

    await kA.post(api(`/canteen/items/${approved}/photo`)).attach('file', PDF, 'menu.pdf').expect(422);
    await kB.post(api(`/canteen/items/${approved}/photo`)).attach('file', PNG, 'bakso.png').expect(404);
    await student.post(api(`/canteen/items/${approved}/photo`)).attach('file', PNG, 'bakso.png').expect(403);
    await kA.post(api(`/canteen/items/${approved}/photo`)).attach('file', PNG, 'bakso.png').expect(204);
    await kA.post(api(`/canteen/items/${pending}/photo`)).attach('file', PNG, 'siomay.png').expect(204);
    // Foto tidak mengubah versi menu (form ubah yang sedang terbuka tetap sah).
    expect((await prisma.menuItem.findUniqueOrThrow({ where: { id: approved } })).version).toBe(1);

    const menu = (await student.get(api('/canteen/menu')).expect(200)).body;
    const item = menu.tenants.flatMap((t: { items: { id: string; photoUrl: string | null }[] }) => t.items).find((i: { id: string }) => i.id === approved);
    expect(item.photoUrl).toMatch(new RegExp(`^/api/v1/canteen/menu-photos/${approved}\\?v=\\d+$`));
    const img = await student.get(api(`/canteen/menu-photos/${approved}`)).expect(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['cache-control']).toContain('private');
    // Menu yang belum disetujui: hanya kios pemilik dan koordinator.
    await student.get(api(`/canteen/menu-photos/${pending}`)).expect(404);
    await kB.get(api(`/canteen/menu-photos/${pending}`)).expect(404);
    await kA.get(api(`/canteen/menu-photos/${pending}`)).expect(200);
    await admin.get(api(`/canteen/menu-photos/${pending}`)).expect(200);

    // Ganti foto: file lama dihapus dari penyimpanan; hapus foto mengosongkan URL.
    const before = (await prisma.menuItem.findUniqueOrThrow({ where: { id: approved } })).photoKey;
    await admin.post(api(`/canteen/items/${approved}/photo`)).attach('file', PNG, 'baru.png').expect(204);
    const after = (await prisma.menuItem.findUniqueOrThrow({ where: { id: approved } })).photoKey;
    expect(after).not.toBe(before);
    await kA.delete(api(`/canteen/items/${approved}/photo`)).expect(204);
    const items = (await kA.get(api('/canteen/items')).expect(200)).body as { id: string; photoUrl: string | null }[];
    expect(items.find((i) => i.id === approved)!.photoUrl).toBeNull();
    await student.get(api(`/canteen/menu-photos/${approved}`)).expect(404);
    expect(await prisma.auditEvent.count({ where: { action: 'canteen.item_photo' } })).toBe(3);
  });

  it('retensi: pesanan > 365 hari dihapus, rekap jumlah per hari tetap terbaca', async () => {
    const admin = await loginAs(app, fx.emails.admin);
    const tA = (await admin.post(api('/canteen/tenants')).send({ name: 'Kios A', code: 'A', location: null, contractFrom: addDays(today(), -800), contractUntil: null, isActive: true }).expect(201)).body.id as string;
    const win = (await admin.post(api('/canteen/windows')).send({ name: 'Istirahat', orderCutoff: '08:00', pickupStart: '09:30', pickupEnd: '10:00' }).expect(201)).body.id as string;
    const nasi = (await admin.post(api('/canteen/items')).send({ tenantId: tA, name: 'Nasi', category: 'FOOD', allergens: [], price: 10000 }).expect(201)).body.id as string;
    const es = (await admin.post(api('/canteen/items')).send({ tenantId: tA, name: 'Es', category: 'DRINK', allergens: [], price: 3000 }).expect(201)).body.id as string;
    const old = addDays(today(), -400);
    const orderedById = await userId(s.studentEmail);
    let seq = 0;
    // Satu pesanan aktif per siswa per jendela per hari: tiap pesanan contoh memakai siswa berbeda.
    const order = (date: string, status: 'PICKED_UP' | 'CANCELLED' | 'NOT_PICKED_UP', lines: [string, string, number, number][]) =>
      prisma.canteenOrder.create({
        data: {
          schoolId: fx.schoolId, tenantId: tA, studentId: fx.studentIds[seq % fx.studentIds.length]!, orderedById, date: d(date), windowId: win, seq: ++seq, status,
          total: lines.reduce((t, l) => t + l[2] * l[3], 0), lines: { create: lines.map(([menuItemId, name, unitPrice, quantity]) => ({ menuItemId, name, unitPrice, quantity })) },
        },
      });
    await order(old, 'PICKED_UP', [[nasi, 'Nasi', 10000, 2], [es, 'Es', 3000, 1]]);
    await order(old, 'PICKED_UP', [[nasi, 'Nasi', 10000, 1]]);
    await order(old, 'CANCELLED', [[es, 'Es', 3000, 1]]);
    await order(old, 'NOT_PICKED_UP', [[es, 'Es', 3000, 1]]);
    await order(addDays(today(), -100), 'PICKED_UP', [[es, 'Es', 3000, 4]]);
    // Periode maksimal 1 tahun: mencakup hari yang akan dihapus dan hari yang masih tersimpan.
    const range = `from=${addDays(old, -1)}&to=${addDays(today(), -50)}`;
    const beforePurge = (await admin.get(api(`/canteen/recap?${range}`)).expect(200)).body;

    expect(await app.get(CanteenService).purgeOld(fx.schoolId, addDays(today(), -365))).toBe(4);
    expect(await prisma.canteenOrder.count()).toBe(1);
    const kept = await prisma.canteenDailyRecap.findMany();
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ orders: 3, pickedUp: 2, notPickedUp: 1, cancelled: 1, valuePickedUp: 33000 });
    // Diulang aman: tidak ada pesanan lama lagi.
    expect(await app.get(CanteenService).purgeOld(fx.schoolId, addDays(today(), -365))).toBe(0);

    const afterPurge = (await admin.get(api(`/canteen/recap?${range}`)).expect(200)).body;
    expect(afterPurge.figures).toEqual(beforePurge.figures);
    expect(afterPurge.daily).toEqual(beforePurge.daily);
    expect(afterPurge.topItems).toEqual([{ name: 'Es', quantity: 5 }, { name: 'Nasi', quantity: 3 }]);
  });
});

describe('R3d-1 lanjutan: antar-jemput', () => {
  async function setup() {
    const admin = await loginAs(app, fx.emails.admin);
    const escortId = await createUser(prisma, fx, 'Pak Pendamping', 'pendamping@tes.test', 'TEACHER', 'employee');
    // Pengemudi berperan Guru (bukan koordinator), sehingga aksesnya hanya dari penugasan sebagai pengemudi.
    const driverId = await createUser(prisma, fx, 'Pak Sopir Pegawai', 'sopir@tes.test', 'TEACHER', 'employee');
    await createUser(prisma, fx, 'Kepala Sekolah', 'kepsek@tes.test', 'MANAGEMENT', 'employee');
    const s1 = (await admin.post(api('/transport/stops')).send({ name: 'Halte Melati' }).expect(201)).body.id as string;
    await admin.post(api('/transport/routes')).send({ code: 'R0', name: 'Rute Sopir Luar', driverEmployeeId: fx.studentIds[2] }).expect(422);
    const route = (await admin.post(api('/transport/routes')).send({ code: 'R1', name: 'Rute Timur', driverEmployeeId: driverId }).expect(201)).body.id as string;
    await admin.post(api(`/transport/routes/${route}/versions`)).send({ effectiveFrom: today(), stops: [{ stopId: s1, morningTime: '22:00', afternoonTime: '22:20' }] }).expect(201);
    const versionId = (await prisma.transportRouteVersion.findFirstOrThrow({ where: { routeId: route } })).id;
    const trip = async (date: string, direction: 'MORNING' | 'AFTERNOON', studentIds: string[]) =>
      (await prisma.transportTrip.create({ data: { schoolId: fx.schoolId, routeId: route, versionId, date: d(date), direction, escortEmployeeId: escortId, driverEmployeeId: driverId, driverName: 'Pak Sopir Pegawai', riders: { create: studentIds.map((studentId) => ({ studentId, stopId: s1 })) } } })).id;
    return {
      admin, route, s1, trip, escortId, driverId,
      g1: await loginAs(app, s.guardianEmail),
      escort: await loginAs(app, 'pendamping@tes.test'),
      driver: await loginAs(app, 'sopir@tes.test'),
      kepsek: await loginAs(app, 'kepsek@tes.test'),
      student: await loginAs(app, s.studentEmail),
    };
  }

  it('pengemudi berakun melihat manifest tanpa mencatat; nama pegawai mengisi nama pengemudi', async () => {
    const t = await setup();
    const r = (await t.admin.get(api(`/transport/routes/${t.route}`)).expect(200)).body;
    expect(r.driverEmployee).toEqual({ id: t.driverId, fullName: 'Pak Sopir Pegawai' });
    expect(r.driverName).toBe('Pak Sopir Pegawai');
    const tripId = await t.trip(today(), 'MORNING', [fx.studentIds[2]!]);
    const mine = (await t.driver.get(api('/transport/trips?mine=1')).expect(200)).body as { id: string; driverEmployee: { id: string } }[];
    expect(mine.map((x) => x.id)).toEqual([tripId]);
    expect(mine[0]!.driverEmployee.id).toBe(t.driverId);
    const det = (await t.driver.get(api(`/transport/trips/${tripId}`)).expect(200)).body;
    expect(det.canOperate).toBe(false);
    const rider = det.stops[0].riders[0];
    const res = (await t.driver.post(api('/transport/boarding')).send({ events: [{ riderId: rider.id, kind: 'BOARDED', occurredAt: new Date().toISOString(), clientKey: key() }] }).expect(200)).body;
    expect(res.results[0].ok).toBe(false);
    // Koordinator mengganti pengemudi; pengemudi lama tidak lagi melihat perjalanan itu.
    const ver = (await prisma.transportTrip.findUniqueOrThrow({ where: { id: tripId } })).version;
    await t.admin.put(api(`/transport/trips/${tripId}`)).send({ vehicleId: null, escortEmployeeId: t.escortId, driverEmployeeId: null, driverName: 'Sopir Sewaan', version: ver }).expect(204);
    expect((await t.driver.get(api('/transport/trips?mine=1')).expect(200)).body).toHaveLength(0);
    await t.driver.get(api(`/transport/trips/${tripId}`)).expect(404);
  });

  it('wali mematikan notifikasi naik/turun rutin per anak; tidak naik pulang tetap dikirim', async () => {
    const t = await setup();
    const a = fx.studentIds[2]!;
    await t.admin.put(api('/transport/mute')).send({ studentId: a, muted: true }).expect(403);
    await t.g1.put(api('/transport/mute')).send({ studentId: fx.studentIds[3]!, muted: true }).expect(404);
    expect((await t.g1.get(api(`/transport/mine?studentId=${a}`)).expect(200)).body.routineMuted).toBe(false);
    await t.g1.put(api('/transport/mute')).send({ studentId: a, muted: true }).expect(204);
    await t.g1.put(api('/transport/mute')).send({ studentId: a, muted: true }).expect(204);
    expect((await t.g1.get(api(`/transport/mine?studentId=${a}`)).expect(200)).body.routineMuted).toBe(true);
    expect((await t.student.get(api('/transport/mine')).expect(200)).body.routineMuted).toBeNull();

    const morning = await t.trip(today(), 'MORNING', [a]);
    const rider = async (tripId: string) => (await t.escort.get(api(`/transport/trips/${tripId}`)).expect(200)).body.stops[0].riders[0];
    const board = (riderId: string, kind: string, extra: Record<string, unknown> = {}) => t.escort.post(api('/transport/boarding')).send({ events: [{ riderId, kind, occurredAt: new Date().toISOString(), clientKey: key(), ...extra }] }).expect(200);
    const rm = await rider(morning);
    await board(rm.id, 'BOARDED');
    await board(rm.id, 'ALIGHTED');
    expect(await notes(s.guardianEmail, 'transport.boarded')).toHaveLength(0);
    expect(await notes(s.guardianEmail, 'transport.alighted')).toHaveLength(0);

    const afternoon = await t.trip(today(), 'AFTERNOON', [a]);
    await board((await rider(afternoon)).id, 'NOT_BOARDED', { reason: 'OTHER', note: 'Tidak ada di titik kumpul' });
    expect(await notes(s.guardianEmail, 'transport.not_boarded')).toHaveLength(1);

    // Dinyalakan kembali: notifikasi rutin terkirim lagi (anak akhirnya naik di perjalanan pulang).
    await t.g1.put(api('/transport/mute')).send({ studentId: a, muted: false }).expect(204);
    await board((await rider(afternoon)).id, 'BOARDED');
    expect(await notes(s.guardianEmail, 'transport.boarded')).toHaveLength(1);
    expect(await prisma.auditEvent.count({ where: { action: 'transport.notice_mute' } })).toBe(2);
  });

  it('usulan halte: wali terverifikasi, batas menunggu, koordinator membuat atau menolak dengan alasan', async () => {
    const t = await setup();
    const a = fx.studentIds[2]!;
    const propose = (name: string, studentId = a) => t.g1.post(api('/transport/stop-proposals')).send({ studentId, name, landmark: 'Depan masjid' });
    await propose('Halte Lain', fx.studentIds[3]!).expect(404);
    await t.admin.post(api('/transport/stop-proposals')).send({ studentId: a, name: 'Halte Admin' }).expect(403);
    await propose('halte melati').expect(409);
    const p1 = (await propose('Halte Kenanga').expect(201)).body.id as string;
    const p2 = (await propose('Halte Mawar').expect(201)).body.id as string;
    await propose('Halte Anggrek').expect(201);
    await propose('Halte Dahlia').expect(409);
    expect(await notes(fx.emails.admin, 'transport.stop_proposed')).toHaveLength(3);

    const list = (await t.kepsek.get(api('/transport/stop-proposals')).expect(200)).body as { id: string; status: string; student: { fullName: string } }[];
    expect(list).toHaveLength(3);
    await t.g1.get(api('/transport/stop-proposals')).expect(403);
    await t.kepsek.post(api(`/transport/stop-proposals/${p1}/decision`)).send({ approve: true }).expect(403);

    const ok = (await t.admin.post(api(`/transport/stop-proposals/${p1}/decision`)).send({ approve: true, name: 'Halte Kenanga Raya', landmark: 'Pagar hijau' }).expect(201)).body;
    const stop = await prisma.transportStop.findUniqueOrThrow({ where: { id: ok.stopId } });
    expect(stop).toMatchObject({ name: 'Halte Kenanga Raya', landmark: 'Pagar hijau', isActive: true });
    await t.admin.post(api(`/transport/stop-proposals/${p1}/decision`)).send({ approve: true }).expect(409);
    await t.admin.post(api(`/transport/stop-proposals/${p2}/decision`)).send({ approve: false }).expect(422);
    await t.admin.post(api(`/transport/stop-proposals/${p2}/decision`)).send({ approve: false, reason: 'Terlalu dekat dengan Halte Melati.' }).expect(201);
    const decided = await notes(s.guardianEmail, 'transport.stop_proposal_decided');
    expect(decided.map((n) => n.title).sort()).toEqual(['Usulan halte disetujui: Halte Kenanga Raya', 'Usulan halte ditolak: Halte Mawar']);

    const mine = (await t.g1.get(api(`/transport/mine?studentId=${a}`)).expect(200)).body;
    expect(mine.stopProposals.map((p: { status: string }) => p.status).sort()).toEqual(['APPROVED', 'PENDING', 'REJECTED']);
    expect(mine.stopProposals.find((p: { status: string }) => p.status === 'REJECTED').decisionNote).toBe('Terlalu dekat dengan Halte Melati.');
    // Setelah keputusan, wali boleh mengusulkan lagi.
    await propose('Halte Dahlia').expect(201);
  });

  it('retensi perjalanan menyimpan rekap; rekap periode menggabungkan perjalanan tersimpan dan rekap', async () => {
    const t = await setup();
    const [a, b] = [fx.studentIds[2]!, fx.studentIds[3]!];
    const old = addDays(today(), -500);
    const oldTrip = await t.trip(old, 'MORNING', [a, b]);
    await prisma.transportTripRider.updateMany({ where: { tripId: oldTrip, studentId: a }, data: { status: 'ALIGHTED' } });
    await prisma.transportTripRider.updateMany({ where: { tripId: oldTrip, studentId: b }, data: { status: 'NOT_BOARDED', notBoardedReason: 'ABSENT' } });
    await prisma.transportTrip.update({ where: { id: oldTrip }, data: { status: 'COMPLETED', overdueNotifiedAt: new Date() } });
    const cancelled = await t.trip(old, 'AFTERNOON', [a]);
    await prisma.transportTrip.update({ where: { id: cancelled }, data: { status: 'CANCELLED', cancelReason: 'Banjir' } });
    const recent = await t.trip(addDays(today(), -3), 'MORNING', [a]);
    await prisma.transportTripRider.updateMany({ where: { tripId: recent }, data: { status: 'SKIPPED' } });

    const range = `from=${addDays(today(), -365)}&to=${today()}`;
    await t.admin.get(api(`/transport/recap?from=${addDays(today(), -600)}&to=${today()}`)).expect(422);
    await t.g1.get(api(`/transport/recap?${range}`)).expect(403);
    const oldRange = `from=${addDays(old, -1)}&to=${addDays(old, 1)}`;
    const before = (await t.kepsek.get(api(`/transport/recap?${oldRange}`)).expect(200)).body;

    expect(await app.get(TransportService).purgeOld(fx.schoolId, addDays(today(), -400))).toBe(2);
    expect(await prisma.transportTrip.count()).toBe(1);
    expect(await prisma.transportDailyRecap.count()).toBe(2);
    const after = (await t.kepsek.get(api(`/transport/recap?${oldRange}`)).expect(200)).body;
    expect(after.figures).toEqual(before.figures);
    expect(after.routes).toEqual([{ routeId: t.route, code: 'R1', trips: 1, cancelled: 1, riders: 2, boarded: 1, notBoarded: 1, skipped: 0, overdue: 1 }]);
    const recentRecap = (await t.admin.get(api(`/transport/recap?${range}&routeId=${t.route}`)).expect(200)).body;
    expect(recentRecap.figures.find((f: { key: string }) => f.key === 'skipped').value).toBe(1);
  });
});

describe('R4b lanjutan: insiden dan jaga malam', () => {
  async function building() {
    const b = await prisma.building.create({ data: { schoolId: fx.schoolId, code: 'A', name: 'Gedung A' } });
    const f = await prisma.floor.create({ data: { buildingId: b.id, level: 1, name: 'Lantai 1' } });
    const r = await prisma.room.create({ data: { buildingId: b.id, floorId: f.id, code: 'A-POS', name: 'Pos A', type: 'OTHER' } });
    return { buildingId: b.id, roomId: r.id };
  }
  const incident = (buildingId: string, over: Record<string, unknown> = {}) => ({ category: 'DISORDER', level: 'MEDIUM', buildingId, title: 'Keributan di kantin', description: 'Dua siswa saling dorong saat antre di kantin.', initialAction: 'Dipisahkan guru piket.', ...over });

  it('guru dan staf melapor langsung dan melihat laporannya sendiri; kepala sekolah mengekspor', async () => {
    const { buildingId } = await building();
    await createUser(prisma, fx, 'Kepala Sekolah', 'kepsek@tes.test', 'MANAGEMENT', 'employee');
    await createUser(prisma, fx, 'Staf TU', 'staf@tes.test', 'STAFF', 'employee');
    const teacher = await loginAs(app, fx.emails.teacher);
    const staff = await loginAs(app, 'staf@tes.test');
    const kepsek = await loginAs(app, 'kepsek@tes.test');
    const r1 = (await teacher.post(api('/security/incidents')).send(incident(buildingId)).expect(201)).body;
    const r2 = (await staff.post(api('/security/incidents')).send(incident(buildingId, { title: 'Pintu gudang terbuka', category: 'VANDALISM', level: 'LOW' })).expect(201)).body;
    expect(await notes(fx.emails.admin, 'security_incident.reported')).toHaveLength(2);
    const ids = async (agent: typeof teacher) => ((await agent.get(api('/security/incidents')).expect(200)).body as { id: string }[]).map((x) => x.id);
    expect(await ids(teacher)).toEqual([r1.id]);
    expect(await ids(staff)).toEqual([r2.id]);
    await teacher.get(api(`/security/incidents/${r2.id}`)).expect(404);
    const det = (await teacher.get(api(`/security/incidents/${r1.id}`)).expect(200)).body;
    expect(det.status).toBe('REPORTED');
    expect(det.can.triage).toBe(false);
    // Pelapor non-petugas tetap tidak boleh mentriase.
    await teacher.post(api(`/security/incidents/${r1.id}/triage`)).send({ version: 0, level: 'HIGH', handlerUserId: await userId(fx.emails.teacher) }).expect(403);

    const body = { kind: 'incidents', from: addDays(today(), -7), to: today() };
    await teacher.post(api('/security/reports/export')).send(body).expect(403);
    const csv = await kepsek.post(api('/security/reports/export')).send(body).expect(201);
    expect(csv.text).toContain('INS-');
    expect(csv.text).not.toContain('Keributan di kantin');
    await kepsek.post(api('/security/reports/export')).send({ ...body, includeIdentity: true }).expect(422);
    await kepsek.post(api('/security/reports/export')).send({ ...body, includeIdentity: true, reason: 'Rapat komite sekolah.' }).expect(201);
    expect(await prisma.auditEvent.count({ where: { action: 'security_report.export', actorUserId: await userId('kepsek@tes.test') } })).toBe(2);
  });

  it('koordinator memberi tahu wali siswa yang terlibat, sekali per pihak', async () => {
    const { buildingId } = await building();
    const admin = await loginAs(app, fx.emails.admin);
    const teacher = await loginAs(app, fx.emails.teacher);
    const r = (await teacher.post(api('/security/incidents')).send(incident(buildingId)).expect(201)).body;
    await teacher.post(api(`/security/incidents/${r.id}/parties`)).send({ kind: 'STUDENT', role: 'INVOLVED', studentId: fx.studentIds[2] }).expect(201);
    await teacher.post(api(`/security/incidents/${r.id}/parties`)).send({ kind: 'OTHER', role: 'WITNESS', name: 'Penjaga kantin' }).expect(201);
    const det = (await admin.get(api(`/security/incidents/${r.id}`)).expect(200)).body;
    const student = det.parties.find((p: { kind: string }) => p.kind === 'STUDENT');
    const other = det.parties.find((p: { kind: string }) => p.kind === 'OTHER');
    expect(student.guardians).toMatchObject({ notifiedAt: null, canNotify: true });
    expect(student.guardians.recipients).toBeGreaterThan(0);
    expect(other.guardians).toBeNull();
    expect((await teacher.get(api(`/security/incidents/${r.id}`)).expect(200)).body.parties.find((p: { kind: string }) => p.kind === 'STUDENT').guardians.canNotify).toBe(false);

    const message = 'Mohon Bapak/Ibu menghubungi wali kelas hari ini. Anak dalam keadaan baik.';
    const url = (partyId: string) => api(`/security/incidents/${r.id}/parties/${partyId}/notify-guardians`);
    await teacher.post(url(student.id)).send({ message }).expect(403);
    await admin.post(url(student.id)).send({ message: 'Singkat' }).expect(422);
    await admin.post(url(other.id)).send({ message }).expect(409);
    const sent = (await admin.post(url(student.id)).send({ message }).expect(201)).body;
    expect(sent.recipients).toBe(student.guardians.recipients);
    const got = await notes(s.guardianEmail, 'security_incident.guardians');
    expect(got).toHaveLength(1);
    expect(got[0]!.body).toBe(message);
    expect(got[0]!.body).not.toContain('saling dorong');
    await admin.post(url(student.id)).send({ message }).expect(409);
    await admin.delete(api(`/security/incidents/${r.id}/parties/${student.id}`)).expect(409);
    const after = (await admin.get(api(`/security/incidents/${r.id}`)).expect(200)).body;
    expect(after.parties.find((p: { id: string }) => p.id === student.id).guardians).toMatchObject({ canNotify: false, message });
    expect(after.events.some((e: { note: string | null }) => e.note?.startsWith('Wali '))).toBe(true);
    expect(await prisma.auditEvent.count({ where: { action: 'security_incident.guardians_notified' } })).toBe(1);
  });

  it('jaga malam: tugas melewati tengah malam, sedang bertugas, dan pulang dicatat pada hari mulai tugas', async () => {
    const { roomId } = await building();
    const admin = await loginAs(app, fx.emails.admin);
    const guardEmp = await createUser(prisma, fx, 'Satpam Malam', 'satpam@tes.test', 'SECURITY', 'employee');
    const guard = await loginAs(app, 'satpam@tes.test');
    await admin.post(api('/security/posts')).send({ roomId }).expect(201);

    // Form tugas: jam selesai lebih awal = keesokan hari; sama atau > 16 jam ditolak.
    const day = addDays(today(), 2);
    await admin.post(api('/work-shifts')).send({ employeeId: guardEmp, title: 'Jaga malam', date: day, startTime: '22:00', endTime: '22:00' }).expect(422);
    await admin.post(api('/work-shifts')).send({ employeeId: guardEmp, title: 'Jaga malam', date: day, startTime: '09:00', endTime: '08:00' }).expect(422);
    const created = (await admin.post(api('/work-shifts')).send({ employeeId: guardEmp, title: 'Jaga malam', date: day, startTime: '22:00', endTime: '06:00', roomId }).expect(201)).body.id as string;
    const row = await prisma.workShift.findUniqueOrThrow({ where: { id: created } });
    expect(row.endsAt.getTime()).toBe(atTimeIn(addDays(day, 1), '06:00', TZ).getTime());
    // Tugas pagi berikutnya yang tumpang tindih dengan akhir jaga malam ditolak.
    await admin.post(api('/work-shifts')).send({ employeeId: guardEmp, title: 'Pagi', date: addDays(day, 1), startTime: '05:00', endTime: '07:00' }).expect(409);
    const view = (await admin.get(api(`/work-shifts?from=${day}&to=${day}&employeeId=${guardEmp}`)).expect(200)).body;
    expect(view.find((v: { id: string }) => v.id === created)).toMatchObject({ date: day, startTime: '22:00', endTime: '06:00' });
    // Pola kerja malam membuat tugas yang berakhir keesokan harinya.
    await admin.post(api('/work-schedules')).send({ employeeId: guardEmp, title: 'Pola jaga malam', weekdays: [1, 2, 3, 4, 5, 6, 7], startTime: '21:00', endTime: '05:00', validFrom: addDays(today(), 5) }).expect(201);
    await admin.post(api('/work-schedules/generate')).send({ from: addDays(today(), 5), to: addDays(today(), 5) }).expect(201);
    const gen = await prisma.workShift.findFirstOrThrow({ where: { employeeId: guardEmp, scheduleId: { not: null } } });
    expect(gen.endsAt.getTime()).toBe(atTimeIn(addDays(today(), 6), '05:00', TZ).getTime());

    // Tugas yang mulai kemarin dan masih berjalan: petugas sedang bertugas hari ini.
    const yesterday = addDays(today(), -1);
    const now = Date.now();
    await prisma.workShift.create({ data: { schoolId: fx.schoolId, employeeId: guardEmp, title: 'Jaga malam', startsAt: atTimeIn(yesterday, '23:59', TZ), endsAt: new Date(now + 3600_000), roomId, createdById: await userId(fx.emails.admin) } });
    const duty = (await guard.get(api('/security/me')).expect(200)).body;
    expect(duty.posts.some((p: { current: boolean }) => p.current)).toBe(true);
    expect(duty.activePostIds).toHaveLength(1);

    // Belum masuk kemarin: tidak bisa pulang.
    await guard.post(api('/me/staff-attendance')).send({ kind: 'CHECK_OUT', idempotencyKey: crypto.randomUUID() }).expect(409);
    // Masuk kemarin malam (perangkat petugas), lalu pulang setelah tengah malam → dihitung kemarin.
    await prisma.staffAttendanceEvent.create({ data: { schoolId: fx.schoolId, employeeId: guardEmp, kind: 'CHECK_IN', eventAt: atTimeIn(yesterday, '23:50', TZ), workDate: d(yesterday), createdById: await userId('satpam@tes.test') } });
    const me = (await guard.get(api('/me/staff-attendance')).expect(200)).body;
    expect(me.nightShift).toMatchObject({ date: yesterday, checkIn: '23:50', checkOut: null });
    await guard.post(api('/me/staff-attendance')).send({ kind: 'CHECK_OUT', idempotencyKey: crypto.randomUUID() }).expect(201);
    const out = await prisma.staffAttendanceEvent.findFirstOrThrow({ where: { employeeId: guardEmp, kind: 'CHECK_OUT' } });
    expect(out.workDate.toISOString().slice(0, 10)).toBe(yesterday);
    const rec = await prisma.staffAttendanceRecord.findUniqueOrThrow({ where: { employeeId_workDate: { employeeId: guardEmp, workDate: d(yesterday) } } });
    expect(rec.status).toBe('PRESENT');
    expect(rec.checkOutAt).not.toBeNull();
    expect(await prisma.staffAttendanceRecord.count({ where: { employeeId: guardEmp, workDate: d(today()) } })).toBe(0);
    expect((await guard.get(api('/me/staff-attendance')).expect(200)).body.nightShift.checkOut).not.toBeNull();
  });
});
