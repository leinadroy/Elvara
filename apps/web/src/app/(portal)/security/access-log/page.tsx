import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import {
  ACCESS_ANOMALY_KIND_LABELS,
  ACCESS_DECISION_LABELS,
  ACCESS_DECISIONS,
  ACCESS_SOURCE_LABELS,
  ACCESS_SOURCES,
  ACCESS_SUBJECT_KIND_LABELS,
  type AccessAnomalyRow,
  type AccessEventRow,
  type AccessPointView,
  type OccupancyView,
  type Paginated,
} from "@smart-school/contracts";
import { Pager } from "@/components/finance/finance-views";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { AccessDecisionBadge } from "@/components/security/access-bits";
import { ResolveAnomalyForm } from "@/components/security/access-forms";
import { apiGet, flatParams, toQuery } from "@/lib/api-server";
import { formatDateTime, formatTime } from "@/lib/format";

export const metadata: Metadata = { title: "Log gerbang" };

const KEYS = ["date", "buildingId", "accessPointId", "direction", "decision", "source", "q", "page"] as const;
const sel = "h-11 rounded-lg border bg-background px-2 text-base";

function Occupancy({ o }: { o: OccupancyView }) {
  if (!o.buildings.length) return null;
  return (
    <section aria-labelledby="occ" className="flex flex-col gap-2">
      <h2 id="occ" className="font-semibold">Perkiraan di dalam kampus sekarang</h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {o.buildings.map((b) => (
          <li key={b.id} className="flex flex-col gap-1 rounded-2xl border bg-card p-4">
            <p className="font-medium">{b.name}</p>
            <p className="text-2xl font-semibold tabular-nums">{b.students + b.employees}<span className="ml-2 text-sm font-normal text-muted-foreground">({b.students} siswa · {b.employees} pegawai)</span></p>
            <p className="text-xs text-muted-foreground">Event terakhir {b.lastEventAt ? formatTime(b.lastEventAt) : "—"}</p>
            {b.offlineDevices > 0 && <p className="text-xs font-medium text-destructive">{b.offlineDevices} perangkat offline: angka bisa kurang tepat</p>}
            {b.pointsWithoutReader > 0 && <p className="text-xs text-muted-foreground">{b.pointsWithoutReader} titik tanpa pos/perangkat tidak terhitung</p>}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">Perkiraan: orang yang event terakhirnya hari ini adalah masuk. Orang yang lewat tanpa pindai tidak terhitung. Bukan daftar hadir.</p>
    </section>
  );
}

function Anomalies({ rows, total, resolved }: { rows: AccessAnomalyRow[]; total: number; resolved: boolean }) {
  return (
    <section aria-labelledby="anom" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="anom" className="font-semibold">{resolved ? "Anomali selesai" : `Anomali terbuka (${total})`}</h2>
        <Link href={resolved ? "/security/access-log" : "/security/access-log?anomalies=RESOLVED"} className="text-sm text-primary underline">{resolved ? "Lihat yang terbuka" : "Lihat yang sudah selesai"}</Link>
      </div>
      {!rows.length ? (
        <p className="text-sm text-muted-foreground">{resolved ? "Belum ada anomali yang ditandai selesai." : "Tidak ada anomali terbuka."}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((a) => (
            <li key={a.id} className="flex flex-col gap-2 rounded-xl border bg-card p-3 text-sm sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="font-medium">{ACCESS_ANOMALY_KIND_LABELS[a.kind]}</p>
                <p>{a.detail}</p>
                <p className="text-xs text-muted-foreground">{formatDateTime(a.detectedAt)}{a.building ? ` · ${a.building}` : ""}{a.device ? ` · ${a.device}` : ""}</p>
                {a.resolvedAt && <p className="text-xs text-muted-foreground">Selesai {formatDateTime(a.resolvedAt)} oleh {a.resolvedBy ?? "—"}: {a.resolveNote}</p>}
              </div>
              {!a.resolvedAt && <ResolveAnomalyForm id={a.id} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

async function Content({ searchParams }: PageProps<"/security/access-log">) {
  const raw = await searchParams;
  const sp = flatParams(raw);
  const resolved = sp.anomalies === "RESOLVED";
  const [res, points, occ, anom] = await Promise.all([
    apiGet<Paginated<AccessEventRow> & { date: string }>(`/security/access-events${toQuery(raw, KEYS)}`),
    apiGet<AccessPointView[]>("/security/access-points"),
    apiGet<OccupancyView>("/security/access-occupancy"),
    apiGet<Paginated<AccessAnomalyRow>>(`/security/access-anomalies?status=${resolved ? "RESOLVED" : "OPEN"}&pageSize=20`),
  ]);
  const pts = points.ok ? points.data : [];
  const buildings = [...new Map(pts.map((p) => [p.building.id, p.building.name])).entries()];
  const filtered = KEYS.some((k) => k !== "page" && k !== "date" && sp[k]);
  return (
    <div className="flex flex-col gap-6">
      {occ.ok && <Occupancy o={occ.data} />}
      {anom.ok && <Anomalies rows={anom.data.items} total={anom.data.total} resolved={resolved} />}
      <section aria-labelledby="log" className="flex flex-col gap-3">
        <h2 id="log" className="font-semibold">Log masuk-keluar</h2>
        <form role="search" action="/security/access-log" className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <label className="flex flex-col gap-1"><span className="font-medium">Tanggal</span><input type="date" name="date" defaultValue={sp.date ?? (res.ok ? res.data.date : "")} className={sel} /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">Gedung</span>
            <select name="buildingId" defaultValue={sp.buildingId ?? ""} className={sel}><option value="">Semua</option>{buildings.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1"><span className="font-medium">Titik</span>
            <select name="accessPointId" defaultValue={sp.accessPointId ?? ""} className={sel}><option value="">Semua</option>{pts.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1"><span className="font-medium">Arah</span>
            <select name="direction" defaultValue={sp.direction ?? ""} className={sel}><option value="">Semua</option><option value="IN">Masuk</option><option value="OUT">Keluar</option></select>
          </label>
          <label className="flex flex-col gap-1"><span className="font-medium">Keputusan</span>
            <select name="decision" defaultValue={sp.decision ?? ""} className={sel}><option value="">Semua</option>{ACCESS_DECISIONS.map((d) => <option key={d} value={d}>{ACCESS_DECISION_LABELS[d]}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1"><span className="font-medium">Sumber</span>
            <select name="source" defaultValue={sp.source ?? ""} className={sel}><option value="">Semua</option>{ACCESS_SOURCES.map((s) => <option key={s} value={s}>{ACCESS_SOURCE_LABELS[s]}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1"><span className="font-medium">Nama</span><input type="search" name="q" defaultValue={sp.q ?? ""} className={sel} /></label>
          <div className="flex items-end gap-2">
            <button type="submit" className="h-11 rounded-lg bg-primary px-4 text-primary-foreground">Terapkan</button>
            {filtered && <Link href="/security/access-log" className="text-sm text-primary underline">Hapus filter</Link>}
          </div>
        </form>
        {!res.ok ? (
          <ApiErrorState status={res.status} error={res.error} />
        ) : !res.data.items.length ? (
          <EmptyState title="Belum ada event" description="Event pindai kartu, perangkat, dan catatan manual pada tanggal ini muncul di sini." />
        ) : (
          <>
            <div className="overflow-x-auto rounded-lg border bg-card">
              <table className="w-full min-w-[760px] text-sm">
                <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="px-3 py-2 font-medium">Jam</th><th className="px-3 py-2 font-medium">Titik</th><th className="px-3 py-2 font-medium">Arah</th><th className="px-3 py-2 font-medium">Orang</th><th className="px-3 py-2 font-medium">Keputusan</th><th className="px-3 py-2 font-medium">Sumber</th></tr></thead>
                <tbody className="divide-y">
                  {res.data.items.map((e) => (
                    <tr key={e.id}>
                      <td className="px-3 py-2 tabular-nums">{formatTime(e.occurredAt)}{e.receivedAt !== e.occurredAt && new Date(e.receivedAt).getTime() - new Date(e.occurredAt).getTime() > 60_000 && <span className="block text-xs text-muted-foreground">diterima {formatTime(e.receivedAt)}</span>}</td>
                      <td className="px-3 py-2">{e.accessPoint.code}<span className="block text-xs text-muted-foreground">{e.building}</span></td>
                      <td className="px-3 py-2">{e.direction === "IN" ? "Masuk" : "Keluar"}</td>
                      <td className="px-3 py-2">{e.anonymized ? <span className="text-muted-foreground">Dianonimkan</span> : e.person ? <>{e.person.name}<span className="block text-xs text-muted-foreground">{ACCESS_SUBJECT_KIND_LABELS[e.person.kind]}{e.person.unit ? ` · ${e.person.unit}` : ""}</span></> : <span className="text-muted-foreground">Tidak dikenal</span>}</td>
                      <td className="px-3 py-2">
                        <AccessDecisionBadge decision={e.decision} review={e.review} />
                        {e.reason && <span className="block text-xs text-muted-foreground">{e.reason}</span>}
                        {e.review && <span className="block text-xs text-muted-foreground">{e.review.by}: {e.review.note}</span>}
                      </td>
                      <td className="px-3 py-2">{ACCESS_SOURCE_LABELS[e.source]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager basePath="/security/access-log" sp={sp} page={res.data.page} pageSize={res.data.pageSize} total={res.data.total} />
          </>
        )}
        <p className="text-xs text-muted-foreground">Ekspor CSV log gerbang ada di Laporan keamanan (nama disamarkan kecuali dipilih dengan alasan). Event lebih dari 12 bulan dianonimkan otomatis.</p>
      </section>
    </div>
  );
}

export default function AccessLogPage(props: PageProps<"/security/access-log">) {
  return (
    <>
      <PageHeader title="Log gerbang" description="Siapa lewat di mana dan kapan, anomali yang perlu dicek, dan perkiraan jumlah orang di dalam kampus." />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
