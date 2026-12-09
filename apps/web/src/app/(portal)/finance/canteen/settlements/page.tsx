import type { Metadata } from "next";
import { Suspense } from "react";
import type { SettlementOverview } from "@smart-school/contracts";
import { SettlementActions, SettlementCreateForm } from "@/components/finance/finance-forms";
import { rupiah, SettlementList } from "@/components/finance/finance-views";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section } from "@/components/services/bits";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Setoran kios" };

async function Content() {
  const [me, res] = await Promise.all([getMe(), apiGet<SettlementOverview>("/finance/canteen-settlements")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const d = res.data;
  const canManage = me.permissions.includes("finance:manage");
  return (
    <div className="flex flex-col gap-4">
      <Section title="Belum disetor" description="Pesanan yang dibayar dengan saldo kantin dan sudah diambil atau tidak diambil. Pesanan yang dibatalkan tidak dihitung karena saldonya sudah kembali.">
        <ul className="flex flex-col divide-y rounded-lg border text-sm">
          {d.tenants.map((t) => (
            <li key={t.id} className="flex flex-wrap justify-between gap-2 p-3">
              <span>{t.name} <span className="text-xs text-muted-foreground">({t.code}){t.oldestDate ? ` · sejak ${t.oldestDate}` : ""}</span></span>
              <span className="tabular-nums">{t.unsettledCount} pesanan · <strong>{rupiah(t.unsettledAmount)}</strong></span>
            </li>
          ))}
        </ul>
        {canManage && <SettlementCreateForm tenants={d.tenants} />}
      </Section>
      <Section title="Riwayat setoran">
        <SettlementList rows={d.settlements} actions={canManage ? (s) => <SettlementActions id={s.id} /> : undefined} />
      </Section>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <PageHeader title="Setoran kios" description="Bayarkan hasil pesanan saldo kantin ke setiap kios. Tanggal bayar mengikuti tutup periode keuangan." back={{ href: "/finance/canteen", label: "Saldo kantin" }} />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
