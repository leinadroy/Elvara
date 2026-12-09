import type { Metadata } from "next";
import { Suspense } from "react";
import type { SettlementOverview } from "@smart-school/contracts";
import { Figure, rupiah, SettlementList } from "@/components/finance/finance-views";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section } from "@/components/services/bits";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Setoran saldo kantin" };

async function Content() {
  const res = await apiGet<SettlementOverview>("/finance/canteen-settlements/mine");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const t = res.data.tenants[0];
  return (
    <div className="flex flex-col gap-4">
      {t && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Figure label="Belum disetor" value={rupiah(t.unsettledAmount)} note={`${t.unsettledCount} pesanan saldo${t.oldestDate ? ` sejak ${t.oldestDate}` : ""}`} />
          <Figure label="Menunggu dibayarkan" value={rupiah(res.data.settlements.filter((s) => s.status === "OPEN").reduce((n, s) => n + s.amount, 0))} />
        </div>
      )}
      <Section title="Riwayat setoran" description="Dibuat dan dibayarkan oleh tata usaha. Anda menerima notifikasi saat setoran dibayarkan.">
        <SettlementList rows={res.data.settlements} />
      </Section>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <PageHeader title="Setoran saldo kantin" description="Pesanan yang dibayar siswa dengan saldo kantin tidak diterima tunai di kios; sekolah menyetorkannya ke kios secara berkala." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
