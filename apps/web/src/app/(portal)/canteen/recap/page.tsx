import type { Metadata } from "next";
import { Suspense } from "react";
import type { CanteenRecap, TenantView } from "@smart-school/contracts";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { rupiah } from "@/components/services/bits";
import { apiGet, flatParams, getMe, toQuery } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Rekap kantin" };

/** Rekap kantin (FR-37.7): angka dengan definisi, item terlaris, per hari. */
async function Content({ searchParams }: PageProps<"/canteen/recap">) {
  const params = await searchParams;
  const sp = flatParams(params);
  const me = await getMe();
  const manager = me.permissions.includes("canteen:manage");
  const [res, tenants] = await Promise.all([apiGet<CanteenRecap>(`/canteen/recap${toQuery(params, ["from", "to", "tenantId"])}`), manager ? apiGet<TenantView[]>("/canteen/tenants") : Promise.resolve(null)]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const r = res.data;
  return (
    <div className="flex flex-col gap-4">
      <form role="search" action="/canteen/recap" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col gap-1"><span className="font-medium">Dari</span><input type="date" name="from" defaultValue={r.from} className="h-10 rounded-md border bg-background px-2" /></label>
        <label className="flex flex-col gap-1"><span className="font-medium">Sampai</span><input type="date" name="to" defaultValue={r.to} className="h-10 rounded-md border bg-background px-2" /></label>
        {manager && tenants?.ok && (
          <label className="flex flex-col gap-1"><span className="font-medium">Kios</span>
            <select name="tenantId" defaultValue={sp.tenantId ?? ""} className="h-10 rounded-md border bg-background px-2"><option value="">Semua kios</option>{tenants.data.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          </label>
        )}
        <button type="submit" className="h-10 rounded-md bg-primary px-3 text-primary-foreground">Terapkan</button>
      </form>
      <p className="text-xs text-muted-foreground">{r.tenant ? r.tenant.name : "Semua kios"} · {r.from} s.d. {r.to} · dihitung {formatDateTime(r.generatedAt)}</p>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {r.figures.map((f) => (
          <div key={f.key} className="flex flex-col gap-1 rounded-2xl border bg-card p-4">
            <dt className="text-sm text-muted-foreground">{f.label}</dt>
            <dd className="text-2xl font-bold tabular-nums">{f.unit === "Rp" ? rupiah(f.value) : f.value}</dd>
            <dd className="text-xs text-muted-foreground">{f.definition}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border bg-card p-4" aria-labelledby="terlaris">
          <h2 id="terlaris" className="mb-2 font-semibold">Item terlaris (diambil)</h2>
          {r.topItems.length ? <ol className="list-decimal pl-5 text-sm">{r.topItems.map((t) => <li key={t.name}>{t.name} · {t.quantity}</li>)}</ol> : <p className="text-sm text-muted-foreground">Belum ada.</p>}
        </section>
        <section className="overflow-x-auto rounded-2xl border bg-card p-4" aria-labelledby="harian">
          <h2 id="harian" className="mb-2 font-semibold">Per hari</h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 font-medium">Tanggal</th><th className="font-medium">Pesanan</th><th className="font-medium">Diambil</th><th className="font-medium">Tidak diambil</th><th className="font-medium">Batal</th></tr></thead>
            <tbody className="divide-y">{r.daily.map((d) => <tr key={d.date}><td className="py-1">{d.date}</td><td>{d.orders}</td><td>{d.pickedUp}</td><td>{d.notPickedUp}</td><td>{d.cancelled}</td></tr>)}</tbody>
          </table>
        </section>
      </div>
    </div>
  );
}

export default function Page(props: PageProps<"/canteen/recap">) {
  return (
    <>
      <PageHeader title="Rekap kantin" description="Nilai pesanan diambil hanya referensi; pembayaran tunai tidak dicatat Elvara. Pesanan saldo kantin disetorkan lewat Setoran saldo kantin." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
