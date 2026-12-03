import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { SecurityReport } from "@smart-school/contracts";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { todayJakarta } from "@/components/security/guard-data";
import { SecurityExportForm } from "@/components/security/vehicle-forms";
import { apiGet, flatParams, getMe } from "@/lib/api-server";
import { formatDate, formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Laporan keamanan" };

const sel = "h-11 rounded-lg border bg-background px-2 text-base";
const minus = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

async function Content({ searchParams }: PageProps<"/security/reports">) {
  const sp = flatParams(await searchParams);
  const today = todayJakarta();
  const to = sp.to ?? today;
  const from = sp.from ?? minus(to, 29);
  const q = new URLSearchParams({ from, to, ...(sp.buildingId ? { buildingId: sp.buildingId } : {}) });
  const [me, res, locs] = await Promise.all([getMe(), apiGet<SecurityReport>(`/security/reports?${q}`), apiGet<{ id: string; name: string }[]>("/security/incidents/location-options")]);
  return (
    <div className="flex flex-col gap-5">
      <form role="search" action="/security/reports" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col gap-1"><span className="font-medium">Dari</span><input type="date" name="from" defaultValue={from} className={sel} /></label>
        <label className="flex flex-col gap-1"><span className="font-medium">Sampai</span><input type="date" name="to" defaultValue={to} className={sel} /></label>
        <label className="flex flex-col gap-1"><span className="font-medium">Gedung</span>
          <select name="buildingId" defaultValue={sp.buildingId ?? ""} className={sel}><option value="">Semua gedung</option>{(locs.ok ? locs.data : []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        </label>
        <button type="submit" className="h-11 rounded-lg bg-primary px-4 text-primary-foreground">Tampilkan</button>
        <span className="text-xs text-muted-foreground">Periode maksimal 1 tahun.</span>
      </form>
      {!res.ok ? <ApiErrorState status={res.status} error={res.error} /> : (
        <>
          <p className="text-sm text-muted-foreground">
            {formatDate(res.data.from)} – {formatDate(res.data.to)} · {res.data.building?.name ?? "semua gedung"} · dihitung {formatDateTime(res.data.generatedAt)}
          </p>
          {res.data.referralNote && <p className="rounded-lg border bg-muted p-3 text-sm">{res.data.referralNote}</p>}
          {res.data.sections.map((s) => (
            <section key={s.key} className="flex flex-col gap-3" aria-labelledby={`sec-${s.key}`}>
              <div>
                <h2 id={`sec-${s.key}`} className="font-semibold">{s.title}</h2>
                <p className="text-xs text-muted-foreground">Sumber: {s.source}</p>
              </div>
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {s.figures.map((f) => (
                  <div key={f.key} className="flex flex-col gap-1 rounded-2xl border bg-card p-3">
                    <dt className="text-sm text-muted-foreground">{f.label}</dt>
                    <dd className="text-2xl font-semibold tabular-nums">{f.href ? <Link href={f.href} className="hover:underline">{f.value ?? "—"}</Link> : (f.value ?? "—")}</dd>
                    <dd className="text-xs text-muted-foreground">{f.definition}</dd>
                  </div>
                ))}
              </dl>
              {s.table && s.table.rows.length > 0 && (
                <div className="overflow-x-auto rounded-lg border bg-card">
                  <table className="w-full min-w-[480px] text-sm">
                    <caption className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">{s.table.caption}</caption>
                    <thead><tr className="border-b text-left text-xs text-muted-foreground">{s.table.columns.map((c) => <th key={c} className="px-3 py-2 font-medium">{c}</th>)}</tr></thead>
                    <tbody className="divide-y">{s.table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="px-3 py-2 tabular-nums">{c}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
          {me.permissions.includes("security-reports:export") && (
            <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4" aria-labelledby="ekspor">
              <h2 id="ekspor" className="font-semibold">Ekspor CSV</h2>
              <SecurityExportForm from={from} to={to} buildingId={sp.buildingId ?? null} />
            </section>
          )}
        </>
      )}
    </div>
  );
}

export default function SecurityReportsPage(props: PageProps<"/security/reports">) {
  return (
    <>
      <PageHeader title="Laporan keamanan" description="Tamu, izin keluar, kendaraan, dan insiden per periode. Setiap angka disertai definisi dan sumbernya." />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
