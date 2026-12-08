import type { Metadata } from "next";
import { Suspense } from "react";
import type { BuildingView, Me, SecurityPostView } from "@smart-school/contracts";
import { ActionButton } from "@/components/actions";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { AddPostForm } from "@/components/security/security-forms";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Pos jaga" };

async function Content() {
  const me: Me = await getMe();
  const coordinator = me.permissions.includes("security:coordinate");
  const [res, buildings] = await Promise.all([apiGet<SecurityPostView[]>("/security/posts"), coordinator ? apiGet<BuildingView[]>("/buildings") : Promise.resolve(null)]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const used = new Set(res.data.map((p) => p.room.id));
  const rooms = buildings?.ok ? buildings.data.flatMap((b) => b.floors.flatMap((f) => f.rooms.filter((r) => r.isActive && !used.has(r.id)).map((r) => ({ value: r.id, label: `${b.name} · ${r.code} ${r.name}` })))) : [];
  return (
    <div className="flex flex-col gap-4">
      {res.data.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {res.data.map((p) => (
            <li key={p.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{p.name}</p>
                  <p className="text-sm text-muted-foreground">Ruang {p.room.code} · {p.isActive ? "aktif" : "nonaktif"}</p>
                </div>
                <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${p.staffedNow ? "" : "border-primary/50 bg-accent text-accent-foreground"}`}>{p.staffedNow ? "Ada petugas" : "Tanpa petugas sekarang"}</span>
              </div>
              {p.shiftsToday.length ? (
                <ul className="flex flex-col gap-0.5 text-sm">
                  {p.shiftsToday.map((s, i) => <li key={i} className={s.current ? "font-medium" : "text-muted-foreground"}>{s.startTime}–{s.endTime}{s.endTime <= s.startTime ? " (+1 hari)" : ""} · {s.name}{s.current ? " (bertugas)" : ""}</li>)}
                </ul>
              ) : <p className="text-sm text-muted-foreground">Tidak ada tugas jaga hari ini.</p>}
              {coordinator && (
                <div>
                  <ActionButton method="PUT" path={`/security/posts/${p.id}/status`} body={{ isActive: !p.isActive }} label={p.isActive ? "Nonaktifkan pos" : "Aktifkan pos"} confirm={p.isActive ? `Nonaktifkan ${p.name}? Riwayat tetap tersimpan.` : undefined} />
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : <EmptyState title="Belum ada pos jaga" description={coordinator ? "Tandai ruang sebagai pos jaga di bawah." : "Hubungi admin untuk menandai pos jaga."} />}
      {coordinator && (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <h2 className="font-semibold">Tambah pos jaga</h2>
          <AddPostForm rooms={rooms} />
          <p className="text-xs text-muted-foreground">Penugasan petugas: buat tugas di Jadwal tugas staf (atau pola kerja) dengan lokasi ruang pos. Petugas bertugas selama jam tugas itu.</p>
        </section>
      )}
    </div>
  );
}

export default function SecurityPostsPage() {
  return (
    <>
      <PageHeader title="Pos jaga" description="Pos, petugas yang bertugas hari ini, dan pos tanpa petugas." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
