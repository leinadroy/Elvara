import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { SecurityJobsService } from '../src/security/security-jobs.service.js';
import { createApp, createPrisma, loginAs, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, today } from './school-fixture.js';

vi.setConfig({ testTimeout: 180_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let bA: string;
let bB: string;
let roomPosA: string;
let roomPosB: string;
const HOUR = 3600_000;
const MIN = 60_000;
const userId = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
const notes = async (email: string, eventType: string) => prisma.notification.findMany({ where: { recipientId: await userId(email), event: { eventType } } });
const audits = (action: string, entityId: string) => prisma.auditEvent.count({ where: { action, entityId } });

beforeAll(async () => {
  prisma = createPrisma();
  app = await createApp();
});
beforeEach(async () => {
  await resetDb(prisma);
  fx = await seedFixture(prisma);
  await seedSchool(prisma, fx);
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

/** g1 bertugas sekarang di pos A; g2 bertugas nanti di pos B. */
async function setup() {
  const admin = await loginAs(app, fx.emails.admin);
  await admin.post(api('/security/posts')).send({ roomId: roomPosA }).expect(201);
  await admin.post(api('/security/posts')).send({ roomId: roomPosB }).expect(201);
  const e1 = await createUser(prisma, fx, 'Satpam Satu', 'satpam1@tes.test', 'SECURITY', 'employee');
  const e2 = await createUser(prisma, fx, 'Satpam Dua', 'satpam2@tes.test', 'SECURITY', 'employee');
  await createUser(prisma, fx, 'Kepala Sekolah', 'kepsek@tes.test', 'MANAGEMENT', 'employee');
  const now = Date.now();
  const by = await userId(fx.emails.admin);
  await prisma.workShift.create({ data: { schoolId: fx.schoolId, employeeId: e1, title: 'Jaga pos', startsAt: new Date(now - HOUR), endsAt: new Date(now + HOUR), roomId: roomPosA, createdById: by } });
  await prisma.workShift.create({ data: { schoolId: fx.schoolId, employeeId: e2, title: 'Jaga pos', startsAt: new Date(now + 3 * HOUR), endsAt: new Date(now + 4 * HOUR), roomId: roomPosB, createdById: by } });
  const pB = (await admin.post(api('/security/access-points')).send({ buildingId: bB, code: 'B-SAMPING', name: 'Pintu samping', direction: 'BOTH', opensAt: '00:00', closesAt: '23:59' }).expect(201)).body.id as string;
  return {
    admin, pB,
    g1: await loginAs(app, 'satpam1@tes.test'),
    g2: await loginAs(app, 'satpam2@tes.test'),
    kepsek: await loginAs(app, 'kepsek@tes.test'),
    teacher: await loginAs(app, fx.emails.teacher),
  };
}

describe('R4c-2 alarm (E53)', () => {
  it('perangkat idempoten, penerima, akui, eskalasi sekali, alarm uji tidak dieskalasi dan tidak dihitung (kriteria 8)', async () => {
    const { admin, pB, g1, g2, kepsek, teacher } = await setup();
    const jobs = app.get(SecurityJobsService);
    const panel = (await admin.post(api('/security/access-devices')).send({ accessPointId: pB, name: 'Panel alarm B', kind: 'ALARM_PANEL' }).expect(201)).body as { deviceId: string; key: string };
    const alarm = (body: Record<string, unknown>, key = panel.key) => admin.post(api('/security/device-alarms')).set('X-Device-Id', panel.deviceId).set('X-Device-Key', key).send(body);
    await alarm({ externalEventId: 'x', occurredAt: new Date().toISOString(), kind: 'FIRE' }, 'salah').expect(401);
    const first = (await alarm({ externalEventId: 'al-1', occurredAt: new Date().toISOString(), kind: 'FORCED_DOOR', note: 'Pintu samping' }).expect(201)).body;
    expect(first.duplicate).toBe(false);
    expect((await alarm({ externalEventId: 'al-1', occurredAt: new Date().toISOString(), kind: 'FORCED_DOOR' }).expect(201)).body).toEqual({ alarmId: first.alarmId, duplicate: true });
    const sig = await prisma.securitySignal.findUniqueOrThrow({ where: { id: first.alarmId } });
    expect(sig.buildingId).toBe(bB);
    expect(sig.source).toBe('DEVICE');

    // Penerima: admin (selalu); g2 belum bertugas di gedung B, g1 bertugas di gedung A → tidak menerima.
    expect(await notes(fx.emails.admin, 'security_signal.raised')).toHaveLength(1);
    expect(await notes('satpam1@tes.test', 'security_signal.raised')).toHaveLength(0);
    expect(await notes('satpam2@tes.test', 'security_signal.raised')).toHaveLength(0);

    // Cakupan: g1 tidak bertugas di gedung B → tidak melihat dan tidak dapat mengakui; guru tidak punya akses.
    expect((await g1.get(api('/security/alarms')).expect(200)).body.total).toBe(0);
    await g1.post(api(`/security/alarms/${first.alarmId}/acknowledge`)).expect(404);
    await g2.post(api(`/security/alarms/${first.alarmId}/acknowledge`)).expect(403);
    await teacher.post(api('/security/alarms')).send({ kind: 'FIRE', buildingId: bA }).expect(403);
    await teacher.get(api('/security/alarms')).expect(404);
    expect((await kepsek.get(api('/security/alarms')).expect(200)).body.total).toBe(1);
    await kepsek.post(api(`/security/alarms/${first.alarmId}/acknowledge`)).expect(403);

    // Petugas mencatat alarm hanya untuk gedung tugasnya; alarm uji hanya admin.
    await g1.post(api('/security/alarms')).send({ kind: 'INTRUDER', buildingId: bB }).expect(403);
    await g1.post(api('/security/alarms')).send({ kind: 'INTRUDER', buildingId: bA, isTest: true }).expect(403);
    const manual = (await g1.post(api('/security/alarms')).send({ kind: 'INTRUDER', buildingId: bA, note: 'Orang memanjat pagar' }).expect(201)).body.id as string;
    expect(await notes('satpam1@tes.test', 'security_signal.raised')).toHaveLength(0); // pencatat tidak diberi tahu dirinya sendiri
    const test = (await admin.post(api('/security/alarms')).send({ kind: 'FIRE', buildingId: bA, isTest: true }).expect(201)).body.id as string;
    expect((await notes('satpam1@tes.test', 'security_signal.raised')).map((n) => n.title)).toEqual([expect.stringContaining('[UJI]')]);

    // Ringkasan: alarm uji tidak dihitung.
    expect((await admin.get(api('/security/alarm-summary')).expect(200)).body.openAlarms).toBe(2);
    expect((await g1.get(api('/security/alarm-summary')).expect(200)).body.openAlarms).toBe(1);

    // g1 mengakui alarm manual di gedung A.
    const acked = (await g1.post(api(`/security/alarms/${manual}/acknowledge`)).expect(201)).body;
    expect(acked.status).toBe('ACKNOWLEDGED');
    await g1.post(api(`/security/alarms/${manual}/acknowledge`)).expect(409);

    // Eskalasi: belum 2 menit → tidak; lewat 2 menit → kepala sekolah sekali; alarm uji dan yang sudah diakui tidak.
    expect(await jobs.escalateAlarms(fx.schoolId, new Date(Date.now() + 1 * MIN))).toBe(0);
    expect(await jobs.escalateAlarms(fx.schoolId, new Date(Date.now() + 3 * MIN))).toBe(1);
    expect(await jobs.escalateAlarms(fx.schoolId, new Date(Date.now() + 10 * MIN))).toBe(0);
    const esc = await notes('kepsek@tes.test', 'security_signal.escalated');
    expect(esc).toHaveLength(1);
    expect(esc[0]!.title).toContain('pintu dibuka paksa');
    expect((await prisma.securitySignal.findUniqueOrThrow({ where: { id: test } })).escalatedAt).toBeNull();
    expect((await prisma.securitySignal.findUniqueOrThrow({ where: { id: manual } })).escalatedAt).toBeNull();

    // Tutup wajib hasil dan catatan; alarm uji tidak bisa jadi insiden.
    await admin.post(api(`/security/alarms/${first.alarmId}/close`)).send({ outcome: 'FALSE_ALARM' }).expect(422);
    const closed = (await admin.post(api(`/security/alarms/${first.alarmId}/close`)).send({ outcome: 'FALSE_ALARM', note: 'Pintu tertiup angin' }).expect(201)).body;
    expect(closed).toMatchObject({ status: 'CLOSED', outcome: 'FALSE_ALARM', acknowledgedBy: expect.any(String) });
    await admin.post(api(`/security/alarms/${first.alarmId}/close`)).send({ outcome: 'HANDLED', note: 'lagi' }).expect(409);
    await admin.post(api(`/security/alarms/${test}/incident`)).send({ level: 'LOW', title: 'Uji sirene', description: 'Uji rutin bulanan' }).expect(409);
    await admin.post(api(`/security/alarms/${test}/close`)).send({ outcome: 'HANDLED', note: 'Uji selesai' }).expect(201);

    // Insiden dari alarm: tertaut dua arah, alarm tertutup "jadi insiden".
    const inc = (await g1.post(api(`/security/alarms/${manual}/incident`)).send({ level: 'HIGH', title: 'Penyusup di pagar A', description: 'Orang memanjat pagar belakang gedung A.' }).expect(201)).body;
    const after = (await g1.get(api(`/security/alarms/${manual}`)).expect(200)).body;
    expect(after).toMatchObject({ status: 'CLOSED', outcome: 'INCIDENT', incident: { id: inc.id, incidentNo: inc.incidentNo } });
    const detail = (await admin.get(api(`/security/incidents/${inc.id}`)).expect(200)).body;
    expect(detail.alarm).toMatchObject({ id: manual, kind: 'INTRUDER' });
    expect(detail.category).toBe('INTRUDER');

    // Laporan: alarm uji tidak masuk statistik.
    const rep = (await kepsek.get(api(`/security/reports?from=${today()}&to=${today()}`)).expect(200)).body;
    const gates = rep.sections.find((x: { key: string }) => x.key === 'gates');
    const fig = (k: string) => gates.figures.find((f: { key: string }) => f.key === k).value;
    expect(fig('alarms.count')).toBe(2);
    expect(fig('alarms.false')).toBe(1);
    expect(await audits('security_signal.close', first.alarmId)).toBe(1);
  });
});

describe('R4c-2 kamera dan permintaan rekaman (E54)', () => {
  it('kode sistem tersembunyi bagi petugas, bukan pengaju yang menyetujui, audit setiap langkah dan pembukaan (kriteria 9)', async () => {
    const { admin, g1, kepsek, teacher } = await setup();
    const cam = (await admin.post(api('/security/cameras')).send({ buildingId: bA, name: 'CAM-01 Gerbang', coverage: 'Gerbang depan', operator: 'Tim sarpras', systemRef: 'NVR1-CH01' }).expect(201)).body.id as string;
    await admin.post(api('/security/cameras')).send({ buildingId: bA, name: 'CAM-01 Gerbang', coverage: 'Gerbang depan', operator: 'Tim sarpras', systemRef: 'NVR1-CH09' }).expect(409);
    await kepsek.post(api('/security/cameras')).send({ buildingId: bA, name: 'CAM-02', coverage: 'Lobi', operator: 'Tim', systemRef: 'X' }).expect(403);
    expect((await g1.get(api('/security/cameras')).expect(200)).body[0].systemRef).toBeNull();
    expect((await kepsek.get(api('/security/cameras')).expect(200)).body[0].systemRef).toBe('NVR1-CH01');
    await teacher.get(api('/security/cameras')).expect(404);

    const from = new Date(Date.now() - 2 * HOUR).toISOString();
    const to = new Date(Date.now() - HOUR).toISOString();
    const body = { cameraId: cam, fromAt: from, toAt: to, reason: 'Memeriksa kendaraan yang menyerempet pagar.' };
    // Hanya admin, kepala sekolah, atau penangan insiden terkait.
    await g1.post(api('/security/footage-requests')).send(body).expect(403);
    await kepsek.post(api('/security/footage-requests')).send({ ...body, toAt: new Date(Date.now() + 2 * HOUR).toISOString() }).expect(422);
    await kepsek.post(api('/security/footage-requests')).send({ ...body, fromAt: new Date(Date.now() - 30 * HOUR).toISOString() }).expect(422);
    const id = (await kepsek.post(api('/security/footage-requests')).send(body).expect(201)).body.id as string;
    expect(await notes(fx.emails.admin, 'footage_request.created')).toHaveLength(1);
    expect(await notes('kepsek@tes.test', 'footage_request.created')).toHaveLength(0);

    // Pengaju tidak dapat menyetujui sendiri; alasan wajib.
    const v = (await kepsek.get(api(`/security/footage-requests/${id}`)).expect(200)).body;
    expect(v.can).toEqual({ decide: false, secure: false, cancel: true });
    await kepsek.post(api(`/security/footage-requests/${id}/decision`)).send({ version: v.version, approve: true, note: 'Saya setujui' }).expect(403);
    await admin.post(api(`/security/footage-requests/${id}/decision`)).send({ version: v.version, approve: true }).expect(422);
    await admin.post(api(`/security/footage-requests/${id}/secure`)).send({ version: v.version, storageLocation: 'NAS/insiden/2026' }).expect(409);
    await admin.post(api(`/security/footage-requests/${id}/decision`)).send({ version: v.version, approve: true, note: 'Alasan jelas dan rentang wajar' }).expect(204);
    await admin.post(api(`/security/footage-requests/${id}/decision`)).send({ version: v.version, approve: false, note: 'Ubah pikiran' }).expect(409);
    expect(await notes('kepsek@tes.test', 'footage_request.decided')).toHaveLength(1);
    await kepsek.post(api(`/security/footage-requests/${id}/secure`)).send({ version: v.version + 1, storageLocation: 'NAS/insiden/2026' }).expect(403);
    await admin.post(api(`/security/footage-requests/${id}/secure`)).send({ version: v.version + 1, storageLocation: 'NAS' }).expect(422);
    await admin.post(api(`/security/footage-requests/${id}/secure`)).send({ version: v.version + 1, storageLocation: 'NAS/insiden/2026-12' }).expect(204);
    const done = (await admin.get(api(`/security/footage-requests/${id}`)).expect(200)).body;
    expect(done).toMatchObject({ status: 'SECURED', storageLocation: 'NAS/insiden/2026-12', decidedBy: expect.any(String), securedBy: expect.any(String) });

    // Admin mengajukan → kepala sekolah menyetujui (bukan pengaju); admin tidak dapat menyetujui ajuannya sendiri.
    const id2 = (await admin.post(api('/security/footage-requests')).send(body).expect(201)).body.id as string;
    await admin.post(api(`/security/footage-requests/${id2}/decision`)).send({ version: 1, approve: true, note: 'Setuju sendiri' }).expect(403);
    await kepsek.post(api(`/security/footage-requests/${id2}/cancel`)).send({ version: 1, reason: 'Bukan milik saya' }).expect(403);
    await kepsek.post(api(`/security/footage-requests/${id2}/decision`)).send({ version: 1, approve: false, note: 'Tidak perlu, sudah ada saksi' }).expect(204);
    await admin.post(api(`/security/footage-requests/${id2}/cancel`)).send({ version: 2, reason: 'Sudah ditolak' }).expect(409);

    // Penangan insiden (guru) boleh meminta rekaman untuk insiden yang ditanganinya saja; hanya melihat ajuannya sendiri.
    const inc = (await g1.post(api('/security/incidents')).send({ category: 'VANDALISM', level: 'MEDIUM', buildingId: bA, title: 'Pagar penyok', description: 'Pagar depan penyok tertabrak.' }).expect(201)).body;
    await prisma.securityIncident.update({ where: { id: inc.id }, data: { handlerUserId: await userId(fx.emails.teacher) } });
    await teacher.post(api('/security/footage-requests')).send(body).expect(403);
    const id3 = (await teacher.post(api('/security/footage-requests')).send({ ...body, incidentId: inc.id }).expect(201)).body.id as string;
    // Ajuan selain kepala sekolah hanya disetujui kepala sekolah, bukan admin.
    await admin.post(api(`/security/footage-requests/${id3}/decision`)).send({ version: 1, approve: true, note: 'Admin menyetujui' }).expect(403);
    expect(await notes('kepsek@tes.test', 'footage_request.created')).toHaveLength(2);
    expect((await teacher.get(api('/security/footage-requests')).expect(200)).body.map((r: { id: string }) => r.id)).toEqual([id3]);
    await teacher.get(api(`/security/footage-requests/${id}`)).expect(404);
    await teacher.post(api(`/security/footage-requests/${id3}/cancel`)).send({ version: 1, reason: 'Pelaku sudah mengaku' }).expect(204);

    // Audit: setiap langkah dan setiap pembukaan rincian.
    expect(await audits('footage_request.create', id)).toBe(1);
    expect(await audits('footage_request.approve', id)).toBe(1);
    expect(await audits('footage_request.secure', id)).toBe(1);
    expect(await audits('footage_request.open', id)).toBe(2);
    expect(await audits('footage_request.reject', id2)).toBe(1);
    expect(await audits('footage_request.cancel', id3)).toBe(1);

    // Ringkasan beranda: kepala sekolah melihat permintaan menunggu yang bukan ajuannya.
    await admin.post(api('/security/footage-requests')).send(body).expect(201);
    expect((await kepsek.get(api('/security/alarm-summary')).expect(200)).body).toMatchObject({ pendingFootage: 1 });
    expect((await admin.get(api('/security/alarm-summary')).expect(200)).body).toMatchObject({ pendingFootage: 0 });
    await kepsek.post(api('/security/footage-requests')).send(body).expect(201);
    expect((await admin.get(api('/security/alarm-summary')).expect(200)).body).toMatchObject({ pendingFootage: 1 });
    const dash = (await kepsek.get(api('/dashboard/summary')).expect(200)).body;
    expect(dash.metrics.find((m: { key: string }) => m.key === 'footage_pending').value).toBe(1);
  });
});
