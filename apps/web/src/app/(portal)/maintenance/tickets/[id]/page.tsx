import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { TICKET_PRIORITY_LABELS, TICKET_STATUS_LABELS, type MaintenanceOptions, type TicketDetail } from "@smart-school/contracts";
import { ApiErrorState, DefinitionList, LoadingBlock, PageHeader } from "@/components/page-states";
import { rupiah, Section, StatusPill, TicketStatusPill } from "@/components/services/bits";
import { AssignForm, TicketSteps } from "@/components/services/maintenance-forms";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";
import { EditToggle } from "@/components/edit-toggle";
import { EditTicketForm } from "@/components/edit-forms";
import { ActionButton } from "@/components/actions";
import { MaterialForm } from "@/components/services/maintenance-extra";

export const metadata: Metadata = { title: "Tiket perbaikan" };

async function Content({ params }: PageProps<"/maintenance/tickets/[id]">) {
  const { id } = await params;
  const res = await apiGet<TicketDetail>(`/maintenance/tickets/${id}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const { ticket: t, events, materials, materialsTotal } = res.data;
  const options = t.can.assign || t.can.edit ? await apiGet<MaintenanceOptions>("/maintenance/options") : null;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">{t.ticketNo}</p>
        <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">{t.title} <TicketStatusPill t={t} /></h2>
        {t.roomUnsafe && <p className="text-sm text-primary">Ruang dinyatakan tidak aman: ruang ditutup dan tidak dapat dipesan sampai tiket ditutup atau dibatalkan.</p>}
      </div>
      <DefinitionList
        items={[
          { label: "Lokasi", value: `${t.room.code} · ${t.room.name}` },
          { label: "Aset", value: t.asset ? <Link href={`/maintenance/assets/${t.asset.id}`} className="text-primary underline">{t.asset.assetTag} · {t.asset.name}</Link> : "—" },
          { label: "Prioritas", value: t.priority ? TICKET_PRIORITY_LABELS[t.priority] : "Belum dinilai" },
          { label: "Petugas", value: t.assignee?.fullName ?? "Belum ditugaskan" },
          ...(t.plan ? [{ label: "Rencana rutin", value: t.plan.title }] : []),
          { label: "Pelapor", value: `${t.reporter.name}, ${formatDateTime(t.createdAt)}` },
        ]}
      />
      <p className="whitespace-pre-wrap rounded-2xl border bg-card p-4 text-sm">{t.description}</p>
      {t.can.edit && options?.ok && <EditToggle label="Ubah laporan" size="sm"><EditTicketForm ticket={t} options={options.data} /></EditToggle>}
      {t.can.assign && options?.ok && (
        <Section title="Penugasan" description="Tetapkan prioritas menurut dampak dan risiko, lalu pilih petugas.">
          <AssignForm ticket={t} technicians={options.data.technicians} />
        </Section>
      )}
      <TicketSteps ticket={t} />
      {(materials.length > 0 || t.can.materials) && (
        <Section title="Material dan biaya" description="Biaya referensi untuk laporan, bukan transaksi keuangan.">
          {materials.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="px-2 py-2 font-medium">Material</th>
                    <th className="px-2 py-2 font-medium">Jumlah</th>
                    <th className="px-2 py-2 font-medium">Harga satuan</th>
                    <th className="px-2 py-2 font-medium">Subtotal</th>
                    {t.can.materials && <th className="px-2 py-2" />}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {materials.map((m) => (
                    <tr key={m.id}>
                      <td className="px-2 py-2">{m.name}<span className="block text-xs text-muted-foreground">{m.recordedBy}</span></td>
                      <td className="px-2 py-2 tabular-nums">{m.quantity} {m.unit}</td>
                      <td className="px-2 py-2 tabular-nums">{rupiah(m.unitCost)}</td>
                      <td className="px-2 py-2 tabular-nums">{rupiah(m.total)}</td>
                      {t.can.materials && <td className="px-2 py-2"><ActionButton method="DELETE" path={`/maintenance/materials/${m.id}`} label="Hapus" variant="ghost" size="xs" confirm={`Hapus ${m.name}?`} /></td>}
                    </tr>
                  ))}
                  <tr className="font-medium">
                    <td className="px-2 py-2" colSpan={3}>Total</td>
                    <td className="px-2 py-2 tabular-nums">{rupiah(materialsTotal)}</td>
                    {t.can.materials && <td />}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          {t.can.materials && <MaterialForm ticketId={t.id} />}
        </Section>
      )}
      <Section title="Linimasa">
        <ol className="flex flex-col gap-2 text-sm">
          {events.map((e) => (
            <li key={e.id} className="flex flex-col border-l-2 border-[var(--module)] pl-3">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{e.action}</span>
                {e.toStatus && <StatusPill tone="muted">{TICKET_STATUS_LABELS[e.toStatus]}</StatusPill>}
              </span>
              <span className="text-xs text-muted-foreground">{e.actor} · {formatDateTime(e.occurredAt)}</span>
              {e.note && <span>{e.note}</span>}
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}

export default function TicketPage(props: PageProps<"/maintenance/tickets/[id]">) {
  return (
    <>
      <PageHeader title="Tiket perbaikan" back={{ href: "/maintenance/tickets", label: "Laporan kerusakan" }} />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
