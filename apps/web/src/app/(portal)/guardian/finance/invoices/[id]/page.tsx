import type { Metadata } from "next";
import { Suspense } from "react";
import { ADJUSTMENT_KIND_LABELS, periodLabel, type InvoiceDetail } from "@smart-school/contracts";
import { InvoiceStatus, rupiah } from "@/components/finance/finance-views";
import { ApiErrorState, DefinitionList, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section } from "@/components/services/bits";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Detail tagihan" };

async function Content({ params }: PageProps<"/guardian/finance/invoices/[id]">) {
  const { id } = await params;
  const res = await apiGet<InvoiceDetail>(`/finance/portal/invoices/${id}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const i = res.data;
  return (
    <>
      <PageHeader title={`Tagihan ${i.number}`} description={`${i.student.fullName} · ${i.title}`} back={{ href: `/guardian/finance?studentId=${i.student.id}`, label: "Tagihan anak" }} actions={<InvoiceStatus row={i} />} />
      <div className="flex flex-col gap-4">
        <Section title="Ringkasan">
          <DefinitionList items={[
            { label: "Periode", value: periodLabel(i.period) || "—" },
            { label: "Jatuh tempo", value: i.dueDate },
            { label: "Total", value: rupiah(i.total) },
            ...(i.reduction ? [{ label: "Pengurangan", value: rupiah(i.reduction) }] : []),
            { label: "Sudah dibayar", value: rupiah(i.paid) },
            { label: "Sisa", value: i.status === "CANCELLED" ? "Dibatalkan" : rupiah(i.balance) },
          ]} />
        </Section>
        <Section title="Rincian">
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {i.lines.map((l) => <li key={l.id} className="flex flex-wrap justify-between gap-2 p-3"><span>{l.description}</span><span className="tabular-nums">{rupiah(l.unitPrice * l.quantity)}{l.discount ? ` − keringanan ${rupiah(l.discount)}` : ""} = <strong>{rupiah(l.lineTotal)}</strong></span></li>)}
            {i.adjustments.map((a) => <li key={a.id} className="flex justify-between gap-2 p-3"><span>{ADJUSTMENT_KIND_LABELS[a.kind]} disetujui sekolah</span><span className="tabular-nums">{a.kind === "REDUCTION" ? `− ${rupiah(a.amount)}` : ""}</span></li>)}
          </ul>
        </Section>
        <Section title="Pembayaran">
          {i.allocations.filter((a) => !a.releasedAt).length ? (
            <ul className="flex flex-col divide-y rounded-lg border text-sm">
              {i.allocations.filter((a) => !a.releasedAt).map((a) => <li key={a.id} className="flex justify-between gap-2 p-3"><span>{a.paymentNumber} · {a.paidOn}</span><span className="tabular-nums">{rupiah(a.amount)}</span></li>)}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Belum ada pembayaran terverifikasi untuk tagihan ini.</p>}
        </Section>
      </div>
    </>
  );
}

export default function Page(props: PageProps<"/guardian/finance/invoices/[id]">) {
  return <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>;
}
