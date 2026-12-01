import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ASSET_CONDITION_LABELS, ASSET_STATUS_LABELS, ASSET_STATUSES, type AssetStatus, type AssetView, type MaintenanceOptions } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill } from "@/components/services/bits";
import { AssetForm } from "@/components/services/maintenance-forms";
import { apiGet, flatParams } from "@/lib/api-server";
import { WarrantyPill } from "@/components/services/bits";

export const metadata: Metadata = { title: "Aset sekolah" };

async function Content({ searchParams }: PageProps<"/maintenance/assets">) {
  const sp = flatParams(await searchParams);
  const status = (ASSET_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as AssetStatus) : undefined;
  const q = new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.roomId ? { roomId: sp.roomId } : {}), ...(status ? { status } : {}) });
  const [res, options] = await Promise.all([apiGet<AssetView[]>(`/assets?${q}`), apiGet<MaintenanceOptions>("/maintenance/options")]);
  const rooms = options.ok ? options.data.rooms.map((r) => ({ value: r.id, label: `${r.code} · ${r.name}` })) : [];
  return (
    <div className="flex flex-col gap-4">
      <Section title="Tambah aset" description="Tag aset unik per sekolah. Lokasi awal tercatat di riwayat perpindahan.">
        <AssetForm rooms={rooms} />
      </Section>
      <form role="search" action="/maintenance/assets" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col gap-1"><span className="font-medium">Cari tag, nama, kategori</span><input name="q" defaultValue={sp.q ?? ""} className="h-9 w-60 max-w-full rounded-md border bg-background px-3" /></label>
        <label className="flex flex-col gap-1"><span className="font-medium">Lokasi</span>
          <select name="roomId" defaultValue={sp.roomId ?? ""} className="h-9 rounded-md border bg-background px-2"><option value="">Semua</option>{rooms.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1"><span className="font-medium">Status</span>
          <select name="status" defaultValue={status ?? ""} className="h-9 rounded-md border bg-background px-2"><option value="">Semua</option>{ASSET_STATUSES.map((s) => <option key={s} value={s}>{ASSET_STATUS_LABELS[s]}</option>)}</select>
        </label>
        <button type="submit" className="h-9 rounded-md bg-primary px-3 text-primary-foreground">Terapkan</button>
      </form>
      {!res.ok ? <ApiErrorState status={res.status} error={res.error} /> : !res.data.length ? <EmptyState title="Tidak ada aset" /> : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full min-w-[680px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-3 py-2 font-medium">Tag</th>
                <th className="px-3 py-2 font-medium">Nama</th>
                <th className="px-3 py-2 font-medium">Lokasi</th>
                <th className="px-3 py-2 font-medium">Kondisi</th>
                <th className="px-3 py-2 font-medium">Garansi</th>
                <th className="px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {res.data.map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-2 font-mono"><Link href={`/maintenance/assets/${a.id}`} className="text-primary underline">{a.assetTag}</Link></td>
                  <td className="px-3 py-2">{a.name}<span className="block text-xs text-muted-foreground">{a.category}</span></td>
                  <td className="px-3 py-2">{a.room?.code ?? "—"}</td>
                  <td className="px-3 py-2">{ASSET_CONDITION_LABELS[a.condition]}</td>
                  <td className="px-3 py-2"><WarrantyPill daysLeft={a.warrantyDaysLeft} until={a.warrantyUntil} /></td>
                  <td className="px-3 py-2">
                    <span className="flex flex-wrap gap-1">
                      <StatusPill tone={a.status === "ACTIVE" ? "ok" : a.status === "IN_REPAIR" ? "warn" : "muted"}>{ASSET_STATUS_LABELS[a.status]}</StatusPill>
                      {a.openTickets > 0 && <StatusPill tone="module">{a.openTickets} tiket</StatusPill>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function AssetsPage(props: PageProps<"/maintenance/assets">) {
  return (
    <>
      <PageHeader title="Aset sekolah" description="Inventaris, lokasi, kondisi, dan riwayat perbaikan." />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
