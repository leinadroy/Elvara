import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { addDays, isoDayOfWeek } from '../src/common/school-time.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { createApp, createPrisma, loginAs, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, setupClass, today, type School } from './school-fixture.js';

vi.setConfig({ testTimeout: 120_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let s: School;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const nextWeekday = () => {
  let x = addDays(today(), 1);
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
  await createUser(prisma, fx, 'Kepala Sekolah', 'kepsek@tes.test', 'MANAGEMENT', 'employee');
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('Lampiran cuti (ADR 0006)', () => {
  it('jenis wajib lampiran tidak disetujui tanpa bukti; lampiran hanya dibuka pemilik dan pemberi persetujuan', async () => {
    const sick = await prisma.leaveType.create({ data: { schoolId: fx.schoolId, code: 'SAKIT', name: 'Sakit', annualQuotaDays: null, requiresAttachment: true } });
    const staff = await loginAs(app, 'staf@tes.test');
    const head = await loginAs(app, 'kepsek@tes.test');
    const teacher = await loginAs(app, fx.emails.teacher);
    const day = nextWeekday();
    const req = await staff.post(api('/me/leave-requests')).send({ leaveTypeId: sick.id, startDate: day, endDate: day, reason: 'Demam tinggi' }).expect(201);
    expect((await head.get(api('/leave-requests?status=PENDING')).expect(200)).body[0]).toMatchObject({ type: { requiresAttachment: true }, attachments: [] });
    expect((await head.post(api(`/leave-requests/${req.body.id}/decision`)).send({ approve: true }).expect(422)).body.message).toContain('wajib berlampiran');

    await teacher.post(api(`/me/leave-requests/${req.body.id}/attachments`)).attach('file', PDF, 'surat.pdf').expect(404);
    await staff.post(api(`/me/leave-requests/${req.body.id}/attachments`)).attach('file', Buffer.from('bukan pdf'), 'surat.pdf').expect(422);
    const a1 = await staff.post(api(`/me/leave-requests/${req.body.id}/attachments`)).attach('file', PDF, 'surat dokter.pdf').expect(201);
    const a2 = await staff.post(api(`/me/leave-requests/${req.body.id}/attachments`)).attach('file', PDF, 'resep.pdf').expect(201);
    await staff.delete(api(`/me/leave-attachments/${a2.body.id}`)).expect(204);
    const mine = (await staff.get(api('/me/leave')).expect(200)).body.requests[0];
    expect(mine.attachments).toEqual([expect.objectContaining({ id: a1.body.id, fileName: 'surat dokter.pdf', mimeType: 'application/pdf' })]);

    await teacher.get(api(`/leave-attachments/${a1.body.id}/content`)).expect(404);
    expect((await head.get(api(`/leave-attachments/${a1.body.id}/content`)).expect(200)).headers['content-type']).toContain('application/pdf');
    await staff.get(api(`/leave-attachments/${a1.body.id}/content`)).expect(200);
    await head.post(api(`/leave-requests/${req.body.id}/decision`)).send({ approve: true }).expect(204);
    await staff.post(api(`/me/leave-requests/${req.body.id}/attachments`)).attach('file', PDF, 'tambahan.pdf').expect(409);
    await staff.delete(api(`/me/leave-attachments/${a1.body.id}`)).expect(409);
    expect(await prisma.auditEvent.count({ where: { action: 'leave.attachment_open' } })).toBe(2);
  });
});

describe('Ekskul: persetujuan wali, prestasi, bentrok jadwal (ADR 0007)', () => {
  it('pembina menunggu persetujuan wali; wali dapat menolak atau mencabut', async () => {
    const cur = await loginAs(app, fx.emails.curriculum);
    const coach = await loginAs(app, s.homeroomEmail);
    const ex = await cur.post(api('/extracurriculars')).send({ code: 'PRAMUKA', name: 'Pramuka', category: 'Kepanduan', capacity: 5, requiresConsent: true }).expect(201);
    await cur.post(api(`/extracurriculars/${ex.body.id}/coaches`)).send({ employeeId: s.homeroomEmployeeId }).expect(204);
    await cur.post(api(`/extracurriculars/${ex.body.id}/status`)).send({ status: 'OPEN' }).expect(204);

    const s1 = await loginAs(app, s.studentEmail);
    const s2 = await loginAs(app, s.otherStudentEmail);
    const guardian = await loginAs(app, s.guardianEmail);
    const m1 = await s1.post(api(`/extracurriculars/${ex.body.id}/apply`)).expect(201);
    const m2 = await s2.post(api(`/extracurriculars/${ex.body.id}/apply`)).expect(201);
    expect((await guardian.get(api('/notifications')).expect(200)).body.items).toContainEqual(expect.objectContaining({ eventType: 'extracurricular.consent_needed' }));
    expect((await guardian.get(api('/me/extracurriculars')).expect(200)).body.mine).toEqual([expect.objectContaining({ memberId: m1.body.id, consentStatus: 'PENDING' })]);

    expect((await coach.post(api(`/extracurricular-members/${m1.body.id}/decision`)).send({ accept: true }).expect(422)).body.message).toContain('persetujuan wali');
    await s1.post(api(`/extracurricular-members/${m1.body.id}/consent`)).send({ decision: 'GIVEN' }).expect(403);
    await guardian.post(api(`/extracurricular-members/${m2.body.id}/consent`)).send({ decision: 'GIVEN' }).expect(404); // bukan anaknya
    await guardian.post(api(`/extracurricular-members/${m1.body.id}/consent`)).send({ decision: 'GIVEN' }).expect(204);
    await guardian.post(api(`/extracurricular-members/${m1.body.id}/consent`)).send({ decision: 'GIVEN' }).expect(409);
    expect((await coach.post(api(`/extracurricular-members/${m1.body.id}/decision`)).send({ accept: true }).expect(201)).body.status).toBe('ACCEPTED');
    expect((await coach.get(api(`/extracurriculars/${ex.body.id}`)).expect(200)).body.members.find((m: { id: string }) => m.id === m1.body.id)).toMatchObject({ consentStatus: 'GIVEN', status: 'ACCEPTED' });

    await guardian.post(api(`/extracurricular-members/${m1.body.id}/consent`)).send({ decision: 'REVOKED' }).expect(422);
    await guardian.post(api(`/extracurricular-members/${m1.body.id}/consent`)).send({ decision: 'REVOKED', note: 'Jadwal bentrok dengan les.' }).expect(204);
    expect(await prisma.extracurricularMember.findUniqueOrThrow({ where: { id: m1.body.id } })).toMatchObject({ status: 'WITHDRAWN', consentStatus: 'REVOKED' });
    expect((await prisma.guardianConsent.findMany({ orderBy: { decidedAt: 'asc' } })).map((c) => c.decision)).toEqual(['GIVEN', 'REVOKED']);

    // Daftar lagi lalu ditolak wali → pendaftaran ditolak.
    const again = await s1.post(api(`/extracurriculars/${ex.body.id}/apply`)).expect(201);
    await guardian.post(api(`/extracurricular-members/${again.body.id}/consent`)).send({ decision: 'DECLINED', note: 'Belum diizinkan.' }).expect(204);
    expect(await prisma.extracurricularMember.findUniqueOrThrow({ where: { id: again.body.id } })).toMatchObject({ status: 'REJECTED', consentStatus: 'DECLINED' });
  });

  it('prestasi diverifikasi pembina sebelum tampil ke wali; sesi memperingatkan bentrok dengan jadwal kelas', async () => {
    const cur = await loginAs(app, fx.emails.curriculum);
    const coach = await loginAs(app, s.homeroomEmail);
    const teacher = await loginAs(app, fx.emails.teacher);
    const ex = await cur.post(api('/extracurriculars')).send({ code: 'PMR', name: 'Palang Merah Remaja', category: 'Sosial', capacity: 5 }).expect(201);
    await cur.post(api(`/extracurriculars/${ex.body.id}/coaches`)).send({ employeeId: s.homeroomEmployeeId }).expect(204);
    await cur.post(api(`/extracurriculars/${ex.body.id}/status`)).send({ status: 'OPEN' }).expect(204);
    const s1 = await loginAs(app, s.studentEmail);
    const m1 = await s1.post(api(`/extracurriculars/${ex.body.id}/apply`)).expect(201);
    await coach.post(api(`/extracurricular-members/${m1.body.id}/decision`)).send({ accept: true }).expect(201);

    const achievement = { extracurricularId: ex.body.id, title: 'Lomba Pertolongan Pertama', level: 'REGENCY', result: 'Juara 2', eventDate: addDays(today(), -10) };
    const mine = await s1.post(api('/achievements')).send(achievement).expect(201);
    expect(mine.body.status).toBe('SUBMITTED');
    await s1.post(api(`/achievements/${mine.body.id}/proof`)).attach('file', PDF, 'piagam.pdf').expect(204);
    const guardian = await loginAs(app, s.guardianEmail);
    expect((await guardian.get(api('/me/extracurriculars')).expect(200)).body.achievements).toEqual([]);
    await teacher.post(api(`/achievements/${mine.body.id}/verify`)).send({ approve: true }).expect(403);
    await coach.post(api(`/achievements/${mine.body.id}/verify`)).send({ approve: false }).expect(422);
    await coach.post(api(`/achievements/${mine.body.id}/verify`)).send({ approve: true }).expect(204);
    await coach.post(api(`/achievements/${mine.body.id}/verify`)).send({ approve: true }).expect(409);
    expect((await guardian.get(api('/me/extracurriculars')).expect(200)).body.achievements).toEqual([expect.objectContaining({ title: 'Lomba Pertolongan Pertama', status: 'VERIFIED', proof: expect.objectContaining({ fileName: 'piagam.pdf' }) })]);
    await guardian.get(api(`/achievements/${mine.body.id}/proof`)).expect(200);
    await (await loginAs(app, s.otherStudentEmail)).get(api(`/achievements/${mine.body.id}/proof`)).expect(404);

    // Pembina mencatat langsung untuk pesertanya (terverifikasi); bukan peserta ditolak.
    expect((await coach.post(api('/achievements')).send({ ...achievement, studentId: fx.studentIds[2], title: 'Lomba Tandu' }).expect(201)).body.status).toBe('VERIFIED');
    await coach.post(api('/achievements')).send({ ...achievement, studentId: fx.studentIds[3], title: 'Bukan peserta' }).expect(403);
    expect((await coach.get(api(`/achievements?extracurricularId=${ex.body.id}`)).expect(200)).body).toHaveLength(2);

    // Sesi 07:30–09:00 bentrok dengan pelajaran 07:00–08:20 rombel siswa.
    const c = await setupClass(app, fx, s);
    await c.cur.post(api(`/timetable/versions/${c.draft}/publish`)).send({ effectiveFrom: addDays(today(), -100) }).expect(204);
    const sess = await coach.post(api(`/extracurriculars/${ex.body.id}/sessions`)).send({ date: today(), startTime: '07:30', endTime: '09:00' }).expect(201);
    const detail = (await coach.get(api(`/extracurricular-sessions/${sess.body.id}`)).expect(200)).body;
    expect(detail.clashes).toEqual([expect.stringContaining('Matematika 07:00–08:20')]);
    const late = await coach.post(api(`/extracurriculars/${ex.body.id}/sessions`)).send({ date: today(), startTime: '14:00', endTime: '16:00' }).expect(201);
    expect((await coach.get(api(`/extracurricular-sessions/${late.body.id}`)).expect(200)).body.clashes).toEqual([]);
  });
});
