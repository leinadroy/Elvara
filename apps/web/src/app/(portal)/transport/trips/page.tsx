import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { TransportRouteView, TripView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { TripCard, todayJakarta } from "@/components/transport/transport-views";
import { apiGet, flatParams, getMe, toQuery } from "@/lib/api-server";

export const metadata: Metadata = { title: "Perjalanan antar-jemput" };

/** Daftar perjalanan per tanggal dan rute (FR-40.10); pendamping melihat perjalanannya sendiri. */
async function Content({ searchParams }: PageProps<"/transport/trips">) {
  const params = await searchParams;
  const sp = flatParams(params);
  const me = await getMe();
  const reader = me.permissions.includes("transport:manage") || me.permissions.includes("transport:read");
  const mine = sp.mine === "1" || !reader;
  const [res, routes] = await Promise.all([
    apiGet<TripView[]>(`/transport/trips${toQuery({ ...params, ...(mine ? { mine: "1" } : {}) }, ["date", "routeId", "mine"])}`),
    reader ? apiGet<TransportRouteView[]>("/transport/routes") : Promise.resolve(null),
  ]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const date = sp.date ?? todayJakarta();
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <form role="search" action="/transport/trips" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col gap-1"><span className="font-medium">Tanggal</span><input type="date" name="date" defaultValue={date} className="h-11 rounded-md border bg-background px-2" /></label>
        {routes?.ok && (
          <label className="flex flex-col gap-1"><span className="font-medium">Rute</span>
            <select name="routeId" defaultValue={sp.routeId ?? ""} className="h-11 rounded-md border bg-background px-2"><option value="">Semua rute</option>{routes.data.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}</select>
          </label>
        )}
        {mine && <input type="hidden" name="mine" value="1" />}
        <button type="submit" className="h-11 rounded-md bg-primary px-4 text-primary-foreground">Tampilkan</button>
        {reader && (mine ? <Link href="/transport/trips" className="h-11 content-center text-primary underline">Semua perjalanan</Link> : <Link href="/transport/trips?mine=1" className="h-11 content-center text-primary underline">Perjalanan saya</Link>)}
      </form>
      {res.data.length ? <ul className="flex flex-col gap-2">{res.data.map((t) => <TripCard key={t.id} t={t} />)}</ul> : (
        <EmptyState title={mine ? "Tidak ada perjalanan yang Anda dampingi pada tanggal ini" : "Tidak ada perjalanan pada tanggal ini"} description="Perjalanan dibuat otomatis untuk hari sekolah: hari ini, dan mulai pukul 18:00 untuk hari sekolah berikutnya." />
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/transport/trips">) {
  return (
    <>
      <PageHeader title="Perjalanan antar-jemput" description="Status, jumlah naik/turun, dan keterlambatan per perjalanan." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
