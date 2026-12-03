import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { addDays } from '../src/common/school-time.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { SecurityJobsService } from '../src/security/security-jobs.service.js';
import { createApp, createPrisma, loginAs, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, setupClass, today, type School } from './school-fixture.js';

vi.setConfig({ testTimeout: 180_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let s: School;
let bA: string;
let bB: string;
let roomPosA: string;
let roomPosB: string;
const d = (x: string) => new Date(`${x}T00:00:00.000Z`);
const HOUR = 3600_000;
const userId = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
/** Notifikasi per jenis peristiwa untuk satu penerima. */
const notes = async (email: string, eventType: string) => prisma.notification.findMany({ where: { recipientId: await userId(email), event: { eventType } } });

/** Tugas jaga di ruang pos, berlangsung relatif terhadap sekarang (jam). */
async function shift(employeeId: string, roomId: string, fromH: number, toH: number) {
  const now = Date.now();
  const admin = await userId(fx.emails.admin);
  await prisma.workShift.create({ data: { schoolId: fx.schoolId, employeeId, title: 'Jaga pos', startsAt: new Date(now + fromH * HOUR), endsAt: new Date(now + toH * HOUR), roomId, createdById: admin } });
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

async function guards() {
  const admin = await loginAs(app, fx.emails.admin);
  const postA = (await admin.post(api('/security/posts')).send({ roomId: roomPosA }).expect(201)).body.id as string;
  const postB = (await admin.post(api('/security/posts')).send({ roomId: roomPosB }).expect(201)).body.id as string;
  await admin.post(api('/security/posts')).send({ roomId: roomPosA }).expect(409);
  const g1 = await createUser(prisma, fx, 'Satpam Satu', 'satpam1@tes.test', 'SECURITY', 'employee');
  const g2 = await createUser(prisma, fx, 'Satpam Dua', 'satpam2@tes.test', 'SECURITY', 'employee');
  await shift(g1, roomPosA, -1, 1); // sedang bertugas di Gedung A
  await shift(g2, roomPosB, 3, 4); // bertugas nanti di Gedung B
  return { admin, postA, postB, g1: await loginAs(app, 'satpam1@tes.test'), g2: await loginAs(app, 'satpam2@tes.test') };
}

describe('R4a tamu dan pos jaga (E26, E27, E29)', () => {
  it('peran Keamanan terbatas; petugas hanya mengoperasikan gedung tempat ia bertugas; notifikasi sesuai penugasan', async () => {
    const { admin, postA, postB, g1, g2 } = await guards();
    // FR-26.1: peran Keamanan tidak membuka data induk atau data sekolah lain.
    await g1.get(api('/students')).expect(403);
    await g1.get(api('/buildings')).expect(403);
    await g1.post(api('/security/posts')).send({ roomId: roomPosA }).expect(403);
    const duty1 = (await g1.get(api('/security/me')).expect(200)).body;
    expect(duty1).toMatchObject({ activePostIds: [postA], activeBuildingIds: [bA], coordinator: false });
    const duty2 = (await g2.get(api('/security/me')).expect(200)).body;
    expect(duty2).toMatchObject({ buildingIds: [bB], activePostIds: [] });
    expect((await admin.get(api('/security/posts')).expect(200)).body.map((p: { staffedNow: boolean }) => p.staffedNow).sort()).toEqual([false, true]);

    // FR-27.1 + FR-29.2: praregistrasi hari ini → petugas bertugas di gedung tujuan, bukan petugas lain.
    const teacher = await loginAs(app, fx.emails.teacher);
    const visit = (await teacher.post(api('/visits')).send({ fullName: 'Budi Tamu', organization: 'CV Contoh', phone: '0812-3456-789', purpose: 'Antar buku', buildingId: bA, date: today(), startTime: '09:00', endTime: '10:00' }).expect(201)).body.id as string;
    await teacher.post(api('/visits')).send({ fullName: 'X', purpose: 'Antar buku', buildingId: bA, date: today(), startTime: '09:00' }).expect(422);
    await teacher.post(api('/visits')).send({ fullName: 'Tamu Lalu', purpose: 'Antar buku', buildingId: bA, date: addDays(today(), -1), startTime: '09:00' }).expect(422);
    expect(await notes('satpam1@tes.test', 'visit.expected')).toHaveLength(1);
    expect(await notes('satpam2@tes.test', 'visit.expected')).toHaveLength(0);
    expect((await g1.get(api('/security/visits?status=SCHEDULED')).expect(200)).body.map((v: { id: string }) => v.id)).toEqual([visit]);
    expect((await g2.get(api('/security/visits')).expect(200)).body).toEqual([]);

    // FR-27.3: check-in hanya petugas bertugas di gedung itu, dengan identitas diperiksa; host diberi tahu.
    await g2.post(api(`/security/visits/${visit}/check-in`)).send({ postId: postB, idChecked: true }).expect(403);
    await g2.post(api(`/security/visits/${visit}/check-in`)).send({ postId: postA, idChecked: true }).expect(403);
    await g1.post(api(`/security/visits/${visit}/check-in`)).send({ postId: postA, idChecked: false }).expect(422);
    await g1.post(api(`/security/visits/${visit}/check-in`)).send({ postId: postA, idChecked: true, badgeNo: 'T-7' }).expect(204);
    await g1.post(api(`/security/visits/${visit}/check-in`)).send({ postId: postA, idChecked: true }).expect(409);
    expect(await notes(fx.emails.teacher, 'visit.arrived')).toHaveLength(1);
    const inside = (await g1.get(api('/security/visits?status=INSIDE')).expect(200)).body;
    expect(inside[0]).toMatchObject({ id: visit, status: 'INSIDE', badgeNo: 'T-7', checkIn: expect.objectContaining({ post: 'Pos A (Gedung A)', by: 'Satpam Satu' }) });

    // FR-29.3: belum check-out 30 menit setelah jam selesai → petugas bertugas, satu kali.
    await prisma.visit.update({ where: { id: visit }, data: { plannedEnd: new Date(Date.now() - HOUR) } });
    const job = app.get(SecurityJobsService);
    expect((await job.run(fx.schoolId)).overdue).toBe(1);
    expect((await job.run(fx.schoolId)).overdue).toBe(0);
    expect(await notes('satpam1@tes.test', 'visit.overdue')).toHaveLength(1);
    expect((await g1.get(api('/security/board')).expect(200)).body.overdue.map((v: { id: string }) => v.id)).toEqual([visit]);

    // FR-27.4: check-out; tidak bisa dua kali; host bukan petugas tidak bisa check-out.
    await teacher.post(api(`/security/visits/${visit}/check-out`)).send({ postId: postA }).expect(403);
    await g2.post(api(`/security/visits/${visit}/check-out`)).send({ postId: postB }).expect(403);
    await g1.post(api(`/security/visits/${visit}/check-out`)).send({ postId: postA }).expect(204);
    await g1.post(api(`/security/visits/${visit}/check-out`)).send({ postId: postA }).expect(409);

    // FR-27.2/27.7: tamu datang langsung, tamu berulang; gedung lain ditolak.
    const match = (await g1.get(api('/security/visitors?q=budi')).expect(200)).body;
    expect(match).toEqual([expect.objectContaining({ fullName: 'Budi Tamu', organization: 'CV Contoh' })]);
    const host = (await g1.get(api('/security/hosts')).expect(200)).body.find((h: { name: string }) => h.name === 'Pegawai teacher').id;
    await g1.post(api('/security/visits')).send({ visitorId: match[0].id, hostEmployeeId: host, postId: postA, purpose: 'Rapat', buildingId: bB, idChecked: true }).expect(403);
    const walk = (await g1.post(api('/security/visits')).send({ visitorId: match[0].id, hostEmployeeId: host, postId: postA, purpose: 'Rapat', buildingId: bA, idChecked: true }).expect(201)).body.id;
    expect(await prisma.visit.findUniqueOrThrow({ where: { id: walk } })).toMatchObject({ status: 'INSIDE', visitorId: match[0].id, checkInPostId: postA });
    expect(await prisma.visitor.count()).toBe(1);

    // FR-27.5: kunjungan terjadwal kemarin menjadi tidak datang.
    const old = (await teacher.post(api('/visits')).send({ fullName: 'Tamu Kemarin', purpose: 'Survei', buildingId: bA, date: today(), startTime: '08:00' }).expect(201)).body.id;
    await prisma.visit.update({ where: { id: old }, data: { plannedStart: new Date(Date.now() - 30 * HOUR) } });
    await job.run(fx.schoolId);
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: old } })).status).toBe('NO_SHOW');
    await teacher.post(api(`/visits/${old}/cancel`)).send({ reason: 'Batal' }).expect(409);
  });

  it('tanpa petugas bertugas, pengingat diarahkan ke koordinator', async () => {
    const { postA } = await guards();
    await prisma.workShift.updateMany({ data: { status: 'CANCELLED', cancelReason: 'Petugas sakit' } });
    const visitor = await prisma.visitor.create({ data: { schoolId: fx.schoolId, fullName: 'Teknisi' } });
    const v = await prisma.visit.create({
      data: { schoolId: fx.schoolId, visitorId: visitor.id, buildingId: bA, hostEmployeeId: s.teacherEmployeeId, purpose: 'Servis', plannedStart: new Date(Date.now() - 3 * HOUR), plannedEnd: new Date(Date.now() - 2 * HOUR), status: 'INSIDE', idChecked: true, checkInAt: new Date(), checkInPostId: postA, createdById: await userId(fx.emails.admin) },
    });
    await app.get(SecurityJobsService).run(fx.schoolId);
    expect(await notes(fx.emails.admin, 'visit.overdue')).toHaveLength(1);
    expect(await notes('satpam1@tes.test', 'visit.overdue')).toHaveLength(0);
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: v.id } })).overdueNotifiedAt).not.toBeNull();
  });
});

describe('R4a izin keluar siswa (E28, E29)', () => {
  it('hak jemput, persetujuan wali kelas, pelepasan di pos, penjemput tidak sesuai', async () => {
    const { admin, postA, g1, g2 } = await guards();
    await setupClass(app, fx, s); // 7A: siswa indeks 0 dan 2 (anak wali murid), wali kelas walikelas@tes.test
    const child = fx.studentIds[2]!;
    const guardian = await loginAs(app, s.guardianEmail);
    const homeroom = await loginAs(app, s.homeroomEmail);
    const teacher = await loginAs(app, fx.emails.teacher);
    const link = await prisma.studentGuardian.findFirstOrThrow({ where: { studentId: child } });
    const tomorrow = addDays(today(), 1);
    const body = { studentId: child, date: tomorrow, plannedTime: '10:00', reasonCategory: 'SICK', reasonNote: 'Demam' };

    // FR-28.6/28.9: wali dengan hak portal tetapi tanpa hak jemput bukan penjemput sah.
    expect((await guardian.get(api(`/exit-permits/pickup-options?studentId=${child}`)).expect(200)).body).toEqual([]);
    await guardian.post(api('/exit-permits')).send({ ...body, pickupGuardianId: link.guardianId }).expect(422);
    await guardian.post(api('/exit-permits')).send({ ...body, studentId: fx.studentIds[3], pickupName: 'Paman Joko', pickupRelation: 'Paman' }).expect(403);
    await homeroom.put(api(`/student-guardians/${link.id}/pickup`)).send({ canPickUp: true }).expect(403);
    await admin.put(api(`/student-guardians/${link.id}/pickup`)).send({ canPickUp: true }).expect(204);
    expect((await guardian.get(api(`/exit-permits/pickup-options?studentId=${child}`)).expect(200)).body).toEqual([expect.objectContaining({ guardianId: link.guardianId, relationship: 'Ibu' })]);
    const permit = (await guardian.post(api('/exit-permits')).send({ ...body, pickupGuardianId: link.guardianId }).expect(201)).body.id as string;
    await guardian.post(api('/exit-permits')).send({ ...body, pickupGuardianId: link.guardianId }).expect(409);
    expect(await notes(s.homeroomEmail, 'exit_permit.submitted')).toHaveLength(1);

    // FR-28.3: hanya wali kelas rombel siswa atau admin yang memutuskan.
    expect((await teacher.get(api('/exit-permits')).expect(200)).body).toEqual([]);
    await teacher.post(api(`/exit-permits/${permit}/decision`)).send({ decision: 'APPROVE', version: 1 }).expect(403);
    await guardian.post(api(`/exit-permits/${permit}/decision`)).send({ decision: 'APPROVE', version: 1 }).expect(403);
    const listed = (await homeroom.get(api('/exit-permits')).expect(200)).body;
    expect(listed).toEqual([expect.objectContaining({ id: permit, status: 'SUBMITTED', canDecide: true, requestedBy: expect.objectContaining({ byGuardian: true }) })]);

    // Kriteria 3: pelepasan ditolak bila izin belum disetujui.
    await prisma.studentExitPermit.update({ where: { id: permit }, data: { permitDate: d(today()), plannedTime: '23:59' } });
    await g1.post(api(`/security/exit-permits/${permit}/release`)).send({ postId: postA, pickupDescription: 'Ibu, KTP dicek', pickupVerified: true }).expect(409);
    await homeroom.post(api(`/exit-permits/${permit}/decision`)).send({ decision: 'REJECT', version: 1 }).expect(422);
    await homeroom.post(api(`/exit-permits/${permit}/decision`)).send({ decision: 'APPROVE', version: 9 }).expect(409);
    await homeroom.post(api(`/exit-permits/${permit}/decision`)).send({ decision: 'APPROVE', version: 1 }).expect(204);
    expect(await notes(s.guardianEmail, 'exit_permit.decided')).toHaveLength(1);
    // FR-29.1: petugas bertugas mendapat izin hari ini; petugas yang belum bertugas tidak.
    expect(await notes('satpam1@tes.test', 'exit_permit.approved')).toHaveLength(1);
    expect(await notes('satpam2@tes.test', 'exit_permit.approved')).toHaveLength(0);

    // FR-28.5: penjemput tidak sesuai → perlu tinjauan, koordinator dan wali kelas diberi tahu, pelepasan berhenti.
    await g2.post(api(`/security/exit-permits/${permit}/mismatch`)).send({ postId: postA, note: 'Tetangga datang' }).expect(403);
    await g1.post(api(`/security/exit-permits/${permit}/mismatch`)).send({ postId: postA, note: 'Yang datang tetangga, bukan ibu' }).expect(204);
    expect(await notes(fx.emails.admin, 'exit_permit.mismatch')).toHaveLength(1);
    expect(await notes(s.homeroomEmail, 'exit_permit.mismatch')).toHaveLength(1);
    await g1.post(api(`/security/exit-permits/${permit}/release`)).send({ postId: postA, pickupDescription: 'Tetangga', pickupVerified: true }).expect(409);
    // Wali tidak melihat catatan internal petugas (FR-28.7).
    expect((await guardian.get(api('/exit-permits')).expect(200)).body[0]).toMatchObject({ status: 'NEEDS_REVIEW', reviewNote: null });
    expect((await homeroom.get(api('/exit-permits')).expect(200)).body[0].reviewNote).toContain('tetangga');

    // Penyetuju memperbarui penjemput lalu menyetujui ulang.
    await homeroom.post(api(`/exit-permits/${permit}/decision`)).send({ decision: 'APPROVE', version: 3, pickupName: 'Sari Tetangga', pickupRelation: 'Tetangga' }).expect(204);
    expect(await prisma.studentExitPermit.findUniqueOrThrow({ where: { id: permit } })).toMatchObject({ status: 'APPROVED', pickupGuardianId: null, pickupName: 'Sari Tetangga' });

    // FR-28.4: pelepasan oleh petugas bertugas dengan penjemput diperiksa; tidak dua kali.
    await g2.post(api(`/security/exit-permits/${permit}/release`)).send({ postId: postA, pickupDescription: 'Sari, KTP dicek', pickupVerified: true }).expect(403);
    await g1.post(api(`/security/exit-permits/${permit}/release`)).send({ postId: postA, pickupDescription: 'Sari, KTP dicek' }).expect(422);
    await g1.post(api(`/security/exit-permits/${permit}/release`)).send({ postId: postA, pickupDescription: 'Sari, KTP dicek', pickupVerified: true }).expect(204);
    await g1.post(api(`/security/exit-permits/${permit}/release`)).send({ postId: postA, pickupDescription: 'Sari, KTP dicek', pickupVerified: true }).expect(409);
    expect(await notes(s.guardianEmail, 'exit_permit.released')).toHaveLength(1);
    const seen = (await guardian.get(api('/exit-permits')).expect(200)).body[0];
    expect(seen).toMatchObject({ status: 'RELEASED', release: { post: 'Pos A (Gedung A)', by: null, pickupDescription: null } });
    expect((await loginAs(app, s.studentEmail).then((a) => a.get(api('/exit-permits')).expect(200))).body[0]).toMatchObject({ id: permit, status: 'RELEASED', canDecide: false });
  });

  it('pengaju tidak memutuskan pengajuannya sendiri; izin lewat hari kedaluwarsa', async () => {
    await guards();
    await setupClass(app, fx, s);
    const homeroom = await loginAs(app, s.homeroomEmail);
    const admin = await loginAs(app, fx.emails.admin);
    const own = (await homeroom.post(api('/exit-permits')).send({ studentId: fx.studentIds[0], date: addDays(today(), 1), plannedTime: '09:00', reasonCategory: 'FAMILY', pickupName: 'Budi Ayah', pickupRelation: 'Ayah' }).expect(201)).body.id;
    await homeroom.post(api(`/exit-permits/${own}/decision`)).send({ decision: 'APPROVE', version: 1 }).expect(403);
    expect(await notes(fx.emails.admin, 'exit_permit.submitted')).toHaveLength(1);
    expect((await admin.get(api('/exit-permits')).expect(200)).body[0]).toMatchObject({ id: own, canDecide: true });
    await homeroom.post(api('/exit-permits')).send({ studentId: fx.studentIds[1], date: addDays(today(), 1), plannedTime: '09:00', reasonCategory: 'FAMILY', pickupName: 'Budi Ayah', pickupRelation: 'Ayah' }).expect(403);

    await prisma.studentExitPermit.update({ where: { id: own }, data: { permitDate: d(addDays(today(), -1)) } });
    expect((await app.get(SecurityJobsService).run(fx.schoolId)).expiredPermits).toBe(1);
    expect((await prisma.studentExitPermit.findUniqueOrThrow({ where: { id: own } })).status).toBe('EXPIRED');
    await admin.post(api(`/exit-permits/${own}/decision`)).send({ decision: 'APPROVE', version: 2 }).expect(409);
  });
});
