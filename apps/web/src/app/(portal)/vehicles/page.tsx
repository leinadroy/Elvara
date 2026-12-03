import type { Metadata } from "next";
import { Suspense } from "react";
import { VEHICLE_TYPE_LABELS, type OwnVehicleView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { OwnVehicleForm, RemoveVehicleButton } from "@/components/security/vehicle-forms";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Kendaraan saya" };

async function Content() {
  const res = await apiGet<OwnVehicleView[]>("/vehicles/mine");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="rounded-2xl border bg-card p-4"><OwnVehicleForm /></div>
      {res.data.length ? (
        <ul className="flex flex-col gap-2">
          {res.data.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-card p-4">
              <span><span className="font-mono text-lg font-semibold">{v.plate}</span> <span className="text-sm text-muted-foreground">· {VEHICLE_TYPE_LABELS[v.type]}</span></span>
              <RemoveVehicleButton id={v.id} plate={v.plate} />
            </li>
          ))}
        </ul>
      ) : <EmptyState title="Belum ada kendaraan terdaftar" description="Kendaraan terdaftar tidak dicatat masuk/keluar setiap hari di pos." />}
      <p className="text-xs text-muted-foreground">Petugas pos yang mencari nomor polisi Anda hanya melihat nama dan jenis kendaraan. Kendaraan dilepas dari daftar bila Anda tidak lagi aktif sebagai pegawai.</p>
    </div>
  );
}

export default function MyVehiclesPage() {
  return (
    <>
      <PageHeader title="Kendaraan saya" description="Daftarkan kendaraan pribadi sekali agar petugas pos mengenalinya." />
      <Suspense fallback={<LoadingBlock rows={3} />}><Content /></Suspense>
    </>
  );
}
