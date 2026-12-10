import type { Metadata } from "next";
import { Suspense } from "react";
import { ACCESS_DEVICE_KIND_LABELS, ACCESS_DIRECTION_LABELS, type AccessPointView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { AccessPointEdit, AccessPointForm, DeviceActions, DeviceForm } from "@/components/security/access-forms";
import { apiGet, getMe } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Titik akses gerbang" };

async function Content() {
  const [me, points, locs, posts] = await Promise.all([
    getMe(),
    apiGet<AccessPointView[]>("/security/access-points"),
    apiGet<{ id: string; name: string }[]>("/security/incidents/location-options"),
    apiGet<{ id: string; name: string; buildingName: string }[]>("/security/post-options"),
  ]);
  if (!points.ok) return <ApiErrorState status={points.status} error={points.error} />;
  const manage = me.permissions.includes("access:manage");
  const buildings = locs.ok ? locs.data.map((b) => ({ value: b.id, label: b.name })) : [];
  const postOpts = posts.ok ? posts.data.map((p) => ({ value: p.id, label: `${p.name} (${p.buildingName})` })) : [];
  return (
    <div className="flex flex-col gap-6">
      {manage && (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold">Tambah titik akses</h2>
          <div className="rounded-2xl border bg-card p-4"><AccessPointForm buildings={buildings} posts={postOpts} /></div>
        </section>
      )}
      {points.data.length ? (
        <ul className="flex flex-col gap-3">
          {points.data.map((p) => (
            <li key={p.id} className={`flex flex-col gap-3 rounded-2xl border bg-card p-4 ${p.isActive ? "" : "opacity-70"}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{p.code} · {p.name}{!p.isActive && <span className="ml-2 text-sm font-normal text-muted-foreground">(nonaktif)</span>}</p>
                  <p className="text-sm text-muted-foreground">{p.building.name} · {ACCESS_DIRECTION_LABELS[p.direction]} · buka {p.opensAt}–{p.closesAt}</p>
                  <p className="text-sm text-muted-foreground">Pos: {p.post?.name ?? "tidak ditautkan (hanya perangkat)"} · {p.eventsToday} event hari ini</p>
                </div>
              </div>
              {p.devices.length > 0 && (
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="px-3 py-2 font-medium">Perangkat</th><th className="px-3 py-2 font-medium">Jenis</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium">Terakhir terlihat</th>{manage && <th className="px-3 py-2" />}</tr></thead>
                    <tbody className="divide-y">
                      {p.devices.map((d) => (
                        <tr key={d.id}>
                          <td className="px-3 py-2">{d.name}{d.deviceRef && <span className="block text-xs text-muted-foreground">{d.deviceRef}</span>}</td>
                          <td className="px-3 py-2">{ACCESS_DEVICE_KIND_LABELS[d.kind]}</td>
                          <td className="px-3 py-2">{!d.isActive ? "Nonaktif" : d.online ? "Online" : <span className="font-medium text-destructive">Offline</span>}{d.clockSkewSec !== null && Math.abs(d.clockSkewSec) > 120 && <span className="block text-xs text-destructive">Jam selisih {d.clockSkewSec} dtk</span>}</td>
                          <td className="px-3 py-2">{formatDateTime(d.lastSeenAt)}</td>
                          {manage && <td className="px-3 py-2 text-right"><DeviceActions id={d.id} name={d.name} isActive={d.isActive} /></td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {manage && (
                <div className="flex flex-col gap-2">
                  <DeviceForm accessPointId={p.id} />
                  <AccessPointEdit point={p} posts={postOpts} />
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Belum ada titik akses" description={manage ? "Tambahkan gerbang atau pintu per gedung, lalu tautkan ke pos jaga agar petugas bisa memindai kartu." : "Titik akses di pos tempat Anda bertugas hari ini muncul di sini."} />
      )}
      <p className="text-xs text-muted-foreground">Perangkat mengirim event ke <code>POST /api/v1/security/device-events</code> dan sinyal hidup ke <code>/security/device-heartbeat</code> dengan header X-Device-Id dan X-Device-Key. Tanpa sinyal 5 menit, perangkat dianggap offline.</p>
    </div>
  );
}

export default function AccessPointsPage() {
  return (
    <>
      <PageHeader title="Titik akses gerbang" description="Gerbang dan pintu per gedung, jam buka, pos jaga yang memindai, dan perangkat pembaca kartu." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
