import type { ReceiptView } from "@smart-school/contracts";
import { PAYMENT_CHANNEL_LABELS } from "@smart-school/contracts";
import { rupiah } from "./finance-views";

/** Kuitansi untuk dicetak (Ctrl+P). Bukan dokumen pajak. */
export function Receipt({ r }: { r: ReceiptView }) {
  return (
    <article className="mx-auto flex w-full max-w-xl flex-col gap-4 rounded-2xl border bg-card p-6 print:border-0 print:p-0" aria-label={`Kuitansi ${r.number}`}>
      <header className="flex flex-col gap-1 border-b pb-3">
        <p className="text-sm text-muted-foreground">{r.school.name}</p>
        <h2 className="text-xl font-semibold">Kuitansi {r.number}</h2>
        {r.status === "VOIDED" && <p className="font-semibold text-destructive">DIBATALKAN</p>}
      </header>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Siswa</dt><dd>{r.student.fullName} ({r.student.nis}{r.student.classCode ? ` · ${r.student.classCode}` : ""})</dd>
        <dt className="text-muted-foreground">Tanggal bayar</dt><dd>{r.paidOn}</dd>
        <dt className="text-muted-foreground">Cara</dt><dd>{PAYMENT_CHANNEL_LABELS[r.channel]}{r.externalRef ? ` · ref. ${r.externalRef}` : ""}</dd>
        {r.payerName && (<><dt className="text-muted-foreground">Penyetor</dt><dd>{r.payerName}</dd></>)}
        <dt className="text-muted-foreground">Diterima oleh</dt><dd>{r.receivedBy}, {r.confirmedAt.slice(0, 10)}</dd>
      </dl>
      <table className="w-full text-sm">
        <caption className="sr-only">Alokasi pembayaran</caption>
        <thead className="border-b text-left"><tr><th className="py-1">Untuk</th><th className="py-1 text-right">Nominal</th></tr></thead>
        <tbody>
          {r.allocations.map((a) => (
            <tr key={a.invoiceNumber} className="border-b"><td className="py-1">{a.invoiceNumber} · {a.title}</td><td className="py-1 text-right tabular-nums">{rupiah(a.amount)}</td></tr>
          ))}
          {r.credit > 0 && <tr className="border-b"><td className="py-1">Saldo siswa</td><td className="py-1 text-right tabular-nums">{rupiah(r.credit)}</td></tr>}
        </tbody>
        <tfoot><tr><th className="py-2 text-left">Jumlah diterima</th><th className="py-2 text-right tabular-nums">{rupiah(r.amount)}</th></tr></tfoot>
      </table>
      <p className="text-xs text-muted-foreground">Kuitansi elektronik dari sistem sekolah. Cetak dengan Ctrl+P bila perlu.</p>
    </article>
  );
}
