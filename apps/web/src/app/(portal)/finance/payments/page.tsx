import type { Metadata } from "next";
import { Suspense } from "react";
import { PAYMENT_CHANNEL_LABELS, PAYMENT_STATUS_LABELS, type Paginated, type PaymentRow } from "@smart-school/contracts";
import { Pager, PaymentTable } from "@/components/finance/finance-views";
import { ListToolbar } from "@/components/list-toolbar";
import { ApiErrorState, LinkButton, LoadingBlock, PageHeader } from "@/components/page-states";
import { UrlTabs } from "@/components/services/bits";
import { apiGet, flatParams, toQuery } from "@/lib/api-server";

export const metadata: Metadata = { title: "Pembayaran" };

const KEYS = ["q", "status", "channel", "from", "to", "credit", "page"] as const;

async function Content({ searchParams }: PageProps<"/finance/payments">) {
  const raw = await searchParams;
  const sp = flatParams(raw);
  const res = await apiGet<Paginated<PaymentRow>>(`/finance/payments${toQuery(raw, KEYS)}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const tab = sp.credit ? "credit" : (sp.status ?? "all");
  return (
    <div className="flex flex-col gap-4">
      <UrlTabs
        current={tab}
        items={[
          { key: "all", label: "Semua", href: "/finance/payments" },
          { key: "PENDING", label: "Menunggu verifikasi", href: "/finance/payments?status=PENDING" },
          { key: "CONFIRMED", label: "Terkonfirmasi", href: "/finance/payments?status=CONFIRMED" },
          { key: "credit", label: "Punya saldo", href: "/finance/payments?credit=1" },
        ]}
      />
      <ListToolbar
        basePath="/finance/payments"
        searchParams={sp}
        searchLabel="Cari kuitansi, referensi, penyetor, nama, atau NIS"
        filters={[
          { name: "status", label: "Status", allLabel: "Semua status", options: Object.entries(PAYMENT_STATUS_LABELS).map(([value, label]) => ({ value, label })) },
          { name: "channel", label: "Cara bayar", allLabel: "Semua cara", options: Object.entries(PAYMENT_CHANNEL_LABELS).map(([value, label]) => ({ value, label })) },
        ]}
      />
      <PaymentTable rows={res.data.items} />
      <Pager basePath="/finance/payments" sp={sp} page={res.data.page} pageSize={res.data.pageSize} total={res.data.total} />
    </div>
  );
}

export default function Page(props: PageProps<"/finance/payments">) {
  return (
    <>
      <PageHeader title="Pembayaran" description="Pembayaran tunai dan transfer, serta konfirmasi transfer dari wali yang perlu diverifikasi." actions={<LinkButton href="/finance/students" variant="outline">Catat pembayaran</LinkButton>} />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
