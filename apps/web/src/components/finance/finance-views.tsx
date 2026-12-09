import Link from "next/link";
import {
  DISCOUNT_STATUS_LABELS,
  INVOICE_STATUS_LABELS,
  PAYMENT_CHANNEL_LABELS,
  PAYMENT_SOURCE_LABELS,
  PAYMENT_STATUS_LABELS,
  REFUND_STATUS_LABELS,
  periodLabel,
  type DiscountStatus,
  type InvoiceRow,
  type PaymentRow,
  type PaymentStatus,
  type RefundStatus,
} from "@smart-school/contracts";
import { rupiah, StatusPill, type Tone } from "@/components/services/bits";

export { rupiah };

type SearchParamsRecord = Record<string, string | undefined>;
export function hrefWith(basePath: string, current: SearchParamsRecord, patch: SearchParamsRecord): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...current, ...patch })) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${basePath}?${s}` : basePath;
}

const INVOICE_TONE: Record<InvoiceRow["status"], Tone> = { ISSUED: "warn", PARTIAL: "warn", PAID: "ok", CANCELLED: "muted" };
const PAYMENT_TONE: Record<PaymentStatus, Tone> = { PENDING: "warn", CONFIRMED: "ok", REJECTED: "bad", VOIDED: "muted" };
const REFUND_TONE: Record<RefundStatus, Tone> = { PENDING: "warn", APPROVED: "module", REJECTED: "muted", PAID: "ok" };
const DISCOUNT_TONE: Record<DiscountStatus, Tone> = { PENDING: "warn", APPROVED: "ok", REJECTED: "muted", REVOKED: "muted" };

export function InvoiceStatus({ row }: { row: Pick<InvoiceRow, "status" | "overdue"> }) {
  if (row.overdue) return <StatusPill tone="bad">Lewat jatuh tempo</StatusPill>;
  return <StatusPill tone={INVOICE_TONE[row.status]}>{INVOICE_STATUS_LABELS[row.status]}</StatusPill>;
}

export function PaymentStatusPill({ status, voidRequested }: { status: PaymentStatus; voidRequested?: boolean }) {
  if (voidRequested && status === "CONFIRMED") return <StatusPill tone="warn">Pembatalan diajukan</StatusPill>;
  return <StatusPill tone={PAYMENT_TONE[status]}>{PAYMENT_STATUS_LABELS[status]}</StatusPill>;
}

export const RefundStatusPill = ({ status }: { status: RefundStatus }) => <StatusPill tone={REFUND_TONE[status]}>{REFUND_STATUS_LABELS[status]}</StatusPill>;
export const DiscountStatusPill = ({ status }: { status: DiscountStatus }) => <StatusPill tone={DISCOUNT_TONE[status]}>{DISCOUNT_STATUS_LABELS[status]}</StatusPill>;

const th = "px-2 py-2 font-medium";
const td = "px-2 py-1.5 align-top";

/** Tabel tagihan; `hrefBase` menentukan tautan detail (petugas atau portal wali). */
export function InvoiceTable({ rows, hrefBase = "/finance/invoices", showStudent = true, caption = "Daftar tagihan" }: { rows: InvoiceRow[]; hrefBase?: string; showStudent?: boolean; caption?: string }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">Tidak ada tagihan.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-muted text-left">
          <tr>
            <th className={th}>Nomor</th>
            {showStudent && <th className={th}>Siswa</th>}
            <th className={th}>Tagihan</th>
            <th className={th}>Jatuh tempo</th>
            <th className={`${th} text-right`}>Total</th>
            <th className={`${th} text-right`}>Sisa</th>
            <th className={th}>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t">
              <td className={`${td} font-mono text-xs`}>
                <Link href={`${hrefBase}/${r.id}`} className="underline">{r.number}</Link>
              </td>
              {showStudent && (
                <td className={td}>
                  <Link href={`/finance/students/${r.student.id}`} className="hover:underline">{r.student.fullName}</Link>
                  <span className="block text-xs text-muted-foreground">{r.student.nis} · {r.student.classCode ?? "—"}</span>
                </td>
              )}
              <td className={td}>{r.title}{r.period && !r.title.includes(periodLabel(r.period)) ? ` · ${periodLabel(r.period)}` : ""}</td>
              <td className={`${td} tabular-nums`}>{r.dueDate}</td>
              <td className={`${td} text-right tabular-nums`}>{rupiah(r.total - r.reduction)}</td>
              <td className={`${td} text-right font-medium tabular-nums`}>{r.status === "CANCELLED" ? "—" : rupiah(r.balance)}</td>
              <td className={td}><InvoiceStatus row={r} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PaymentTable({ rows, hrefBase = "/finance/payments", showStudent = true, guardian = false }: { rows: PaymentRow[]; hrefBase?: string; showStudent?: boolean; guardian?: boolean }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">Belum ada pembayaran.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <caption className="sr-only">Daftar pembayaran</caption>
        <thead className="bg-muted text-left">
          <tr>
            <th className={th}>Kuitansi</th>
            {showStudent && <th className={th}>Siswa</th>}
            <th className={th}>Tanggal</th>
            <th className={th}>Cara</th>
            <th className={`${th} text-right`}>Nominal</th>
            <th className={`${th} text-right`}>Saldo</th>
            <th className={th}>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="border-t">
              <td className={`${td} font-mono text-xs`}>
                {guardian ? (
                  p.number ? <Link href={`${hrefBase}/${p.id}/receipt`} className="underline">{p.number}</Link> : "—"
                ) : (
                  <Link href={`${hrefBase}/${p.id}`} className="underline">{p.number ?? "Konfirmasi"}</Link>
                )}
              </td>
              {showStudent && (
                <td className={td}>
                  {p.student.fullName}
                  <span className="block text-xs text-muted-foreground">{p.student.nis} · {p.student.classCode ?? "—"}</span>
                </td>
              )}
              <td className={`${td} tabular-nums`}>{p.paidOn}</td>
              <td className={td}>
                {PAYMENT_CHANNEL_LABELS[p.channel]}
                <span className="block text-xs text-muted-foreground">{PAYMENT_SOURCE_LABELS[p.source]}{p.externalRef ? ` · ${p.externalRef}` : ""}</span>
              </td>
              <td className={`${td} text-right tabular-nums`}>{rupiah(p.amount)}</td>
              <td className={`${td} text-right tabular-nums`}>{p.credit ? rupiah(p.credit) : "—"}</td>
              <td className={td}>
                <PaymentStatusPill status={p.status} voidRequested={p.voidRequested} />
                {p.rejectReason && <span className="block text-xs text-muted-foreground">{p.rejectReason}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Kartu angka ringkas. */
export function Figure({ label, value, warn, note }: { label: string; value: string; warn?: boolean; note?: string }) {
  return (
    <div className={`flex flex-col gap-1 rounded-xl border p-3 ${warn ? "border-destructive/40 bg-destructive/5" : "bg-card"}`}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-lg font-semibold tabular-nums">{value}</span>
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </div>
  );
}

export function Pager({ basePath, sp, page, pageSize, total }: { basePath: string; sp: SearchParamsRecord; page: number; pageSize: number; total: number }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (last <= 1) return <p className="text-xs text-muted-foreground">{total} data</p>;
  return (
    <nav aria-label="Halaman" className="flex items-center gap-3 text-sm">
      {page > 1 ? <Link className="underline" href={hrefWith(basePath, sp, { page: String(page - 1) })}>Sebelumnya</Link> : <span className="text-muted-foreground">Sebelumnya</span>}
      <span>Halaman {page} dari {last} · {total} data</span>
      {page < last ? <Link className="underline" href={hrefWith(basePath, sp, { page: String(page + 1) })}>Berikutnya</Link> : <span className="text-muted-foreground">Berikutnya</span>}
    </nav>
  );
}
