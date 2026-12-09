import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { RECON_STATUS_LABELS, type ReconStatus, type ReconSummary } from "@smart-school/contracts";
import { ReconImportForm, ReconRowActions } from "@/components/finance/finance-forms";
import { Pager, rupiah } from "@/components/finance/finance-views";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill, UrlTabs, type Tone } from "@/components/services/bits";
import { apiGet, flatParams, getMe, toQuery } from "@/lib/api-server";

export const metadata: Metadata = { title: "Rekonsiliasi mutasi" };

const TONE: Record<ReconStatus, Tone> = { UNMATCHED: "warn", AMOUNT_DIFF: "bad", DUPLICATE: "bad", MATCHED: "ok", IGNORED: "muted" };

async function Content({ searchParams }: PageProps<"/finance/reconciliation">) {
  const raw = await searchParams;
  const sp = flatParams(raw);
  const [me, res] = await Promise.all([getMe(), apiGet<ReconSummary>(`/finance/reconciliation${toQuery(raw, ["status", "page"])}`)]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const d = res.data;
  const canManage = me.permissions.includes("finance:manage");
  const open = d.counts.UNMATCHED + d.counts.AMOUNT_DIFF + d.counts.DUPLICATE;
  return (
    <div className="flex flex-col gap-4">
      {canManage && (
        <Section title="Impor mutasi rekening" description="CSV dari internet banking: kolom tanggal, uraian, nominal atau kredit (dan debit), referensi. Hanya dana masuk yang diimpor.">
          <ReconImportForm />
        </Section>
      )}
      <UrlTabs
        current={sp.status ?? "open"}
        items={[
          { key: "open", label: `Perlu diperiksa (${open})`, href: "/finance/reconciliation" },
          ...(["MATCHED", "IGNORED"] as const).map((s) => ({ key: s, label: `${RECON_STATUS_LABELS[s]} (${d.counts[s]})`, href: `/finance/reconciliation?status=${s}` })),
        ]}
      />
      {!d.rows.length ? <EmptyState title="Tidak ada baris mutasi di sini" /> : (
        <ul className="flex flex-col divide-y rounded-lg border text-sm">
          {d.rows.map((r) => (
            <li key={r.id} className="grid gap-2 p-3 md:grid-cols-[1fr_auto]">
              <div className="flex flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2"><span className="font-medium tabular-nums">{r.txDate} · {rupiah(r.amount)}</span><StatusPill tone={TONE[r.status]}>{RECON_STATUS_LABELS[r.status]}</StatusPill>{r.auto && <span className="text-xs text-muted-foreground">otomatis</span>}</span>
                <span className="break-words">{r.description || "—"}{r.sourceRef ? <span className="text-xs text-muted-foreground"> · ref. {r.sourceRef}</span> : null}</span>
                {r.payment && (
                  <span className="text-xs">Tertaut ke <Link className="underline" href={`/finance/payments/${r.payment.id}`}>{r.payment.number ?? "konfirmasi"}</Link> · {r.payment.student.fullName} · {rupiah(r.payment.amount)} · {r.payment.paidOn}</span>
                )}
                {r.note && <span className="text-xs text-muted-foreground">Catatan: {r.note}{r.decidedBy ? ` (${r.decidedBy})` : ""}</span>}
                {r.status !== "MATCHED" && r.status !== "IGNORED" && !r.candidates.length && <span className="text-xs text-muted-foreground">Tidak ada pembayaran tercatat dengan nominal sama dalam ±3 hari.</span>}
              </div>
              <ReconRowActions row={r} canManage={canManage} />
            </li>
          ))}
        </ul>
      )}
      <Pager basePath="/finance/reconciliation" sp={sp} page={d.page} pageSize={d.pageSize} total={d.total} />
      {d.statements.length > 0 && (
        <Section title="Impor terakhir">
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {d.statements.map((s) => (
              <li key={s.id} className="flex flex-wrap justify-between gap-2 p-3"><span>{s.fileName ?? "mutasi.csv"} · {s.importedBy}</span><span className="text-muted-foreground">{s.importedAt.slice(0, 16).replace("T", " ")} · {s.lineCount} baris baru, {s.skippedCount} sudah ada</span></li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/finance/reconciliation">) {
  return (
    <>
      <PageHeader title="Rekonsiliasi mutasi" description="Cocokkan dana masuk di rekening sekolah dengan pembayaran yang tercatat." />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
