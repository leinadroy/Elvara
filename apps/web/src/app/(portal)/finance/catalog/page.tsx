import type { Metadata } from "next";
import { Suspense } from "react";
import { FEE_CATEGORY_LABELS, FEE_FREQUENCY_LABELS, type FeeItemView, type FeePlanView } from "@smart-school/contracts";
import { ActionButton } from "@/components/actions";
import { EditFeeItem, FeeItemForm, FeePlanForm } from "@/components/finance/finance-forms";
import { rupiah } from "@/components/finance/finance-views";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill } from "@/components/services/bits";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Jenis & rencana biaya" };

type Options = { years: { id: string; name: string; active: boolean }[]; grades: { id: string; name: string }[] };

async function Content() {
  const [me, items, plans, opts] = await Promise.all([getMe(), apiGet<FeeItemView[]>("/finance/fee-items"), apiGet<FeePlanView[]>("/finance/fee-plans?includeRetired=1"), apiGet<Options>("/finance/options")]);
  if (!items.ok) return <ApiErrorState status={items.status} error={items.error} />;
  const canManage = me.permissions.includes("finance:manage");
  return (
    <div className="flex flex-col gap-4">
      <Section title="Jenis biaya">
        <ul className="flex flex-col divide-y rounded-lg border text-sm">
          {items.data.map((i) => (
            <li key={i.id} className="flex flex-col gap-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><span className="font-mono text-xs">{i.code}</span> <span className="font-medium">{i.name}</span> <span className="text-xs text-muted-foreground">· {FEE_CATEGORY_LABELS[i.category]}{i.description ? ` · ${i.description}` : ""}</span></span>
                <StatusPill tone={i.isActive ? "ok" : "muted"}>{i.isActive ? "Aktif" : "Nonaktif"}</StatusPill>
              </div>
              {canManage && <EditFeeItem item={i} />}
            </li>
          ))}
          {!items.data.length && <li className="p-3 text-muted-foreground">Belum ada jenis biaya.</li>}
        </ul>
        {canManage && <details className="mt-2"><summary className="cursor-pointer text-sm font-medium">Tambah jenis biaya</summary><div className="mt-2"><FeeItemForm /></div></details>}
      </Section>
      <Section title="Rencana biaya" description="Tarif per tahun ajaran dan tingkat. Rencana tidak diubah setelah dibuat; buat rencana baru untuk tarif baru.">
        {plans.ok && plans.data.length ? (
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {plans.data.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span>
                  <span className="font-medium">{p.name}</span> · {p.feeItem.name} · {FEE_FREQUENCY_LABELS[p.frequency]} · {rupiah(p.amount)}
                  <span className="block text-xs text-muted-foreground">{p.academicYear.name} · {p.gradeLevels.length ? p.gradeLevels.map((g) => g.name).join(", ") : "semua tingkat"} · {p.batchCount} penerbitan</span>
                </span>
                <span className="flex items-center gap-2">
                  <StatusPill tone={p.isActive ? "ok" : "muted"}>{p.isActive ? "Aktif" : "Dihentikan"}</StatusPill>
                  {canManage && p.isActive && <ActionButton path={`/finance/fee-plans/${p.id}/retire`} label="Hentikan" confirm="Hentikan rencana ini? Tagihan yang sudah terbit tidak berubah; rencana tidak bisa dipakai menerbitkan tagihan baru." />}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Belum ada rencana biaya.</p>}
        {canManage && opts.ok && (
          <details className="mt-2"><summary className="cursor-pointer text-sm font-medium">Buat rencana biaya</summary><div className="mt-2"><FeePlanForm items={items.data} years={opts.data.years} grades={opts.data.grades} /></div></details>
        )}
      </Section>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <PageHeader title="Jenis & rencana biaya" description="Katalog jenis biaya dan tarif yang dipakai untuk menerbitkan tagihan." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
