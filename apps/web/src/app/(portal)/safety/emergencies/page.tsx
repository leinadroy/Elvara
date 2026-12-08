import type { Metadata } from "next";
import { Suspense } from "react";
import type { EmergencyView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { SosCard } from "@/components/safety/safety-bits";
import { AutoRefresh } from "@/components/safety/safety-forms";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "SOS" };

async function Content() {
  const me = await getMe();
  const responder = me.permissions.includes("sos:respond");
  const res = await apiGet<EmergencyView[]>(responder ? "/safety/emergencies" : "/safety/emergencies/mine");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const active = res.data.filter((e) => e.status === "SENT" || e.status === "ACKNOWLEDGED" || e.status === "RESPONDING");
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <AutoRefresh seconds={10} />
      {!res.data.length ? (
        <EmptyState title={responder ? "Tidak ada SOS aktif" : "Belum ada SOS"} description={responder ? "SOS baru muncul di sini dan dikirim sebagai notifikasi. Halaman ini memuat ulang setiap 10 detik." : undefined} />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{active.length} aktif{responder ? " · termasuk yang ditutup dalam 24 jam terakhir" : ""}</p>
          <ul className="flex flex-col gap-2">{res.data.map((e) => <SosCard key={e.id} e={e} href={`/safety/emergencies/${e.id}`} />)}</ul>
        </>
      )}
    </div>
  );
}

export default function EmergenciesPage() {
  return (
    <>
      <PageHeader title="SOS" description="Akui secepatnya: SOS yang belum diakui dalam 2 menit dieskalasi ke kepala sekolah dan admin." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
