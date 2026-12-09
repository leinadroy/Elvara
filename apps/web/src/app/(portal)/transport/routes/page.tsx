import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { SchoolVehicleView, TransportRouteView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { rupiah, Section, StatusPill } from "@/components/services/bits";
import { RouteForm } from "@/components/transport/transport-forms";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Rute antar-jemput" };

async function Content() {
  const me = await getMe();
  const manager = me.permissions.includes("transport:manage");
  const [res, vehicles, employees] = await Promise.all([
    apiGet<TransportRouteView[]>("/transport/routes"),
    apiGet<SchoolVehicleView[]>("/transport/vehicles"),
    manager ? apiGet<{ id: string; fullName: string }[]>("/transport/employees") : Promise.resolve(null),
  ]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const vOpts = vehicles.ok ? vehicles.data.filter((v) => v.isActive).map((v) => ({ id: v.id, label: `${v.label} · ${v.seatCapacity} kursi` })) : [];
  return (
    <div className="flex flex-col gap-4">
      {manager && <Section title="Tambah rute" description="Setelah rute dibuat, buka rute untuk menyusun halte dan menugaskan pendamping."><RouteForm vehicles={vOpts} employees={employees?.ok ? employees.data : []} /></Section>}
      {!res.data.length ? <EmptyState title="Belum ada rute" /> : (
        <ul className="flex flex-col gap-2">
          {res.data.map((r) => (
            <li key={r.id}>
              <Link href={`/transport/routes/${r.id}`} className="flex flex-col gap-1 rounded-2xl border bg-card p-4 hover:border-primary">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{r.code} · {r.name}</span>
                  <StatusPill tone={r.isActive ? "ok" : "muted"}>{r.isActive ? "Aktif" : "Nonaktif"}</StatusPill>
                </span>
                <span className="text-sm text-muted-foreground">{r.defaultVehicle ? `${r.defaultVehicle.label} (${r.defaultVehicle.plate})` : "Kendaraan belum ditentukan"} · {r.current ? `${r.current.stops.length} halte (versi ${r.current.versionNo})` : "belum ada halte"}{r.upcoming.length ? ` · ${r.upcoming.length} versi akan berlaku` : ""}</span>
                <span className="text-sm">Kursi {r.counts.accepted}/{r.counts.capacity ?? "—"} · menunggu {r.counts.applied} · daftar tunggu {r.counts.waitlisted} · tarif {r.feeRoundTrip ? `${rupiah(r.feeRoundTrip)} pulang-pergi` : "belum ditetapkan"}{r.feeOneWay ? `, ${rupiah(r.feeOneWay)} satu arah` : ""}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <>
      <PageHeader title="Rute antar-jemput" description="Rute, kendaraan bawaan, halte berurutan, dan pendamping." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
