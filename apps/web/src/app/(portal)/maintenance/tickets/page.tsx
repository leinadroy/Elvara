import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { TICKET_PRIORITY_LABELS, type MaintenanceOptions, type TicketView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill, TicketStatusPill, UrlTabs } from "@/components/services/bits";
import { TicketForm } from "@/components/services/maintenance-forms";
import { apiGet, flatParams, getMe } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Laporan kerusakan" };

async function Content({ searchParams }: PageProps<"/maintenance/tickets">) {
  const sp = flatParams(await searchParams);
  const me = await getMe();
  const manager = me.permissions.includes("maintenance:manage");
  const status = sp.status === "closed" || sp.status === "all" ? sp.status : "open";
  const scope = sp.scope === "reported" || sp.scope === "assigned" || sp.scope === "all" ? sp.scope : undefined;
  const q = new URLSearchParams({ status, ...(scope ? { scope } : {}) });
  const [res, options] = await Promise.all([apiGet<TicketView[]>(`/maintenance/tickets?${q}`), apiGet<MaintenanceOptions>("/maintenance/options")]);
  const href = (s: string, sc = scope) => `/maintenance/tickets?${new URLSearchParams({ status: s, ...(sc ? { scope: sc } : {}) })}`;
  return (
    <div className="flex flex-col gap-4">
      <Section title="Laporkan kerusakan" description="Lokasi wajib; aset boleh dikosongkan. Petugas ditentukan pengelola.">
        {options.ok ? <TicketForm options={options.data} defaultRoomId={sp.roomId} defaultAssetId={sp.assetId} /> : <ApiErrorState status={options.status} error={options.error} />}
      </Section>
      <div className="flex flex-col gap-2">
        <UrlTabs current={status} label="Status tiket" items={[{ key: "open", label: "Terbuka", href: href("open") }, { key: "closed", label: "Ditutup/dibatalkan", href: href("closed") }, { key: "all", label: "Semua", href: href("all") }]} />
        <UrlTabs
          current={scope ?? (manager ? "all" : "mine")}
          label="Cakupan"
          items={[
            ...(manager ? [{ key: "all", label: "Semua tiket", href: `/maintenance/tickets?status=${status}` }] : [{ key: "mine", label: "Laporan & tugas saya", href: `/maintenance/tickets?status=${status}` }]),
            { key: "reported", label: "Saya laporkan", href: href(status, "reported") },
            { key: "assigned", label: "Ditugaskan ke saya", href: href(status, "assigned") },
          ]}
        />
      </div>
      {!res.ok ? <ApiErrorState status={res.status} error={res.error} /> : !res.data.length ? <EmptyState title="Tidak ada tiket" /> : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-3 py-2 font-medium">Tiket</th>
                <th className="px-3 py-2 font-medium">Lokasi</th>
                <th className="px-3 py-2 font-medium">Prioritas</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Petugas</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {res.data.map((t) => (
                <tr key={t.id}>
                  <td className="px-3 py-2">
                    <Link href={`/maintenance/tickets/${t.id}`} className="font-medium text-primary underline">{t.title}</Link>
                    <span className="block text-xs text-muted-foreground">{t.ticketNo} · {formatDateTime(t.createdAt)} · {t.reporter.name}</span>
                  </td>
                  <td className="px-3 py-2">{t.room.code}{t.roomUnsafe && <span className="ml-1"><StatusPill tone="bad">Ruang ditutup</StatusPill></span>}{t.asset && <span className="block text-xs text-muted-foreground">{t.asset.assetTag} · {t.asset.name}</span>}</td>
                  <td className="px-3 py-2">{t.priority ? TICKET_PRIORITY_LABELS[t.priority] : <span className="text-muted-foreground">Belum dinilai</span>}</td>
                  <td className="px-3 py-2"><TicketStatusPill t={t} /></td>
                  <td className="px-3 py-2">{t.assignee?.fullName ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function TicketsPage(props: PageProps<"/maintenance/tickets">) {
  return (
    <>
      <PageHeader title="Laporan kerusakan" description="Laporkan kerusakan fasilitas dan pantau perbaikannya." />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
