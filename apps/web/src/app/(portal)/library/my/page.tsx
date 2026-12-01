import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { RESERVATION_STATUS_LABELS, type MyLibrary } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LinkButton, LoadingBlock, PageHeader } from "@/components/page-states";
import { rupiah, Section, StatusPill } from "@/components/services/bits";
import { apiGet } from "@/lib/api-server";
import { formatDate, formatDateTime } from "@/lib/format";
import { ActionButton } from "@/components/actions";

export const metadata: Metadata = { title: "Pinjaman buku saya" };

async function Content() {
  const res = await apiGet<MyLibrary>("/library/me");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const { loans, history, unpaidFines, policy, reservations } = res.data;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border bg-card p-4"><p className="text-xs text-muted-foreground">Sedang dipinjam</p><p className="text-2xl font-semibold tabular-nums">{loans.length}{policy && <span className="text-sm font-normal text-muted-foreground"> / {policy.maxLoans}</span>}</p></div>
        <div className="rounded-2xl border bg-card p-4"><p className="text-xs text-muted-foreground">Lama pinjam</p><p className="text-2xl font-semibold tabular-nums">{policy ? `${policy.loanDays} hari` : "—"}</p></div>
        <div className="rounded-2xl border bg-card p-4"><p className="text-xs text-muted-foreground">Denda belum lunas</p><p className={`text-2xl font-semibold tabular-nums ${unpaidFines ? "text-primary" : ""}`}>{rupiah(unpaidFines)}</p></div>
      </div>
      {reservations.length > 0 && (
        <Section title="Reservasi saya" description="Buku siap diambil disimpan 3 hari. Lewat dari itu, giliran pindah ke antrean berikutnya.">
          <ul className="divide-y text-sm">
            {reservations.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><Link href={`/library/items/${r.item.id}`} className="font-medium text-primary underline">{r.item.title}</Link></span>
                <span className="flex flex-wrap items-center gap-2">
                  <StatusPill tone={r.status === "READY" ? "ok" : "module"}>{RESERVATION_STATUS_LABELS[r.status]}</StatusPill>
                  <span className="text-xs text-muted-foreground">{r.status === "READY" ? `ambil sebelum ${formatDate(r.holdUntil)}` : `antrean ke-${r.position}`}</span>
                  <ActionButton path={`/library/reservations/${r.id}/cancel`} label="Batalkan" variant="ghost" size="xs" confirm="Batalkan reservasi ini?" />
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Sedang dipinjam" description="Kembalikan ke perpustakaan paling lambat tanggal jatuh tempo. Perpanjangan dilakukan pustakawan.">
        {!loans.length ? <p className="text-sm text-muted-foreground">Tidak ada buku yang sedang Anda pinjam.</p> : (
          <ul className="divide-y text-sm">
            {loans.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><Link href={`/library/items/${l.item.id}`} className="font-medium text-primary underline">{l.item.title}</Link> <span className="font-mono text-xs text-muted-foreground">{l.copy.barcode}</span></span>
                <span className="flex items-center gap-2">
                  <span>Kembali {formatDate(l.dueOn)}</span>
                  {l.overdueDays > 0 && <StatusPill tone="bad">Terlambat {l.overdueDays} hari</StatusPill>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Riwayat">
        {!history.length ? <p className="text-sm text-muted-foreground">Belum ada riwayat.</p> : (
          <ul className="divide-y text-sm">
            {history.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{l.item.title}</span>
                <span className="flex items-center gap-2 text-muted-foreground">
                  Dikembalikan {formatDateTime(l.returnedAt)}
                  {l.fine && <StatusPill tone={l.fine.status === "UNPAID" ? "bad" : "muted"}>Denda {rupiah(l.fine.amount)} · {l.fine.status === "UNPAID" ? "belum lunas" : l.fine.status === "PAID" ? "lunas" : "dihapuskan"}</StatusPill>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {!loans.length && !history.length && <EmptyState title="Mulai meminjam" description="Cari buku di katalog lalu pinjam di meja perpustakaan." action={<LinkButton href="/library">Buka katalog</LinkButton>} />}
    </div>
  );
}

export default function MyLibraryPage() {
  return (
    <>
      <PageHeader title="Pinjaman buku saya" back={{ href: "/library", label: "Katalog" }} />
      <Suspense fallback={<LoadingBlock rows={5} />}><Content /></Suspense>
    </>
  );
}
