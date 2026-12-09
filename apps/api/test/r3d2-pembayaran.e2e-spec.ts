import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { hashPassword } from '../src/auth/crypto.js';
import { addDays, isoDayOfWeek } from '../src/common/school-time.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { CanteenService } from '../src/canteen/canteen.service.js';
import { createApp, createPrisma, loginAs, PASSWORD, resetDb, seedFixture, type Fixture } from './helpers.js';
import { api, createUser, seedSchool, today, type School } from './school-fixture.js';

// R3d-2 (PRD R3d bagian 5, ADR 0014): tagihan antar-jemput, saldo kantin prabayar, refund/pembatalan, setoran kios.

vi.setConfig({ testTimeout: 180_000 });

let app: INestApplication<App>;
let prisma: PrismaClient;
let fx: Fixture;
let s: School;
/** Pesanan kantin hanya pada hari sekolah; bagian yang bergantung padanya dilewati di akhir pekan. */
const schoolDay = isoDayOfWeek(today()) <= 5;
const d = (x: string) => new Date(`${x}T00:00:00.000Z`);
const month = () => today().slice(0, 7);
const userId = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
const notes = async (email: string, eventType: string) => prisma.notification.findMany({ where: { recipientId: await userId(email), event: { eventType } } });
let keySeq = 0;
const key = () => `kunci-r3d2-${++keySeq}-${Date.now()}`;
const balance = async (studentId: string) => (await prisma.canteenWallet.findUnique({ where: { studentId } }))?.balance ?? 0;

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

const openFinance = (studentId: string, on = true) => prisma.studentGuardian.updateMany({ where: { studentId }, data: { canViewFinance: on } });

describe('R3d-2 tagihan antar-jemput (FR-42.1–42.2)', () => {
  it('tarif per arah, aktif minimal satu hari sekolah, keringanan, tagihan ganda ditolak, dan tagih ulang setelah dibatalkan', async () => {
    const admin = await loginAs(app, fx.emails.admin);
    const staff = await loginAs(app, 'bendahara@tes.test');
    const kepsek = await loginAs(app, 'kepsek@tes.test');
    const [a, b, c, w] = [fx.studentIds[2]!, fx.studentIds[3]!, fx.studentIds[0]!, fx.studentIds[1]!];
    await openFinance(a);

    // FR-42.1: tarif diisi koordinator transportasi; tarif tidak valid ditolak; wali melihat tarif saat mendaftar.
    await admin.post(api('/transport/routes')).send({ code: 'RX', name: 'Rute Salah', feeRoundTrip: -5 }).expect(422);
    const r1 = (await admin.post(api('/transport/routes')).send({ code: 'R1', name: 'Rute Timur', feeRoundTrip: 450000, feeOneWay: '275000' }).expect(201)).body.id as string;
    const r2 = (await admin.post(api('/transport/routes')).send({ code: 'R2', name: 'Rute Barat' }).expect(201)).body.id as string;
    const stop = (await admin.post(api('/transport/stops')).send({ name: 'Halte Melati' }).expect(201)).body.id as string;
    for (const r of [r1, r2]) await admin.post(api(`/transport/routes/${r}/versions`)).send({ effectiveFrom: today(), stops: [{ stopId: stop, morningTime: '06:30', afternoonTime: '14:30' }] }).expect(201);
    const opts = (await loginAs(app, s.guardianEmail).then((g) => g.get(api('/transport/options')).expect(200))).body;
    expect(opts.routes.find((r: { id: string }) => r.id === r1)).toMatchObject({ feeRoundTrip: 450000, feeOneWay: 275000 });

    // Pendaftaran: a pulang-pergi R1, b pagi saja R1 (mulai akhir bulan), c R2 tanpa tarif,
    // w hanya Sabtu–Minggu (tidak ada hari sekolah), dan pendaftaran b lama yang berakhir bulan lalu.
    const adminId = await userId(fx.emails.admin);
    const start = `${month()}-01`;
    const enroll = (studentId: string, routeId: string, direction: 'BOTH' | 'MORNING', weekdays: number[], startDate: string, status: 'ACCEPTED' | 'ENDED' = 'ACCEPTED', endDate: string | null = null) =>
      prisma.transportEnrollment.create({ data: { schoolId: fx.schoolId, studentId, routeId, direction, weekdays, startDate: d(startDate), endDate: endDate ? d(endDate) : null, status, appliedById: adminId, pickupStopId: stop } });
    await enroll(a, r1, 'BOTH', [1, 2, 3, 4, 5], start);
    const lastWeekday = (() => {
      let x = addDays(`${addDays(start, 40).slice(0, 7)}-01`, -1);
      while (isoDayOfWeek(x) > 5) x = addDays(x, -1);
      return x;
    })();
    await enroll(b, r1, 'MORNING', [1, 2, 3, 4, 5], lastWeekday);
    await enroll(b, r2, 'BOTH', [1, 2, 3, 4, 5], addDays(start, -60), 'ENDED', addDays(start, -1));
    await enroll(c, r2, 'BOTH', [1, 2, 3, 4, 5], start);
    await enroll(w, r1, 'BOTH', [6, 7], start);

    const spp = (await staff.post(api('/finance/fee-items')).send({ code: 'SPP', name: 'SPP', category: 'TUITION' }).expect(201)).body.id as string;
    const antar = (await staff.post(api('/finance/fee-items')).send({ code: 'ANTAR', name: 'Antar-jemput', category: 'TRANSPORT' }).expect(201)).body.id as string;
    const body = { feeItemId: antar, period: month(), dueDate: addDays(today(), 10) };
    await staff.post(api('/finance/transport-billing/preview')).send({ ...body, feeItemId: spp }).expect(422);
    await (await loginAs(app, fx.emails.teacher)).post(api('/finance/transport-billing/preview')).send(body).expect(403);

    // Keringanan 20% untuk a pada jenis biaya antar-jemput.
    const disc = (await staff.post(api('/finance/discounts')).send({ studentId: a, feeItemId: antar, kind: 'PERCENT', value: 20, validFrom: addDays(start, -1), reason: 'Saudara kandung ikut antar-jemput' }).expect(201)).body.id;
    await kepsek.post(api(`/finance/approvals/discount/${disc}`)).send({ decision: 'APPROVE' }).expect(204);

    const pv = (await staff.post(api('/finance/transport-billing/preview')).send(body).expect(200)).body;
    const rows = Object.fromEntries(pv.rows.map((r: { id: string; gross: number; net: number; direction: string }) => [r.id, r]));
    expect(Object.keys(rows).sort((x, y) => x.localeCompare(y))).toEqual([a, b].sort((x, y) => x.localeCompare(y)));
    expect(rows[a]).toMatchObject({ gross: 450000, net: 360000, direction: 'BOTH' });
    expect(rows[b]).toMatchObject({ gross: 275000, net: 275000, direction: 'MORNING' });
    expect(pv.skipped).toEqual([expect.objectContaining({ id: c, reason: 'NO_TARIFF' })]);
    expect(pv.totals).toMatchObject({ count: 2, amount: 635000, discount: 90000 });

    await staff.post(api('/finance/transport-billing/publish')).send({ ...body, expectedCount: 3 }).expect(409);
    const pub = (await staff.post(api('/finance/transport-billing/publish')).send({ ...body, expectedCount: 2 }).expect(201)).body;
    expect(pub).toMatchObject({ created: 2, total: 635000 });
    const invA = await prisma.invoice.findFirstOrThrow({ where: { studentId: a }, include: { lines: true, transportCharge: true } });
    expect(invA).toMatchObject({ total: 360000, period: month(), status: 'ISSUED' });
    expect(invA.lines[0]).toMatchObject({ feeItemId: antar, unitPrice: 450000, discount: 90000, lineTotal: 360000 });
    expect(invA.transportCharge).toMatchObject({ routeId: r1, direction: 'BOTH', amount: 360000 });
    expect(await notes(s.guardianEmail, 'finance.invoice_issued')).toHaveLength(1);
    const batches = (await staff.get(api('/finance/billing/batches')).expect(200)).body;
    expect(batches[0]).toMatchObject({ plan: null, label: 'Antar-jemput (Antar-jemput)', invoiceCount: 2 });

    // Bulan yang sama tidak ditagih dua kali.
    const again = (await staff.post(api('/finance/transport-billing/preview')).send(body).expect(200)).body;
    expect(again.rows).toHaveLength(0);
    expect(again.skipped.filter((x: { reason: string }) => x.reason === 'ALREADY_BILLED')).toHaveLength(2);

    // Tagihan a dibatalkan (disetujui kepala sekolah) → bulan itu dapat ditagih ulang.
    const adj = (await staff.post(api(`/finance/invoices/${invA.id}/adjustments`)).send({ kind: 'CANCELLATION', reason: 'Salah arah, seharusnya pagi saja' }).expect(201)).body.id;
    await kepsek.post(api(`/finance/approvals/adjustment/${adj}`)).send({ decision: 'APPROVE' }).expect(204);
    expect(await prisma.transportCharge.count({ where: { studentId: a } })).toBe(0);
    const third = (await staff.post(api('/finance/transport-billing/preview')).send(body).expect(200)).body;
    expect(third.rows.map((r: { id: string }) => r.id)).toEqual([a]);
  });
});

/** Dua kios, dua jendela yang masih buka, menu Rp12.000 (kios A) dan Rp4.000 (kios B), dan akun kios. */
async function canteenSetup() {
  const admin = await loginAs(app, fx.emails.admin);
  const tenant = (code: string, name: string) => ({ name, code, location: 'Kantin utama', contractFrom: addDays(today(), -30), contractUntil: null, isActive: true });
  const tA = (await admin.post(api('/canteen/tenants')).send(tenant('A', 'Kios Bu Ani')).expect(201)).body.id as string;
  const tB = (await admin.post(api('/canteen/tenants')).send(tenant('B', 'Kios Pak Budi')).expect(201)).body.id as string;
  const w1 = (await admin.post(api('/canteen/windows')).send({ name: 'Istirahat 1', orderCutoff: '23:57', pickupStart: '23:58', pickupEnd: '23:59' }).expect(201)).body.id as string;
  const w2 = (await admin.post(api('/canteen/windows')).send({ name: 'Istirahat 2', orderCutoff: '23:57', pickupStart: '23:58', pickupEnd: '23:59' }).expect(201)).body.id as string;
  const nasi = (await admin.post(api('/canteen/items')).send({ tenantId: tA, name: 'Nasi Goreng', category: 'FOOD', allergens: [], price: 12000 }).expect(201)).body.id as string;
  const es = (await admin.post(api('/canteen/items')).send({ tenantId: tB, name: 'Es Teh', category: 'DRINK', allergens: [], price: 4000 }).expect(201)).body.id as string;
  const kios = async (tenantId: string, email: string) => {
    const person = await prisma.person.create({ data: { schoolId: fx.schoolId, fullName: `Pengelola ${email}`, email } });
    await prisma.user.create({ data: { email, passwordHash: await hashPassword(PASSWORD), personId: person.id, roles: { create: { role: 'CANTEEN', schoolId: fx.schoolId } } } });
    await prisma.canteenTenantMember.create({ data: { tenantId, personId: person.id, createdById: await userId(fx.emails.admin) } });
    return loginAs(app, email);
  };
  return { tA, tB, w1, w2, nasi, es, kA: await kios(tA, 'kiosa@tes.test'), kB: await kios(tB, 'kiosb@tes.test') };
}

describe('R3d-2 saldo kantin (FR-42.3–42.8)', () => {
  it('isi saldo lewat transfer dan tunai, tidak dipakai untuk tagihan, refund dan pembatalan lewat kepala sekolah', async () => {
    const staff = await loginAs(app, 'bendahara@tes.test');
    const kepsek = await loginAs(app, 'kepsek@tes.test');
    const guardian = await loginAs(app, s.guardianEmail);
    const sid = fx.studentIds[2]!;

    // Wali tanpa akses keuangan tidak dapat mengisi saldo atau melihatnya.
    const topup = { studentId: sid, amount: 30000, paidOn: today(), payerName: 'Wali Murid', purpose: 'CANTEEN_TOPUP' };
    await guardian.post(api('/finance/portal/transfers')).send({ ...topup, idempotencyKey: key() }).expect(403);
    await guardian.get(api(`/finance/wallets/${sid}`)).expect(403);
    await openFinance(sid);
    await guardian.post(api('/finance/portal/transfers')).send({ ...topup, amount: 5000, idempotencyKey: key() }).expect(422);

    // Tagihan SPP terbuka tidak menyerap isi saldo.
    const spp = (await staff.post(api('/finance/fee-items')).send({ code: 'SPP', name: 'SPP', category: 'TUITION' }).expect(201)).body.id as string;
    const inv = (await staff.post(api('/finance/invoices')).send({ studentId: sid, feeItemId: spp, description: 'SPP Tes', amount: 300000, dueDate: addDays(today(), 5) }).expect(201)).body;
    const trf = (await guardian.post(api('/finance/portal/transfers')).send({ ...topup, invoiceId: inv.id, idempotencyKey: key() }).expect(201)).body.id as string;
    expect(await notes(fx.emails.admin, 'finance.transfer_submitted')).toHaveLength(1);
    expect((await guardian.get(api(`/finance/wallets/${sid}`)).expect(200)).body).toMatchObject({ balance: 0, pendingTopups: 30000 });
    await staff.post(api(`/finance/payments/${trf}/verify`)).expect(204);
    const cash = (await staff.post(api('/finance/payments')).send({ studentId: sid, channel: 'CASH', amount: 20000, paidOn: today(), purpose: 'CANTEEN_TOPUP', invoiceId: inv.id, idempotencyKey: key() }).expect(201)).body;
    expect(await balance(sid)).toBe(50000);
    expect(await prisma.paymentAllocation.count()).toBe(0);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).paid).toBe(0);

    const w = (await guardian.get(api(`/finance/wallets/${sid}`)).expect(200)).body;
    expect(w).toMatchObject({ balance: 50000, pendingTopups: 0 });
    expect(w.entries.map((e: { kind: string; balanceAfter: number }) => [e.kind, e.balanceAfter])).toEqual([['TOPUP', 50000], ['TOPUP', 30000]]);
    const portal = (await guardian.get(api(`/finance/portal?studentId=${sid}`)).expect(200)).body;
    expect(portal.credit).toBe(0);
    expect(portal.wallet.balance).toBe(50000);
    expect(portal.payments.find((p: { id: string }) => p.id === trf)).toMatchObject({ purpose: 'CANTEEN_TOPUP', credit: 0 });
    const receipt = (await guardian.get(api(`/finance/payments/${trf}/receipt`)).expect(200)).body;
    expect(receipt).toMatchObject({ purpose: 'CANTEEN_TOPUP', allocations: [], credit: 0 });
    await staff.post(api(`/finance/students/${sid}/apply-credit`)).expect(201).then((r) => expect(r.body.allocated).toBe(0));

    // Refund saldo: tidak melebihi saldo; dicadangkan sejak diajukan, kembali bila ditolak.
    await staff.post(api('/finance/refunds')).send({ paymentId: trf, amount: 40000, method: 'CASH', reason: 'Siswa pindah' }).expect(422);
    const ref1 = (await staff.post(api('/finance/refunds')).send({ paymentId: trf, amount: 10000, method: 'CASH', reason: 'Siswa pindah' }).expect(201)).body.id;
    expect(await balance(sid)).toBe(40000);
    await kepsek.post(api(`/finance/approvals/refund/${ref1}`)).send({ decision: 'REJECT', note: 'Masih bersekolah' }).expect(204);
    expect(await balance(sid)).toBe(50000);
    const ref2 = (await staff.post(api('/finance/refunds')).send({ paymentId: trf, amount: 10000, method: 'CASH', reason: 'Sisa uang jajan' }).expect(201)).body.id;
    await kepsek.post(api(`/finance/approvals/refund/${ref2}`)).send({ decision: 'APPROVE' }).expect(204);
    await staff.post(api(`/finance/refunds/${ref2}/paid`)).send({ paidOn: today(), paidRef: 'KAS-9' }).expect(204);
    expect(await balance(sid)).toBe(40000);

    // Pembatalan isi saldo tunai: disetujui kepala sekolah, saldo dipotong.
    await staff.post(api(`/finance/payments/${cash.id}/void-request`)).send({ reason: 'Salah siswa' }).expect(204);
    await kepsek.post(api(`/finance/approvals/void/${cash.id}`)).send({ decision: 'APPROVE' }).expect(204);
    expect(await balance(sid)).toBe(20000);
    // Isi saldo yang lebih besar dari saldo sekarang tidak dapat dibatalkan.
    await staff.post(api(`/finance/payments/${trf}/void-request`)).send({ reason: 'Coba batal' }).expect(409);

    const entries = await prisma.canteenWalletEntry.findMany({ where: { studentId: sid }, orderBy: { createdAt: 'asc' } });
    expect(entries.map((e) => e.kind)).toEqual(['TOPUP', 'TOPUP', 'REFUND', 'REFUND_RETURN', 'REFUND', 'VOID']);
    expect(entries.reduce((n, e) => n + e.amount, 0)).toBe(20000);

    const report = (await kepsek.get(api('/finance/reports')).expect(200)).body;
    const fig = (k: string) => report.figures.find((f: { key: string }) => f.key === k).value;
    expect(fig('canteen_topups')).toBe(30000);
    expect(fig('canteen_wallets')).toBe(20000);
    expect(fig('credit')).toBe(0);
  });

  it.runIf(schoolDay)('pesan dengan saldo: batas harian, saldo kurang, batal kembali ke saldo, dan setoran ke kios', async () => {
    const { tA, tB, w1, w2, nasi, es, kA, kB } = await canteenSetup();
    const staff = await loginAs(app, 'bendahara@tes.test');
    const kepsek = await loginAs(app, 'kepsek@tes.test');
    const guardian = await loginAs(app, s.guardianEmail);
    const student = await loginAs(app, s.studentEmail);
    const sid = fx.studentIds[2]!;
    const order = (tenantId: string, windowId: string, menuItemId: string, quantity = 1, paymentMethod = 'WALLET') => ({ studentId: sid, tenantId, windowId, lines: [{ menuItemId, quantity }], paymentMethod, idempotencyKey: key() });

    // Wali tanpa akses keuangan hanya bisa bayar tunai.
    await guardian.post(api('/canteen/orders')).send(order(tA, w1, nasi)).expect(403);
    expect((await guardian.get(api(`/canteen/mine?studentId=${sid}`)).expect(200)).body.wallet).toBeNull();
    await openFinance(sid);
    await staff.post(api('/finance/payments')).send({ studentId: sid, channel: 'CASH', amount: 50000, paidOn: today(), purpose: 'CANTEEN_TOPUP', idempotencyKey: key() }).expect(201);
    await guardian.post(api('/finance/wallets/limit')).send({ studentId: sid, dailyLimit: 500 }).expect(422);
    await (await loginAs(app, fx.emails.teacher)).post(api('/finance/wallets/limit')).send({ studentId: sid, dailyLimit: 15000 }).expect(403);
    await guardian.post(api('/finance/wallets/limit')).send({ studentId: sid, dailyLimit: 15000 }).expect(204);

    // Siswa memesan dengan saldo; pesanan kedua melewati batas harian ditolak.
    const o1 = (await student.post(api('/canteen/orders')).send(order(tA, w1, nasi)).expect(201)).body.id as string;
    expect(await balance(sid)).toBe(38000);
    await student.post(api('/canteen/orders')).send(order(tB, w1, es)).expect(409);
    expect(await prisma.canteenOrder.count({ where: { tenantId: tB } })).toBe(0);
    const mine = (await student.get(api('/canteen/mine')).expect(200)).body;
    expect(mine.wallet).toEqual({ balance: 38000, dailyLimit: 15000, spentToday: 12000, limitApplies: true });

    // Wali tidak terkena batas harian, tetapi saldo kurang ditolak tanpa membuat pesanan.
    await guardian.post(api('/canteen/orders')).send(order(tA, w2, nasi, 5)).expect(409);
    expect(await prisma.canteenOrder.count({ where: { windowId: w2 } })).toBe(0);
    const o2 = (await guardian.post(api('/canteen/orders')).send(order(tA, w2, nasi)).expect(201)).body.id as string;
    expect(await balance(sid)).toBe(26000);
    const queue = (await kA.get(api(`/canteen/queue?windowId=${w2}`)).expect(200)).body;
    expect(queue.orders[0]).toMatchObject({ id: o2, paymentMethod: 'WALLET' });

    // FR-42.5: batal oleh siswa dan oleh kios → saldo kembali; pemesan diberi tahu.
    await student.post(api(`/canteen/orders/${o1}/cancel`)).send({}).expect(204);
    await kA.post(api(`/canteen/orders/${o2}/cancel`)).send({ reason: 'Nasi habis' }).expect(204);
    expect(await balance(sid)).toBe(50000);
    expect((await notes(s.guardianEmail, 'canteen.order_cancelled'))[0]?.body).toContain('kembali ke saldo kantin');

    // Pesanan saldo diambil dan pesanan saldo tidak diambil menjadi hak kios; tunai tidak ikut setoran.
    const o3 = (await guardian.post(api('/canteen/orders')).send(order(tB, w2, es, 2)).expect(201)).body.id as string;
    await kB.post(api(`/canteen/orders/${o3}/progress`)).send({ status: 'PICKED_UP' }).expect(204);
    const o4 = (await student.post(api('/canteen/orders')).send(order(tB, w1, es)).expect(201)).body.id as string;
    await student.post(api('/canteen/orders')).send(order(tA, w1, nasi, 1, 'CASH')).expect(201);
    await prisma.canteenOrder.update({ where: { id: o4 }, data: { status: 'NOT_PICKED_UP' } });
    expect(await balance(sid)).toBe(38000);

    // FR-42.8: setoran per kios.
    const ov = (await staff.get(api('/finance/canteen-settlements')).expect(200)).body;
    expect(ov.tenants.find((t: { id: string }) => t.id === tB)).toMatchObject({ unsettledCount: 2, unsettledAmount: 12000 });
    expect(ov.tenants.find((t: { id: string }) => t.id === tA)).toMatchObject({ unsettledCount: 0, unsettledAmount: 0 });
    await kB.post(api('/finance/canteen-settlements')).send({ tenantId: tB, untilDate: today() }).expect(403);
    await staff.post(api('/finance/canteen-settlements')).send({ tenantId: tB, untilDate: addDays(today(), 1) }).expect(422);
    await staff.post(api('/finance/canteen-settlements')).send({ tenantId: tA, untilDate: today() }).expect(409);
    const st = (await staff.post(api('/finance/canteen-settlements')).send({ tenantId: tB, untilDate: today(), note: 'Setoran mingguan' }).expect(201)).body;
    expect(st).toMatchObject({ orderCount: 2, amount: 12000 });
    await staff.post(api('/finance/canteen-settlements')).send({ tenantId: tB, untilDate: today() }).expect(409);
    // Batal lalu buat ulang; kios melihat setorannya sendiri saja.
    await staff.post(api(`/finance/canteen-settlements/${st.id}/cancel`)).expect(204);
    const st2 = (await staff.post(api('/finance/canteen-settlements')).send({ tenantId: tB, untilDate: today() }).expect(201)).body;
    await kA.get(api('/finance/canteen-settlements/mine')).expect(200).then((r) => expect(r.body.settlements).toHaveLength(0));
    const kmine = (await kB.get(api('/finance/canteen-settlements/mine')).expect(200)).body;
    expect(kmine.settlements).toEqual([expect.objectContaining({ id: st2.id, status: 'OPEN', amount: 12000 })]);
    await staff.post(api(`/finance/canteen-settlements/${st2.id}/paid`)).send({ paidOn: addDays(today(), 1) }).expect(422);
    await staff.post(api(`/finance/canteen-settlements/${st2.id}/paid`)).send({ paidOn: today(), paidRef: 'TRF-KIOS-1' }).expect(204);
    await staff.post(api(`/finance/canteen-settlements/${st2.id}/paid`)).send({ paidOn: today() }).expect(409);
    await staff.post(api(`/finance/canteen-settlements/${st2.id}/cancel`)).expect(409);
    expect(await notes('kiosb@tes.test', 'canteen.settlement_paid')).toHaveLength(1);

    const report = (await kepsek.get(api('/finance/reports')).expect(200)).body;
    const fig = (k: string) => report.figures.find((f: { key: string }) => f.key === k).value;
    expect(fig('canteen_settled')).toBe(12000);
    expect(fig('canteen_unsettled')).toBe(0);
    expect(fig('canteen_wallets')).toBe(38000);

    // Retensi: tunai, batal, dan pesanan saldo yang setorannya dibayarkan dihapus; pesanan saldo belum disetor tetap ada.
    await prisma.canteenOrder.updateMany({ where: { schoolId: fx.schoolId }, data: { date: d(addDays(today(), -400)) } });
    const kept = await prisma.canteenOrder.create({ data: { schoolId: fx.schoolId, tenantId: tA, studentId: sid, orderedById: await userId(s.studentEmail), date: d(addDays(today(), -400)), windowId: w2, seq: 99, status: 'PICKED_UP', total: 1000, paymentMethod: 'WALLET' } });
    await app.get(CanteenService).purgeOld(fx.schoolId, addDays(today(), -365));
    expect((await prisma.canteenOrder.findMany({ select: { id: true } })).map((o) => o.id)).toEqual([kept.id]);
    // Mutasi saldo tetap ada (1 isi, 4 pesanan, 2 pengembalian).
    expect(await prisma.canteenWalletEntry.count({ where: { studentId: sid } })).toBe(7);
  });

  it.runIf(schoolDay)('wali tanpa akses keuangan tetap dapat memesan tunai; kios lain tidak melihat setoran', async () => {
    const { tA, w1, nasi } = await canteenSetup();
    const guardian = await loginAs(app, s.guardianEmail);
    await guardian.post(api('/canteen/orders')).send({ studentId: fx.studentIds[2]!, tenantId: tA, windowId: w1, lines: [{ menuItemId: nasi, quantity: 1 }], idempotencyKey: key() }).expect(201);
    expect(await prisma.canteenOrder.findFirstOrThrow()).toMatchObject({ paymentMethod: 'CASH' });
    await guardian.get(api('/finance/canteen-settlements/mine')).expect(403);
  });
});
