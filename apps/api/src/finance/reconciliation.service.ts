import { createHash } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { RECON_DATE_TOLERANCE_DAYS, RECON_STATUSES, type ReconDecisionSchema, type ReconImportResult, type ReconImportSchema, type ReconListQuerySchema, type ReconRow, type ReconStatus, type ReconSummary } from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { allocatePayment, assertPeriodOpen, financeGuardianUserIds, lockStudents, nextNumber, OPEN_STATUSES, studentRef, studentRefSelect, userNames, type Tx } from './finance-common.js';
import { FinanceService } from './finance.service.js';

interface ParsedLine {
  line: number;
  date: string;
  description: string;
  amount: number;
  ref: string | null;
}

/** Pembaca CSV sederhana: kutip ganda, pemisah koma atau titik koma (ditebak dari baris judul). */
function splitCsv(text: string, sep: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cur);
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else cur += ch;
  }
  if (cur.length || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** "1.250.000,00" / "1,250,000.00" / "Rp 250000" → 1250000. Pecahan selain ,00/.00 ditolak (null). Negatif/DB → negatif. */
export function parseAmount(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  const negative = /^-|\(.*\)|\bD[BR]?\b/i.test(s) && !/\bC[R]?\b|\bK\b/i.test(s);
  s = s.replace(/[^0-9.,]/g, '');
  if (!s) return null;
  const lastSep = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  let intPart = s;
  if (lastSep >= 0 && s.length - lastSep - 1 <= 2 && s.length - lastSep - 1 > 0) {
    const frac = s.slice(lastSep + 1);
    if (Number(frac) !== 0) return null;
    intPart = s.slice(0, lastSep);
  }
  const n = Number(intPart.replace(/[.,]/g, ''));
  if (!Number.isSafeInteger(n)) return null;
  return negative ? -n : n;
}

/** 2026-12-08, 08/12/2026, 08-12-2026, 08/12/26 → 2026-12-08. */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s);
  if (m) {
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    const iso = `${y}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
    return Number.isNaN(Date.parse(iso)) ? null : iso;
  }
  return null;
}

const HEAD = {
  date: ['tanggal', 'tgl', 'date', 'tanggal transaksi'],
  description: ['uraian', 'keterangan', 'deskripsi', 'description', 'berita'],
  amount: ['nominal', 'jumlah', 'amount', 'mutasi'],
  credit: ['kredit', 'credit', 'cr', 'masuk'],
  debit: ['debit', 'debet', 'db', 'keluar'],
  ref: ['referensi', 'ref', 'reference', 'no referensi', 'no. referensi'],
};

export function parseStatement(csv: string): { lines: ParsedLine[]; errors: { line: number; message: string }[]; debits: number } {
  const text = csv.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows = splitCsv(text, sep);
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const col = (names: string[]) => header.findIndex((h) => names.includes(h));
  const c = { date: col(HEAD.date), description: col(HEAD.description), amount: col(HEAD.amount), credit: col(HEAD.credit), debit: col(HEAD.debit), ref: col(HEAD.ref) };
  if (c.date < 0 || (c.amount < 0 && c.credit < 0)) {
    throw validationFailed('Baris pertama harus berisi judul kolom: tanggal, uraian, nominal (atau kredit), referensi.', { csv: ['Kolom tanggal dan nominal/kredit tidak ditemukan.'] });
  }
  const lines: ParsedLine[] = [];
  const errors: { line: number; message: string }[] = [];
  let debits = 0;
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const date = parseDate(r[c.date] ?? '');
    let amount: number | null;
    if (c.credit >= 0) {
      const cr = parseAmount(r[c.credit] ?? '');
      amount = cr && cr > 0 ? cr : null;
      if (!amount) {
        if (c.debit >= 0 && (parseAmount(r[c.debit] ?? '') ?? 0) !== 0) debits++;
        else if (!(r[c.credit] ?? '').trim()) debits++;
        else errors.push({ line, message: 'Nominal kredit tidak terbaca.' });
        return;
      }
    } else {
      amount = parseAmount(r[c.amount] ?? '');
      if (amount === null) {
        errors.push({ line, message: 'Nominal tidak terbaca (pecahan selain ,00 tidak didukung).' });
        return;
      }
      if (amount <= 0) {
        debits++;
        return;
      }
    }
    if (!date) {
      errors.push({ line, message: 'Tanggal tidak terbaca.' });
      return;
    }
    lines.push({ line, date, description: (c.description >= 0 ? r[c.description] : '')?.trim().slice(0, 300) ?? '', amount, ref: c.ref >= 0 ? (r[c.ref] ?? '').trim().slice(0, 80) || null : null });
  });
  return { lines, errors, debits };
}

const ACTIVE_MATCH: ReconStatus[] = ['MATCHED', 'AMOUNT_DIFF'];

/** Rekonsiliasi mutasi rekening (FR-47.1–47.3, ADR 0013). */
@Injectable()
export class ReconciliationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly finance: FinanceService,
  ) {}

  /** Pembayaran transfer yang belum tertaut ke baris mutasi lain. */
  private async freeTransfers(db: Tx | PrismaService, schoolId: string, where: Prisma.PaymentWhereInput) {
    return db.payment.findMany({
      where: { schoolId, channel: 'BANK_TRANSFER', status: { in: ['PENDING', 'CONFIRMED'] }, voidRequestedAt: null, matches: { none: { status: { in: ACTIVE_MATCH } } }, ...where },
      select: { id: true, amount: true, paidOn: true, externalRef: true },
    });
  }

  async import(auth: AuthContext, input: z.infer<typeof ReconImportSchema>, meta: RequestMeta): Promise<ReconImportResult> {
    const parsed = parseStatement(input.csv);
    if (!parsed.lines.length && !parsed.errors.length && !parsed.debits) throw validationFailed('Tidak ada baris mutasi yang terbaca.', { csv: ['Kosong.'] });
    const seen = new Map<string, number>();
    const withPrint = parsed.lines.map((l) => {
      const base = `${l.date}|${l.amount}|${l.description.toLowerCase()}|${(l.ref ?? '').toLowerCase()}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return { ...l, fingerprint: createHash('sha256').update(`${base}|${n}`).digest('hex') };
    });
    return this.prisma.$transaction(async (tx) => {
      const existing = new Set((await tx.reconciliationMatch.findMany({ where: { schoolId: auth.schoolId, fingerprint: { in: withPrint.map((l) => l.fingerprint) } }, select: { fingerprint: true } })).map((x) => x.fingerprint));
      const fresh = withPrint.filter((l) => !existing.has(l.fingerprint));
      const st = await tx.bankStatement.create({ data: { schoolId: auth.schoolId, fileName: input.fileName, lineCount: fresh.length, skippedCount: withPrint.length - fresh.length, importedById: auth.userId } });
      const dates = fresh.map((l) => l.date).sort();
      const pool = fresh.length ? await this.freeTransfers(tx, auth.schoolId, { paidOn: { gte: toDbDate(addDays(dates[0]!, -RECON_DATE_TOLERANCE_DAYS)), lte: toDbDate(addDays(dates.at(-1)!, RECON_DATE_TOLERANCE_DAYS)) } }) : [];
      const byRef = fresh.some((l) => l.ref) ? await this.freeTransfers(tx, auth.schoolId, { externalRef: { in: fresh.map((l) => l.ref).filter((r): r is string => !!r), mode: 'insensitive' } }) : [];
      const used = new Set<string>();
      let matched = 0;
      for (const l of fresh) {
        let status: ReconStatus = 'UNMATCHED';
        let paymentId: string | null = null;
        const ref = l.ref?.toLowerCase();
        const hit = ref ? [...byRef, ...pool].find((p) => p.externalRef?.toLowerCase() === ref && !used.has(p.id)) : undefined;
        if (hit) {
          paymentId = hit.id;
          status = hit.amount === l.amount ? 'MATCHED' : 'AMOUNT_DIFF';
        } else {
          const cands = pool.filter((p) => !used.has(p.id) && p.amount === l.amount && Math.abs(Date.parse(fromDbDate(p.paidOn)) - Date.parse(l.date)) <= RECON_DATE_TOLERANCE_DAYS * 86_400_000);
          if (cands.length === 1) {
            paymentId = cands[0]!.id;
            status = 'MATCHED';
          }
        }
        if (paymentId) used.add(paymentId);
        if (status === 'MATCHED') matched++;
        await tx.reconciliationMatch.create({ data: { schoolId: auth.schoolId, statementId: st.id, txDate: toDbDate(l.date), description: l.description, amount: l.amount, sourceRef: l.ref, fingerprint: l.fingerprint, status, paymentId, auto: !!paymentId } });
      }
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.statement_import', entityType: 'bank_statement', entityId: st.id, requestId: meta.requestId, metadata: { fileName: input.fileName, imported: fresh.length, skipped: withPrint.length - fresh.length, matched, errors: parsed.errors.length } }, tx);
      return { statementId: st.id, imported: fresh.length, skippedDuplicate: withPrint.length - fresh.length, ignoredDebit: parsed.debits, matched, unmatched: fresh.length - matched, errors: parsed.errors.slice(0, 50) };
    }, { timeout: 60_000, maxWait: 20_000 });
  }

  async list(auth: AuthContext, q: z.infer<typeof ReconListQuerySchema>): Promise<ReconSummary> {
    const { today } = await this.finance.clock(auth.schoolId);
    const where: Prisma.ReconciliationMatchWhereInput = { schoolId: auth.schoolId, ...(q.status ? { status: q.status } : { status: { in: ['UNMATCHED', 'AMOUNT_DIFF', 'DUPLICATE'] } }) };
    const [rows, total, grouped, statements] = await Promise.all([
      this.prisma.reconciliationMatch.findMany({
        where,
        include: { payment: { select: { id: true, number: true, status: true, amount: true, paidOn: true, student: { select: studentRefSelect(today) } } } },
        orderBy: [{ txDate: 'desc' }, { createdAt: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.reconciliationMatch.count({ where }),
      this.prisma.reconciliationMatch.groupBy({ by: ['status'], where: { schoolId: auth.schoolId }, _count: true }),
      this.prisma.bankStatement.findMany({ where: { schoolId: auth.schoolId }, orderBy: { importedAt: 'desc' }, take: 10 }),
    ]);
    const open = rows.filter((r) => r.status !== 'MATCHED' && r.status !== 'IGNORED');
    const candidates = new Map<string, ReconRow['candidates']>();
    if (open.length) {
      const dates = open.map((r) => fromDbDate(r.txDate)).sort();
      const pool = await this.prisma.payment.findMany({
        where: { schoolId: auth.schoolId, channel: 'BANK_TRANSFER', status: { in: ['PENDING', 'CONFIRMED'] }, matches: { none: { status: { in: ACTIVE_MATCH } } }, paidOn: { gte: toDbDate(addDays(dates[0]!, -RECON_DATE_TOLERANCE_DAYS)), lte: toDbDate(addDays(dates.at(-1)!, RECON_DATE_TOLERANCE_DAYS)) } },
        select: { id: true, number: true, status: true, amount: true, paidOn: true, externalRef: true, student: { select: studentRefSelect(today) } },
      });
      for (const r of open) {
        const d = Date.parse(fromDbDate(r.txDate));
        candidates.set(r.id, pool.filter((p) => p.amount === r.amount && Math.abs(Date.parse(fromDbDate(p.paidOn)) - d) <= RECON_DATE_TOLERANCE_DAYS * 86_400_000).slice(0, 5).map((p) => ({ id: p.id, number: p.number, status: p.status, amount: p.amount, paidOn: fromDbDate(p.paidOn), externalRef: p.externalRef, student: studentRef(p.student) })));
      }
    }
    const name = await userNames(this.prisma, [...rows.map((r) => r.decidedById), ...statements.map((s) => s.importedById)]);
    const counts = Object.fromEntries(RECON_STATUSES.map((s) => [s, grouped.find((g) => g.status === s)?._count ?? 0])) as Record<ReconStatus, number>;
    return {
      counts, total, page: q.page, pageSize: q.pageSize,
      rows: rows.map((r) => ({
        id: r.id, txDate: fromDbDate(r.txDate), description: r.description, amount: r.amount, sourceRef: r.sourceRef, status: r.status, auto: r.auto,
        payment: r.payment ? { id: r.payment.id, number: r.payment.number, status: r.payment.status, amount: r.payment.amount, paidOn: fromDbDate(r.payment.paidOn), student: studentRef(r.payment.student) } : null,
        candidates: candidates.get(r.id) ?? [], note: r.note, decidedBy: name(r.decidedById), decidedAt: r.decidedAt?.toISOString() ?? null,
      })),
      statements: statements.map((s) => ({ id: s.id, fileName: s.fileName, lineCount: s.lineCount, skippedCount: s.skippedCount, importedBy: name(s.importedById) ?? '—', importedAt: s.importedAt.toISOString() })),
    };
  }

  async decide(auth: AuthContext, id: string, input: z.infer<typeof ReconDecisionSchema>, meta: RequestMeta) {
    const m = await this.prisma.reconciliationMatch.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!m) throw new NotFoundException('Baris mutasi tidak ditemukan.');
    const decided = { decidedById: auth.userId, decidedAt: new Date(), auto: false };
    const txDate = fromDbDate(m.txDate);

    if (input.action === 'UNLINK') {
      if (!m.paymentId && m.status !== 'IGNORED') throw conflict('Baris ini belum ditautkan atau diabaikan.');
      await this.prisma.reconciliationMatch.update({ where: { id }, data: { status: 'UNMATCHED', paymentId: null, note: input.note, ...decided } });
    } else if (input.action === 'IGNORE') {
      if (m.status === 'MATCHED') throw conflict('Lepaskan tautan pembayaran dulu sebelum mengabaikan baris ini.');
      await this.prisma.reconciliationMatch.update({ where: { id }, data: { status: 'IGNORED', paymentId: null, note: input.note, ...decided } });
    } else if (input.action === 'LINK') {
      if (m.status === 'MATCHED' || m.status === 'IGNORED') throw conflict('Baris ini sudah diputuskan. Muat ulang halaman.');
      const [p] = await this.freeTransfers(this.prisma, auth.schoolId, { id: input.paymentId! });
      if (!p) throw conflict('Pembayaran transfer tidak ditemukan atau sudah tertaut ke baris mutasi lain.', { paymentId: ['Tidak tersedia.'] });
      if (p.amount !== m.amount) throw conflict('Nominal pembayaran berbeda dengan dana masuk. Tolak konfirmasinya dan catat pembayaran sesuai dana yang masuk.', { paymentId: ['Nominal berbeda.'] });
      await this.prisma.reconciliationMatch.update({ where: { id }, data: { status: 'MATCHED', paymentId: p.id, note: input.note, ...decided } });
    } else {
      // CREATE: dana masuk yang belum tercatat → pembayaran terkonfirmasi untuk satu siswa.
      if (m.status === 'MATCHED' || m.status === 'IGNORED') throw conflict('Baris ini sudah diputuskan. Muat ulang halaman.');
      const student = await this.prisma.student.findFirst({ where: { id: input.studentId!, schoolId: auth.schoolId }, select: { id: true, person: { select: { fullName: true } } } });
      if (!student) throw validationFailed('Siswa tidak ditemukan.', { studentId: ['Pilih siswa.'] });
      if (input.invoiceId && !(await this.prisma.invoice.findFirst({ where: { id: input.invoiceId, studentId: student.id, status: { in: OPEN_STATUSES } }, select: { id: true } }))) throw validationFailed('Tagihan tidak ditemukan untuk siswa ini.', { invoiceId: ['Pilih tagihan siswa ini.'] });
      await assertPeriodOpen(this.prisma, auth.schoolId, txDate, 'Pembayaran');
      const { year } = await this.finance.clock(auth.schoolId);
      await this.prisma.$transaction(async (tx) => {
        await lockStudents(tx, [student.id]);
        const n = await tx.reconciliationMatch.updateMany({ where: { id, status: { notIn: ['MATCHED', 'IGNORED'] } }, data: { status: 'MATCHED', note: input.note, ...decided } });
        if (!n.count) throw conflict('Baris ini sudah diputuskan. Muat ulang halaman.');
        const number = await nextNumber(tx, auth.schoolId, 'KW', year);
        const p = await tx.payment.create({
          data: {
            schoolId: auth.schoolId, number, studentId: student.id, channel: 'BANK_TRANSFER', source: 'STATEMENT', status: 'CONFIRMED', amount: m.amount, paidOn: m.txDate, externalRef: m.sourceRef ?? `MUTASI-${m.id.slice(0, 8).toUpperCase()}`,
            payerName: m.description.slice(0, 120) || null, note: input.note, preferredInvoiceId: input.invoiceId, submittedById: auth.userId, confirmedAt: new Date(), confirmedById: auth.userId,
          },
        });
        await tx.reconciliationMatch.update({ where: { id }, data: { paymentId: p.id } });
        await allocatePayment(tx, p.id, input.invoiceId);
        const uids = (await financeGuardianUserIds(tx, [student.id])).get(student.id) ?? [];
        await this.notifications.emit(tx, { schoolId: auth.schoolId, sourceEventId: `finance.payment_confirmed:${p.id}`, eventType: 'finance.payment_confirmed' }, uids.map((u) => ({ recipientId: u, title: `Transfer diterima: ${number}`, body: `${student.person.fullName} · Rp${m.amount.toLocaleString('id-ID')}`, link: `/guardian/finance/payments/${p.id}/receipt` })));
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'finance.payment_from_statement', entityType: 'payment', entityId: p.id, requestId: meta.requestId, metadata: { matchId: id, studentId: student.id, amount: m.amount } }, tx);
      });
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: `finance.recon_${input.action.toLowerCase()}`, entityType: 'reconciliation_match', entityId: id, requestId: meta.requestId, metadata: { paymentId: input.paymentId, studentId: input.studentId, note: input.note } });
  }
}
