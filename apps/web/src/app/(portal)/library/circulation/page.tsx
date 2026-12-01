import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BORROWER_KIND_LABELS, COPY_CONDITION_LABELS, RESERVATION_STATUS_LABELS, type LibraryPolicyView, type LoanView, type ReservationView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { rupiah, Section, StatusPill, UrlTabs } from "@/components/services/bits";
import { CheckoutForm, PolicyForm, ReturnLoan, SettleFine } from "@/components/services/library-forms";
import { apiGet, flatParams } from "@/lib/api-server";
import { formatDate, formatDateTime } from "@/lib/format";
import { ActionButton } from "@/components/actions";

export const metadata: Metadata = { title: "Sirkulasi perpustakaan" };

const TABS = [
  { key: "ACTIVE", label: "Sedang dipinjam" },
  { key: "OVERDUE", label: "Terlambat" },
  { key: "FINES", label: "Denda belum lunas" },
  { key: "RETURNED", label: "Sudah kembali" },
  { key: "RESERVATIONS", label: "Reservasi" },
  { key: "POLICY", label: "Kebijakan pinjam" },
] as const;

function LoanTable({ loans, mode }: { loans: LoanView[]; mode: "active" | "fines" | "returned" }) {
  if (!loans.length) return <EmptyState title="Tidak ada data" />;
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="px-3 py-2 font-medium">Buku</th>
            <th className="px-3 py-2 font-medium">Peminjam</th>
            <th className="px-3 py-2 font-medium">{mode === "returned" ? "Dikembalikan" : "Jatuh tempo"}</th>
            <th className="px-3 py-2 font-medium">{mode === "active" ? "Tindakan" : "Denda"}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {loans.map((l) => (
            <tr key={l.id}>
              <td className="px-3 py-2">
                <Link href={`/library/items/${l.item.id}`} className="text-primary underline">{l.item.title}</Link>
                <span className="block font-mono text-xs text-muted-foreground">{l.copy.barcode}</span>
              </td>
              <td className="px-3 py-2">{l.borrower.fullName}<span className="block text-xs text-muted-foreground">{BORROWER_KIND_LABELS[l.borrower.kind]} {l.borrower.identifier}</span></td>
              <td className="px-3 py-2">
                {mode === "returned" ? <>{formatDateTime(l.returnedAt)}{l.returnCondition && l.returnCondition !== "GOOD" && <span className="block text-xs text-primary">{COPY_CONDITION_LABELS[l.returnCondition]}</span>}</> : (
                  <span className="flex flex-col">
                    {formatDate(l.dueOn)}
                    {l.overdueDays > 0 ? <StatusPill tone="bad">Terlambat {l.overdueDays} hari</StatusPill> : null}
                    {l.renewals > 0 && <span className="text-xs text-muted-foreground">diperpanjang {l.renewals}×</span>}
                  </span>
                )}
              </td>
              <td className="px-3 py-2">
                {mode === "active" ? <ReturnLoan loanId={l.id} label={`${l.item.title} ${l.copy.barcode}`} />
                  : l.fine ? (
                    <span className="flex flex-col gap-1">
                      <span>{rupiah(l.fine.amount)} <span className="text-xs text-muted-foreground">({l.fine.lateDays} hari)</span></span>
                      {l.fine.status === "UNPAID" ? <SettleFine fineId={l.fine.id} /> : <StatusPill tone={l.fine.status === "PAID" ? "ok" : "muted"}>{l.fine.status === "PAID" ? "Lunas" : "Dihapuskan"}</StatusPill>}
                    </span>
                  ) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Content({ searchParams }: PageProps<"/library/circulation">) {
  const sp = flatParams(await searchParams);
  const tab = TABS.find((t) => t.key === sp.status)?.key ?? "ACTIVE";
  const tabs = <UrlTabs current={tab} items={TABS.map((t) => ({ key: t.key, label: t.label, href: `/library/circulation?status=${t.key}` }))} />;
  if (tab === "POLICY") {
    const res = await apiGet<LibraryPolicyView[]>("/library/policies");
    return (
      <div className="flex flex-col gap-4">
        {tabs}
        {!res.ok ? <ApiErrorState status={res.status} error={res.error} /> : res.data.map((p) => (
          <Section key={p.borrowerKind} title={`Peminjam ${BORROWER_KIND_LABELS[p.borrowerKind].toLowerCase()}`} description="Berlaku untuk pinjaman baru; pinjaman lama tetap memakai aturan saat dipinjam.">
            <PolicyForm policy={p} />
          </Section>
        ))}
      </div>
    );
  }
  if (tab === "RESERVATIONS") {
    const rs = await apiGet<ReservationView[]>("/library/reservations");
    return (
      <div className="flex flex-col gap-4">
        <Section title="Pinjamkan buku" description="Pindai barcode eksemplar, lalu cari peminjam. Kuota dan ketersediaan diperiksa otomatis.">
          <CheckoutForm />
        </Section>
        {tabs}
        {!rs.ok ? <ApiErrorState status={rs.status} error={rs.error} /> : !rs.data.length ? <EmptyState title="Tidak ada reservasi aktif" /> : (
          <ul className="divide-y rounded-2xl border bg-card text-sm">
            {rs.data.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span className="flex flex-col">
                  <Link href={`/library/items/${r.item.id}`} className="font-medium text-primary underline">{r.item.title}</Link>
                  <span className="text-xs text-muted-foreground">{r.borrower.fullName} · {BORROWER_KIND_LABELS[r.borrower.kind]} {r.borrower.identifier}</span>
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <StatusPill tone={r.status === "READY" ? "ok" : "module"}>{RESERVATION_STATUS_LABELS[r.status]}</StatusPill>
                  <span className="text-xs text-muted-foreground">{r.status === "READY" ? `${r.copy?.barcode ?? ""} disimpan sampai ${formatDate(r.holdUntil)}` : `antrean ke-${r.position}`}</span>
                  <ActionButton path={`/library/reservations/${r.id}/cancel`} label="Batalkan" variant="ghost" size="xs" confirm={`Batalkan reservasi ${r.borrower.fullName}?`} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  const res = await apiGet<LoanView[]>(tab === "FINES" ? "/library/fines" : `/library/loans?status=${tab}`);
  return (
    <div className="flex flex-col gap-4">
      <Section title="Pinjamkan buku" description="Pindai barcode eksemplar, lalu cari peminjam. Kuota dan ketersediaan diperiksa otomatis.">
        <CheckoutForm />
      </Section>
      {tabs}
      {!res.ok ? <ApiErrorState status={res.status} error={res.error} /> : <LoanTable loans={res.data} mode={tab === "RETURNED" ? "returned" : tab === "FINES" ? "fines" : "active"} />}
    </div>
  );
}

export default function CirculationPage(props: PageProps<"/library/circulation">) {
  return (
    <>
      <PageHeader title="Sirkulasi perpustakaan" description="Peminjaman, pengembalian, perpanjangan, dan denda." />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
