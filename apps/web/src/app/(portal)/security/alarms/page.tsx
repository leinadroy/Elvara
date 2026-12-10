import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { AlarmView } from "@smart-school/contracts";
import { Pager } from "@/components/finance/finance-views";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { AlarmCard } from "@/components/security/r4c2-bits";
import { RaiseAlarmForm } from "@/components/security/r4c2-forms";
import { apiGet, flatParams, getMe, toQuery } from "@/lib/api-server";

export const metadata: Metadata = { title: "Alarm" };

type Page = { items: AlarmView[]; page: number; pageSize: number; total: number };

async function Content({ searchParams }: PageProps<"/security/alarms">) {
  const sp = flatParams(await searchParams);
  const status = sp.status === "CLOSED" ? "CLOSED" : "ACTIVE";
  const [me, res, locs] = await Promise.all([
    getMe(),
    apiGet<Page>(`/security/alarms${toQuery({ status, page: sp.page }, ["status", "page"])}`),
    apiGet<{ id: string; name: string }[]>("/security/incidents/location-options"),
  ]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const canRaise = me.permissions.includes("security:operate");
  const buildings = locs.ok ? locs.data.map((b) => ({ value: b.id, label: b.name })) : [];
  const tab = (s: string, label: string) => (
    <Link href={`/security/alarms${s === "ACTIVE" ? "" : `?status=${s}`}`} aria-current={status === s ? "page" : undefined} className={`rounded-full border px-3 py-1 text-sm ${status === s ? "border-primary bg-accent font-medium text-accent-foreground" : "hover:bg-muted"}`}>{label}</Link>
  );
  return (
    <div className="flex flex-col gap-6">
      {canRaise && (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold">Catat alarm</h2>
          <div className="rounded-2xl border bg-card p-4">
            <RaiseAlarmForm buildings={buildings} canTest={me.permissions.includes("access:manage")} />
            <p className="mt-2 text-xs text-muted-foreground">Petugas hanya dapat mencatat alarm untuk gedung pos yang sedang dijaga. Alarm dari panel alarm masuk sendiri lewat API perangkat.</p>
          </div>
        </section>
      )}
      <nav aria-label="Status alarm" className="flex gap-2">{tab("ACTIVE", "Belum ditutup")}{tab("CLOSED", "Ditutup")}</nav>
      {res.data.items.length ? (
        <ul className="flex flex-col gap-3">{res.data.items.map((a) => <AlarmCard key={a.id} a={a} />)}</ul>
      ) : (
        <EmptyState title={status === "ACTIVE" ? "Tidak ada alarm yang belum ditutup" : "Belum ada alarm ditutup"} description="Alarm baru juga dikirim sebagai notifikasi kepada petugas yang bertugas di gedung itu dan admin." />
      )}
      <Pager basePath="/security/alarms" sp={sp} page={res.data.page} pageSize={res.data.pageSize} total={res.data.total} />
    </div>
  );
}

export default function AlarmsPage(props: PageProps<"/security/alarms">) {
  return (
    <>
      <PageHeader title="Alarm" description="Akui alarm secepatnya. Alarm yang belum diakui 2 menit diteruskan ke kepala sekolah. Alarm UJI tidak diteruskan dan tidak dihitung." />
      <Suspense fallback={<LoadingBlock rows={5} />}><Content {...props} /></Suspense>
    </>
  );
}
