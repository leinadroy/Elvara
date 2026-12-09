import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { addDays } from '../src/common/school-time.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { FinanceJobsService } from '../src/finance/finance-jobs.service.js';
import { discountFor } from '../src/finance/finance.service.js';
import { parseAmount, parseDate, parseStatement } from '../src/finance/reconciliation.service.js';
import { createApp, createPrisma, loginAs, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, setupClass, today, type School } from './school-fixture.js';

vi.setConfig({ testTimeout: 180_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let s: School;
const userId = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
const notes = async (email: string, eventType: string) => prisma.notification.findMany({ where: { recipientId: await userId(email), event: { eventType } } });
let keySeq = 0;
const key = () => `kunci-tes-${++keySeq}-${Date.now()}`;
const month = () => today().slice(0, 7);

beforeAll(async () => {
  prisma = createPrisma();
  app = await createApp();
});
beforeEach(async () => {
  await resetDb(prisma);
  fx = await seedFixture(prisma);
  s = await seedSchool(prisma, fx);
  await createUser(prisma, fx, 'Kepala Sekolah', 'kepsek@tes.test', 'MANAGEMENT', 'employee');
  await createUser(prisma, fx, 'Bendahara', 'bendahara@tes.test', 'STAFF', 'employee');
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

/** Rombel 7A berisi siswa indeks 0 dan 2 (anak walimurid), jenis biaya SPP, dan rencana SPP bulanan Rp300.000. */
async function financeSetup() {
  await setupClass(app, fx, s);
  const staff = await loginAs(app, 'bendahara@tes.test');
  const kepsek = await loginAs(app, 'kepsek@tes.test');
  const feeItemId = (await staff.post(api('/finance/fee-items')).send({ code: 'spp', name: 'SPP', category: 'TUITION' }).expect(201)).body.id as string;
  const planId = (await staff.post(api('/finance/fee-plans')).send({ name: 'SPP Tes', feeItemId, academicYearId: s.yearId, frequency: 'MONTHLY', amount: 300000, gradeLevelIds: [] }).expect(201)).body.id as string;
  return { staff, kepsek, feeItemId, planId };
}

const openFinance = (studentId: string) => prisma.studentGuardian.updateMany({ where: { studentId }, data: { canViewFinance: true } });

async function publish(staff: Awaited<ReturnType<typeof loginAs>>, planId: string, dueDate = addDays(today(), 10)) {
  const body = { planId, period: month(), dueDate };
  const pv = (await staff.post(api('/finance/billing/preview')).send(body).expect(200)).body;
  await staff.post(api('/finance/billing/publish')).send({ ...body, expectedCount: pv.rows.length }).expect(201);
  return pv;
}

async function invoiceOf(studentId: string) {
  return prisma.invoice.findFirstOrThrow({ where: { studentId, status: { not: 'CANCELLED' } }, orderBy: { issuedAt: 'desc' } });
}

describe('R3c perhitungan (unit)', () => {
  it('potongan: persen dijumlah lalu nominal, tidak melebihi nilai baris', () => {
    expect(discountFor(300000, [{ kind: 'PERCENT', value: 50 }])).toBe(150000);
    expect(discountFor(300000, [{ kind: 'PERCENT', value: 70 }, { kind: 'PERCENT', value: 50 }])).toBe(300000);
    expect(discountFor(300000, [{ kind: 'PERCENT', value: 10 }, { kind: 'FIXED', value: 20000 }])).toBe(50000);
    expect(discountFor(100000, [{ kind: 'FIXED', value: 250000 }])).toBe(100000);
  });

  it('membaca nominal, tanggal, dan mutasi CSV', () => {
    expect(parseAmount('1.250.000,00')).toBe(1250000);
    expect(parseAmount('1,250,000.00')).toBe(1250000);
    expect(parseAmount('Rp 250000')).toBe(250000);
    expect(parseAmount('12.345,50')).toBeNull();
    expect(parseDate('08/12/2026')).toBe('2026-12-08');
    expect(parseDate('2026-12-08')).toBe('2026-12-08');
    const r = parseStatement('Tanggal;Keterangan;Debit;Kredit;Referensi\n01/12/2026;TRF ANDI;;300.000,00;REF1\n02/12/2026;BIAYA ADM;5.000,00;;\nxx;RUSAK;;1.000,00;\n');
    expect(r.lines).toEqual([{ line: 2, date: '2026-12-01', description: 'TRF ANDI', amount: 300000, ref: 'REF1' }]);
    expect(r.debits).toBe(1);
    expect(r.errors).toEqual([{ line: 4, message: 'Tanggal tidak terbaca.' }]);
  });
});

describe('R3c tagihan dan pembayaran (E43, E44, E46)', () => {
  it('menerbitkan tagihan massal dengan keringanan, menolak tagihan ganda, dan mencatat pembayaran parsial serta saldo', async () => {
    const { staff, kepsek, planId } = await financeSetup();
    const [a, b] = [fx.studentIds[0]!, fx.studentIds[2]!];
    await openFinance(b);

    // Keringanan 50% untuk siswa b: diajukan bendahara, disetujui kepala sekolah.
    const disc = (await staff.post(api('/finance/discounts')).send({ studentId: b, kind: 'PERCENT', value: 50, validFrom: addDays(today(), -60), reason: 'Keringanan ekonomi keluarga' }).expect(201)).body.id;
    await staff.post(api(`/finance/approvals/discount/${disc}`)).send({ decision: 'APPROVE' }).expect(403);
    await kepsek.post(api(`/finance/approvals/discount/${disc}`)).send({ decision: 'REJECT' }).expect(422);
    await kepsek.post(api(`/finance/approvals/discount/${disc}`)).send({ decision: 'APPROVE' }).expect(204);

    const pv = await publish(staff, planId);
    const byId = (x: [string, number], y: [string, number]) => x[0].localeCompare(y[0]);
    expect(pv.rows.map((r: { id: string; net: number }): [string, number] => [r.id, r.net]).sort(byId)).toEqual(([[a, 300000], [b, 150000]] as [string, number][]).sort(byId));
    // Terbit kedua untuk periode yang sama tidak membuat tagihan baru.
    const again = (await staff.post(api('/finance/billing/preview')).send({ planId, period: month(), dueDate: addDays(today(), 10) }).expect(200)).body;
    expect(again.rows).toHaveLength(0);
    expect(again.skipped.map((x: { reason: string }) => x.reason)).toEqual(['ALREADY_BILLED', 'ALREADY_BILLED']);
    await staff.post(api('/finance/billing/publish')).send({ planId, period: month(), dueDate: addDays(today(), 10), expectedCount: 2 }).expect(409);
    expect(await notes(s.guardianEmail, 'finance.invoice_issued')).toHaveLength(1);

    // Pembayaran parsial, lalu lebih bayar menjadi saldo.
    const inv = await invoiceOf(a);
    const k = key();
    const p1 = (await staff.post(api('/finance/payments')).send({ studentId: a, channel: 'CASH', amount: 100000, paidOn: today(), idempotencyKey: k }).expect(201)).body;
    const dup = (await staff.post(api('/finance/payments')).send({ studentId: a, channel: 'CASH', amount: 100000, paidOn: today(), idempotencyKey: k }).expect(201)).body;
    expect(dup.id).toBe(p1.id);
    expect(p1.number).toMatch(/^KW-\d{4}-00001$/);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('PARTIAL');
    await staff.post(api('/finance/payments')).send({ studentId: a, channel: 'BANK_TRANSFER', amount: 250000, paidOn: today(), idempotencyKey: key() }).expect(422);
    await staff.post(api('/finance/payments')).send({ studentId: a, channel: 'BANK_TRANSFER', amount: 250000, paidOn: today(), externalRef: 'REF-A1', idempotencyKey: key() }).expect(201);
    const acc = (await staff.get(api(`/finance/students/${a}`)).expect(200)).body;
    expect(acc.outstanding).toBe(0);
    expect(acc.credit).toBe(50000);

    // Tagihan satuan berikutnya langsung memakai saldo.
    const { feeItemId } = (await prisma.invoiceLine.findFirstOrThrow({ where: { invoiceId: inv.id } }));
    const single = (await staff.post(api('/finance/invoices')).send({ studentId: a, feeItemId, description: 'Seragam olahraga', amount: 80000, dueDate: addDays(today(), 14) }).expect(201)).body;
    const sv = (await staff.get(api(`/finance/invoices/${single.id}`)).expect(200)).body;
    expect([sv.paid, sv.balance, sv.status]).toEqual([50000, 30000, 'PARTIAL']);

    // Guru tidak punya akses keuangan.
    const guru = await loginAs(app, fx.emails.teacher);
    await guru.get(api('/finance/invoices')).expect(403);
    const csv = await staff.get(api('/finance/invoices/export')).expect(200);
    expect(csv.text).toContain('Nomor,NIS');
  });

  it('wali mengonfirmasi transfer, tata usaha memverifikasi, dan kuitansi hanya untuk yang berhak', async () => {
    const { staff, planId } = await financeSetup();
    const b = fx.studentIds[2]!;
    await publish(staff, planId);
    const wali = await loginAs(app, s.guardianEmail);
    // Belum dibuka untuk wali.
    await wali.get(api(`/finance/portal?studentId=${b}`)).expect(403);
    await openFinance(b);
    const portal = (await wali.get(api(`/finance/portal?studentId=${b}`)).expect(200)).body;
    expect(portal.outstanding).toBe(300000);
    const invoiceId = portal.invoices[0].id;
    await wali.get(api(`/finance/portal/invoices/${invoiceId}`)).expect(200);
    await wali.post(api('/finance/portal/transfers')).send({ studentId: fx.studentIds[0], amount: 300000, paidOn: today(), payerName: 'Ibu Wali', idempotencyKey: key() }).expect(403);
    const t = (await wali.post(api('/finance/portal/transfers')).send({ studentId: b, invoiceId, amount: 300000, paidOn: today(), payerName: 'Ibu Wali', externalRef: 'TRF-77', idempotencyKey: key() }).expect(201)).body;
    await wali.post(api(`/finance/payments/${t.id}/proof`)).attach('file', Buffer.from('%PDF-1.4 bukti'), { filename: 'bukti.pdf', contentType: 'application/pdf' }).expect(204);
    expect(await notes('bendahara@tes.test', 'finance.transfer_submitted')).toHaveLength(1);
    // Menunggu verifikasi: belum dihitung sebagai dana diterima.
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).paid).toBe(0);
    await wali.get(api(`/finance/payments/${t.id}/receipt`)).expect(409);
    await staff.get(api(`/finance/payments/${t.id}/proof`)).expect(200);

    await staff.post(api(`/finance/payments/${t.id}/verify`)).expect(204);
    await staff.post(api(`/finance/payments/${t.id}/verify`)).expect(409);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).status).toBe('PAID');
    const receipt = (await wali.get(api(`/finance/payments/${t.id}/receipt`)).expect(200)).body;
    expect(receipt.allocations).toHaveLength(1);
    expect(await notes(s.guardianEmail, 'finance.payment_confirmed')).toHaveLength(1);

    // Siswa lain dan wali tanpa hubungan tidak dapat melihat kuitansi.
    const siswa2 = await loginAs(app, s.otherStudentEmail);
    await siswa2.get(api(`/finance/payments/${t.id}/receipt`)).expect(404);

    // Penolakan konfirmasi lain.
    const t2 = (await wali.post(api('/finance/portal/transfers')).send({ studentId: b, amount: 50000, paidOn: today(), payerName: 'Ibu Wali', idempotencyKey: key() }).expect(201)).body;
    await staff.post(api(`/finance/payments/${t2.id}/reject`)).send({ reason: 'Dana tidak ditemukan di mutasi' }).expect(204);
    expect(await notes(s.guardianEmail, 'finance.payment_rejected')).toHaveLength(1);
  });
});

describe('R3c persetujuan, refund, dan pembatalan (E45, E46, E47)', () => {
  it('pembatalan tagihan membuat saldo, refund dari saldo, dan pembatalan pembayaran mengembalikan sisa tagihan', async () => {
    const { staff, kepsek, planId } = await financeSetup();
    const a = fx.studentIds[0]!;
    await publish(staff, planId);
    const inv = await invoiceOf(a);
    const pay = (await staff.post(api('/finance/payments')).send({ studentId: a, channel: 'CASH', amount: 300000, paidOn: today(), idempotencyKey: key() }).expect(201)).body;

    // Pengurangan melebihi sisa ditolak; pembatalan butuh persetujuan.
    await staff.post(api(`/finance/invoices/${inv.id}/adjustments`)).send({ kind: 'REDUCTION', amount: 10000, reason: 'Salah tagih' }).expect(422);
    const adj = (await staff.post(api(`/finance/invoices/${inv.id}/adjustments`)).send({ kind: 'CANCELLATION', reason: 'Siswa pindah sekolah' }).expect(201)).body.id;
    await staff.post(api(`/finance/invoices/${inv.id}/adjustments`)).send({ kind: 'CANCELLATION', reason: 'Dobel' }).expect(409);
    const queue = (await kepsek.get(api('/finance/approvals')).expect(200)).body;
    expect(queue.adjustments).toHaveLength(1);
    await kepsek.post(api(`/finance/approvals/adjustment/${adj}`)).send({ decision: 'APPROVE' }).expect(204);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('CANCELLED');
    expect((await staff.get(api(`/finance/students/${a}`)).expect(200)).body.credit).toBe(300000);
    // Periode itu dapat ditagih ulang.
    const pv = (await staff.post(api('/finance/billing/preview')).send({ planId, period: month(), dueDate: addDays(today(), 10) }).expect(200)).body;
    expect(pv.rows.map((r: { id: string }) => r.id)).toEqual([a]);

    // Refund dari saldo.
    await staff.post(api('/finance/refunds')).send({ paymentId: pay.id, amount: 400000, method: 'CASH', reason: 'Pengembalian dana pindah' }).expect(422);
    const ref = (await staff.post(api('/finance/refunds')).send({ paymentId: pay.id, amount: 100000, method: 'CASH', reason: 'Pengembalian dana pindah' }).expect(201)).body.id;
    await staff.post(api(`/finance/refunds/${ref}/paid`)).send({ paidOn: today() }).expect(409);
    await kepsek.post(api(`/finance/approvals/refund/${ref}`)).send({ decision: 'APPROVE' }).expect(204);
    await staff.post(api(`/finance/refunds/${ref}/paid`)).send({ paidOn: today(), paidRef: 'KAS-1' }).expect(204);
    expect((await staff.get(api(`/finance/students/${a}`)).expect(200)).body.credit).toBe(200000);
    // Pembayaran yang punya refund tidak dapat dibatalkan.
    await staff.post(api(`/finance/payments/${pay.id}/void-request`)).send({ reason: 'Salah siswa' }).expect(409);

    // Pembatalan pembayaran lain: tagihan kembali belum lunas.
    await publish(staff, planId);
    const inv2 = await invoiceOf(a);
    expect(inv2.status).toBe('PARTIAL');
    const p2 = (await staff.post(api('/finance/payments')).send({ studentId: a, channel: 'CASH', amount: 100000, paidOn: today(), idempotencyKey: key() }).expect(201)).body;
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv2.id } })).status).toBe('PAID');
    await staff.post(api(`/finance/payments/${p2.id}/void-request`)).send({ reason: 'Dicatat dua kali' }).expect(204);
    await kepsek.post(api(`/finance/approvals/void/${p2.id}`)).send({ decision: 'APPROVE' }).expect(204);
    const after = await prisma.invoice.findUniqueOrThrow({ where: { id: inv2.id } });
    expect([after.status, after.paid]).toEqual(['PARTIAL', 200000]);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: p2.id } })).status).toBe('VOIDED');
  });

  it('peminta tidak dapat memutuskan pengajuannya sendiri', async () => {
    const { feeItemId } = await financeSetup();
    // Satu akun dengan peran ganda: Staf TU dan kepala sekolah.
    const u = await prisma.user.findUniqueOrThrow({ where: { email: 'kepsek@tes.test' } });
    await prisma.userRole.create({ data: { userId: u.id, role: 'STAFF', schoolId: fx.schoolId } });
    const asStaff = await loginAs(app, 'kepsek@tes.test');
    await asStaff.post(api('/auth/active-role')).send({ role: 'STAFF' }).expect(204);
    const id = (await asStaff.post(api('/finance/discounts')).send({ studentId: fx.studentIds[0], feeItemId, kind: 'FIXED', value: 50000, validFrom: today(), reason: 'Prestasi olahraga' }).expect(201)).body.id;
    const asHead = await loginAs(app, 'kepsek@tes.test');
    await asHead.post(api('/auth/active-role')).send({ role: 'MANAGEMENT' }).expect(204);
    await asHead.post(api(`/finance/approvals/discount/${id}`)).send({ decision: 'APPROVE' }).expect(403);
  });
});

describe('R3c rekonsiliasi, tutup periode, pengingat, laporan (E47, E48)', () => {
  it('mencocokkan mutasi otomatis, membuat pembayaran dari mutasi, dan melewati baris yang sudah diimpor', async () => {
    const { staff, planId } = await financeSetup();
    const [a, b] = [fx.studentIds[0]!, fx.studentIds[2]!];
    await publish(staff, planId);
    const p = (await staff.post(api('/finance/payments')).send({ studentId: a, channel: 'BANK_TRANSFER', amount: 300000, paidOn: today(), externalRef: 'REF-OK', idempotencyKey: key() }).expect(201)).body;
    const [dd, mm, yyyy] = [today().slice(8, 10), today().slice(5, 7), today().slice(0, 4)];
    const csv = `Tanggal;Keterangan;Kredit;Referensi\n${dd}/${mm}/${yyyy};TRF SISWA A;300.000,00;REF-OK\n${dd}/${mm}/${yyyy};TRF TANPA KONFIRMASI;300.000,00;REF-X\n`;
    const r1 = (await staff.post(api('/finance/reconciliation/import')).send({ fileName: 'mutasi.csv', csv }).expect(201)).body;
    expect([r1.imported, r1.matched, r1.unmatched]).toEqual([2, 1, 1]);
    const r2 = (await staff.post(api('/finance/reconciliation/import')).send({ fileName: 'mutasi.csv', csv }).expect(201)).body;
    expect([r2.imported, r2.skippedDuplicate]).toEqual([0, 2]);
    expect(await prisma.reconciliationMatch.count({ where: { paymentId: p.id, status: 'MATCHED' } })).toBe(1);

    const list = (await staff.get(api('/finance/reconciliation')).expect(200)).body;
    expect(list.rows).toHaveLength(1);
    const row = list.rows[0];
    await staff.post(api(`/finance/reconciliation/${row.id}/decision`)).send({ action: 'IGNORE' }).expect(422);
    await staff.post(api(`/finance/reconciliation/${row.id}/decision`)).send({ action: 'CREATE', studentId: b }).expect(204);
    const inv = await invoiceOf(b);
    expect(inv.status).toBe('PAID');
    const created = await prisma.payment.findFirstOrThrow({ where: { studentId: b } });
    expect([created.source, created.status, created.externalRef]).toEqual(['STATEMENT', 'CONFIRMED', 'REF-X']);
  });

  it('periode tertutup menolak pembayaran bertanggal di dalamnya; pengingat dikirim sekali; laporan berisi definisi', async () => {
    const { staff, kepsek, planId } = await financeSetup();
    const b = fx.studentIds[2]!;
    await openFinance(b);
    const prev = addDays(`${month()}-01`, -1);
    await kepsek.post(api('/finance/periods')).send({ period: month() }).expect(422);
    await staff.post(api('/finance/periods')).send({ period: prev.slice(0, 7) }).expect(403);
    await kepsek.post(api('/finance/periods')).send({ period: prev.slice(0, 7) }).expect(204);
    await kepsek.post(api('/finance/periods')).send({ period: prev.slice(0, 7) }).expect(409);
    await staff.post(api('/finance/payments')).send({ studentId: b, channel: 'CASH', amount: 1000, paidOn: prev, idempotencyKey: key() }).expect(409);

    await publish(staff, planId, addDays(today(), 2));
    const jobs = app.get(FinanceJobsService);
    expect((await jobs.run(fx.schoolId)).reminders).toBe(1);
    expect((await jobs.run(fx.schoolId)).reminders).toBe(0);
    expect(await notes(s.guardianEmail, 'finance.reminder')).toHaveLength(1);

    const rep = (await kepsek.get(api('/finance/reports')).expect(200)).body;
    expect(rep.figures.find((f: { key: string }) => f.key === 'outstanding').value).toBe(600000);
    expect(rep.figures.every((f: { definition: string }) => f.definition.length > 10)).toBe(true);
    const dash = (await kepsek.get(api('/dashboard/summary')).expect(200)).body;
    expect(dash.metrics.find((m: { key: string }) => m.key === 'finance_outstanding').value).toBe(600000);
  });
});
