import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Plus } from "lucide-react";
import {
  INCIDENT_CATEGORIES,
  INCIDENT_CATEGORY_LABELS,
  INCIDENT_LEVEL_LABELS,
  INCIDENT_LEVELS,
  INCIDENT_STATUS_LABELS,
  INCIDENT_STATUSES,
  type IncidentListItem,
} from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { IncidentCard } from "@/components/security/incident-bits";
import { apiGet, flatParams, getMe, toQuery } from "@/lib/api-server";

export const metadata: Metadata = { title: "Insiden keamanan" };

const KEYS = ["status", "level", "category", "buildingId", "from", "to", "overdue", "referral"] as const;
const sel = "h-11 rounded-lg border bg-background px-2 text-base";

async function Content({ searchParams }: PageProps<"/security/incidents">) {
  const raw = await searchParams;
  const sp = flatParams(raw);
  const [me, res, locs] = await Promise.all([
    getMe(),
    apiGet<IncidentListItem[]>(`/security/incidents${toQuery(raw, KEYS)}`),
    apiGet<{ id: string; name: string }[]>("/security/incidents/location-options"),
  ]);
  const canReport = me.permissions.includes("security-incidents:report");
  const filtered = KEYS.some((k) => sp[k]);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      {canReport && (
        <Link href="/security/incidents/new" className="inline-flex h-12 items-center justify-center gap-2 self-start rounded-lg bg-primary px-5 text-base font-medium text-primary-foreground hover:bg-primary/90">
          <Plus className="size-5" aria-hidden="true" />Lapor insiden
        </Link>
      )}
      <form role="search" action="/security/incidents" className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <label className="flex flex-col gap-1"><span className="font-medium">Status</span>
          <select name="status" defaultValue={sp.status ?? ""} className={sel}><option value="">Semua</option><option value="OPEN">Belum selesai</option>{INCIDENT_STATUSES.map((s) => <option key={s} value={s}>{INCIDENT_STATUS_LABELS[s]}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1"><span className="font-medium">Tingkat</span>
          <select name="level" defaultValue={sp.level ?? ""} className={sel}><option value="">Semua</option>{INCIDENT_LEVELS.map((l) => <option key={l} value={l}>{INCIDENT_LEVEL_LABELS[l]}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1"><span className="font-medium">Kategori</span>
          <select name="category" defaultValue={sp.category ?? ""} className={sel}><option value="">Semua</option>{INCIDENT_CATEGORIES.map((c) => <option key={c} value={c}>{INCIDENT_CATEGORY_LABELS[c]}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1"><span className="font-medium">Gedung</span>
          <select name="buildingId" defaultValue={sp.buildingId ?? ""} className={sel}><option value="">Semua</option>{(locs.ok ? locs.data : []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1"><span className="font-medium">Dari tanggal</span><input type="date" name="from" defaultValue={sp.from ?? ""} className={sel} /></label>
        <label className="flex flex-col gap-1"><span className="font-medium">Sampai tanggal</span><input type="date" name="to" defaultValue={sp.to ?? ""} className={sel} /></label>
        <label className="col-span-2 flex items-center gap-2 self-end sm:col-span-1"><input type="checkbox" name="overdue" value="1" defaultChecked={sp.overdue === "1"} className="size-5 accent-primary" />Lewat target pemilahan</label>
        <div className="col-span-2 flex items-end gap-2 sm:col-span-1">
          <button type="submit" className="h-11 rounded-lg bg-primary px-4 text-primary-foreground">Terapkan</button>
          {filtered && <Link href="/security/incidents" className="text-sm text-primary underline">Hapus filter</Link>}
        </div>
      </form>
      {!res.ok ? (
        <ApiErrorState status={res.status} error={res.error} />
      ) : !res.data.length ? (
        <EmptyState title={filtered ? "Tidak ada insiden yang cocok" : "Belum ada insiden"} description={canReport ? "Laporkan kejadian keamanan lewat tombol Lapor insiden." : "Insiden yang Anda laporkan, tangani, atau di gedung tugas Anda muncul di sini."} />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{res.data.length} insiden{res.data.length >= 300 ? " (300 terbaru; persempit filter)" : ""}</p>
          <ul className="flex flex-col gap-2">{res.data.map((i) => <IncidentCard key={i.id} i={i} />)}</ul>
        </>
      )}
    </div>
  );
}

export default function IncidentsPage(props: PageProps<"/security/incidents">) {
  return (
    <>
      <PageHeader title="Insiden keamanan" description="Laporan kejadian keamanan dan penanganannya sampai selesai." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
