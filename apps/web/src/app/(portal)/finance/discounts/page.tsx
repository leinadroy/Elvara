import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DISCOUNT_STATUS_LABELS, type DiscountView } from "@smart-school/contracts";
import { RevokeDiscountForm } from "@/components/finance/finance-forms";
import { DiscountStatusPill, rupiah } from "@/components/finance/finance-views";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { UrlTabs } from "@/components/services/bits";
import { apiGet, flatParams, getMe, toQuery } from "@/lib/api-server";

export const metadata: Metadata = { title: "Keringanan" };

async function Content({ searchParams }: PageProps<"/finance/discounts">) {
  const raw = await searchParams;
  const sp = flatParams(raw);
  const [me, res] = await Promise.all([getMe(), apiGet<DiscountView[]>(`/finance/discounts${toQuery(raw, ["status"])}`)]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const canRevoke = me.permissions.includes("finance:manage") || me.permissions.includes("finance:approve");
  return (
    <div className="flex flex-col gap-4">
      <UrlTabs current={sp.status ?? "all"} items={[{ key: "all", label: "Semua", href: "/finance/discounts" }, ...Object.entries(DISCOUNT_STATUS_LABELS).map(([k, label]) => ({ key: k, label, href: `/finance/discounts?status=${k}` }))]} />
      {!res.data.length ? <EmptyState title="Tidak ada keringanan" description="Ajukan keringanan dari halaman rekening siswa." /> : (
        <ul className="flex flex-col divide-y rounded-lg border text-sm">
          {res.data.map((d) => (
            <li key={d.id} className="flex flex-col gap-1 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><Link className="font-medium underline" href={`/finance/students/${d.student.id}`}>{d.student.fullName}</Link> ({d.student.classCode ?? "—"}) · {d.kind === "PERCENT" ? `${d.value}%` : rupiah(d.value)} · {d.feeItem?.name ?? "semua jenis biaya"} · {d.validFrom} s.d. {d.validTo ?? "tanpa batas"}</span>
                <DiscountStatusPill status={d.status} />
              </div>
              <span>{d.reason}</span>
              <span className="text-xs text-muted-foreground">Diajukan {d.requestedBy}{d.decidedBy ? ` · diputuskan ${d.decidedBy}` : ""}{d.decisionNote ? `: ${d.decisionNote}` : ""}{d.revokeReason ? ` · dicabut: ${d.revokeReason}` : ""}</span>
              {canRevoke && d.status === "APPROVED" && <RevokeDiscountForm id={d.id} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/finance/discounts">) {
  return (
    <>
      <PageHeader title="Keringanan" description="Potongan biaya untuk siswa tertentu. Berlaku untuk tagihan yang terbit setelah disetujui." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
