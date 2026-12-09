import type { Metadata } from "next";
import { Suspense } from "react";
import type { ReceiptView } from "@smart-school/contracts";
import { Receipt } from "@/components/finance/receipt";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Kuitansi" };

async function Content({ params }: PageProps<"/guardian/finance/payments/[id]/receipt">) {
  const { id } = await params;
  const res = await apiGet<ReceiptView>(`/finance/payments/${id}/receipt`);
  return (
    <>
      <PageHeader title="Kuitansi" back={{ href: "/guardian/finance", label: "Tagihan anak" }} />
      {res.ok ? <Receipt r={res.data} /> : <ApiErrorState status={res.status} error={res.error} />}
    </>
  );
}

export default function Page(props: PageProps<"/guardian/finance/payments/[id]/receipt">) {
  return <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>;
}
