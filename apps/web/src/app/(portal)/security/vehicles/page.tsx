import type { Metadata } from "next";
import { Suspense } from "react";
import type { SecurityBoard, VehicleBoard, VehicleVisitView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { activePosts } from "@/components/security/guard-data";
import { VehicleCard } from "@/components/security/incident-bits";
import { DutyNotice } from "@/components/security/security-bits";
import { VehicleEntryForm, VehicleExitAction } from "@/components/security/vehicle-forms";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Kendaraan di pos" };

async function Content() {
  const [board, vehicles, options, exited] = await Promise.all([
    apiGet<SecurityBoard>("/security/board"),
    apiGet<VehicleBoard>("/security/vehicles"),
    apiGet<{ id: string; name: string; buildingId: string; buildingName: string }[]>("/security/post-options"),
    apiGet<VehicleVisitView[]>("/security/vehicles/exited-today"),
  ]);
  if (!board.ok) return <ApiErrorState status={board.status} error={board.error} />;
  if (!vehicles.ok) return <ApiErrorState status={vehicles.status} error={vehicles.error} />;
  const duty = board.data.duty;
  const posts = activePosts(duty, options.ok ? options.data : []);
  const v = vehicles.data;
  const areas = v.areas.filter((a) => duty.activeBuildingIds.includes(a.building.id)).map((a) => ({ id: a.id, name: a.name, buildingId: a.building.id, buildingName: a.building.name }));
  const others = v.inside.filter((x) => !x.notExited);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <DutyNotice duty={duty} />
      {v.areas.some((a) => a.capacity) && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Okupansi area parkir (perkiraan)">
          {v.areas.filter((a) => a.capacity).map((a) => (
            <li key={a.id} className="rounded-2xl border bg-card p-3 text-sm">
              <p className="text-muted-foreground">{a.name} · {a.building.name}</p>
              <p className="text-xl font-semibold tabular-nums">{a.occupied}/{a.capacity}</p>
              <p className="text-xs text-muted-foreground">perkiraan, dari catatan pos</p>
            </li>
          ))}
        </ul>
      )}
      {v.notExited.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="belum-keluar">
          <h2 id="belum-keluar" className="font-semibold">Belum keluar saat pos tutup ({v.notExited.length})</h2>
          <p className="text-sm text-muted-foreground">Periksa ke area parkir. Bila kendaraan sudah tidak ada, catat keluar.</p>
          <ul className="flex flex-col gap-2">{v.notExited.map((x) => <VehicleCard key={x.id} v={x} actions={<VehicleExitAction id={x.id} plate={x.plate} posts={posts} />} />)}</ul>
        </section>
      )}
      <section className="flex flex-col gap-2" aria-labelledby="di-dalam">
        <h2 id="di-dalam" className="font-semibold">Di dalam ({others.length})</h2>
        {others.length ? (
          <ul className="flex flex-col gap-2">{others.map((x) => <VehicleCard key={x.id} v={x} actions={<VehicleExitAction id={x.id} plate={x.plate} posts={posts} />} />)}</ul>
        ) : <EmptyState title="Tidak ada kendaraan tamu atau vendor di dalam" />}
      </section>
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4" aria-labelledby="masuk">
        <h2 id="masuk" className="font-semibold">Kendaraan masuk</h2>
        <VehicleEntryForm posts={posts} areas={areas} />
      </section>
      {exited.ok && exited.data.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="keluar">
          <h2 id="keluar" className="font-semibold">Sudah keluar hari ini ({exited.data.length})</h2>
          <ul className="flex flex-col gap-2">{exited.data.map((x) => <VehicleCard key={x.id} v={x} />)}</ul>
        </section>
      )}
    </div>
  );
}

export default function SecurityVehiclesPage() {
  return (
    <>
      <PageHeader title="Kendaraan di pos" description="Kendaraan tamu, vendor, dan pengiriman: catat masuk dan keluar. Kendaraan pegawai terdaftar tidak perlu dicatat." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
