import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ASSET_CONDITION_LABELS, ASSET_STATUS_LABELS, type AssetDetail, type MaintenanceOptions } from "@smart-school/contracts";
import { ApiErrorState, DefinitionList, LinkButton, LoadingBlock, PageHeader } from "@/components/page-states";
import { rupiah, Section, TicketStatusPill, WarrantyPill } from "@/components/services/bits";
import { AssetEditForm, MoveAssetForm } from "@/components/services/maintenance-forms";
import { apiGet } from "@/lib/api-server";
import { formatDate, formatDateTime } from "@/lib/format";
import { ActionButton } from "@/components/actions";
import { FileUploadButton } from "@/components/file-upload-button";

export const metadata: Metadata = { title: "Aset" };

async function Content({ params }: PageProps<"/maintenance/assets/[id]">) {
  const { id } = await params;
  const [res, options] = await Promise.all([apiGet<AssetDetail>(`/assets/${id}`), apiGet<MaintenanceOptions>("/maintenance/options")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const { asset: a, movements, tickets, documents } = res.data;
  const rooms = options.ok ? options.data.rooms.filter((r) => r.id !== a.room?.id).map((r) => ({ value: r.id, label: `${r.code} · ${r.name}` })) : [];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold"><span className="font-mono">{a.assetTag}</span> · {a.name}</h2>
        <LinkButton href={`/maintenance/tickets?${new URLSearchParams({ assetId: a.id, ...(a.room ? { roomId: a.room.id } : {}) })}`} variant="outline">Laporkan kerusakan</LinkButton>
      </div>
      <DefinitionList
        items={[
          { label: "Kategori", value: a.category },
          { label: "Lokasi", value: a.room ? `${a.room.code} · ${a.room.name}` : "Tidak ditempatkan" },
          { label: "Kondisi", value: ASSET_CONDITION_LABELS[a.condition] },
          { label: "Status", value: ASSET_STATUS_LABELS[a.status] },
          { label: "Nomor seri", value: a.serialNumber ?? "—" },
          { label: "Perolehan", value: a.acquiredOn ? formatDate(a.acquiredOn) : "—" },
          { label: "Garansi", value: <WarrantyPill daysLeft={a.warrantyDaysLeft} until={a.warrantyUntil} /> },
          { label: "Pemasok", value: a.vendor ?? "—" },
          { label: "Harga perolehan", value: a.purchasePrice !== null ? rupiah(a.purchasePrice) : "—" },
        ]}
      />
      <Section title="Pindahkan lokasi" description="Setiap perpindahan tercatat di riwayat dan tidak dapat diubah.">
        <MoveAssetForm assetId={a.id} rooms={rooms} />
        {movements.length > 0 && (
          <ol className="flex flex-col gap-1 text-sm">
            {movements.map((m) => (
              <li key={m.id} className="flex flex-wrap gap-2">
                <span className="text-muted-foreground">{formatDateTime(m.movedAt)}</span>
                <span>{m.from ?? "—"} → {m.to ?? "tidak ditempatkan"}</span>
                {m.note && <span className="text-muted-foreground">· {m.note}</span>}
              </li>
            ))}
          </ol>
        )}
      </Section>
      <Section title="Dokumen" description="Nota, manual, atau kartu garansi. File privat untuk pengelola aset.">
        {documents.length > 0 && (
          <ul className="divide-y text-sm">
            {documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <a href={`/api/v1/asset-documents/${d.id}/content`} className="text-primary underline">{d.title}</a>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">{d.fileName} · {formatDateTime(d.createdAt)}<ActionButton method="DELETE" path={`/asset-documents/${d.id}`} label="Hapus" variant="ghost" size="xs" confirm={`Hapus dokumen ${d.title}?`} /></span>
              </li>
            ))}
          </ul>
        )}
        <FileUploadButton path={`/assets/${a.id}/documents`} label="Unggah dokumen" />
      </Section>
      <Section title="Riwayat perbaikan">
        {!tickets.length ? <p className="text-sm text-muted-foreground">Belum ada tiket.</p> : (
          <ul className="divide-y text-sm">
            {tickets.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={`/maintenance/tickets/${t.id}`} className="text-primary underline">{t.ticketNo} · {t.title}</Link>
                <span className="flex items-center gap-2 text-muted-foreground">{formatDateTime(t.createdAt)} <TicketStatusPill t={t} /></span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Ubah data aset">
        <AssetEditForm asset={a} />
      </Section>
    </div>
  );
}

export default function AssetPage(props: PageProps<"/maintenance/assets/[id]">) {
  return (
    <>
      <PageHeader title="Aset" back={{ href: "/maintenance/assets", label: "Aset sekolah" }} />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
