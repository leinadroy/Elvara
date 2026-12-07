import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { hashPassword } from '../src/auth/crypto.js';
import { addDays, atTimeIn, isoDayOfWeek } from '../src/common/school-time.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { R3dJobsService } from '../src/transport/r3d-jobs.service.js';
import { TransportService } from '../src/transport/transport.service.js';
import { createApp, createPrisma, loginAs, PASSWORD, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, today, type School } from './school-fixture.js';

vi.setConfig({ testTimeout: 180_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let s: School;
const TZ = 'Asia/Jakarta';
/** Pesanan dan perjalanan hanya ada pada hari sekolah (Senin–Jumat); bagian yang bergantung padanya dilewati di akhir pekan. */
const schoolDay = isoDayOfWeek(today()) <= 5;
const d = (x: string) => new Date(`${x}T00:00:00.000Z`);
const userId = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
const notes = async (email: string, eventType: string) => prisma.notification.findMany({ where: { recipientId: await userId(email), event: { eventType } } });
let keySeq = 0;
const key = () => `kunci-tes-${++keySeq}-${Date.now()}`;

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

/** Akun peran Kantin yang terikat ke satu kios (undangan R0 dilewati; alurnya diuji terpisah lewat API). */
async function canteenUser(tenantId: string, email: string) {
  const person = await prisma.person.create({ data: { schoolId: fx.schoolId, fullName: `Pengelola ${email}`, email } });
  await prisma.user.create({ data: { email, passwordHash: await hashPassword(PASSWORD), personId: person.id, roles: { create: { role: 'CANTEEN', schoolId: fx.schoolId } } } });
  const m = await prisma.canteenTenantMember.create({ data: { tenantId, personId: person.id, createdById: await userId(fx.emails.admin) } });
  return { agent: await loginAs(app, email), memberId: m.id };
}

async function canteenSetup() {
  const admin = await loginAs(app, fx.emails.admin);
  const tenant = (code: string, name: string) => ({ name, code, location: 'Kantin utama', contractFrom: addDays(today(), -30), contractUntil: null, isActive: true });
  const tA = (await admin.post(api('/canteen/tenants')).send(tenant('A', 'Kios Bu Ani')).expect(201)).body.id as string;
  const tB = (await admin.post(api('/canteen/tenants')).send(tenant('B', 'Kios Pak Budi')).expect(201)).body.id as string;
  const open = (await admin.post(api('/canteen/windows')).send({ name: 'Istirahat Tes', orderCutoff: '23:57', pickupStart: '23:58', pickupEnd: '23:59' }).expect(201)).body.id as string;
  const closed = (await admin.post(api('/canteen/windows')).send({ name: 'Pagi Buta', orderCutoff: '00:01', pickupStart: '00:02', pickupEnd: '00:03' }).expect(201)).body.id as string;
  const kA = await canteenUser(tA, 'kiosa@tes.test');
  const kB = await canteenUser(tB, 'kiosb@tes.test');
  return { admin, tA, tB, open, closed, kA, kB };
}

describe('R3d kantin (E36–E37)', () => {
  it('akun kantin hanya tenantnya; menu baru menunggu persetujuan; nonaktif setelah masa kerja sama', async () => {
    const { admin, tA, tB, kA, kB } = await canteenSetup();
    // Undangan akun Kantin lewat API (FR-36.2); email yang sudah dipakai ditolak.
    const inv = await admin.post(api(`/canteen/tenants/${tA}/members`)).send({ fullName: 'Asisten Kios', email: 'asisten@tes.test' }).expect(201);
    expect(inv.body).toBeTruthy();
    await admin.post(api(`/canteen/tenants/${tA}/members`)).send({ fullName: 'Dobel', email: fx.emails.teacher }).expect(409);

    // FR-36.3: menu dari kantin menunggu; koordinator diberi tahu (FR-41.7) dan menyetujui.
    const nasi = (await kA.agent.post(api('/canteen/items')).send({ name: 'Nasi Goreng', category: 'FOOD', allergens: ['EGG', 'SOY'], price: 12000 }).expect(201)).body;
    expect(nasi.status).toBe('PENDING');
    expect(await notes(fx.emails.admin, 'canteen.menu_pending')).toHaveLength(1);
    const es = (await admin.post(api('/canteen/items')).send({ tenantId: tB, name: 'Es Teh', category: 'DRINK', allergens: [], price: 4000 }).expect(201)).body;
    expect(es.status).toBe('APPROVED');
    await kA.agent.post(api(`/canteen/items/${nasi.id}/decision`)).send({ decision: 'APPROVE' }).expect(403);
    await admin.post(api(`/canteen/items/${nasi.id}/decision`)).send({ decision: 'REJECT' }).expect(422);
    await admin.post(api(`/canteen/items/${nasi.id}/decision`)).send({ decision: 'APPROVE' }).expect(201);
    expect(await notes('kiosa@tes.test', 'canteen.menu_decided')).toHaveLength(1);

    // Kriteria 1: kios A tidak melihat atau mengubah menu/antrean kios B, dan tidak membuka data siswa.
    const itemsA = (await kA.agent.get(api('/canteen/items')).expect(200)).body as { tenant: { id: string } }[];
    expect(itemsA.every((i) => i.tenant.id === tA)).toBe(true);
    await kA.agent.get(api(`/canteen/items?tenantId=${tB}`)).expect(200).then((r) => expect(r.body.every((i: { tenant: { id: string } }) => i.tenant.id === tA)).toBe(true));
    await kA.agent.put(api(`/canteen/items/${es.id}`)).send({ name: 'Es Teh', category: 'DRINK', allergens: [], price: 1 }).expect(404);
    await kA.agent.put(api(`/canteen/items/${es.id}/sold-out`)).send({ soldOut: true }).expect(404);
    await kA.agent.get(api(`/canteen/queue?tenantId=${tB}`)).expect(404);
    await kA.agent.get(api('/canteen/tenants')).expect(403);
    await kA.agent.get(api('/students')).expect(403);
    await kA.agent.post(api('/canteen/tenants')).send({ name: 'X', code: 'X', contractFrom: today() }).expect(403);
    await kB.agent.get(api('/canteen/queue')).expect(200);

    // Masa kerja sama berakhir → akses kios ditolak; akses dicabut koordinator → ditolak juga.
    await admin.put(api(`/canteen/tenants/${tA}`)).send({ name: 'Kios Bu Ani', code: 'A', contractFrom: addDays(today(), -30), contractUntil: addDays(today(), -1), isActive: true }).expect(200);
    const mine = (await kA.agent.get(api('/canteen/my-tenant')).expect(200)).body;
    expect(mine.inactiveReason).toContain('berakhir');
    await kA.agent.get(api('/canteen/queue')).expect(403);
    await kA.agent.get(api('/canteen/items')).expect(403);
    const menu = (await kA.agent.get(api('/canteen/menu')).expect(200)).body;
    expect(menu.tenants.map((t: { id: string }) => t.id)).toEqual([tB]);
    await admin.put(api(`/canteen/members/${kB.memberId}/active`)).send({ isActive: false }).expect(204);
    await kB.agent.get(api('/canteen/queue')).expect(403);
  });

  it.runIf(schoolDay)('pesanan: harga snapshot, idempoten, batas, habis, wali hanya anaknya, antrean, batal, tidak diambil', async () => {
    const { admin, tA, tB, open, closed, kA } = await canteenSetup();
    const nasi = (await admin.post(api('/canteen/items')).send({ tenantId: tA, name: 'Nasi Goreng', category: 'FOOD', allergens: ['EGG'], price: 12000 }).expect(201)).body.id as string;
    const tahu = (await admin.post(api('/canteen/items')).send({ tenantId: tA, name: 'Tahu Isi', category: 'SNACK', allergens: ['SOY'], price: 2000 }).expect(201)).body.id as string;
    const es = (await admin.post(api('/canteen/items')).send({ tenantId: tB, name: 'Es Teh', category: 'DRINK', allergens: [], price: 4000 }).expect(201)).body.id as string;
    const student = await loginAs(app, s.studentEmail);
    const guardian = await loginAs(app, s.guardianEmail);
    const sid = fx.studentIds[2]!;
    const other = fx.studentIds[3]!;

    const menu = (await student.get(api('/canteen/menu')).expect(200)).body;
    expect(menu.isSchoolDay).toBe(true);
    expect(menu.windows.find((w: { id: string }) => w.id === open).open).toBe(true);
    expect(menu.tenants.find((t: { id: string }) => t.id === tA).items.find((i: { id: string }) => i.id === nasi).allergens).toEqual(['EGG']);

    // Kriteria 2: harga snapshot dan idempotensi.
    const k1 = key();
    const body = { tenantId: tA, windowId: open, lines: [{ menuItemId: nasi, quantity: 1 }, { menuItemId: tahu, quantity: 2 }], idempotencyKey: k1 };
    const o1 = (await student.post(api('/canteen/orders')).send(body).expect(201)).body;
    expect(o1.number).toBe('A-001');
    expect((await student.post(api('/canteen/orders')).send(body).expect(201)).body.id).toBe(o1.id);
    expect(await prisma.canteenOrder.count()).toBe(1);
    await student.post(api('/canteen/orders')).send({ ...body, idempotencyKey: key() }).expect(409);
    await admin.put(api(`/canteen/items/${nasi}`)).send({ name: 'Nasi Goreng', category: 'FOOD', allergens: ['EGG'], price: 15000 }).expect(200);
    expect(await prisma.menuPriceVersion.count({ where: { menuItemId: nasi } })).toBe(2);
    let mine = (await student.get(api('/canteen/mine')).expect(200)).body;
    expect(mine.orders[0]).toMatchObject({ id: o1.id, total: 16000, status: 'PLACED', canCancel: true, byGuardian: false });
    expect(mine.orders[0].lines.find((l: { name: string }) => l.name === 'Nasi Goreng').unitPrice).toBe(12000);

    // Setelah batas, item habis, dan lebih dari 5 item ditolak.
    await student.post(api('/canteen/orders')).send({ tenantId: tB, windowId: closed, lines: [{ menuItemId: es, quantity: 1 }], idempotencyKey: key() }).expect(409);
    await student.post(api('/canteen/orders')).send({ tenantId: tB, windowId: open, lines: [{ menuItemId: es, quantity: 6 }], idempotencyKey: key() }).expect(422);
    await admin.put(api(`/canteen/items/${es}/sold-out`)).send({ soldOut: true }).expect(204);
    await student.post(api('/canteen/orders')).send({ tenantId: tB, windowId: open, lines: [{ menuItemId: es, quantity: 1 }], idempotencyKey: key() }).expect(409);
    await admin.put(api(`/canteen/items/${es}/sold-out`)).send({ soldOut: false }).expect(204);
    await student.post(api('/canteen/orders')).send({ tenantId: tA, windowId: open, lines: [{ menuItemId: es, quantity: 1 }], idempotencyKey: key() }).expect(422);

    // Kriteria 3: wali memesan hanya untuk anak terverifikasi.
    await prisma.studentGuardian.create({ data: { studentId: other, guardianId: (await prisma.guardian.findFirstOrThrow({ where: { person: { email: s.guardianEmail } } })).id, relationship: 'MOTHER', status: 'PENDING' } });
    await guardian.post(api('/canteen/orders')).send({ studentId: other, tenantId: tB, windowId: open, lines: [{ menuItemId: es, quantity: 1 }], idempotencyKey: key() }).expect(403);
    await guardian.get(api(`/canteen/mine?studentId=${other}`)).expect(403);
    const o2 = (await guardian.post(api('/canteen/orders')).send({ studentId: sid, tenantId: tB, windowId: open, lines: [{ menuItemId: es, quantity: 2 }], idempotencyKey: key() }).expect(201)).body;
    expect(o2.number).toBe('B-001');
    mine = (await guardian.get(api(`/canteen/mine?studentId=${sid}`)).expect(200)).body;
    expect(mine.orders).toHaveLength(2);
    expect(mine.orders.find((o: { id: string }) => o.id === o2.id).byGuardian).toBe(true);
    await admin.post(api('/canteen/orders')).send(body).expect(403);

    // Antrean kios A: siap → diambil; kios membatalkan wajib alasan dan memberi tahu pemesan.
    const q = (await kA.agent.get(api('/canteen/queue')).expect(200)).body;
    expect(q.window.id).toBe(open);
    expect(q.orders).toHaveLength(1);
    expect(q.orders[0].student).toMatchObject({ fullName: 'Siswa Berakun' });
    expect(Object.keys(q.orders[0].student).sort()).toEqual(['classGroup', 'fullName', 'id']);
    await kA.agent.post(api(`/canteen/orders/${o2.id}/progress`)).send({ status: 'READY' }).expect(404);
    await kA.agent.post(api(`/canteen/orders/${o1.id}/progress`)).send({ status: 'READY' }).expect(204);
    await student.post(api(`/canteen/orders/${o1.id}/cancel`)).send({}).expect(409);
    await kA.agent.post(api(`/canteen/orders/${o1.id}/cancel`)).send({}).expect(422);
    await kA.agent.post(api(`/canteen/orders/${o1.id}/cancel`)).send({ reason: 'Nasi habis mendadak' }).expect(204);
    expect(await notes(s.studentEmail, 'canteen.order_cancelled')).toHaveLength(1);
    const o3 = (await student.post(api('/canteen/orders')).send({ tenantId: tA, windowId: open, lines: [{ menuItemId: tahu, quantity: 1 }], idempotencyKey: key() }).expect(201)).body;
    expect(o3.number).toBe('A-002');
    await kA.agent.post(api(`/canteen/orders/${o3.id}/progress`)).send({ status: 'PICKED_UP' }).expect(204);
    // Pemesan membatalkan pesanannya sendiri sebelum batas.
    await guardian.post(api(`/canteen/orders/${o2.id}/cancel`)).send({}).expect(204);
    const o4 = (await guardian.post(api('/canteen/orders')).send({ studentId: sid, tenantId: tB, windowId: open, lines: [{ menuItemId: es, quantity: 1 }], idempotencyKey: key() }).expect(201)).body;

    // FR-37.5: setelah jam ambil berakhir pesanan menjadi tidak diambil (idempoten).
    const jobs = app.get(R3dJobsService);
    const late = new Date(atTimeIn(today(), '23:59', TZ).getTime() + 30_000);
    expect((await jobs.run(fx.schoolId, late)).ordersNotPickedUp).toBe(1);
    expect((await jobs.run(fx.schoolId, late)).ordersNotPickedUp).toBe(0);
    expect((await prisma.canteenOrder.findUniqueOrThrow({ where: { id: o4.id } })).status).toBe('NOT_PICKED_UP');

    // FR-37.7 rekap: kios hanya tenantnya; koordinator semua.
    const rA = (await kA.agent.get(api(`/canteen/recap?tenantId=${tB}`)).expect(200)).body;
    expect(rA.tenant.id).toBe(tA);
    const fig = (r: { figures: { key: string; value: number }[] }, k: string) => r.figures.find((f) => f.key === k)!.value;
    expect(fig(rA, 'picked_up')).toBe(1);
    expect(fig(rA, 'value_picked_up')).toBe(2000);
    const rAll = (await admin.get(api('/canteen/recap')).expect(200)).body;
    expect(fig(rAll, 'orders')).toBe(2);
    expect(fig(rAll, 'not_picked_up')).toBe(1);
    expect(fig(rAll, 'cancelled')).toBe(2);

    const dash = (await kA.agent.get(api('/dashboard/summary')).expect(200)).body;
    expect(dash.metrics.map((m: { key: string }) => m.key)).toContain('canteen_orders_waiting');
  });
});

async function transportSetup() {
  const admin = await loginAs(app, fx.emails.admin);
  const escortId = await createUser(prisma, fx, 'Pak Pendamping', 'pendamping@tes.test', 'TEACHER', 'employee');
  await createUser(prisma, fx, 'Kepala Sekolah', 'kepsek@tes.test', 'MANAGEMENT', 'employee');
  const g2 = await createUser(prisma, fx, 'Wali Dua', 'wali2@tes.test', 'GUARDIAN', 'guardian');
  await prisma.studentGuardian.create({ data: { studentId: fx.studentIds[3]!, guardianId: g2, relationship: 'FATHER', status: 'VERIFIED', verifiedAt: new Date(), canPickUp: true } });
  await prisma.studentGuardian.updateMany({ where: { studentId: fx.studentIds[2]! }, data: { canPickUp: true } });
  const vehicle = { plate: 'B 1234 SJA', type: 'OTHER', label: 'Bus 1', seatCapacity: 1, outOfService: false, isActive: true };
  const bus = (await admin.post(api('/transport/vehicles')).send(vehicle).expect(201)).body.id as string;
  const s1 = (await admin.post(api('/transport/stops')).send({ name: 'Halte Melati', landmark: 'Depan minimarket' }).expect(201)).body.id as string;
  const s2 = (await admin.post(api('/transport/stops')).send({ name: 'Halte Kenanga' }).expect(201)).body.id as string;
  const route = (await admin.post(api('/transport/routes')).send({ code: 'R1', name: 'Rute Timur', defaultVehicleId: bus, driverName: 'Pak Sopir', driverPhone: '0812' }).expect(201)).body.id as string;
  // Jam dibuat larut agar peringatan lewat batas hanya terpicu saat tes memintanya.
  await admin.post(api(`/transport/routes/${route}/versions`)).send({ effectiveFrom: today(), stops: [{ stopId: s1, morningTime: '22:00', afternoonTime: '22:20' }, { stopId: s2, morningTime: '22:10', afternoonTime: '22:30' }] }).expect(201);
  await admin.post(api(`/transport/routes/${route}/staff`)).send({ employeeId: escortId, validFrom: today() }).expect(201);
  return {
    admin, bus, s1, s2, route, vehicle, escortId,
    g1: await loginAs(app, s.guardianEmail),
    g2: await loginAs(app, 'wali2@tes.test'),
    escort: await loginAs(app, 'pendamping@tes.test'),
    kepsek: await loginAs(app, 'kepsek@tes.test'),
    teacher: await loginAs(app, fx.emails.teacher),
  };
}

describe('R3d antar-jemput (E38–E41)', () => {
  it('pendaftaran: wali terverifikasi, kapasitas atomik, daftar tunggu, tidak ikut, penugasan bentrok', async () => {
    const t = await transportSetup();
    const [a, b] = [fx.studentIds[2]!, fx.studentIds[3]!];
    const apply = (studentId: string, over: Record<string, unknown> = {}) => ({ studentId, routeId: t.route, direction: 'BOTH', pickupStopId: t.s1, dropoffStopId: t.s2, weekdays: [1, 2, 3, 4, 5, 6, 7], startDate: today(), ...over });

    // Kriteria 3: wali hanya untuk anak terverifikasi; koordinator diberi tahu.
    await t.g1.post(api('/transport/enrollments')).send(apply(b)).expect(404);
    await t.admin.post(api('/transport/enrollments')).send(apply(a)).expect(403);
    await t.g1.post(api('/transport/enrollments')).send(apply(a, { dropoffStopId: null })).expect(422);
    const eA = (await t.g1.post(api('/transport/enrollments')).send(apply(a)).expect(201)).body.id as string;
    await t.g1.post(api('/transport/enrollments')).send(apply(a)).expect(409);
    const eB = (await t.g2.post(api('/transport/enrollments')).send(apply(b)).expect(201)).body.id as string;
    expect(await notes(fx.emails.admin, 'transport.enrollment_applied')).toHaveLength(2);

    // Kriteria 4: dua persetujuan bersamaan pada kapasitas 1 → satu diterima, satu daftar tunggu.
    const [r1, r2] = await Promise.all([
      t.admin.post(api(`/transport/enrollments/${eA}/decision`)).send({ accept: true, version: 1 }),
      t.admin.post(api(`/transport/enrollments/${eB}/decision`)).send({ accept: true, version: 1 }),
    ]);
    expect([r1.body.status, r2.body.status].sort((x, y) => x.localeCompare(y))).toEqual(['ACCEPTED', 'WAITLISTED']);
    expect(await prisma.transportEnrollment.count({ where: { status: 'ACCEPTED' } })).toBe(1);
    const accepted = r1.body.status === 'ACCEPTED' ? { id: eA, g: t.g1, email: s.guardianEmail, sid: a } : { id: eB, g: t.g2, email: 'wali2@tes.test', sid: b };
    const waiting = accepted.id === eA ? { id: eB, email: 'wali2@tes.test', sid: b } : { id: eA, email: s.guardianEmail, sid: a };
    const routeView = (await t.admin.get(api(`/transport/routes/${t.route}`)).expect(200)).body;
    expect(routeView.counts).toMatchObject({ accepted: 1, waitlisted: 1, capacity: 1 });
    expect(await notes(waiting.email, 'transport.enrollment_decided')).toHaveLength(1);

    // FR-39.4: tidak ikut sebelum batas; hanya wali anak itu; tidak dobel.
    const tomorrow = addDays(today(), 1);
    await t.g2.post(api('/transport/skips')).send({ studentId: a, date: tomorrow, direction: 'MORNING' }).expect(a === accepted.sid ? 404 : 404);
    const skip = (await accepted.g.post(api('/transport/skips')).send({ studentId: accepted.sid, date: tomorrow, direction: 'MORNING' }).expect(201)).body.id as string;
    await accepted.g.post(api('/transport/skips')).send({ studentId: accepted.sid, date: tomorrow, direction: 'MORNING' }).expect(409);
    await accepted.g.post(api('/transport/skips')).send({ studentId: accepted.sid, date: addDays(today(), -1), direction: 'AFTERNOON' }).expect(409);
    const my = (await accepted.g.get(api(`/transport/mine?studentId=${accepted.sid}`)).expect(200)).body;
    expect(my.enrollment).toMatchObject({ id: accepted.id, status: 'ACCEPTED' });
    expect(my.skips).toEqual([expect.objectContaining({ id: skip, date: tomorrow, canUndo: true })]);
    await accepted.g.delete(api(`/transport/skips/${skip}`)).expect(204);

    // FR-39.2/39.3: berhenti → daftar tunggu naik dengan notifikasi koordinator.
    await accepted.g.post(api(`/transport/enrollments/${accepted.id}/end`)).send({ endDate: addDays(today(), -1), version: 2 }).expect(204);
    expect((await prisma.transportEnrollment.findUniqueOrThrow({ where: { id: waiting.id } })).status).toBe('ACCEPTED');
    expect(await notes(fx.emails.admin, 'transport.waitlist_promoted')).toHaveLength(1);

    // Kapasitas ditambah; anak pertama mendaftar ulang dan diterima; pindah halte menggantikan saat disetujui.
    await t.admin.put(api(`/transport/vehicles/${t.bus}`)).send({ ...t.vehicle, seatCapacity: 2 }).expect(200);
    const again = (await accepted.g.post(api('/transport/enrollments')).send(apply(accepted.sid)).expect(201)).body.id as string;
    await t.admin.post(api(`/transport/enrollments/${again}/decision`)).send({ accept: true, version: 1 }).expect(201).then((r) => expect(r.body.status).toBe('ACCEPTED'));
    const move = (await accepted.g.post(api('/transport/enrollments')).send(apply(accepted.sid, { pickupStopId: t.s2, replacesId: again, startDate: addDays(today(), 7) })).expect(201)).body.id as string;
    await t.admin.post(api(`/transport/enrollments/${move}/decision`)).send({ accept: true, version: 1 }).expect(201).then((r) => expect(r.body.status).toBe('ACCEPTED'));
    const old = await prisma.transportEnrollment.findUniqueOrThrow({ where: { id: again } });
    expect(old.status).toBe('ENDED');
    expect(old.endDate?.toISOString().slice(0, 10)).toBe(addDays(today(), 6));
    expect(await prisma.transportEnrollment.count({ where: { status: 'ACCEPTED' } })).toBe(2);

    // FR-38.5: pendamping yang sama tidak boleh di dua rute pada tanggal yang sama.
    const r2id = (await t.admin.post(api('/transport/routes')).send({ code: 'R2', name: 'Rute Barat' }).expect(201)).body.id as string;
    await t.admin.post(api(`/transport/routes/${r2id}/staff`)).send({ employeeId: t.escortId, validFrom: addDays(today(), 3) }).expect(409);
  });

  it.runIf(schoolDay)('perjalanan: dibuat sekali, libur dilewati, pendamping, naik/turun idempoten, koreksi, tutup, izin keluar, lewat batas, kendaraan', async () => {
    const t = await transportSetup();
    const [a, b] = [fx.studentIds[2]!, fx.studentIds[3]!];
    await t.admin.put(api(`/transport/vehicles/${t.bus}`)).send({ ...t.vehicle, seatCapacity: 4 }).expect(200);
    for (const [g, sid] of [[t.g1, a], [t.g2, b]] as const) {
      const e = (await g.post(api('/transport/enrollments')).send({ studentId: sid, routeId: t.route, direction: 'BOTH', pickupStopId: sid === a ? t.s1 : t.s2, dropoffStopId: t.s2, weekdays: [1, 2, 3, 4, 5, 6, 7], startDate: today() }).expect(201)).body.id as string;
      await t.admin.post(api(`/transport/enrollments/${e}/decision`)).send({ accept: true, version: 1 }).expect(201);
      if (sid === a) await t.admin.put(api(`/transport/enrollments/${e}/handover`)).send({ handover: true, version: 2 }).expect(204);
    }

    // Kriteria 5: job diulang tidak menggandakan; hari libur tidak punya perjalanan; versi baru tidak mengubah perjalanan lama.
    const jobs = app.get(R3dJobsService);
    await jobs.run(fx.schoolId);
    await jobs.run(fx.schoolId);
    const trips = await prisma.transportTrip.findMany({ where: { date: d(today()) }, include: { riders: true }, orderBy: { direction: 'asc' } });
    expect(trips.map((x) => x.direction)).toEqual(['MORNING', 'AFTERNOON']);
    expect(trips.every((x) => x.riders.length === 2 && x.vehicleId === t.bus)).toBe(true);
    let holiday = addDays(today(), 7);
    while (isoDayOfWeek(holiday) > 5) holiday = addDays(holiday, 1);
    await prisma.academicCalendarEvent.create({ data: { schoolId: fx.schoolId, title: 'Libur Tes', category: 'HOLIDAY', startsOn: d(holiday), endsOn: d(holiday), audience: 'ALL', status: 'PUBLISHED', createdById: await userId(fx.emails.admin) } });
    expect(await app.get(TransportService).ensureTrips(fx.schoolId, holiday)).toBe(0);
    await t.admin.post(api(`/transport/routes/${t.route}/versions`)).send({ effectiveFrom: addDays(today(), 1), stops: [{ stopId: t.s2, morningTime: '21:00', afternoonTime: '22:00' }] }).expect(201);
    expect((await prisma.transportTrip.findUniqueOrThrow({ where: { id: trips[0]!.id } })).versionId).toBe(trips[0]!.versionId);
    expect((await t.admin.get(api(`/transport/routes/${t.route}`)).expect(200)).body.upcoming).toHaveLength(1);

    // Kriteria 6: pendamping hanya perjalanan rutenya; pegawai lain tidak; pimpinan membaca tetapi tidak mencatat.
    const [morning, afternoon] = [trips[0]!.id, trips[1]!.id];
    expect((await t.escort.get(api('/transport/trips?mine=1')).expect(200)).body).toHaveLength(2);
    expect((await t.teacher.get(api('/transport/trips')).expect(200)).body).toEqual([]);
    await t.teacher.get(api(`/transport/trips/${morning}`)).expect(404);
    expect((await t.kepsek.get(api('/transport/trips')).expect(200)).body).toHaveLength(2);
    const detail = async (id: string, agent = t.escort) => (await agent.get(api(`/transport/trips/${id}`)).expect(200)).body;
    let m = await detail(morning);
    expect(m.canOperate).toBe(true);
    expect(m.stops.map((x: { name: string; riders: unknown[] }) => [x.name, x.riders.length])).toEqual([['Halte Melati', 1], ['Halte Kenanga', 1]]);
    const rider = (dt: { stops: { riders: { id: string; student: { id: string }; version: number }[] }[] }, sid: string) => dt.stops.flatMap((x) => x.riders).find((r) => r.student.id === sid)!;
    const rA = rider(m, a);
    const rB = rider(m, b);
    const at = new Date().toISOString();
    const kBoard = key();
    expect((await t.kepsek.post(api('/transport/boarding')).send({ events: [{ riderId: rA.id, kind: 'BOARDED', occurredAt: at, clientKey: key() }] }).expect(200)).body.results[0].ok).toBe(false);
    // Tidak naik wajib alasan (seluruh kiriman ditolak validasi).
    await t.escort.post(api('/transport/boarding')).send({ events: [{ riderId: rB.id, kind: 'NOT_BOARDED', occurredAt: at, clientKey: key() }] }).expect(422);
    let res = (await t.escort.post(api('/transport/boarding')).send({ events: [{ riderId: rA.id, kind: 'BOARDED', occurredAt: at, clientKey: kBoard }, { riderId: rB.id, kind: 'NOT_BOARDED', reason: 'ABSENT', occurredAt: at, clientKey: key() }] }).expect(200)).body;
    expect(res.results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true]);
    // Kiriman ulang dengan kunci yang sama tidak menggandakan; mencatat ulang tanpa koreksi ditolak per kejadian.
    res = (await t.escort.post(api('/transport/boarding')).send({ events: [{ riderId: rA.id, kind: 'BOARDED', occurredAt: at, clientKey: kBoard }, { riderId: rB.id, kind: 'NOT_BOARDED', reason: 'ABSENT', occurredAt: at, clientKey: key() }] }).expect(200)).body;
    expect(res.results.map((r: { ok: boolean; status?: string }) => [r.ok, r.status ?? null])).toEqual([[true, 'BOARDED'], [false, null]]);
    expect(await prisma.transportBoardingEvent.count({ where: { riderId: rA.id } })).toBe(1);
    expect(await notes(s.guardianEmail, 'transport.boarded')).toHaveLength(1);
    expect((await prisma.transportTrip.findUniqueOrThrow({ where: { id: morning } })).status).toBe('DEPARTED');

    // Kriteria 7: tidak dapat ditutup selama ada siswa naik.
    let ver = (await prisma.transportTrip.findUniqueOrThrow({ where: { id: morning } })).version;
    await t.escort.post(api(`/transport/trips/${morning}/progress`)).send({ action: 'COMPLETE', version: ver }).expect(409);
    await t.escort.post(api('/transport/boarding')).send({ events: [{ riderId: rA.id, kind: 'ALIGHTED', occurredAt: new Date().toISOString(), clientKey: key() }] }).expect(200);
    expect(await notes(s.guardianEmail, 'transport.alighted')).toHaveLength(1);
    // Koreksi menyimpan nilai lama, alasan, dan pelaku.
    m = await detail(morning);
    await t.escort.post(api(`/transport/riders/${rB.id}/correct`)).send({ toStatus: 'NOT_BOARDED', notBoardedReason: 'OWN_PICKUP', reason: '', version: rider(m, b).version }).expect(422);
    await t.escort.post(api(`/transport/riders/${rB.id}/correct`)).send({ toStatus: 'NOT_BOARDED', notBoardedReason: 'OWN_PICKUP', reason: 'Ternyata diantar ayahnya', version: rider(m, b).version }).expect(204);
    const corr = await prisma.transportBoardingEvent.findFirstOrThrow({ where: { riderId: rB.id, kind: 'CORRECTED' } });
    expect(corr).toMatchObject({ fromStatus: 'NOT_BOARDED', toStatus: 'NOT_BOARDED', actorId: await userId('pendamping@tes.test') });
    expect(corr.note).toContain('Ternyata diantar ayahnya');
    expect((await prisma.transportTripRider.findUniqueOrThrow({ where: { id: rB.id } })).notBoardedReason).toBe('OWN_PICKUP');
    ver = (await prisma.transportTrip.findUniqueOrThrow({ where: { id: morning } })).version;
    await t.escort.post(api(`/transport/trips/${morning}/progress`)).send({ action: 'COMPLETE', version: ver }).expect(204);

    // Kriteria 8: siswa dilepas lewat izin keluar → "tidak naik: izin keluar" tanpa notifikasi; tidak naik tanpa alasan sah → wali dan koordinator.
    const b1 = await prisma.building.create({ data: { schoolId: fx.schoolId, code: 'A', name: 'Gedung A' } });
    const f1 = await prisma.floor.create({ data: { buildingId: b1.id, level: 1, name: 'Lantai 1' } });
    const room = await prisma.room.create({ data: { buildingId: b1.id, floorId: f1.id, code: 'POS', name: 'Pos', type: 'OTHER' } });
    const post = await prisma.securityPost.create({ data: { schoolId: fx.schoolId, roomId: room.id } });
    const adminId = await userId(fx.emails.admin);
    await prisma.studentExitPermit.create({ data: { schoolId: fx.schoolId, studentId: b, permitDate: d(today()), plannedTime: '10:00', reasonCategory: 'SICK', requestedById: adminId, status: 'RELEASED', release: { create: { guardUserId: adminId, postId: post.id, pickupDescription: 'Ayah' } } } });
    let aft = await detail(afternoon);
    expect(rider(aft, b)).toMatchObject({ status: 'NOT_BOARDED', notBoardedReason: 'EXIT_PERMIT' });
    expect((rider(aft, b) as unknown as { flags: string[] }).flags.join(' ')).toContain('Izin keluar');
    const aA = rider(aft, a) as unknown as { id: string; handover: boolean; pickupOptions: string[]; version: number };
    expect(aA.handover).toBe(true);
    expect(aA.pickupOptions).toEqual(['Wali Murid (Ibu)']);
    expect(await notes('wali2@tes.test', 'transport.not_boarded')).toHaveLength(0);
    await t.escort.post(api('/transport/boarding')).send({ events: [{ riderId: aA.id, kind: 'NOT_BOARDED', reason: 'OTHER', note: 'Tidak ada di titik kumpul', occurredAt: new Date().toISOString(), clientKey: key() }] }).expect(200);
    expect(await notes(s.guardianEmail, 'transport.not_boarded')).toHaveLength(1);
    expect(await notes(fx.emails.admin, 'transport.not_boarded')).toHaveLength(1);

    // Wajib diserahkan: turun pulang wajib nama penjemput berhak.
    aft = await detail(afternoon);
    await t.escort.post(api(`/transport/riders/${aA.id}/correct`)).send({ toStatus: 'BOARDED', reason: 'Ditemukan di perpustakaan', version: rider(aft, a).version }).expect(204);
    res = (await t.escort.post(api('/transport/boarding')).send({ events: [{ riderId: aA.id, kind: 'ALIGHTED', occurredAt: new Date().toISOString(), clientKey: key() }] }).expect(200)).body;
    expect(res.results[0].ok).toBe(false);

    // Kriteria 7: lewat batas → satu peringatan ke koordinator walau job diulang.
    const late = new Date(atTimeIn(today(), '23:59', TZ).getTime());
    expect((await jobs.run(fx.schoolId, late)).tripsOverdue).toBe(1);
    expect((await jobs.run(fx.schoolId, late)).tripsOverdue).toBe(0);
    const overdue = await notes(fx.emails.admin, 'transport.trip_overdue');
    expect(overdue).toHaveLength(1);
    expect(overdue[0]!.title).toContain('1 siswa belum turun');
    expect(await notes('pendamping@tes.test', 'transport.trip_overdue')).toHaveLength(1);
    await t.escort.post(api('/transport/boarding')).send({ events: [{ riderId: aA.id, kind: 'ALIGHTED', handoverTo: 'Wali Murid (Ibu)', occurredAt: new Date().toISOString(), clientKey: key() }] }).expect(200);
    expect((await prisma.transportTripRider.findUniqueOrThrow({ where: { id: aA.id } })).handoverTo).toBe('Wali Murid (Ibu)');

    // Kriteria 9: kendaraan tidak layak tidak dapat ditugaskan; pos jaga mengenali kendaraan sekolah.
    const asset = await prisma.asset.create({ data: { schoolId: fx.schoolId, assetTag: 'KND-02', name: 'Bus Cadangan', category: 'Kendaraan', createdById: adminId } });
    const bus2 = (await t.admin.post(api('/transport/vehicles')).send({ plate: 'B 7777 XY', type: 'OTHER', label: 'Bus 2', seatCapacity: 20, assetId: asset.id }).expect(201)).body.id as string;
    const ticket = await prisma.maintenanceTicket.create({ data: { schoolId: fx.schoolId, ticketNo: 'TKT-TES-0001', roomId: room.id, assetId: asset.id, title: 'Rem blong', description: 'Rem tidak pakem', roomUnsafe: true, reportedById: adminId } });
    const vs = (await t.admin.get(api('/transport/vehicles')).expect(200)).body as { id: string; fit: boolean; unsafeTicket: { ticketNo: string } | null }[];
    expect(vs.find((v) => v.id === bus2)).toMatchObject({ fit: false, unsafeTicket: { ticketNo: 'TKT-TES-0001' } });
    ver = (await prisma.transportTrip.findUniqueOrThrow({ where: { id: afternoon } })).version;
    await t.admin.put(api(`/transport/trips/${afternoon}`)).send({ vehicleId: bus2, driverName: 'Pak Sopir', escortEmployeeId: t.escortId, version: ver }).expect(422);
    await prisma.maintenanceTicket.update({ where: { id: ticket.id }, data: { status: 'RESOLVED' } });
    await t.admin.put(api(`/transport/trips/${afternoon}`)).send({ vehicleId: bus2, driverName: 'Pak Sopir', escortEmployeeId: t.escortId, version: ver }).expect(204);
    await createUser(prisma, fx, 'Satpam', 'satpam@tes.test', 'SECURITY', 'employee');
    const guard = await loginAs(app, 'satpam@tes.test');
    const look = (await guard.get(api('/security/vehicles/lookup?plate=b1234sja')).expect(200)).body;
    expect(look.schoolVehicle).toEqual({ label: 'Bus 1', type: 'OTHER' });
    // Kendaraan sekolah tidak dianonimkan seperti kendaraan tamu.
    await t.admin.post(api('/transport/vehicles')).send({ plate: 'B 1234 SJA', type: 'OTHER', label: 'Bus 3', seatCapacity: 10 }).expect(409);

    // Beranda (FR-41.8, 41.9, 41.10, 41.13).
    const keys = async (agent: typeof t.admin) => ((await agent.get(api('/dashboard/summary')).expect(200)).body.metrics as { key: string }[]).map((x) => x.key);
    expect(await keys(t.admin)).toEqual(expect.arrayContaining(['transport_running', 'transport_on_board', 'transport_enrollments_pending', 'canteen_menu_pending']));
    expect(await keys(t.escort)).toContain('transport_my_trips');
    expect(await keys(t.g1)).toEqual(expect.arrayContaining(['transport_today', 'canteen_my_orders']));
    expect(await keys(t.kepsek)).toEqual(expect.arrayContaining(['transport_enrolled', 'transport_overdue_30d']));
  });
});
