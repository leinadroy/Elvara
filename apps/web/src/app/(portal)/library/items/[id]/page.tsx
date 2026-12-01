import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { COPY_CONDITION_LABELS, RESERVATION_STATUS_LABELS, type CatalogItemDetail } from "@smart-school/contracts";
import { ActionButton } from "@/components/actions";
import { ApiErrorState, DefinitionList, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill } from "@/components/services/bits";
import { CopyActions, CopyForm } from "@/components/services/library-forms";
import { apiGet, getMe } from "@/lib/api-server";
import { formatDate } from "@/lib/format";
import { EditToggle } from "@/components/edit-toggle";
import { EditCatalogItemForm, EditCopyLocationForm } from "@/components/edit-forms";

export const metadata: Metadata = { title: "Judul perpustakaan" };

async function Content({ params }: PageProps<"/library/items/[id]">) {
  const { id } = await params;
  const [res, me] = await Promise.all([apiGet<CatalogItemDetail>(`/library/items/${id}`), getMe()]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const manager = me.permissions.includes("library:manage");
  const { item, copies, sameIsbn, queue, myReservation, canReserve, digital } = res.data;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">{item.title}</h2>
        <p className="text-sm text-muted-foreground">{item.available} dari {item.copies} eksemplar tersedia{queue ? ` · ${queue} orang mengantre` : ""}</p>
      </div>
      {(myReservation || canReserve) && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--module)] bg-card p-3 text-sm">
          {myReservation ? (
            <>
              <StatusPill tone={myReservation.status === "READY" ? "ok" : "module"}>{RESERVATION_STATUS_LABELS[myReservation.status]}</StatusPill>
              <span>
                {myReservation.status === "READY"
                  ? `Eksemplar ${myReservation.copy?.barcode ?? ""} disimpan untuk Anda sampai ${formatDate(myReservation.holdUntil)}. Ambil di meja perpustakaan.`
                  : `Anda di antrean ke-${myReservation.position}. Anda diberi tahu saat buku siap diambil.`}
              </span>
              <ActionButton path={`/library/reservations/${myReservation.id}/cancel`} label="Batalkan reservasi" variant="ghost" size="xs" confirm="Batalkan reservasi judul ini?" />
            </>
          ) : (
            <>
              <span>Semua eksemplar sedang dipinjam atau disimpan.</span>
              <ActionButton path={`/library/items/${item.id}/reservations`} body={{}} label="Pesan (masuk antrean)" variant="default" size="xs" />
            </>
          )}
        </div>
      )}
      {manager && <EditToggle label="Ubah data judul"><EditCatalogItemForm item={item} /></EditToggle>}
      <DefinitionList
        items={[
          { label: "Penulis", value: item.author ?? "—" },
          { label: "Penerbit", value: [item.publisher, item.publishedYear].filter(Boolean).join(", ") || "—" },
          { label: "ISBN", value: item.isbn ?? "—" },
          { label: "Kategori", value: item.category ?? "—" },
          { label: "Status", value: item.status === "ACTIVE" ? "Dalam koleksi" : "Ditarik" },
        ]}
      />
      {manager && sameIsbn.length > 0 && (
        <p role="note" className="text-sm text-primary">
          ISBN sama dengan: {sameIsbn.map((s, i) => <span key={s.id}>{i > 0 && ", "}<Link href={`/library/items/${s.id}`} className="underline">{s.title}</Link></span>)}. Periksa apakah judul ganda.
        </p>
      )}
      <Section title="Eksemplar" description={manager ? "Satu eksemplar hanya bisa dipinjam satu orang pada satu waktu." : undefined}>
        {!copies.length ? <p className="text-sm text-muted-foreground">Belum ada eksemplar.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-2 py-2 font-medium">Barcode</th>
                  <th className="px-2 py-2 font-medium">Lokasi</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  {manager && <th className="px-2 py-2 font-medium">Kondisi / tindakan</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {copies.map((c) => (
                  <tr key={c.id}>
                    <td className="px-2 py-2 font-mono">{c.barcode}</td>
                    <td className="px-2 py-2">{c.location ?? "—"}</td>
                    <td className="px-2 py-2">
                      {c.status === "WITHDRAWN" ? <StatusPill>Ditarik</StatusPill>
                        : c.condition === "LOST" ? <StatusPill tone="bad">Hilang</StatusPill>
                        : c.onLoan ? <span className="flex flex-col"><StatusPill tone="warn">Dipinjam</StatusPill><span className="text-xs text-muted-foreground">{c.onLoan.borrower}, kembali {formatDate(c.onLoan.dueOn)}</span></span>
                        : c.heldFor ? <span className="flex flex-col"><StatusPill tone="module">Disimpan untuk reservasi</StatusPill><span className="text-xs text-muted-foreground">{c.heldFor.name ? `${c.heldFor.name}, ` : ""}sampai {formatDate(c.heldFor.until)}</span></span>
                        : c.lendable ? <StatusPill tone="ok">Tersedia</StatusPill>
                        : <StatusPill>Tidak tersedia</StatusPill>}
                      {c.condition === "DAMAGED" && <span className="ml-1 text-xs text-muted-foreground">({COPY_CONDITION_LABELS.DAMAGED.toLowerCase()})</span>}
                    </td>
                    {manager && (
                      <td className="px-2 py-2">
                        <span className="flex flex-col gap-1">
                          <CopyActions copy={c} />
                          <EditToggle label="Ubah lokasi"><EditCopyLocationForm copyId={c.id} location={c.location} /></EditToggle>
                        </span>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {manager && item.status === "ACTIVE" && <CopyForm itemId={item.id} />}
      </Section>
      {digital.length > 0 && (
        <Section title="Materi digital terkait">
          <ul className="divide-y text-sm">
            {digital.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{d.title} <span className="text-xs text-muted-foreground">· {d.fileName}</span></span>
                <a href={`/api/v1/library/digital/${d.id}/content`} className="text-primary underline">Unduh</a>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {manager && (
        <div>
          {item.status === "ACTIVE"
            ? <ActionButton path={`/library/items/${item.id}/status`} body={{ status: "WITHDRAWN" }} label="Tarik judul dari katalog" variant="ghost" confirm="Judul tidak lagi tampil untuk peminjam. Riwayat pinjam tetap tersimpan. Lanjutkan?" />
            : <ActionButton path={`/library/items/${item.id}/status`} body={{ status: "ACTIVE" }} label="Tampilkan lagi di katalog" variant="outline" />}
        </div>
      )}
    </div>
  );
}

export default function CatalogItemPage(props: PageProps<"/library/items/[id]">) {
  return (
    <>
      <PageHeader title="Judul" back={{ href: "/library", label: "Katalog" }} />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
