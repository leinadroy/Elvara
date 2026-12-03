import type { Metadata } from "next";
import { Suspense } from "react";
import { VEHICLE_CATEGORY_LABELS, VEHICLE_TYPE_LABELS, type VehicleCategory, type VehicleType } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { todayJakarta } from "@/components/security/guard-data";
import { apiGet, flatParams } from "@/lib/api-server";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Kendaraan per periode" };

type Row = { id: string; date: string; entryTime: string; exitTime: string | null; plate: string; type: VehicleType; category: VehicleCategory; building: string; parkingArea: string | null; status: "INSIDE" | "EXITED"; notExited: boolean };

async function Content({ searchParams }: PageProps<"/security/reports/vehicles">) {
  const sp = flatParams(await searchParams);
  const to = sp.to ?? todayJakarta();
  const from = sp.from ?? to;
  const q = new URLSearchParams({ from, to, ...(sp.buildingId ? { buildingId: sp.buildingId } : {}), ...(sp.category ? { category: sp.category } : {}) });
  const res = await apiGet<Row[]>(`/security/reports/vehicles?${q}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{formatDate(from)} – {formatDate(to)}{sp.category ? ` · ${VEHICLE_CATEGORY_LABELS[sp.category as VehicleCategory] ?? ""}` : ""} · {res.data.length} kendaraan. Nomor polisi disamarkan.</p>
      {res.data.length ? (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="px-3 py-2 font-medium">Tanggal</th><th className="px-3 py-2 font-medium">Masuk</th><th className="px-3 py-2 font-medium">Keluar</th><th className="px-3 py-2 font-medium">Nomor polisi</th><th className="px-3 py-2 font-medium">Jenis</th><th className="px-3 py-2 font-medium">Kategori</th><th className="px-3 py-2 font-medium">Parkir</th></tr></thead>
            <tbody className="divide-y">
              {res.data.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2">{formatDate(r.date)}</td>
                  <td className="px-3 py-2 tabular-nums">{r.entryTime}</td>
                  <td className="px-3 py-2 tabular-nums">{r.exitTime ?? (r.notExited ? "Belum keluar saat pos tutup" : "Di dalam")}</td>
                  <td className="px-3 py-2 font-mono">{r.plate}</td>
                  <td className="px-3 py-2">{VEHICLE_TYPE_LABELS[r.type]}</td>
                  <td className="px-3 py-2">{VEHICLE_CATEGORY_LABELS[r.category]}</td>
                  <td className="px-3 py-2">{r.building}{r.parkingArea ? ` · ${r.parkingArea}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <EmptyState title="Tidak ada kendaraan pada periode ini" />}
    </div>
  );
}

export default function VehicleHistoryPage(props: PageProps<"/security/reports/vehicles">) {
  return (
    <>
      <PageHeader title="Kendaraan per periode" description="Daftar asal angka kendaraan di laporan keamanan." back={{ href: "/security/reports", label: "Laporan keamanan" }} />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
