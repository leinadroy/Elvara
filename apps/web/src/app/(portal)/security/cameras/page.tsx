import type { Metadata } from "next";
import { Suspense } from "react";
import { CAMERA_STATUS_LABELS, type CameraView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { CameraEdit, CameraForm } from "@/components/security/r4c2-forms";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Kamera CCTV" };

async function Content() {
  const [me, res, locs] = await Promise.all([
    getMe(),
    apiGet<CameraView[]>("/security/cameras"),
    apiGet<{ id: string; name: string; rooms: { id: string; code: string; name: string }[] }[]>("/security/incidents/location-options"),
  ]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const manage = me.permissions.includes("access:manage");
  const buildings = locs.ok ? locs.data.map((b) => ({ value: b.id, label: b.name })) : [];
  const rooms = locs.ok ? locs.data.flatMap((b) => b.rooms.map((r) => ({ value: r.id, label: `${b.name} · ${r.code} ${r.name}` }))) : [];
  const showRef = res.data.some((c) => c.systemRef !== null) || manage;
  return (
    <div className="flex flex-col gap-6">
      {manage && (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold">Tambah kamera</h2>
          <div className="rounded-2xl border bg-card p-4"><CameraForm buildings={buildings} rooms={rooms} /></div>
        </section>
      )}
      {res.data.length ? (
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-3 py-2 font-medium">Kamera</th>
                <th className="px-3 py-2 font-medium">Lokasi</th>
                <th className="px-3 py-2 font-medium">Area yang direkam</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Pemilik operasional</th>
                {showRef && <th className="px-3 py-2 font-medium">Kode sistem CCTV</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {res.data.map((c) => (
                <tr key={c.id} className="align-top">
                  <td className="px-3 py-2 font-medium">{c.name}{manage && <div className="mt-1 font-normal"><CameraEdit c={c} /></div>}</td>
                  <td className="px-3 py-2">{c.building.name}{c.room && <span className="block text-xs text-muted-foreground">{c.room.code} {c.room.name}</span>}</td>
                  <td className="px-3 py-2">{c.coverage}</td>
                  <td className="px-3 py-2">{c.status === "ACTIVE" ? CAMERA_STATUS_LABELS[c.status] : <span className="font-medium text-destructive">{CAMERA_STATUS_LABELS[c.status]}</span>}</td>
                  <td className="px-3 py-2">{c.operator}</td>
                  {showRef && <td className="px-3 py-2 font-mono text-xs">{c.systemRef}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="Belum ada kamera tercatat" description={manage ? "Tambahkan kamera agar rekaman dapat diminta per kamera." : "Admin belum mencatat kamera."} />
      )}
    </div>
  );
}

export default function CamerasPage() {
  return (
    <>
      <PageHeader title="Kamera CCTV" description="Daftar kamera sebagai referensi. Video tetap di sistem CCTV dan tidak ditampilkan di aplikasi." />
      <Suspense fallback={<LoadingBlock rows={5} />}><Content /></Suspense>
    </>
  );
}
