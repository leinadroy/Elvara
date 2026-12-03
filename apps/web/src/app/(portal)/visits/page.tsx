import type { Metadata } from "next";
import { Suspense } from "react";
import type { BuildingView, VisitView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { todayJakarta } from "@/components/security/guard-data";
import { VisitCard } from "@/components/security/security-bits";
import { PreregisterForm, ReasonAction } from "@/components/security/security-forms";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Tamu saya" };

/** Praregistrasi tamu oleh pegawai (FR-27.1) dan tamu saya (FR-30.4). */
async function Content() {
  const [res, buildings] = await Promise.all([apiGet<VisitView[]>("/visits/mine"), apiGet<BuildingView[]>("/buildings")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const today = todayJakarta();
  const upcoming = res.data.filter((v) => v.status === "SCHEDULED" || v.status === "INSIDE").sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`));
  const past = res.data.filter((v) => !upcoming.includes(v));
  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <h2 className="font-semibold">Daftarkan tamu</h2>
        <PreregisterForm buildings={buildings.ok ? buildings.data.map((b) => ({ value: b.id, label: b.name })) : []} today={today} />
        <p className="text-xs text-muted-foreground">Petugas pos gedung tujuan diberi tahu pada hari kunjungan. Anda mendapat notifikasi saat tamu check-in.</p>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">Akan datang dan sedang di dalam</h2>
        {upcoming.length ? (
          <ul className="flex flex-col gap-2">
            {upcoming.map((v) => <VisitCard key={v.id} v={v} showDate actions={v.status === "SCHEDULED" ? <ReasonAction path={`/visits/${v.id}/cancel`} label="Batalkan kunjungan" subject={v.visitor.fullName} /> : null} />)}
          </ul>
        ) : <EmptyState title="Belum ada tamu terjadwal" />}
      </section>
      {past.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">Riwayat 30 hari</h2>
          <ul className="flex flex-col gap-2">{past.map((v) => <VisitCard key={v.id} v={v} showDate />)}</ul>
        </section>
      )}
    </div>
  );
}

export default function MyVisitsPage() {
  return (
    <>
      <PageHeader title="Tamu saya" description="Daftarkan tamu yang akan menemui Anda agar petugas pos siap menyambut." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
