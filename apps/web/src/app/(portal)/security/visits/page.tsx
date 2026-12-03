import type { Metadata } from "next";
import { Suspense } from "react";
import type { ParkingAreaView, SecurityBoard, VisitView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { activePosts } from "@/components/security/guard-data";
import { DutyNotice, VisitCard } from "@/components/security/security-bits";
import { CheckInAction, CheckOutAction, WalkInForm } from "@/components/security/security-forms";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Tamu di pos" };

async function Content() {
  const [board, options, hosts, today, areaRes] = await Promise.all([
    apiGet<SecurityBoard>("/security/board"),
    apiGet<{ id: string; name: string; buildingId: string; buildingName: string }[]>("/security/post-options"),
    apiGet<{ id: string; name: string; position: string }[]>("/security/hosts"),
    apiGet<VisitView[]>("/security/visits"),
    apiGet<ParkingAreaView[]>("/security/parking-areas"),
  ]);
  const areas = areaRes.ok ? areaRes.data.filter((a) => a.isActive).map((a) => ({ id: a.id, name: a.name, buildingId: a.building.id, buildingName: a.building.name })) : [];
  if (!board.ok) return <ApiErrorState status={board.status} error={board.error} />;
  const b = board.data;
  const posts = activePosts(b.duty, options.ok ? options.data : []);
  const canIn = (v: VisitView) => b.duty.activeBuildingIds.includes(v.building.id);
  const done = today.ok ? today.data.filter((v) => v.status !== "INSIDE" && v.status !== "SCHEDULED") : [];
  // Gedung tujuan tamu datang langsung: gedung pos yang sedang dijaga.
  const myBuildings = [...new Map((options.ok ? options.data : []).filter((o) => b.duty.activeBuildingIds.includes(o.buildingId)).map((o) => [o.buildingId, o.buildingName])).entries()].map(([value, label]) => ({ value, label }));
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <DutyNotice duty={b.duty} />
      <section className="flex flex-col gap-2" aria-labelledby="di-dalam">
        <h2 id="di-dalam" className="font-semibold">Di dalam ({b.inside.length})</h2>
        {b.inside.length ? (
          <ul className="flex flex-col gap-2">
            {b.inside.map((v) => <VisitCard key={v.id} v={v} showDate={v.overdue} actions={<CheckOutAction visitId={v.id} visitor={v.visitor.fullName} posts={posts} vehicle={v.vehicle} />} />)}
          </ul>
        ) : <EmptyState title="Tidak ada tamu di dalam" />}
      </section>
      <section className="flex flex-col gap-2" aria-labelledby="dijadwalkan">
        <h2 id="dijadwalkan" className="font-semibold">Dijadwalkan hari ini ({b.expected.length})</h2>
        {b.expected.length ? (
          <ul className="flex flex-col gap-2">
            {b.expected.map((v) => <VisitCard key={v.id} v={v} actions={canIn(v) ? <CheckInAction visitId={v.id} posts={posts} areas={areas} buildingId={v.building.id} /> : null} />)}
          </ul>
        ) : <EmptyState title="Tidak ada tamu terjadwal" description="Tamu yang didaftarkan pegawai lewat menu Tamu saya muncul di sini pada harinya." />}
      </section>
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4" aria-labelledby="datang-langsung">
        <h2 id="datang-langsung" className="font-semibold">Tamu datang langsung</h2>
        <WalkInForm posts={posts} buildings={myBuildings} areas={areas} hosts={hosts.ok ? hosts.data.map((h) => ({ value: h.id, label: `${h.name} · ${h.position}` })) : []} />
      </section>
      {done.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="selesai">
          <h2 id="selesai" className="font-semibold">Selesai dan lainnya hari ini</h2>
          <ul className="flex flex-col gap-2">{done.map((v) => <VisitCard key={v.id} v={v} />)}</ul>
        </section>
      )}
    </div>
  );
}

export default function SecurityVisitsPage() {
  return (
    <>
      <PageHeader title="Tamu di pos" description="Check-in setelah identitas diperiksa, check-out saat tamu keluar dan badge dikembalikan." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
