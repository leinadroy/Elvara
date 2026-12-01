import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { TICKET_STATUS_LABELS, type AssetView, type MaintenanceOptions, type MaintenancePlanView } from "@smart-school/contracts";
import { EditToggle } from "@/components/edit-toggle";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill } from "@/components/services/bits";
import { GenerateDueButton, PlanEditForm, PlanForm, PostponeForm } from "@/components/services/maintenance-extra";
import { apiGet } from "@/lib/api-server";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Pemeliharaan rutin" };

async function Content() {
  await connection();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const [res, assets, options] = await Promise.all([apiGet<MaintenancePlanView[]>("/maintenance/plans"), apiGet<AssetView[]>("/assets"), apiGet<MaintenanceOptions>("/maintenance/options")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const assetOpts = assets.ok ? assets.data.filter((a) => a.status === "ACTIVE" || a.status === "IN_REPAIR").map((a) => ({ value: a.id, label: `${a.assetTag} · ${a.name}${a.room ? ` (${a.room.code})` : " (tanpa lokasi)"}` })) : [];
  const techs = options.ok ? options.data.technicians.map((t) => ({ value: t.id, label: `${t.fullName} · ${t.position}` })) : [];
  return (
    <div className="flex flex-col gap-4">
      <Section title="Tambah rencana" description="Saat jatuh tempo, tiket dibuat otomatis (dicek tiap jam). Jatuh tempo berikutnya dihitung dari tanggal tiket ditutup.">
        <PlanForm assets={assetOpts} technicians={techs} today={today} />
      </Section>
      <div><GenerateDueButton /></div>
      {!res.data.length ? <EmptyState title="Belum ada rencana pemeliharaan" /> : (
        <ul className="flex flex-col gap-3">
          {res.data.map((p) => (
            <li key={p.id} className={`flex flex-col gap-2 rounded-2xl border bg-card p-4 text-sm ${p.isActive ? "" : "opacity-70"}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {p.title}
                    {!p.isActive && <StatusPill>Nonaktif</StatusPill>}
                    {p.overdue && <StatusPill tone="bad">Jatuh tempo</StatusPill>}
                  </span>
                  <span>
                    <Link href={`/maintenance/assets/${p.asset.id}`} className="text-primary underline">{p.asset.assetTag} · {p.asset.name}</Link>
                    {p.asset.room ? ` · ${p.asset.room.code}` : " · tanpa lokasi"}
                  </span>
                  <span className="text-xs text-muted-foreground">Setiap {p.intervalDays} hari · berikutnya {formatDate(p.nextDueOn)} · petugas {p.assignee?.fullName ?? "belum ditentukan"}</span>
                  {p.postponeReason && <span className="text-xs text-primary">Ditunda: {p.postponeReason}</span>}
                  {p.openTicket && (
                    <Link href={`/maintenance/tickets/${p.openTicket.id}`} className="text-xs text-primary underline">
                      Tiket berjalan {p.openTicket.ticketNo} · {TICKET_STATUS_LABELS[p.openTicket.status]}
                    </Link>
                  )}
                </div>
              </div>
              <span className="flex flex-wrap gap-2">
                <EditToggle><PlanEditForm plan={p} technicians={techs} /></EditToggle>
                {p.isActive && !p.openTicket && <EditToggle label="Tunda"><PostponeForm plan={p} /></EditToggle>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function PlansPage() {
  return (
    <>
      <PageHeader title="Pemeliharaan rutin" description="Rencana pemeliharaan berkala per aset: servis AC, kalibrasi alat lab, pemeriksaan APAR, dan lainnya." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
