import type { Metadata } from "next";
import { Suspense } from "react";
import { INVOICE_STATUS_LABELS, type InvoiceRow, type Paginated } from "@smart-school/contracts";
import { Figure, InvoiceTable, Pager, rupiah } from "@/components/finance/finance-views";
import { ListToolbar } from "@/components/list-toolbar";
import { ApiErrorState, LinkButton, LoadingBlock, PageHeader } from "@/components/page-states";
import { apiGet, flatParams, toQuery } from "@/lib/api-server";

export const metadata: Metadata = { title: "Tagihan" };

const KEYS = ["q", "status", "overdue", "period", "classGroupId", "page"] as const;
type Options = { classes: { id: string; code: string }[] };

async function Content({ searchParams }: PageProps<"/finance/invoices">) {
  const raw = await searchParams;
  const sp = flatParams(raw);
  const query = toQuery(raw, KEYS);
  const [res, opts] = await Promise.all([
    apiGet<Paginated<InvoiceRow> & { totals: { total: number; paid: number; balance: number } }>(`/finance/invoices${query}`),
    apiGet<Options>("/finance/options"),
  ]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const d = res.data;
  return (
    <div className="flex flex-col gap-4">
      <ListToolbar
        basePath="/finance/invoices"
        searchParams={sp}
        searchLabel="Cari nomor, nama siswa, NIS, atau uraian"
        filters={[
          { name: "status", label: "Status", allLabel: "Semua status", options: [{ value: "OPEN", label: "Belum lunas" }, ...Object.entries(INVOICE_STATUS_LABELS).map(([value, label]) => ({ value, label }))] },
          { name: "overdue", label: "Jatuh tempo", allLabel: "Semua", options: [{ value: "1", label: "Lewat jatuh tempo" }] },
          { name: "classGroupId", label: "Rombel", allLabel: "Semua rombel", options: opts.ok ? opts.data.classes.map((c) => ({ value: c.id, label: c.code })) : [] },
        ]}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <Figure label="Total tagihan (saringan ini)" value={rupiah(d.totals.total)} note="Setelah keringanan dan pengurangan; tanpa yang dibatalkan." />
        <Figure label="Sudah dibayar" value={rupiah(d.totals.paid)} />
        <Figure label="Sisa" value={rupiah(d.totals.balance)} warn={d.totals.balance > 0} />
      </div>
      <InvoiceTable rows={d.items} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Pager basePath="/finance/invoices" sp={sp} page={d.page} pageSize={d.pageSize} total={d.total} />
        <a href={`/api/v1/finance/invoices/export${toQuery(raw, KEYS.filter((k) => k !== "page"))}`} className="text-sm underline">Unduh CSV (sesuai saringan)</a>
      </div>
    </div>
  );
}

export default function Page(props: PageProps<"/finance/invoices">) {
  return (
    <>
      <PageHeader title="Tagihan" description="Semua tagihan siswa beserta sisa dan status pembayarannya." actions={<LinkButton href="/finance/billing" variant="outline">Terbitkan tagihan</LinkButton>} />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
