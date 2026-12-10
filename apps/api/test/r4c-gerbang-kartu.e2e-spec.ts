import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { isoDayOfWeek, localParts } from '../src/common/school-time.js';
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
const HOUR = 3600_000;
const userId = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
const personOfStudent = async (studentId: string) => (await prisma.student.findUniqueOrThrow({ where: { id: studentId } })).personId;
const personOfUser = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).personId!;

async function shift(employeeId: string, roomId: string, fromH: number, toH: number) {
  const now = Date.now();
  return prisma.workShift.create({ data: { schoolId: fx.schoolId, employeeId, title: 'Jaga pos', startsAt: new Date(now + fromH * HOUR), endsAt: new Date(now + toH * HOUR), roomId, createdById: await userId(fx.emails.admin) } });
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
    if (code === 'A') [bA, roomPosA] = [b.id, r.id];
    else [bB, roomPosB] = [b.id, r.id];
  }
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

/** g1 bertugas sekarang di pos A; g2 bertugas nanti di pos B. Titik A-GERBANG (pos A) dan B-SAMPING (pos B), buka sepanjang hari. */
async function setup() {
  const admin = await loginAs(app, fx.emails.admin);
  const postA = (await admin.post(api('/security/posts')).send({ roomId: roomPosA }).expect(201)).body.id as string;
  const postB = (await admin.post(api('/security/posts')).send({ roomId: roomPosB }).expect(201)).body.id as string;
  const e1 = await createUser(prisma, fx, 'Satpam Satu', 'satpam1@tes.test', 'SECURITY', 'employee');
  const e2 = await createUser(prisma, fx, 'Satpam Dua', 'satpam2@tes.test', 'SECURITY', 'employee');
  await createUser(prisma, fx, 'Kepala Sekolah', 'kepsek@tes.test', 'MANAGEMENT', 'employee');
  await shift(e1, roomPosA, -1, 1);
  await shift(e2, roomPosB, 3, 4);
  const point = (body: Record<string, unknown>) => admin.post(api('/security/access-points')).send({ direction: 'BOTH', opensAt: '00:00', closesAt: '23:59', ...body });
  const pA = (await point({ buildingId: bA, code: 'a-gerbang', name: 'Gerbang depan', postId: postA }).expect(201)).body.id as string;
  const pB = (await point({ buildingId: bB, code: 'B-SAMPING', name: 'Pintu samping', postId: postB }).expect(201)).body.id as string;
  return {
    admin, pA, pB, point,
    g1: await loginAs(app, 'satpam1@tes.test'),
    g2: await loginAs(app, 'satpam2@tes.test'),
    kepsek: await loginAs(app, 'kepsek@tes.test'),
    teacher: await loginAs(app, fx.emails.teacher),
  };
}

type Agent = Awaited<ReturnType<typeof loginAs>>;
/** Kode QR kartu aktif seseorang, lewat halaman cetak admin. */
async function qrOf(admin: Agent, personId: string) {
  const cards = (await admin.get(api(`/security/access-cards/print?personId=${personId}`)).expect(200)).body as { qr: string; code: string }[];
  expect(cards).toHaveLength(1);
  return cards[0]!;
}

describe('R4c-1 titik akses, perangkat, dan kartu (E49, E50)', () => {
  it('hak akses, kode unik, token tidak tersimpan apa adanya, cabut, hilang, cabut otomatis', async () => {
    const { admin, pA, point, g1, kepsek, teacher } = await setup();
    // Hanya admin yang mengelola; kepala sekolah hanya membaca log.
    await kepsek.post(api('/security/access-points')).send({ buildingId: bA, code: 'X1', name: 'Pintu X', direction: 'BOTH', opensAt: '06:00', closesAt: '17:00' }).expect(403);
    await point({ buildingId: bA, code: 'A-GERBANG', name: 'Gerbang lain' }).expect(409);
    await point({ buildingId: bA, code: 'A-2', name: 'Pintu dua', opensAt: '17:00', closesAt: '06:00' }).expect(422);
    await point({ buildingId: bA, code: 'A-3', name: 'Pintu tiga', postId: (await prisma.securityPost.findFirstOrThrow({ where: { roomId: roomPosB } })).id }).expect(422);
    await g1.get(api('/security/access-cards')).expect(403);
    await teacher.post(api('/security/access-cards/issue')).send({ target: 'ALL_EMPLOYEES' }).expect(403);
    expect((await kepsek.get(api('/security/access-points')).expect(200)).body).toHaveLength(2);

    // Terbit: semua pegawai aktif dan dua siswa; tanpa reissue, yang sudah punya kartu dilewati.
    const studentPersons = await Promise.all([fx.studentIds[0]!, fx.studentIds[2]!].map(personOfStudent));
    const emp = (await admin.post(api('/security/access-cards/issue')).send({ target: 'ALL_EMPLOYEES' }).expect(201)).body;
    expect(emp.issued).toBe(await prisma.employee.count({ where: { schoolId: fx.schoolId, status: 'ACTIVE' } }));
    expect((await admin.post(api('/security/access-cards/issue')).send({ target: 'PEOPLE', personIds: studentPersons }).expect(201)).body).toEqual({ issued: 2, reissued: 0, skipped: 0 });
    expect((await admin.post(api('/security/access-cards/issue')).send({ target: 'PEOPLE', personIds: studentPersons }).expect(201)).body).toEqual({ issued: 0, reissued: 0, skipped: 2 });
    await admin.post(api('/security/access-cards/issue')).send({ target: 'CLASS' }).expect(422);

    // Kriteria 1: token bukan NIS dan tidak tersimpan apa adanya (hanya hash + salinan terenkripsi).
    const card = await qrOf(admin, studentPersons[0]!);
    const token = card.qr.replace('ELVARA-AC:', '');
    expect(token).toMatch(/^[A-Z2-7]{26}$/);
    const row = await prisma.credential.findFirstOrThrow({ where: { personId: studentPersons[0]!, status: 'ACTIVE' } });
    expect(row.tokenHash).not.toContain(token);
    expect(row.tokenSealed).not.toContain(token);
    expect(token).not.toContain('1001');
    expect(await prisma.auditEvent.count({ where: { action: 'access_card.print' } })).toBeGreaterThan(0);

    // Daftar kartu: filter status, kode hanya 4 karakter terakhir.
    const list = (await admin.get(api('/security/access-cards?kind=STUDENT&status=ACTIVE')).expect(200)).body;
    expect(list.total).toBe(2);
    expect(list.items[0].card.code).toHaveLength(4);
    expect((await admin.get(api('/security/access-cards?kind=STUDENT&status=NONE')).expect(200)).body.total).toBe(2);

    // Satu kartu aktif per orang: terbit ulang mencabut kartu lama.
    expect((await admin.post(api('/security/access-cards/issue')).send({ target: 'PEOPLE', personIds: [studentPersons[0]], reissue: true }).expect(201)).body.reissued).toBe(1);
    const old = await prisma.credential.findUniqueOrThrow({ where: { id: row.id } });
    expect(old.status).toBe('REVOKED');
    expect(await prisma.credential.count({ where: { personId: studentPersons[0]!, status: 'ACTIVE' } })).toBe(1);

    // Kartu lama ditolak di gerbang, event tetap ada untuk audit.
    const r = (await g1.post(api('/security/scan')).send({ accessPointId: pA, direction: 'IN', code: card.qr }).expect(201)).body;
    expect(r.decision).toBe('REVOKED');
    expect(r.person.name).toBe('Siswa Satu');
    expect(await prisma.accessEvent.count({ where: { credentialId: row.id } })).toBe(1);
    expect(await prisma.accessAnomaly.count({ where: { kind: 'REVOKED_USED' } })).toBe(1);

    // Cabut dengan alasan; cabut dua kali → 409.
    const active = await prisma.credential.findFirstOrThrow({ where: { personId: studentPersons[1]!, status: 'ACTIVE' } });
    await admin.post(api(`/security/access-cards/${active.id}/revoke`)).send({ reason: 'x' }).expect(422);
    await admin.post(api(`/security/access-cards/${active.id}/revoke`)).send({ reason: 'Kartu rusak dan diganti' }).expect(204);
    await admin.post(api(`/security/access-cards/${active.id}/revoke`)).send({ reason: 'Kartu rusak dan diganti' }).expect(409);

    // Kartu saya: siswa berakun melihat kartunya, melapor hilang → dicabut dan admin diberi tahu.
    await admin.post(api('/security/access-cards/issue')).send({ target: 'PEOPLE', personIds: [studentPersons[1]] }).expect(201);
    const siswa = await loginAs(app, s.studentEmail);
    const mine = (await siswa.get(api('/me/access-card')).expect(200)).body;
    expect(mine.card.status).toBe('ACTIVE');
    expect(mine.card.qr).toMatch(/^ELVARA-AC:/);
    await siswa.post(api('/me/access-card/lost')).expect(204);
    await siswa.post(api('/me/access-card/lost')).expect(409);
    const after = (await siswa.get(api('/me/access-card')).expect(200)).body;
    expect(after.card).toBeNull();
    expect(after.previous.status).toBe('LOST');
    expect(await prisma.notification.count({ where: { recipientId: await userId(fx.emails.admin), event: { eventType: 'access_card.lost' } } })).toBe(1);
    expect((await (await loginAs(app, s.guardianEmail)).get(api('/me/access-card')).expect(200)).body.eligible).toBe(false);

    // Pemilik tidak aktif → kartu dicabut otomatis oleh job.
    const teacherPerson = await personOfUser(fx.emails.teacher);
    await prisma.employee.updateMany({ where: { personId: teacherPerson }, data: { status: 'INACTIVE' } });
    const run = await app.get(SecurityJobsService).run(fx.schoolId);
    expect(run.cardsRevokedInactive).toBe(1);
    expect((await prisma.credential.findFirstOrThrow({ where: { personId: teacherPerson }, orderBy: { createdAt: 'desc' } })).status).toBe('REVOKED');
  });

  it('API perangkat: kunci, idempoten, event terlambat, heartbeat, ganti kunci (kriteria 2, 3)', async () => {
    const { admin, pB } = await setup();
    const teacherPerson = await personOfUser(fx.emails.teacher);
    await admin.post(api('/security/access-cards/issue')).send({ target: 'PEOPLE', personIds: [teacherPerson] }).expect(201);
    const { qr } = await qrOf(admin, teacherPerson);
    const dev = (await admin.post(api('/security/access-devices')).send({ accessPointId: pB, name: 'Pembaca samping', kind: 'CARD_READER' }).expect(201)).body as { deviceId: string; key: string };
    expect(dev.key.length).toBeGreaterThan(30);
    expect(JSON.stringify(await prisma.accessDevice.findUniqueOrThrow({ where: { id: dev.deviceId } }))).not.toContain(dev.key);
    const send = (key: string, body: Record<string, unknown>) => admin.post(api('/security/device-events')).set('X-Device-Id', dev.deviceId).set('X-Device-Key', key).send(body);
    const now = new Date();
    const evt = { externalEventId: 'r-1', occurredAt: now.toISOString(), direction: 'IN', token: qr };

    await send('kunci-salah', evt).expect(401);
    const first = (await send(dev.key, evt).expect(201)).body;
    expect(first).toMatchObject({ decision: 'GRANTED', duplicate: false });
    const again = (await send(dev.key, evt).expect(201)).body;
    expect(again).toMatchObject({ eventId: first.eventId, duplicate: true });
    expect(await prisma.accessEvent.count()).toBe(1);

    // Event terlambat 20 menit: waktu kejadian dan waktu diterima disimpan; anomali LATE_SYNC.
    const late = new Date(now.getTime() - 20 * 60_000);
    const l = (await send(dev.key, { ...evt, externalEventId: 'r-2', occurredAt: late.toISOString(), direction: 'OUT' }).expect(201)).body;
    const lr = await prisma.accessEvent.findUniqueOrThrow({ where: { id: l.eventId } });
    expect(lr.occurredAt.getTime()).toBe(late.getTime());
    expect(lr.receivedAt.getTime()).toBeGreaterThan(late.getTime() + 19 * 60_000);
    expect(await prisma.accessAnomaly.count({ where: { kind: 'LATE_SYNC' } })).toBe(1);

    // Tanpa kartu → UNKNOWN; tiga kali tidak lolos dengan kartu dicabut → anomali berulang (sekali).
    expect((await send(dev.key, { externalEventId: 'r-3', occurredAt: now.toISOString(), direction: 'IN' }).expect(201)).body.decision).toBe('UNKNOWN');
    const cred = await prisma.credential.findFirstOrThrow({ where: { personId: teacherPerson, status: 'ACTIVE' } });
    await admin.post(api(`/security/access-cards/${cred.id}/revoke`)).send({ reason: 'Uji coba pencabutan' }).expect(204);
    for (const n of [4, 5, 6, 7]) await send(dev.key, { ...evt, externalEventId: `r-${n}` }).expect(201);
    expect(await prisma.accessAnomaly.count({ where: { kind: 'REPEATED_DENIAL' } })).toBe(1);
    expect(await prisma.accessAnomaly.count({ where: { kind: 'REVOKED_USED' } })).toBe(4);

    // Heartbeat: online, dan jam melenceng > 2 menit → anomali CLOCK_SKEW sekali per hari.
    const hb = (await admin.post(api('/security/device-heartbeat')).set('X-Device-Id', dev.deviceId).set('X-Device-Key', dev.key).send({ deviceTime: new Date(Date.now() + 300_000).toISOString() }).expect(201)).body;
    expect(hb.clockSkewSec).toBeGreaterThan(250);
    await admin.post(api('/security/device-heartbeat')).set('X-Device-Id', dev.deviceId).set('X-Device-Key', dev.key).send({ deviceTime: new Date(Date.now() + 300_000).toISOString() }).expect(201);
    expect(await prisma.accessAnomaly.count({ where: { kind: 'CLOCK_SKEW' } })).toBe(1);
    const pts = (await admin.get(api('/security/access-points')).expect(200)).body as { id: string; devices: { online: boolean }[] }[];
    expect(pts.find((p) => p.id === pB)!.devices[0]!.online).toBe(true);

    // Ganti kunci → kunci lama ditolak. Perangkat nonaktif → 403.
    const rotated = (await admin.post(api(`/security/access-devices/${dev.deviceId}/rotate-key`)).expect(201)).body;
    await send(dev.key, { ...evt, externalEventId: 'r-9' }).expect(401);
    await send(rotated.key, { ...evt, externalEventId: 'r-9' }).expect(201);
    await admin.put(api(`/security/access-devices/${dev.deviceId}/status`)).send({ isActive: false }).expect(204);
    await send(rotated.key, { ...evt, externalEventId: 'r-10' }).expect(403);
  });
});

describe('R4c-1 pindai di pos, keputusan petugas, log, perkiraan (E51, E52, E55)', () => {
  it('cakupan petugas, urutan keputusan, pindai ganda, catat manual, keputusan petugas (kriteria 4, 6)', async () => {
    const { admin, pA, pB, point, g1, g2, kepsek } = await setup();
    const empPerson = await personOfUser(fx.emails.teacher);
    await admin.post(api('/security/access-cards/issue')).send({ target: 'PEOPLE', personIds: [empPerson] }).expect(201);
    const { qr, code } = await qrOf(admin, empPerson);

    // Kriteria 4: g1 hanya titik A; g2 (belum bertugas) tidak punya titik; titik lain → 404.
    expect(((await g1.get(api('/security/scan/options')).expect(200)).body as { id: string }[]).map((p) => p.id)).toEqual([pA]);
    expect((await g2.get(api('/security/scan/options')).expect(200)).body).toEqual([]);
    await g1.post(api('/security/scan')).send({ accessPointId: pB, direction: 'IN', code: qr }).expect(404);
    await g2.post(api('/security/scan')).send({ accessPointId: pA, direction: 'IN', code: qr }).expect(404);
    await (await loginAs(app, fx.emails.teacher)).post(api('/security/scan')).send({ accessPointId: pA, direction: 'IN', code: qr }).expect(403);

    // Kode diketik (dengan tanda hubung, huruf kecil) sama dengan QR. Pindai ganda dalam 30 detik → event yang sama.
    const r1 = (await g1.post(api('/security/scan')).send({ accessPointId: pA, direction: 'IN', code: code.toLowerCase() }).expect(201)).body;
    expect(r1).toMatchObject({ decision: 'GRANTED', duplicate: false, person: { name: 'Pegawai teacher', kind: 'EMPLOYEE' } });
    const r2 = (await g1.post(api('/security/scan')).send({ accessPointId: pA, direction: 'IN', code: qr }).expect(201)).body;
    expect(r2).toMatchObject({ eventId: r1.eventId, duplicate: true });
    await prisma.accessEvent.update({ where: { id: r1.eventId }, data: { occurredAt: new Date(Date.now() - 60_000) } });
    const unknown = (await g1.post(api('/security/scan')).send({ accessPointId: pA, direction: 'IN', code: 'ELVARA-AC:AAAAAAAAAAAAAAAAAAAAAAAAAA' }).expect(201)).body;
    expect(unknown.decision).toBe('UNKNOWN');

    // Di luar jam buka: titik dengan jam yang tidak mencakup sekarang (koordinator memindai semua titik).
    const hour = Number(localParts(new Date(), 'Asia/Jakarta').time.slice(0, 2));
    const [o, c] = hour < 12 ? ['13:00', '14:00'] : ['01:00', '02:00'];
    const pC = (await point({ buildingId: bA, code: 'A-MALAM', name: 'Pintu malam', opensAt: o, closesAt: c, direction: 'IN' }).expect(201)).body.id as string;
    await admin.post(api('/security/scan')).send({ accessPointId: pC, direction: 'OUT', code: qr }).expect(422);
    expect((await admin.post(api('/security/scan')).send({ accessPointId: pC, direction: 'IN', code: qr }).expect(201)).body.decision).toBe('OUT_OF_HOURS');

    // Kriteria 6: keputusan petugas tersimpan terpisah; event asli tidak berubah; hanya sekali; tidak untuk GRANTED.
    await g1.post(api(`/security/access-events/${r1.eventId}/decision`)).send({ outcome: 'ALLOWED', note: 'Sudah lolos' }).expect(409);
    await g2.post(api(`/security/access-events/${unknown.eventId}/decision`)).send({ outcome: 'ALLOWED', note: 'Dikenal' }).expect(404);
    const dec = (await g1.post(api(`/security/access-events/${unknown.eventId}/decision`)).send({ outcome: 'DENIED', note: 'Tidak dikenal, diminta lapor TU' }).expect(201)).body;
    expect(dec.review).toEqual({ outcome: 'DENIED', note: 'Tidak dikenal, diminta lapor TU' });
    expect((await prisma.accessEvent.findUniqueOrThrow({ where: { id: unknown.eventId } })).decision).toBe('UNKNOWN');
    await g1.post(api(`/security/access-events/${unknown.eventId}/decision`)).send({ outcome: 'ALLOWED', note: 'Ubah pikiran' }).expect(409);
    expect(await prisma.auditEvent.count({ where: { action: 'access_event.decision' } })).toBe(1);

    // Catat manual: alasan wajib, sumber MANUAL, keputusan GRANTED atas nama petugas.
    const opts = (await g1.get(api('/security/access-events/person-options?q=siswa')).expect(200)).body as { personId: string; name: string }[];
    expect(opts.map((p) => p.name)).toContain('Siswa Berakun');
    const siswaPerson = opts.find((p) => p.name === 'Siswa Berakun')!.personId;
    await g1.post(api('/security/access-events/manual')).send({ accessPointId: pA, direction: 'IN', personId: siswaPerson, reason: '' }).expect(422);
    await g1.post(api('/security/access-events/manual')).send({ accessPointId: pA, direction: 'IN', personId: siswaPerson, reason: 'Kartu tertinggal di rumah' }).expect(201);
    const manual = await prisma.accessEvent.findFirstOrThrow({ where: { source: 'MANUAL' } });
    expect(manual).toMatchObject({ decision: 'GRANTED', personId: siswaPerson, recordedById: await userId('satpam1@tes.test') });

    // Log: petugas hanya titik posnya; kepala sekolah semua; guru tidak melihat apa pun.
    const logG1 = (await g1.get(api('/security/access-events')).expect(200)).body;
    expect(logG1.items.every((e: { accessPoint: { id: string } }) => e.accessPoint.id === pA)).toBe(true);
    expect(logG1.total).toBe(3);
    expect((await g1.get(api(`/security/access-events?accessPointId=${pC}`)).expect(200)).body.total).toBe(0);
    expect((await kepsek.get(api('/security/access-events')).expect(200)).body.total).toBe(4);
    expect((await (await loginAs(app, fx.emails.teacher)).get(api('/security/access-events')).expect(200)).body.total).toBe(0);
    const denied = (await kepsek.get(api('/security/access-events?decision=UNKNOWN')).expect(200)).body.items;
    expect(denied[0].review).toMatchObject({ outcome: 'DENIED', by: 'Satpam Satu' });
  });

  it('aturan siswa keluar dan izin keluar R4a (kriteria 5)', async () => {
    const { admin, pA, g1 } = await setup();
    await prisma.lessonPeriod.create({ data: { schoolId: fx.schoolId, sequence: 1, startTime: '00:00', endTime: '23:59' } });
    const studentId = fx.studentIds[0]!;
    const person = await personOfStudent(studentId);
    await admin.post(api('/security/access-cards/issue')).send({ target: 'PEOPLE', personIds: [person] }).expect(201);
    const { qr } = await qrOf(admin, person);
    const scan = async (direction: 'IN' | 'OUT') => {
      await prisma.accessEvent.updateMany({ data: { occurredAt: new Date(Date.now() - 120_000) } });
      return (await g1.post(api('/security/scan')).send({ accessPointId: pA, direction, code: qr }).expect(201)).body;
    };
    expect((await scan('IN')).decision).toBe('GRANTED');
    // Tanpa izin pada jam pelajaran di hari sekolah → Periksa manual. Akhir pekan/libur → boleh lewat.
    const noPermit = await scan('OUT');
    if (isoDayOfWeek(today()) <= 5) expect(noPermit).toMatchObject({ decision: 'CHECK', reason: 'Tidak ada izin keluar pada jam sekolah.' });
    else expect(noPermit.decision).toBe('GRANTED');

    const base = { schoolId: fx.schoolId, studentId, permitDate: new Date(`${today()}T00:00:00.000Z`), plannedTime: '10:00', reasonCategory: 'FAMILY' as const, requestedById: await userId(fx.emails.admin), pickupName: 'Paman', pickupRelation: 'Paman' };
    const permit = await prisma.studentExitPermit.create({ data: { ...base, status: 'APPROVED' } });
    const approved = await scan('OUT');
    expect(approved).toMatchObject({ decision: 'CHECK', permit: { id: permit.id, status: 'APPROVED' } });
    await prisma.studentExitPermit.update({ where: { id: permit.id }, data: { status: 'RELEASED' } });
    const released = await scan('OUT');
    expect(released).toMatchObject({ decision: 'GRANTED', permit: { id: permit.id } });
    expect((await prisma.accessEvent.findUniqueOrThrow({ where: { id: released.eventId } })).permitId).toBe(permit.id);
  });

  it('perkiraan di dalam kampus, anomali, ekspor, ringkasan, retensi 12 bulan (kriteria 7, 10)', async () => {
    const { admin, pA, pB, g1, kepsek } = await setup();
    const [p1, p2] = await Promise.all([fx.studentIds[0]!, fx.studentIds[1]!].map(personOfStudent));
    await admin.post(api('/security/access-cards/issue')).send({ target: 'PEOPLE', personIds: [p1, p2] }).expect(201);
    const [q1, q2] = await Promise.all([p1!, p2!].map((p) => qrOf(admin, p)));
    const dev = (await admin.post(api('/security/access-devices')).send({ accessPointId: pB, name: 'Pembaca B', kind: 'CARD_READER' }).expect(201)).body;

    await g1.post(api('/security/scan')).send({ accessPointId: pA, direction: 'IN', code: q1!.qr }).expect(201);
    await g1.post(api('/security/scan')).send({ accessPointId: pA, direction: 'IN', code: q2!.qr }).expect(201);
    await prisma.accessEvent.updateMany({ data: { occurredAt: new Date(Date.now() - 120_000) } });
    await g1.post(api('/security/scan')).send({ accessPointId: pA, direction: 'OUT', code: q2!.qr }).expect(201);

    // Kriteria 7: per gedung, perangkat offline (belum pernah heartbeat) diberi tanda.
    const occ = (await kepsek.get(api('/security/access-occupancy')).expect(200)).body;
    const a = occ.buildings.find((b: { id: string }) => b.id === bA);
    const b = occ.buildings.find((x: { id: string }) => x.id === bB);
    expect(a).toMatchObject({ students: 1, employees: 0, offlineDevices: 0 });
    expect(b).toMatchObject({ students: 0, offlineDevices: 1 });
    const sum = (await admin.get(api('/security/access-summary')).expect(200)).body;
    expect(sum).toMatchObject({ eventsToday: 3, offlineDevices: 1 });
    expect(dev.deviceId).toBeTruthy();

    // Keluar tanpa masuk → anomali; diselesaikan dengan catatan; kedua kali → 409.
    await prisma.accessEvent.updateMany({ data: { occurredAt: new Date(Date.now() - 120_000) } });
    await g1.post(api('/security/access-events/manual')).send({ accessPointId: pA, direction: 'OUT', personId: await personOfUser(fx.emails.curriculum), reason: 'Keluar lewat gerbang depan' }).expect(201);
    const open = (await kepsek.get(api('/security/access-anomalies')).expect(200)).body;
    expect(open.items.map((x: { kind: string }) => x.kind)).toEqual(['EXIT_WITHOUT_ENTRY']);
    await g1.post(api(`/security/access-anomalies/${open.items[0].id}/resolve`)).send({ note: 'Masuk lewat pintu samping tanpa pindai' }).expect(204);
    await g1.post(api(`/security/access-anomalies/${open.items[0].id}/resolve`)).send({ note: 'lagi' }).expect(409);
    expect((await kepsek.get(api('/security/access-anomalies?status=RESOLVED')).expect(200)).body.items[0].resolvedBy).toBe('Satpam Satu');

    // Ekspor CSV log gerbang mengikuti aturan R4b: nama disamarkan kecuali dipilih dengan alasan.
    const t = today();
    const masked = await kepsek.post(api('/security/reports/export')).send({ kind: 'access-events', from: t, to: t }).expect(201);
    expect(masked.text).toContain('Orang-');
    expect(masked.text).not.toContain('Siswa Satu');
    const named = await kepsek.post(api('/security/reports/export')).send({ kind: 'access-events', from: t, to: t, includeIdentity: true, reason: 'Investigasi kehilangan barang di gedung A' }).expect(201);
    expect(named.text).toContain('Siswa Satu');

    // Kriteria 10: lebih dari 12 bulan → identitas dihapus, jumlah per titik tetap.
    const old = new Date(Date.now() - 400 * 86_400_000);
    await prisma.accessEvent.updateMany({ where: { personId: p1 }, data: { occurredAt: old } });
    const before = await prisma.accessEvent.count({ where: { accessPointId: pA } });
    const run = await app.get(SecurityJobsService).run(fx.schoolId);
    expect(run.accessEventsAnonymized).toBe(1);
    expect(await prisma.accessEvent.count({ where: { accessPointId: pA } })).toBe(before);
    const anon = await prisma.accessEvent.findFirstOrThrow({ where: { occurredAt: old } });
    expect(anon).toMatchObject({ personId: null, credentialId: null });
    expect(anon.anonymizedAt).not.toBeNull();
  });
});
