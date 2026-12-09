import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PAYMENT_CHANNEL_LABELS, REFUND_STATUS_LABELS, type RefundView } from "@smart-school/contracts";
import { RefundPaidForm } from "@/components/finance/finance-forms";
import { RefundStatusPill, rupiah } from "@/components/finance/finance-views";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { UrlTabs } from "@/components/services/bits";
import { apiGet, flatParams, getMe, toQuery } from "@/lib/api-server";

export const metadata: Metadata = { title: "Refund" };

async function Content({ searchParams }: PageProps<"/finance/refunds">) {
  const raw = await searchParams;
  const sp = flatParams(raw);
  const [me, res] = await Promise.all([getMe(), apiGet<RefundView[]>(`/finance/refunds${toQuery(raw, ["status"])}`)]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const canManage = me.permissions.includes("finance:manage");
  return (
    <div className="flex flex-col gap-4">
      <UrlTabs current={sp.status ?? "all"} items={[{ key: "all", label: "Semua", href: "/finance/refunds" }, ...Object.entries(REFUND_STATUS_LABELS).map(([k, label]) => ({ key: k, label, href: `/finance/refunds?status=${k}` }))]} />
      {!res.data.length ? <EmptyState title="Tidak ada refund" description="Ajukan refund dari halaman pembayaran yang punya saldo." /> : (
        <ul className="flex flex-col divide-y rounded-lg border text-sm">
          {res.data.map((r) => (
            <li key={r.id} className="flex flex-col gap-1 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><span className="font-medium">{rupiah(r.amount)}</span> · {PAYMENT_CHANNEL_LABELS[r.method]} · {r.student.fullName} · dari <Link className="underline" href={`/finance/payments/${r.payment.id}`}>{r.payment.number}</Link></span>
                <RefundStatusPill status={r.status} />
              </div>
              <span>{r.reason}</span>
              <span className="text-xs text-muted-foreground">Diajukan {r.requestedBy}{r.decidedBy ? ` · diputuskan ${r.decidedBy}` : ""}{r.decisionNote ? `: ${r.decisionNote}` : ""}{r.paidOn ? ` · dibayarkan ${r.paidOn}` : ""}</span>
              {canManage && r.status === "APPROVED" && <RefundPaidForm id={r.id} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/finance/refunds">) {
  return (
    <>
      <PageHeader title="Refund" description="Pengembalian dana dari saldo pembayaran, setelah disetujui kepala sekolah." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
