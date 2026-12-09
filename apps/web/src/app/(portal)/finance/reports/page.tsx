import type { Metadata } from "next";
import { Suspense } from "react";
import { PAYMENT_CHANNEL_LABELS, type FinanceReport } from "@smart-school/contracts";
import { rupiah } from "@/components/finance/finance-views";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section } from "@/components/services/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiGet, flatParams, toQuery } from "@/lib/api-server";

export const metadata: Metadata = { title: "Laporan keuangan" };

async function Content({ searchParams }: PageProps<"/finance/reports">) {
  const raw = await searchParams;
  const sp = flatParams(raw);
  const res = await apiGet<FinanceReport>(`/finance/reports${toQuery(raw, ["from", "to"])}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const r = res.data;
  const th = "px-2 py-2 font-medium";
  const td = "px-2 py-1.5";
  return (
    <div className="flex flex-col gap-4">
      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Dari<Input type="date" name="from" defaultValue={sp.from ?? r.from} /></label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Sampai<Input type="date" name="to" defaultValue={sp.to ?? r.to} /></label>
        <Button type="submit" variant="secondary">Terapkan</Button>
      </form>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {r.figures.map((f) => (
          <div key={f.key} className="flex flex-col gap-1 rounded-xl border bg-card p-3">
            <dt className="text-xs text-muted-foreground">{f.label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{f.unit === "Rp" ? rupiah(f.value) : f.value.toLocaleString("id-ID")}</dd>
            <dd className="text-xs text-muted-foreground">{f.definition}</dd>
          </div>
        ))}
      </dl>
      <Section title="Umur piutang" description="Tagihan belum lunas saat ini menurut lama lewat jatuh tempo.">
        <table className="w-full text-sm"><caption className="sr-only">Umur piutang</caption>
          <thead className="bg-muted text-left"><tr><th className={th}>Kelompok</th><th className={`${th} text-right`}>Tagihan</th><th className={`${th} text-right`}>Sisa</th></tr></thead>
          <tbody>{r.aging.map((a) => <tr key={a.bucket} className="border-t"><td className={td}>{a.label}</td><td className={`${td} text-right tabular-nums`}>{a.count}</td><td className={`${td} text-right tabular-nums`}>{rupiah(a.amount)}</td></tr>)}</tbody>
        </table>
      </Section>
      <Section title="Per jenis biaya" description="Tagihan yang terbit pada rentang ini (selain yang dibatalkan).">
        {r.byFeeItem.length ? (
          <table className="w-full text-sm"><caption className="sr-only">Per jenis biaya</caption>
            <thead className="bg-muted text-left"><tr><th className={th}>Jenis biaya</th><th className={`${th} text-right`}>Ditagihkan</th><th className={`${th} text-right`}>Terbayar</th><th className={`${th} text-right`}>Sisa</th></tr></thead>
            <tbody>{r.byFeeItem.map((x) => <tr key={x.feeItem} className="border-t"><td className={td}>{x.feeItem}</td><td className={`${td} text-right tabular-nums`}>{rupiah(x.invoiced)}</td><td className={`${td} text-right tabular-nums`}>{rupiah(x.collected)}</td><td className={`${td} text-right tabular-nums`}>{rupiah(x.outstanding)}</td></tr>)}</tbody>
          </table>
        ) : <p className="text-sm text-muted-foreground">Tidak ada tagihan terbit pada rentang ini.</p>}
      </Section>
      <Section title="Penerimaan per cara bayar" description="Pembayaran terkonfirmasi dengan tanggal bayar pada rentang ini.">
        <table className="w-full text-sm"><caption className="sr-only">Per cara bayar</caption>
          <thead className="bg-muted text-left"><tr><th className={th}>Cara</th><th className={`${th} text-right`}>Jumlah</th><th className={`${th} text-right`}>Nominal</th></tr></thead>
          <tbody>{r.byChannel.map((x) => <tr key={x.channel} className="border-t"><td className={td}>{PAYMENT_CHANNEL_LABELS[x.channel]}</td><td className={`${td} text-right tabular-nums`}>{x.count}</td><td className={`${td} text-right tabular-nums`}>{rupiah(x.amount)}</td></tr>)}</tbody>
        </table>
      </Section>
      <p className="text-xs text-muted-foreground">Dihitung {r.generatedAt.slice(0, 16).replace("T", " ")} UTC untuk {r.from} s.d. {r.to}.</p>
    </div>
  );
}

export default function Page(props: PageProps<"/finance/reports">) {
  return (
    <>
      <PageHeader title="Laporan keuangan" description="Ringkasan tagihan, penerimaan, piutang, dan saldo dengan definisi setiap angka." />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
