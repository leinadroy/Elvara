import type { WalletEntryKind, WalletView } from '@smart-school/contracts';
import { conflict } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { Db } from '../services/service-helpers.js';
import type { Tx } from './finance-common.js';

// Buku saldo kantin prabayar (R3d-2, ADR 0014). Dipakai keuangan dan kantin di dalam transaksi pemanggil.

export interface WalletMove {
  schoolId: string;
  studentId: string;
  kind: WalletEntryKind;
  /** Bertanda: + masuk, − keluar. */
  amount: number;
  orderId?: string | null;
  paymentId?: string | null;
  refundId?: string | null;
  note?: string | null;
  createdById?: string | null;
}

/**
 * Ubah saldo dan catat mutasinya. Saldo tidak pernah negatif: pengurangan yang melebihi saldo ditolak dengan
 * `insufficient` (pesan bawaan bila tidak diberikan). Pemanggil sudah mengunci baris siswa.
 */
export async function walletMove(tx: Tx, m: WalletMove, insufficient?: string) {
  if (!m.amount) return null;
  await tx.canteenWallet.upsert({ where: { studentId: m.studentId }, create: { studentId: m.studentId, schoolId: m.schoolId }, update: {} });
  const rows = await tx.$queryRaw<{ balance: number }[]>`
    UPDATE canteen_wallet SET balance = balance + ${m.amount}, "updatedAt" = now()
    WHERE "studentId" = ${m.studentId}::uuid AND balance + ${m.amount} >= 0
    RETURNING balance`;
  if (!rows.length) {
    const w = await tx.canteenWallet.findUniqueOrThrow({ where: { studentId: m.studentId }, select: { balance: true } });
    throw conflict(insufficient ?? `Saldo kantin tidak cukup (saldo Rp${w.balance.toLocaleString('id-ID')}).`);
  }
  const balanceAfter = Number(rows[0]!.balance);
  return tx.canteenWalletEntry.create({
    data: {
      schoolId: m.schoolId, studentId: m.studentId, kind: m.kind, amount: m.amount, balanceAfter,
      orderId: m.orderId ?? null, paymentId: m.paymentId ?? null, refundId: m.refundId ?? null, note: m.note ?? null, createdById: m.createdById ?? null,
    },
  });
}

/** Saldo saat ini (0 bila belum pernah diisi). */
export async function walletBalance(db: Pick<Tx, 'canteenWallet'>, studentId: string) {
  return (await db.canteenWallet.findUnique({ where: { studentId }, select: { balance: true } }))?.balance ?? 0;
}

/** Belanja saldo hari ini oleh siswa sendiri (dasar batas harian); pesanan batal tidak dihitung. */
export async function walletSpentToday(db: Db, studentId: string, today: string) {
  const student = await db.student.findUniqueOrThrow({ where: { id: studentId }, select: { person: { select: { user: { select: { id: true } } } } } });
  const uid = student.person.user?.id;
  if (!uid) return 0;
  const agg = await db.canteenOrder.aggregate({ where: { studentId, orderedById: uid, date: toDbDate(today), paymentMethod: 'WALLET', status: { not: 'CANCELLED' } }, _sum: { total: true } });
  return agg._sum.total ?? 0;
}

/** Saldo, batas harian, konfirmasi isi saldo yang menunggu, dan mutasi terakhir. */
export async function walletView(db: Db, studentId: string, today: string, take = 50): Promise<WalletView> {
  const [w, entries, pending, spentToday] = await Promise.all([
    db.canteenWallet.findUnique({ where: { studentId } }),
    db.canteenWalletEntry.findMany({
      where: { studentId },
      include: { order: { select: { id: true, seq: true, date: true, tenant: { select: { name: true, code: true } } } }, payment: { select: { id: true, number: true } } },
      orderBy: { createdAt: 'desc' },
      take,
    }),
    db.payment.aggregate({ where: { studentId, purpose: 'CANTEEN_TOPUP', status: 'PENDING' }, _sum: { amount: true } }),
    walletSpentToday(db, studentId, today),
  ]);
  return {
    studentId, balance: w?.balance ?? 0, dailyLimit: w?.dailyLimit ?? null, spentToday, pendingTopups: pending._sum.amount ?? 0,
    entries: entries.map((e) => ({
      id: e.id, kind: e.kind, amount: e.amount, balanceAfter: e.balanceAfter, note: e.note, createdAt: e.createdAt.toISOString(),
      order: e.order ? { id: e.order.id, number: `${e.order.tenant.code}-${String(e.order.seq).padStart(3, '0')}`, tenant: e.order.tenant.name, date: fromDbDate(e.order.date) } : null,
      payment: e.payment ? { id: e.payment.id, number: e.payment.number } : null,
    })),
  };
}
