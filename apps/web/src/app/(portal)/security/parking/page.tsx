import type { Metadata } from "next";
import { Suspense } from "react";
import { VEHICLE_TYPE_LABELS, type OwnVehicleView, type ParkingAreaView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { AreaToggle, EmployeeVehicleForm, ParkingAreaForm, RemoveVehicleButton } from "@/components/security/vehicle-forms";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Area parkir dan kendaraan pegawai" };

async function Content() {
  const [areas, locs, vehicles, hosts] = await Promise.all([
    apiGet<ParkingAreaView[]>("/security/parking-areas"),
    apiGet<{ id: string; name: string }[]>("/security/incidents/location-options"),
    apiGet<OwnVehicleView[]>("/security/employee-vehicles"),
    apiGet<{ id: string; name: string; position: string }[]>("/security/hosts"),
  ]);
  if (!areas.ok) return <ApiErrorState status={areas.status} error={areas.error} />;
  const buildings = locs.ok ? locs.data.map((b) => ({ value: b.id, label: b.name })) : [];
  const employees = hosts.ok ? hosts.data.map((h) => ({ value: h.id, label: `${h.name} · ${h.position}` })) : [];
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Area parkir</h2>
        <div className="rounded-2xl border bg-card p-4"><ParkingAreaForm buildings={buildings} /></div>
        {areas.data.length ? (
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full min-w-[560px] text-sm">
              <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="px-3 py-2 font-medium">Area</th><th className="px-3 py-2 font-medium">Gedung</th><th className="px-3 py-2 font-medium">Terisi (perkiraan)</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2" /></tr></thead>
              <tbody className="divide-y">
                {areas.data.map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2 font-medium">{a.name}</td>
                    <td className="px-3 py-2">{a.building.name}</td>
                    <td className="px-3 py-2 tabular-nums">{a.occupied}{a.capacity ? ` / ${a.capacity}` : ""}</td>
                    <td className="px-3 py-2">{a.isActive ? "Aktif" : "Nonaktif"}</td>
                    <td className="px-3 py-2 text-right"><AreaToggle id={a.id} name={a.name} isActive={a.isActive} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="Belum ada area parkir" description="Tambahkan area per gedung agar petugas dapat mencatat lokasi kendaraan tamu." />}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Kendaraan pegawai terdaftar</h2>
        <p className="text-sm text-muted-foreground">Pegawai juga dapat mendaftarkan kendaraannya sendiri di menu Kendaraan saya. Petugas yang mencari nomor polisi hanya melihat nama pemilik dan jenis.</p>
        <div className="rounded-2xl border bg-card p-4"><EmployeeVehicleForm employees={employees} /></div>
        {!vehicles.ok ? <ApiErrorState status={vehicles.status} error={vehicles.error} /> : vehicles.data.length ? (
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full min-w-[480px] text-sm">
              <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="px-3 py-2 font-medium">Nomor polisi</th><th className="px-3 py-2 font-medium">Jenis</th><th className="px-3 py-2 font-medium">Pemilik</th><th className="px-3 py-2" /></tr></thead>
              <tbody className="divide-y">
                {vehicles.data.map((v) => (
                  <tr key={v.id}>
                    <td className="px-3 py-2 font-mono">{v.plate}</td>
                    <td className="px-3 py-2">{VEHICLE_TYPE_LABELS[v.type]}</td>
                    <td className="px-3 py-2">{v.owner?.name ?? "—"}</td>
                    <td className="px-3 py-2 text-right"><RemoveVehicleButton id={v.id} plate={v.plate} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="Belum ada kendaraan pegawai terdaftar" />}
      </section>
    </div>
  );
}

export default function ParkingPage() {
  return (
    <>
      <PageHeader title="Area parkir dan kendaraan pegawai" description="Area parkir per gedung dan kendaraan pegawai yang tidak perlu dicatat harian di pos." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
