import type { Metadata } from "next";
import { Suspense } from "react";
import { VEHICLE_TYPE_LABELS, type SchoolVehicleView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill } from "@/components/services/bits";
import { EditVehicle, VehicleForm } from "@/components/transport/transport-forms";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Kendaraan sekolah" };

async function Content() {
  const me = await getMe();
  const manager = me.permissions.includes("transport:manage");
  const [res, assets] = await Promise.all([apiGet<SchoolVehicleView[]>("/transport/vehicles"), manager && me.permissions.includes("assets:manage") ? apiGet<{ id: string; assetTag: string; name: string }[]>("/assets") : Promise.resolve(null)]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const assetOpts = assets?.ok ? assets.data.map((a) => ({ id: a.id, label: `${a.assetTag} · ${a.name}` })) : [];
  return (
    <div className="flex flex-col gap-4">
      {manager && <Section title="Tambah kendaraan" description="Nomor polisi tercatat sebagai kendaraan sekolah dan dikenali pos jaga."><VehicleForm assets={assetOpts} /></Section>}
      {!res.data.length ? <EmptyState title="Belum ada kendaraan sekolah" /> : (
        <ul className="flex flex-col gap-2">
          {res.data.map((v) => (
            <li key={v.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="flex flex-col">
                  <span className="font-semibold">{v.label} <span className="font-mono text-sm font-normal">{v.plate}</span></span>
                  <span className="text-sm text-muted-foreground">{VEHICLE_TYPE_LABELS[v.type]} · {v.seatCapacity} kursi siswa{v.asset ? ` · aset ${v.asset.assetTag}` : ""}{v.serviceNote ? ` · ${v.serviceNote}` : ""}</span>
                  {v.unsafeTicket && <span className="text-sm font-medium">Tiket {v.unsafeTicket.ticketNo} tidak aman dipakai: {v.unsafeTicket.title}</span>}
                </span>
                <StatusPill tone={!v.isActive ? "muted" : v.fit ? "ok" : "bad"}>{!v.isActive ? "Nonaktif" : v.fit ? "Layak" : "Tidak layak"}</StatusPill>
              </div>
              {manager && <EditVehicle v={v} assets={assetOpts} />}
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
      <PageHeader title="Kendaraan sekolah" description="Kapasitas kursi, status layak, dan aset terkait." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
