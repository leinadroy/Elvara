import type { Metadata } from "next";
import { Suspense } from "react";
import type { TransportPeriodRecap, TransportRouteView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { apiGet, flatParams, toQuery } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Rekap antar-jemput" };

/** Rekap antar-jemput per periode; angka tetap ada setelah perjalanan lama dihapus (retensi). */
async function Content({ searchParams }: PageProps<"/transport/recap">) {
  const params = await searchParams;
  const sp = flatParams(params);
  const [res, routes] = await Promise.all([apiGet<TransportPeriodRecap>(`/transport/recap${toQuery(params, ["from", "to", "routeId"])}`), apiGet<TransportRouteView[]>("/transport/routes")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const r = res.data;
  return (
    <div className="flex flex-col gap-4">
      <form role="search" action="/transport/recap" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col gap-1"><span className="font-medium">Dari</span><input type="date" name="from" defaultValue={r.from} className="h-10 rounded-md border bg-background px-2" /></label>
        <label className="flex flex-col gap-1"><span className="font-medium">Sampai</span><input type="date" name="to" defaultValue={r.to} className="h-10 rounded-md border bg-background px-2" /></label>
        {routes.ok && (
          <label className="flex flex-col gap-1"><span className="font-medium">Rute</span>
            <select name="routeId" defaultValue={sp.routeId ?? ""} className="h-10 rounded-md border bg-background px-2"><option value="">Semua rute</option>{routes.data.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}</select>
          </label>
        )}
        <button type="submit" className="h-10 rounded-md bg-primary px-3 text-primary-foreground">Terapkan</button>
      </form>
      <p className="text-xs text-muted-foreground">{r.from} s.d. {r.to} · dihitung {formatDateTime(r.generatedAt)}</p>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {r.figures.map((f) => (
          <div key={f.key} className="flex flex-col gap-1 rounded-2xl border bg-card p-4">
            <dt className="text-sm text-muted-foreground">{f.label}</dt>
            <dd className="text-2xl font-bold tabular-nums">{f.value}</dd>
            <dd className="text-xs text-muted-foreground">{f.definition}</dd>
          </div>
        ))}
      </dl>
      {!r.routes.length ? <EmptyState title="Belum ada perjalanan pada periode ini" /> : (
        <section className="overflow-x-auto rounded-2xl border bg-card p-4" aria-labelledby="per-rute">
          <h2 id="per-rute" className="mb-2 font-semibold">Per rute</h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 font-medium">Rute</th><th className="font-medium">Perjalanan</th><th className="font-medium">Batal</th><th className="font-medium">Di manifest</th><th className="font-medium">Naik</th><th className="font-medium">Tidak naik</th><th className="font-medium">Tidak ikut</th><th className="font-medium">Lewat batas</th></tr></thead>
            <tbody className="divide-y tabular-nums">{r.routes.map((x) => <tr key={x.routeId}><td className="py-1 font-medium">{x.code}</td><td>{x.trips}</td><td>{x.cancelled}</td><td>{x.riders}</td><td>{x.boarded}</td><td>{x.notBoarded}</td><td>{x.skipped}</td><td>{x.overdue}</td></tr>)}</tbody>
          </table>
        </section>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/transport/recap">) {
  return (
    <>
      <PageHeader title="Rekap antar-jemput" description="Naik/turun berasal dari catatan pendamping. Perjalanan yang sudah dihapus karena retensi tetap terhitung dari rekap yang disimpan." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
