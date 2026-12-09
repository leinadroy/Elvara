import type { Metadata } from "next";
import { Suspense } from "react";
import type { ReceiptView } from "@smart-school/contracts";
import { Receipt } from "@/components/finance/receipt";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Kuitansi" };

async function Content({ params }: PageProps<"/finance/payments/[id]/receipt">) {
  const { id } = await params;
  const res = await apiGet<ReceiptView>(`/finance/payments/${id}/receipt`);
  return (
    <>
      <PageHeader title="Kuitansi" back={{ href: `/finance/payments/${id}`, label: "Pembayaran" }} />
      {res.ok ? <Receipt r={res.data} /> : <ApiErrorState status={res.status} error={res.error} />}
    </>
  );
}

export default function Page(props: PageProps<"/finance/payments/[id]/receipt">) {
  return <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>;
}
