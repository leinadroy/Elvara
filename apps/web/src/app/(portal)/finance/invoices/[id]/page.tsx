import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ADJUSTMENT_KIND_LABELS, APPROVAL_STATUS_LABELS, periodLabel, type InvoiceDetail } from "@smart-school/contracts";
import { AdjustmentForm } from "@/components/finance/finance-forms";
import { InvoiceStatus, rupiah } from "@/components/finance/finance-views";
import { ApiErrorState, DefinitionList, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section } from "@/components/services/bits";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Detail tagihan" };

async function Content({ params }: PageProps<"/finance/invoices/[id]">) {
  const { id } = await params;
  const [me, res] = await Promise.all([getMe(), apiGet<InvoiceDetail>(`/finance/invoices/${id}`)]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const i = res.data;
  const canManage = me.permissions.includes("finance:manage");
  return (
    <>
      <PageHeader title={`Tagihan ${i.number}`} description={i.title} back={{ href: "/finance/invoices", label: "Tagihan" }} actions={<InvoiceStatus row={i} />} />
      <div className="flex flex-col gap-4">
        <Section title="Ringkasan">
          <DefinitionList
            items={[
              { label: "Siswa", value: <Link className="underline" href={`/finance/students/${i.student.id}`}>{i.student.fullName} ({i.student.nis} · {i.student.classCode ?? "—"})</Link> },
              { label: "Periode", value: periodLabel(i.period) || "—" },
              { label: "Terbit", value: i.issuedAt.slice(0, 10) },
              { label: "Jatuh tempo", value: i.dueDate },
              { label: "Total", value: rupiah(i.total) },
              { label: "Pengurangan disetujui", value: i.reduction ? rupiah(i.reduction) : "—" },
              { label: "Sudah dibayar", value: rupiah(i.paid) },
              { label: "Sisa", value: i.status === "CANCELLED" ? "Dibatalkan" : rupiah(i.balance) },
              { label: "Dibuat oleh", value: i.createdBy },
            ]}
          />
        </Section>
        <Section title="Rincian">
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {i.lines.map((l) => (
              <li key={l.id} className="flex flex-wrap justify-between gap-2 p-3">
                <span>{l.description} <span className="text-xs text-muted-foreground">({l.feeItem.name})</span></span>
                <span className="tabular-nums">{rupiah(l.unitPrice * l.quantity)}{l.discount ? ` − keringanan ${rupiah(l.discount)}` : ""} = <strong>{rupiah(l.lineTotal)}</strong></span>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Pembayaran teralokasi">
          {i.allocations.length ? (
            <ul className="flex flex-col divide-y rounded-lg border text-sm">
              {i.allocations.map((a) => (
                <li key={a.id} className={`flex flex-wrap justify-between gap-2 p-3 ${a.releasedAt ? "text-muted-foreground line-through" : ""}`}>
                  <Link className="underline" href={`/finance/payments/${a.paymentId}`}>{a.paymentNumber ?? "Pembayaran"} · {a.paidOn}</Link>
                  <span className="tabular-nums">{rupiah(a.amount)}{a.releasedReason ? ` (dilepas: ${a.releasedReason})` : ""}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Belum ada pembayaran untuk tagihan ini.</p>}
        </Section>
        <Section title="Penyesuaian" description="Pengurangan dan pembatalan berlaku setelah disetujui kepala sekolah.">
          {i.adjustments.length > 0 && (
            <ul className="flex flex-col divide-y rounded-lg border text-sm">
              {i.adjustments.map((a) => (
                <li key={a.id} className="flex flex-col gap-0.5 p-3">
                  <span className="font-medium">{ADJUSTMENT_KIND_LABELS[a.kind]}{a.kind === "REDUCTION" ? ` ${rupiah(a.amount)}` : ""} · {APPROVAL_STATUS_LABELS[a.status]}</span>
                  <span>{a.reason}</span>
                  <span className="text-xs text-muted-foreground">Diajukan {a.requestedBy}, {a.requestedAt.slice(0, 10)}{a.decidedBy ? ` · diputuskan ${a.decidedBy}` : ""}{a.decisionNote ? `: ${a.decisionNote}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
          {canManage && i.status !== "CANCELLED" && !i.hasPendingAdjustment && <AdjustmentForm invoiceId={i.id} />}
          {i.hasPendingAdjustment && <p className="text-sm text-muted-foreground">Ada pengajuan yang menunggu keputusan kepala sekolah.</p>}
        </Section>
      </div>
    </>
  );
}

export default function Page(props: PageProps<"/finance/invoices/[id]">) {
  return <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>;
}
