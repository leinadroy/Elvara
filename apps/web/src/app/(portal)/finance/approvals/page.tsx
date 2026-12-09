import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ADJUSTMENT_KIND_LABELS, PAYMENT_CHANNEL_LABELS, type FinanceApprovals } from "@smart-school/contracts";
import { DecisionButtons } from "@/components/finance/finance-forms";
import { rupiah } from "@/components/finance/finance-views";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section } from "@/components/services/bits";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Persetujuan keuangan" };

const Meta = ({ by, at }: { by: string | null; at: string | null }) => <span className="block text-xs text-muted-foreground">Diajukan {by ?? "—"}{at ? `, ${at.slice(0, 16).replace("T", " ")}` : ""}</span>;

async function Content() {
  const [me, res] = await Promise.all([getMe(), apiGet<FinanceApprovals>("/finance/approvals")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const d = res.data;
  const canDecide = me.permissions.includes("finance:approve");
  const total = d.discounts.length + d.adjustments.length + d.refunds.length + d.voids.length;
  if (!total) return <EmptyState title="Tidak ada pengajuan yang menunggu" />;
  const li = "flex flex-col gap-2 p-3";
  return (
    <div className="flex flex-col gap-4">
      {!canDecide && <p className="text-sm text-muted-foreground">Keputusan diambil kepala sekolah. Halaman ini menampilkan antrean untuk dipantau.</p>}
      {d.discounts.length > 0 && (
        <Section title={`Keringanan (${d.discounts.length})`}>
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {d.discounts.map((x) => (
              <li key={x.id} className={li}>
                <span><Link className="font-medium underline" href={`/finance/students/${x.student.id}`}>{x.student.fullName}</Link> ({x.student.classCode ?? "—"}) · {x.kind === "PERCENT" ? `${x.value}%` : rupiah(x.value)} · {x.feeItem?.name ?? "semua jenis biaya"} · mulai {x.validFrom}{x.validTo ? ` s.d. ${x.validTo}` : ""}</span>
                <span>{x.reason}</span>
                <Meta by={x.requestedBy} at={x.requestedAt} />
                {canDecide && <DecisionButtons kind="discount" id={x.id} />}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {d.adjustments.length > 0 && (
        <Section title={`Pengurangan & pembatalan tagihan (${d.adjustments.length})`}>
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {d.adjustments.map((x) => (
              <li key={x.id} className={li}>
                <span><span className="font-medium">{ADJUSTMENT_KIND_LABELS[x.kind]}{x.kind === "REDUCTION" ? ` ${rupiah(x.amount)}` : ""}</span> · <Link className="underline" href={`/finance/invoices/${x.invoice.id}`}>{x.invoice.number}</Link> {x.invoice.title} · {x.invoice.student.fullName}</span>
                <span className="text-xs">Total {rupiah(x.invoice.total)} · dibayar {rupiah(x.invoice.paid)} · sisa {rupiah(x.invoice.balance)}{x.kind === "CANCELLATION" && x.invoice.paid > 0 ? " · pembayaran yang sudah masuk akan menjadi saldo siswa" : ""}</span>
                <span>{x.reason}</span>
                <Meta by={x.requestedBy} at={x.requestedAt} />
                {canDecide && <DecisionButtons kind="adjustment" id={x.id} />}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {d.refunds.length > 0 && (
        <Section title={`Refund (${d.refunds.length})`}>
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {d.refunds.map((x) => (
              <li key={x.id} className={li}>
                <span><span className="font-medium">{rupiah(x.amount)}</span> · {PAYMENT_CHANNEL_LABELS[x.method]} · dari <Link className="underline" href={`/finance/payments/${x.payment.id}`}>{x.payment.number}</Link> · {x.student.fullName}</span>
                <span>{x.reason}</span>
                <Meta by={x.requestedBy} at={x.requestedAt} />
                {canDecide && <DecisionButtons kind="refund" id={x.id} />}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {d.voids.length > 0 && (
        <Section title={`Pembatalan pembayaran (${d.voids.length})`}>
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {d.voids.map((x) => (
              <li key={x.id} className={li}>
                <span><Link className="font-medium underline" href={`/finance/payments/${x.id}`}>{x.number}</Link> · {rupiah(x.amount)} · {x.paidOn} · {x.student.fullName}</span>
                <span>{x.voidReason}</span>
                <span className="text-xs">Alokasi ke tagihan dilepas; tagihan kembali belum lunas.</span>
                <Meta by={x.voidRequestedBy} at={x.voidRequestedAt} />
                {canDecide && <DecisionButtons kind="void" id={x.id} />}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <PageHeader title="Persetujuan keuangan" description="Pengajuan dari tata usaha yang perlu diputuskan kepala sekolah. Pengaju tidak dapat memutuskan pengajuannya sendiri." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
