import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PAYMENT_CHANNEL_LABELS, PAYMENT_PURPOSE_LABELS, PAYMENT_SOURCE_LABELS, type PaymentDetail } from "@smart-school/contracts";
import { PaymentActions, ProofLink, RefundPaidForm } from "@/components/finance/finance-forms";
import { InvoiceTable, PaymentStatusPill, RefundStatusPill, rupiah } from "@/components/finance/finance-views";
import { ApiErrorState, DefinitionList, LinkButton, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section } from "@/components/services/bits";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Detail pembayaran" };

async function Content({ params }: PageProps<"/finance/payments/[id]">) {
  const { id } = await params;
  const [me, res] = await Promise.all([getMe(), apiGet<PaymentDetail>(`/finance/payments/${id}`)]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const p = res.data;
  const canManage = me.permissions.includes("finance:manage");
  return (
    <>
      <PageHeader
        title={p.number ? `Pembayaran ${p.number}` : "Konfirmasi transfer"}
        description={`${p.student.fullName} · ${rupiah(p.amount)}`}
        back={{ href: "/finance/payments", label: "Pembayaran" }}
        actions={<div className="flex items-center gap-2"><PaymentStatusPill status={p.status} voidRequested={p.voidRequested} />{p.number && <LinkButton href={`/finance/payments/${p.id}/receipt`} variant="outline">Kuitansi</LinkButton>}</div>}
      />
      <div className="flex flex-col gap-4">
        <Section title="Ringkasan">
          <DefinitionList
            items={[
              { label: "Siswa", value: <Link className="underline" href={`/finance/students/${p.student.id}`}>{p.student.fullName} ({p.student.nis} · {p.student.classCode ?? "—"})</Link> },
              { label: "Tanggal bayar", value: p.paidOn },
              { label: "Cara", value: `${PAYMENT_CHANNEL_LABELS[p.channel]} · ${PAYMENT_SOURCE_LABELS[p.source]}` },
              { label: "Referensi", value: p.externalRef ?? "—" },
              { label: "Penyetor", value: p.payerName ?? "—" },
              { label: "Untuk", value: PAYMENT_PURPOSE_LABELS[p.purpose] },
              { label: "Nominal", value: rupiah(p.amount) },
              { label: "Teralokasi", value: rupiah(p.allocated) },
              { label: "Refund", value: p.refunded ? rupiah(p.refunded) : "—" },
              { label: "Saldo", value: p.credit ? rupiah(p.credit) : "—" },
              { label: "Dikirim oleh", value: `${p.submittedBy}, ${p.createdAt.slice(0, 10)}` },
              { label: "Dikonfirmasi", value: p.confirmedBy ? `${p.confirmedBy}, ${p.confirmedAt?.slice(0, 10)}` : "—" },
              { label: "Bukti", value: p.hasProof ? <ProofLink id={p.id} /> : "Tidak ada" },
              ...(p.note ? [{ label: "Catatan", value: p.note }] : []),
              ...(p.rejectReason ? [{ label: "Alasan ditolak", value: `${p.rejectReason} (${p.rejectedBy ?? "—"})` }] : []),
              ...(p.voidReason ? [{ label: "Alasan pembatalan", value: `${p.voidReason} · diajukan ${p.voidRequestedBy ?? "—"}${p.voidedAt ? ` · dibatalkan ${p.voidedAt.slice(0, 10)}` : ""}` }] : []),
              { label: "Mutasi rekening", value: p.reconciled.length ? p.reconciled.map((r) => `${r.txDate} ${rupiah(r.amount)}`).join(", ") : p.channel === "BANK_TRANSFER" ? "Belum dicocokkan" : "—" },
            ]}
          />
          <PaymentActions id={p.id} status={p.status} voidRequested={p.voidRequested} credit={p.credit} canManage={canManage} hasProof={p.hasProof} topupRefundable={p.purpose === "CANTEEN_TOPUP" ? p.amount - p.refunded : 0} />
        </Section>
        {p.status === "PENDING" && (
          <Section title="Tagihan belum lunas siswa ini" description="Setelah diverifikasi, dana dialokasikan ke tagihan pilihan wali lalu tagihan jatuh tempo paling awal.">
            <InvoiceTable rows={p.openInvoices} showStudent={false} />
          </Section>
        )}
        <Section title="Alokasi">
          {p.allocations.length ? (
            <ul className="flex flex-col divide-y rounded-lg border text-sm">
              {p.allocations.map((a) => (
                <li key={a.id} className={`flex flex-wrap justify-between gap-2 p-3 ${a.releasedAt ? "text-muted-foreground line-through" : ""}`}>
                  <Link className="underline" href={`/finance/invoices/${a.invoiceId}`}>{a.invoiceNumber} · {a.title}</Link>
                  <span className="tabular-nums">{rupiah(a.amount)}{a.releasedReason ? ` (dilepas: ${a.releasedReason})` : ""}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Belum dialokasikan.</p>}
        </Section>
        {p.refunds.length > 0 && (
          <Section title="Refund">
            <ul className="flex flex-col divide-y rounded-lg border text-sm">
              {p.refunds.map((r) => (
                <li key={r.id} className="flex flex-col gap-1 p-3">
                  <span className="flex flex-wrap items-center gap-2 font-medium">{rupiah(r.amount)} · {PAYMENT_CHANNEL_LABELS[r.method]} <RefundStatusPill status={r.status} /></span>
                  <span>{r.reason}</span>
                  <span className="text-xs text-muted-foreground">Diajukan {r.requestedBy}{r.decidedBy ? ` · diputuskan ${r.decidedBy}` : ""}{r.decisionNote ? `: ${r.decisionNote}` : ""}{r.paidOn ? ` · dibayarkan ${r.paidOn}${r.paidRef ? ` (${r.paidRef})` : ""}` : ""}</span>
                  {canManage && r.status === "APPROVED" && <RefundPaidForm id={r.id} />}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </>
  );
}

export default function Page(props: PageProps<"/finance/payments/[id]">) {
  return <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>;
}
