import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { addDays, isoDayOfWeek } from '../src/common/school-time.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { SafetyJobsService } from '../src/safety/safety-jobs.service.js';
import { createApp, createPrisma, loginAs, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, today, type School } from './school-fixture.js';

vi.setConfig({ testTimeout: 180_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let s: School;
let bk1Emp: string;
let bk2Emp: string;
let kepsekEmp: string;
const MIN = 60_000;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const userId = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
const notes = async (email: string, eventType: string) => prisma.notification.findMany({ where: { recipientId: await userId(email), event: { eventType } } });
const audits = (action: string) => prisma.auditEvent.count({ where: { action } });
let keyN = 0;
const key = () => `kunci-tes-${++keyN}-${Date.now()}`;

function nextSchoolDay() {
  let d = addDays(today(), 1);
  while (isoDayOfWeek(d) > 5) d = addDays(d, 1);
  return d;
}

beforeAll(async () => {
  prisma = createPrisma();
  app = await createApp();
});
beforeEach(async () => {
  await resetDb(prisma);
  fx = await seedFixture(prisma);
  s = await seedSchool(prisma, fx);
  bk1Emp = await createUser(prisma, fx, 'Konselor Satu', 'bk1@tes.test', 'COUNSELOR', 'employee');
  bk2Emp = await createUser(prisma, fx, 'Konselor Dua', 'bk2@tes.test', 'COUNSELOR', 'employee');
  kepsekEmp = await createUser(prisma, fx, 'Kepala Sekolah', 'kepsek@tes.test', 'MANAGEMENT', 'employee');
  await createUser(prisma, fx, 'Petugas UKS', 'uks@tes.test', 'HEALTH', 'employee');
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

const report = (over: Record<string, unknown> = {}) => ({
  category: 'BULLYING', narrative: 'Saya dipalak kakak kelas di dekat kantin setiap istirahat.', whenText: 'Minggu ini', placeText: 'Dekat kantin', dangerNow: false,
  identityMode: 'HIDDEN', contactMode: 'APP_ONLY', mentionEmployeeIds: [], idempotencyKey: key(), ...over,
});

describe('R4d laporan, triase, dan kasus (E36–E37)', () => {
  it('kriteria 1, 2, 3, 5, 6: laporan idempoten, pegawai disebut dikecualikan, akses kasus per penugasan, identitas dirahasiakan', async () => {
    const student = await loginAs(app, s.studentEmail);
    const bk1 = await loginAs(app, 'bk1@tes.test');
    const bk2 = await loginAs(app, 'bk2@tes.test');
    const admin = await loginAs(app, fx.emails.admin);
    const kepsek = await loginAs(app, 'kepsek@tes.test');
    const teacher = await loginAs(app, fx.emails.teacher);

    // Kriteria 1: informasi minimum, nomor, ketukan ulang tidak menggandakan.
    const body = report({ mentionEmployeeIds: [bk1Emp], studentId: fx.studentIds[2] });
    await student.post(api('/safety/reports')).send({ ...body, narrative: 'pendek' }).expect(422);
    await student.post(api('/safety/reports')).send({ ...body, studentId: fx.studentIds[0] }).expect(422);
    const r1 = (await student.post(api('/safety/reports')).send(body).expect(201)).body;
    expect(r1.reportNo).toBe(`LK-${today().slice(0, 4)}-0001`);
    const again = (await student.post(api('/safety/reports')).send(body).expect(201)).body;
    expect(again.id).toBe(r1.id);
    expect(await prisma.safetyReport.count()).toBe(1);

    // Kriteria 3: pegawai yang disebut tidak diberi tahu, tidak melihat di antrean, tidak dapat membuka.
    expect(await notes('bk2@tes.test', 'safety_report.created')).toHaveLength(1);
    expect(await notes('bk1@tes.test', 'safety_report.created')).toHaveLength(0);
    expect((await notes('bk2@tes.test', 'safety_report.created'))[0].body).not.toContain('dipalak');
    expect((await bk1.get(api('/safety/triage')).expect(200)).body).toHaveLength(0);
    expect((await bk2.get(api('/safety/triage')).expect(200)).body.map((x: { id: string }) => x.id)).toEqual([r1.id]);
    await bk1.get(api(`/safety/triage/${r1.id}`)).expect(404);
    await admin.get(api('/safety/triage')).expect(403);

    // Lampiran terpisah: gagal unggah tidak membatalkan laporan.
    await student.post(api(`/safety/reports/mine/${r1.id}/attachments`)).attach('file', Buffer.from('bukan gambar'), 'a.txt').expect(422);
    const att = (await student.post(api(`/safety/reports/mine/${r1.id}/attachments`)).attach('file', PNG, 'bukti.png').expect(201)).body;
    await student.get(api(`/safety/reports/mine/${r1.id}`)).expect(200);

    // Triase: penanggung jawab tidak boleh yang disebut; version check.
    const t = (await bk2.get(api(`/safety/triage/${r1.id}`)).expect(200)).body;
    expect(t.reporter.name).toBe('Siswa Berakun');
    expect(t.ownerOptions.map((o: { userId: string }) => o.userId)).toEqual([await userId('bk2@tes.test')]);
    await bk2.post(api(`/safety/triage/${r1.id}`)).send({ version: t.version, urgency: 'HIGH', decision: 'OPEN_CASE', ownerUserId: await userId('bk1@tes.test') }).expect(422);
    await bk2.post(api(`/safety/triage/${r1.id}`)).send({ version: t.version + 5, urgency: 'HIGH', decision: 'OPEN_CASE', ownerUserId: await userId('bk2@tes.test') }).expect(409);
    const { caseId } = (await bk2.post(api(`/safety/triage/${r1.id}`)).send({ version: t.version, urgency: 'HIGH', decision: 'OPEN_CASE', ownerUserId: await userId('bk2@tes.test'), triageNote: 'Prioritas minggu ini.' }).expect(201)).body;
    await bk2.post(api(`/safety/triage/${r1.id}`)).send({ version: t.version + 1, urgency: 'HIGH', decision: 'OUT_OF_SCOPE', outOfScopeReason: 'Sudah ditangani sebelumnya.' }).expect(409);

    // Kriteria 2: tanpa penugasan → 404 untuk rincian, lampiran (admin dan kepala sekolah juga).
    for (const agent of [admin, kepsek, teacher, bk1]) {
      await agent.get(api(`/safety/cases/${caseId}`)).expect(404);
      await agent.get(api(`/safety/attachments/${att.id}/content`)).expect(404);
      await agent.post(api(`/safety/cases/${caseId}/notes`)).send({ kind: 'OBSERVATION', content: 'Coba catat.' }).expect(404);
    }
    expect((await admin.get(api('/safety/cases')).expect(200)).body).toHaveLength(0);

    // Tim: yang disebut ditolak, guru ditambahkan; anggota tidak melihat nama pelapor yang dirahasiakan (kriteria 5).
    await bk2.post(api(`/safety/cases/${caseId}/members`)).send({ userId: await userId('bk1@tes.test'), roleLabel: 'Konselor' }).expect(422);
    await bk2.post(api(`/safety/cases/${caseId}/members`)).send({ userId: await userId(fx.emails.teacher), roleLabel: 'Wali kelas' }).expect(201);
    expect(await notes(fx.emails.teacher, 'safety_case.member')).toHaveLength(1);
    const asMember = (await teacher.get(api(`/safety/cases/${caseId}`)).expect(200)).body;
    expect(asMember.access).toBe('MEMBER');
    expect(asMember.report.reporter).toBeNull();
    expect(asMember.can.status).toBe(false);
    const asOwner = (await bk2.get(api(`/safety/cases/${caseId}`)).expect(200)).body;
    expect(asOwner.report.reporter.name).toBe('Siswa Berakun');
    await teacher.post(api(`/safety/cases/${caseId}/notes`)).send({ kind: 'OBSERVATION', content: 'Siswa tampak murung di kelas.' }).expect(201);
    await teacher.post(api(`/safety/cases/${caseId}/status`)).send({ version: asOwner.version, action: 'START' }).expect(403);
    const teacherFile = await teacher.get(api(`/safety/attachments/${att.id}/content`)).expect(200);
    expect(teacherFile.headers['cache-control']).toContain('no-store');

    // Catatan tidak diubah: koreksi menautkan catatan lama.
    const noteId = (await bk2.post(api(`/safety/cases/${caseId}/notes`)).send({ kind: 'FACT', content: 'Kejadian di kantin.' }).expect(201)).body.id;
    await bk2.post(api(`/safety/cases/${caseId}/notes`)).send({ kind: 'CORRECTION', content: 'Seharusnya di lorong kantin.' }).expect(422);
    await bk2.post(api(`/safety/cases/${caseId}/notes`)).send({ kind: 'CORRECTION', content: 'Seharusnya di lorong kantin.', correctsId: noteId }).expect(201);

    // Pesan ke pelapor, status aman (kriteria 5).
    await bk2.post(api(`/safety/cases/${caseId}/messages`)).send({ body: 'Boleh ceritakan siapa saja yang ada di sana?', requestsInfo: true }).expect(201);
    expect(await notes(s.studentEmail, 'safety_report.message')).toHaveLength(1);
    let mine = (await student.get(api(`/safety/reports/mine/${r1.id}`)).expect(200)).body;
    expect(mine.status).toBe('NEED_INFO');
    expect(mine.handlerName).toBe('Konselor Dua');
    expect(mine).not.toHaveProperty('urgency');
    expect(mine).not.toHaveProperty('triageNote');
    expect(JSON.stringify(mine)).not.toContain('murung');
    await student.post(api(`/safety/reports/mine/${r1.id}/replies`)).send({ body: 'Ada tiga orang dari kelas 9.' }).expect(204);
    mine = (await student.get(api(`/safety/reports/mine/${r1.id}`)).expect(200)).body;
    expect(mine.status).toBe('HANDLING');
    expect(await notes('bk2@tes.test', 'safety_report.reply')).toHaveLength(1);

    // Akses darurat kepala sekolah: alasan wajib, penanggung jawab diberi tahu.
    await kepsek.post(api(`/safety/cases/${caseId}/grant`)).send({ reason: 'cek' }).expect(422);
    await kepsek.post(api(`/safety/cases/${caseId}/grant`)).send({ reason: 'Wali menghubungi kepala sekolah langsung.' }).expect(201);
    const asKepsek = (await kepsek.get(api(`/safety/cases/${caseId}`)).expect(200)).body;
    expect(asKepsek.access).toBe('GRANT');
    expect(asKepsek.report.reporter).toBeNull();
    expect(await notes('bk2@tes.test', 'safety_case.grant')).toHaveLength(1);
    await admin.post(api(`/safety/cases/${caseId}/grant`)).send({ reason: 'Admin ingin melihat isi kasus.' }).expect(403);

    // Tugas dan penutupan: tugas terbuka menahan penutupan; kepala sekolah diberi tahu.
    const taskId = (await bk2.post(api(`/safety/cases/${caseId}/tasks`)).send({ title: 'Panggil siswa kelas 9', assigneeUserId: await userId(fx.emails.teacher), dueDate: today() }).expect(201)).body.id;
    let v = (await bk2.get(api(`/safety/cases/${caseId}`)).expect(200)).body.version;
    await bk2.post(api(`/safety/cases/${caseId}/status`)).send({ version: v, action: 'CLOSE', note: 'Sudah dimediasi dengan wali.' }).expect(409);
    await teacher.post(api(`/safety/cases/${caseId}/tasks/${taskId}/done`)).expect(204);
    await bk2.post(api(`/safety/cases/${caseId}/status`)).send({ version: v, action: 'CLOSE' }).expect(422);
    await bk2.post(api(`/safety/cases/${caseId}/status`)).send({ version: v, action: 'CLOSE', note: 'Sudah dimediasi dengan wali.' }).expect(204);
    expect(await notes('kepsek@tes.test', 'safety_case.close')).toHaveLength(1);
    expect((await student.get(api(`/safety/reports/mine/${r1.id}`)).expect(200)).body.status).toBe('DONE');
    v = (await bk2.get(api(`/safety/cases/${caseId}`)).expect(200)).body.version;
    await teacher.post(api(`/safety/cases/${caseId}/status`)).send({ version: v, action: 'REOPEN', note: 'Terjadi lagi.' }).expect(403);
    await kepsek.post(api(`/safety/cases/${caseId}/status`)).send({ version: v, action: 'REOPEN', note: 'Wali melapor kejadian ulang.' }).expect(204);

    // Kriteria 6: audit pembukaan, unduhan, penugasan, akses darurat.
    expect(await audits('safety_case.open')).toBeGreaterThanOrEqual(4);
    expect(await audits('safety_report.attachment_open')).toBe(1);
    expect(await audits('safety_case.member_add')).toBe(1);
    expect(await audits('safety_case.access_grant')).toBe(1);
    expect(await audits('safety_report.triage')).toBe(1);
  });

  it('kriteria 4: lewat target dieskalasi sekali; semua konselor disebut → kepala sekolah; di luar lingkup', async () => {
    const guardian = await loginAs(app, s.guardianEmail);
    const kepsek = await loginAs(app, 'kepsek@tes.test');
    const bk1 = await loginAs(app, 'bk1@tes.test');
    const r = (await guardian.post(api('/safety/reports')).send(report({ dangerNow: true, identityMode: 'SHOWN', studentId: fx.studentIds[2] })).expect(201)).body;
    expect(r.dangerNow).toBe(true);
    const row = await prisma.safetyReport.findUniqueOrThrow({ where: { id: r.id } });
    expect(row.triageDueAt.getTime() - row.createdAt.getTime()).toBeLessThanOrEqual(15 * MIN + 1000);
    const job = app.get(SafetyJobsService);
    expect((await job.run(fx.schoolId, new Date(Date.now() + 5 * MIN))).safetyOverdue).toBe(0);
    expect((await job.run(fx.schoolId, new Date(Date.now() + 20 * MIN))).safetyOverdue).toBe(1);
    await job.run(fx.schoolId, new Date(Date.now() + 40 * MIN));
    for (const e of ['bk1@tes.test', 'bk2@tes.test', 'kepsek@tes.test']) expect(await notes(e, 'safety_report.overdue')).toHaveLength(1);
    // Kepala sekolah tidak mentriase laporan biasa.
    expect((await kepsek.get(api('/safety/triage')).expect(200)).body).toHaveLength(0);
    // Di luar lingkup: alasan wajib, pelapor diberi tahu dan membaca alasannya.
    const t = (await bk1.get(api(`/safety/triage/${r.id}`)).expect(200)).body;
    await bk1.post(api(`/safety/triage/${r.id}`)).send({ version: t.version, urgency: 'LOW', decision: 'OUT_OF_SCOPE', outOfScopeReason: 'pendek' }).expect(422);
    await bk1.post(api(`/safety/triage/${r.id}`)).send({ version: t.version, urgency: 'LOW', decision: 'OUT_OF_SCOPE', outOfScopeReason: 'Ini urusan akademik; hubungi wali kelas.' }).expect(201);
    const mine = (await guardian.get(api(`/safety/reports/mine/${r.id}`)).expect(200)).body;
    expect(mine.status).toBe('DONE');
    expect(mine.outOfScopeReason).toContain('wali kelas');
    expect(await notes(s.guardianEmail, 'safety_report.reviewed')).toHaveLength(1);

    // Semua konselor disebut → diteruskan ke kepala sekolah, yang dapat mentriase dan memegang kasus.
    const teacher = await loginAs(app, fx.emails.teacher);
    const r2 = (await teacher.post(api('/safety/reports')).send(report({ mentionEmployeeIds: [bk1Emp, bk2Emp], identityMode: 'SHOWN' })).expect(201)).body;
    expect(await notes('kepsek@tes.test', 'safety_report.created')).toHaveLength(1);
    expect(await notes('bk1@tes.test', 'safety_report.created')).toHaveLength(1); // hanya dari laporan pertama
    const q = (await kepsek.get(api('/safety/triage')).expect(200)).body;
    expect(q.map((x: { id: string; escalatedToManagement: boolean }) => [x.id, x.escalatedToManagement])).toEqual([[r2.id, true]]);
    const t2 = (await kepsek.get(api(`/safety/triage/${r2.id}`)).expect(200)).body;
    expect(t2.ownerOptions.map((o: { userId: string }) => o.userId)).toEqual([await userId('kepsek@tes.test')]);
    // Kepala sekolah yang disebut tidak menerima laporan berikutnya.
    await teacher.post(api('/safety/reports')).send(report({ mentionEmployeeIds: [bk1Emp, bk2Emp, kepsekEmp] })).expect(201);
    expect(await notes('kepsek@tes.test', 'safety_report.created')).toHaveLength(1);
  });
});

describe('R4d SOS (E38)', () => {
  it('kriteria 7: nonaktif ditolak, idempoten, terkirim vs diakui, eskalasi 2 menit, batal, latihan', async () => {
    const student = await loginAs(app, s.studentEmail);
    const admin = await loginAs(app, fx.emails.admin);
    const bk1 = await loginAs(app, 'bk1@tes.test');
    const guardian = await loginAs(app, s.guardianEmail);
    const teacher = await loginAs(app, fx.emails.teacher);
    const sos = (over: Record<string, unknown> = {}) => ({ kind: 'DANGER', placeText: 'Toilet lantai 2', idempotencyKey: key(), ...over });

    await student.post(api('/safety/emergencies')).send(sos()).expect(409);
    await admin.put(api('/safety/settings')).send({ sosEnabled: true, helpContacts: null }).expect(422);
    await bk1.put(api('/safety/settings')).send({ sosEnabled: true, helpContacts: 'Ruang BK 0812' }).expect(403);
    await admin.put(api('/safety/settings')).send({ sosEnabled: true, helpContacts: 'Ruang BK: 0812-0000-1111' }).expect(200);
    expect((await student.get(api('/safety/help')).expect(200)).body.canSendSos).toBe(true);
    await guardian.post(api('/safety/emergencies')).send(sos()).expect(403);
    await student.post(api('/safety/emergencies')).send(sos({ placeText: null })).expect(422);

    const body = sos();
    const e = (await student.post(api('/safety/emergencies')).send(body).expect(201)).body;
    expect((await student.post(api('/safety/emergencies')).send(body).expect(201)).body.id).toBe(e.id);
    expect((await student.post(api('/safety/emergencies')).send(sos()).expect(201)).body.id).toBe(e.id);
    expect(await prisma.emergencyRequest.count()).toBe(1);
    for (const x of ['bk1@tes.test', 'bk2@tes.test', 'kepsek@tes.test']) expect(await notes(x, 'emergency.sent')).toHaveLength(1);
    expect(await notes(fx.emails.admin, 'emergency.sent')).toHaveLength(0);

    let view = (await student.get(api(`/safety/emergencies/${e.id}`)).expect(200)).body;
    expect(view.status).toBe('SENT');
    expect(view.showFallback).toBe(false);
    expect(view.requester).toBeNull();
    await teacher.get(api(`/safety/emergencies/${e.id}`)).expect(404);

    const job = app.get(SafetyJobsService);
    expect((await job.run(fx.schoolId, new Date(Date.now() + 60_000))).sosEscalated).toBe(0);
    expect((await job.run(fx.schoolId, new Date(Date.now() + 3 * MIN))).sosEscalated).toBe(1);
    expect((await job.run(fx.schoolId, new Date(Date.now() + 5 * MIN))).sosEscalated).toBe(0);
    for (const x of ['kepsek@tes.test', fx.emails.admin]) expect(await notes(x, 'emergency.escalated')).toHaveLength(1);
    view = (await student.get(api(`/safety/emergencies/${e.id}`)).expect(200)).body;
    expect(view.showFallback).toBe(true);
    expect(view.helpContacts).toContain('0812');

    await student.post(api(`/safety/emergencies/${e.id}/actions`)).send({ version: view.version, action: 'ACK' }).expect(403);
    await bk1.post(api(`/safety/emergencies/${e.id}/actions`)).send({ version: view.version, action: 'ACK' }).expect(204);
    await (await loginAs(app, 'bk2@tes.test')).post(api(`/safety/emergencies/${e.id}/actions`)).send({ version: view.version + 1, action: 'ACK' }).expect(409);
    view = (await student.get(api(`/safety/emergencies/${e.id}`)).expect(200)).body;
    expect(view.status).toBe('ACKNOWLEDGED');
    expect(view.acknowledgedBy).toBe('Konselor Satu');
    expect(view.showFallback).toBe(false);
    expect(await notes(s.studentEmail, 'emergency.ack')).toHaveLength(1);

    await student.post(api(`/safety/emergencies/${e.id}/cancel`)).expect(204);
    expect((await bk1.get(api('/safety/emergencies')).expect(200)).body.map((x: { id: string }) => x.id)).toEqual([e.id]);
    await bk1.post(api(`/safety/emergencies/${e.id}/actions`)).send({ version: view.version + 1, action: 'RESOLVE' }).expect(422);
    await bk1.post(api(`/safety/emergencies/${e.id}/actions`)).send({ version: view.version + 1, action: 'RESOLVE', outcome: 'Siswa aman, diantar ke ruang BK.' }).expect(204);
    expect((await student.get(api(`/safety/emergencies/${e.id}`)).expect(200)).body.status).toBe('RESOLVED');

    // Latihan: hanya konselor/kepala sekolah/admin, tidak masuk statistik.
    await teacher.post(api('/safety/emergencies')).send(sos({ drill: true })).expect(403);
    const drill = (await bk1.post(api('/safety/emergencies')).send(sos({ drill: true })).expect(201)).body;
    expect((await notes('bk2@tes.test', 'emergency.sent')).some((n) => n.title.startsWith('LATIHAN'))).toBe(true);
    const agg = (await bk1.get(api('/safety/analytics')).expect(200)).body;
    expect(agg.sos.total).toBe('< 5');
    expect(await prisma.emergencyRequest.count({ where: { drill: true } })).toBe(1);
    expect(drill.requestNo).toMatch(/^SOS-\d{4}-0002$/);
    expect(await audits('emergency.send')).toBe(2);
  });
});

describe('R4d UKS (E39)', () => {
  it('kriteria 8: dipulangkan memberi tahu wali tanpa isi keluhan; non-UKS tidak membaca kunjungan', async () => {
    const uks = await loginAs(app, 'uks@tes.test');
    const v = (await uks.post(api('/health/visits')).send({ studentId: fx.studentIds[2], complaint: 'ILLNESS', complaintNote: 'Demam 38,5 derajat dan muntah.', actionNote: 'Kompres.' }).expect(201)).body;
    await uks.post(api('/health/visits')).send({ studentId: fx.studentIds[2], complaint: 'ILLNESS' }).expect(409);
    for (const email of [fx.emails.teacher, fx.emails.admin, 'bk1@tes.test', 'kepsek@tes.test']) {
      const a = await loginAs(app, email);
      await a.get(api('/health/visits')).expect(403);
      await a.get(api(`/health/visits/${v.id}`)).expect(403);
    }
    const list = (await uks.get(api('/health/visits')).expect(200)).body;
    expect(list.inUks.map((x: { id: string }) => x.id)).toEqual([v.id]);
    const detail = (await uks.get(api(`/health/visits/${v.id}`)).expect(200)).body;
    expect(detail.guardianAccounts).toBe(1);
    expect(await audits('health_visit.open')).toBe(1);
    await uks.post(api(`/health/visits/${v.id}/close`)).send({ version: detail.version, outcome: 'REFERRED' }).expect(422);
    expect((await uks.post(api(`/health/visits/${v.id}/close`)).send({ version: detail.version, outcome: 'SENT_HOME' }).expect(201)).body.guardianRecipients).toBe(1);
    const n = await notes(s.guardianEmail, 'health_visit.guardians');
    expect(n).toHaveLength(1);
    expect(n[0].body).toContain('dijemput');
    expect(`${n[0].title} ${n[0].body}`).not.toMatch(/Demam|muntah|Kompres|Sakit/);
    await uks.post(api(`/health/visits/${v.id}/close`)).send({ version: detail.version + 1, outcome: 'SENT_HOME' }).expect(409);

    // Kembali ke kelas: tanpa pemberitahuan kecuali diminta.
    const v2 = (await uks.post(api('/health/visits')).send({ studentId: fx.studentIds[2], complaint: 'MINOR_INJURY' }).expect(201)).body;
    await uks.post(api(`/health/visits/${v2.id}/close`)).send({ version: 0, outcome: 'BACK_TO_CLASS' }).expect(201);
    expect(await notes(s.guardianEmail, 'health_visit.guardians')).toHaveLength(1);
  });
});

describe('R4d konseling (E40)', () => {
  it('kriteria 9: permintaan sesuai peran, janji tanpa bentrok, catatan hanya konselor penulis', async () => {
    const student = await loginAs(app, s.studentEmail);
    const guardian = await loginAs(app, s.guardianEmail);
    const teacher = await loginAs(app, fx.emails.teacher);
    const bk1 = await loginAs(app, 'bk1@tes.test');
    const bk2 = await loginAs(app, 'bk2@tes.test');

    await student.post(api('/counseling/requests')).send({ topic: 'CAREER', studentId: fx.studentIds[0] }).expect(403);
    const a = (await student.post(api('/counseling/requests')).send({ topic: 'CAREER', note: 'Bingung memilih SMA.' }).expect(201)).body;
    await student.post(api('/counseling/requests')).send({ topic: 'CAREER' }).expect(409);
    await guardian.post(api('/counseling/requests')).send({ topic: 'FAMILY', studentId: fx.studentIds[3] }).expect(422);
    const b = (await guardian.post(api('/counseling/requests')).send({ topic: 'FAMILY' }).expect(201)).body;
    const c = (await teacher.post(api('/counseling/requests')).send({ topic: 'LEARNING', studentId: fx.studentIds[3] }).expect(201)).body;
    await (await loginAs(app, 'uks@tes.test')).post(api('/counseling/requests')).send({ topic: 'OTHER', studentId: fx.studentIds[2] }).expect(403);
    expect(await notes('bk1@tes.test', 'counseling.requested')).toHaveLength(3);
    expect((await notes('bk1@tes.test', 'counseling.requested'))[0].body).not.toContain('SMA');

    const queue = (await bk1.get(api('/counseling/queue')).expect(200)).body;
    expect(queue).toHaveLength(3);
    expect(queue.find((x: { id: string }) => x.id === a.id).note).toBe('Bingung memilih SMA.');
    const day = nextSchoolDay();
    await bk1.post(api(`/counseling/requests/${a.id}/schedule`)).send({ version: 0, date: day, startTime: '10:00', endTime: '11:00' }).expect(201);
    await bk1.post(api(`/counseling/requests/${b.id}/schedule`)).send({ version: 0, date: day, startTime: '10:30', endTime: '11:30' }).expect(422);
    await bk1.post(api(`/counseling/requests/${b.id}/schedule`)).send({ version: 0, date: day, startTime: '11:00', endTime: '11:30' }).expect(201);
    await bk2.post(api(`/counseling/requests/${c.id}/schedule`)).send({ version: 0, date: day, startTime: '10:15', endTime: '10:45' }).expect(201);
    expect(await notes(s.studentEmail, 'counseling.scheduled')).toHaveLength(2);
    await student.post(api(`/counseling/requests/${a.id}/cancel`)).expect(409);

    const mine = (await student.get(api('/counseling/requests/mine')).expect(200)).body;
    expect(mine.map((x: { status: string }) => x.status)).toEqual(['SCHEDULED', 'SCHEDULED']);
    expect(mine.find((x: { id: string }) => x.id === b.id).note).toBeNull();

    const appts = (await bk1.get(api(`/counseling/appointments?from=${day}`)).expect(200)).body;
    expect(appts).toHaveLength(2);
    const apptId = appts[0].id as string;
    await bk1.post(api(`/counseling/appointments/${apptId}/notes`)).send({ content: 'Siswa tertarik SMK desain.' }).expect(201);
    expect((await bk1.post(api(`/counseling/appointments/${apptId}/notes`)).send({ content: 'Siswa tertarik SMK desain grafis; orang tua belum setuju.' }).expect(201)).body.versionNo).toBe(2);
    await bk2.get(api(`/counseling/appointments/${apptId}`)).expect(404);
    await bk2.post(api(`/counseling/appointments/${apptId}/notes`)).send({ content: 'Menimpa.' }).expect(404);
    await (await loginAs(app, 'kepsek@tes.test')).get(api(`/counseling/appointments/${apptId}`)).expect(403);
    const detail = (await bk1.get(api(`/counseling/appointments/${apptId}`)).expect(200)).body;
    expect(detail.notes.map((n: { versionNo: number }) => n.versionNo)).toEqual([2, 1]);
    expect(await audits('counseling_note.open')).toBe(1);

    // Tidak hadir → kembali ke antrean; batal wajib alasan.
    await bk1.post(api(`/counseling/appointments/${appts[1].id}/actions`)).send({ action: 'CANCEL' }).expect(422);
    await bk1.post(api(`/counseling/appointments/${appts[1].id}/actions`)).send({ action: 'NO_SHOW' }).expect(204);
    await bk1.post(api(`/counseling/appointments/${apptId}/actions`)).send({ action: 'DONE' }).expect(204);
    const statuses = await prisma.counselingRequest.findMany({ where: { id: { in: [a.id, b.id] } }, select: { id: true, status: true } });
    expect(new Set(statuses.map((x) => x.status))).toEqual(new Set(['DONE', 'REQUESTED']));
  });
});

describe('R4d agregat dan beranda (E41)', () => {
  it('kriteria 10: angka 1–4 "< 5", hanya kepala sekolah dan konselor, beranda per peran', async () => {
    const student = await loginAs(app, s.studentEmail);
    const bk1 = await loginAs(app, 'bk1@tes.test');
    const kepsek = await loginAs(app, 'kepsek@tes.test');
    let agg = (await kepsek.get(api('/safety/analytics')).expect(200)).body;
    expect(agg.reports.total).toBe(0);
    for (let i = 0; i < 3; i++) await student.post(api('/safety/reports')).send(report({ category: i ? 'BULLYING' : 'OTHER' })).expect(201);
    agg = (await kepsek.get(api('/safety/analytics')).expect(200)).body;
    expect(agg.reports.total).toBe('< 5');
    expect(agg.reports.byCategory.find((c: { category: string }) => c.category === 'BULLYING').count).toBe('< 5');
    expect(agg.reports.byCategory.find((c: { category: string }) => c.category === 'PHYSICAL').count).toBe(0);
    expect(JSON.stringify(agg)).not.toContain('dipalak');
    for (let i = 0; i < 2; i++) await student.post(api('/safety/reports')).send(report()).expect(201);
    expect((await bk1.get(api('/safety/analytics')).expect(200)).body.reports.total).toBe(5);
    await (await loginAs(app, fx.emails.admin)).get(api('/safety/analytics')).expect(403);
    await (await loginAs(app, fx.emails.teacher)).get(api('/safety/analytics')).expect(403);

    const metrics = async (agent: typeof bk1) => (await agent.get(api('/dashboard/summary')).expect(200)).body.metrics.map((m: { key: string; value: number }) => [m.key, m.value]);
    expect(await metrics(bk1)).toEqual(expect.arrayContaining([['safety_triage_queue', 5], ['safety_my_cases', 0], ['sos_active', 0]]));
    expect(await metrics(kepsek)).toEqual(expect.arrayContaining([['safety_reports_overdue', 0], ['sos_unacknowledged', 0]]));
    expect(await metrics(await loginAs(app, 'uks@tes.test'))).toEqual(expect.arrayContaining([['health_in_uks', 0], ['health_visits_today', 0]]));
    // Kantin tidak dapat melapor.
    await createUser(prisma, fx, 'Kios Tes', 'kantin@tes.test', 'CANTEEN', 'employee');
    await (await loginAs(app, 'kantin@tes.test')).post(api('/safety/reports')).send(report()).expect(403);
  });
});
