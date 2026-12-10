import type { Metadata } from "next";
import { Suspense } from "react";
import type { PrintableCard } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { AccessCardFace } from "@/components/security/access-bits";
import { PrintButton } from "@/components/security/access-forms";
import { apiGet, toQuery } from "@/lib/api-server";

export const metadata: Metadata = { title: "Cetak kartu akses" };

async function Content({ searchParams }: PageProps<"/security/access-cards/print">) {
  const raw = await searchParams;
  const res = await apiGet<PrintableCard[]>(`/security/access-cards/print${toQuery(raw, ["classGroupId", "kind", "personId"])}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  if (!res.data.length) return <EmptyState title="Tidak ada kartu aktif untuk dicetak" description="Terbitkan kartu dulu di halaman Kartu akses." />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3 print:hidden">
        <PrintButton />
        <p className="text-sm text-muted-foreground">{res.data.length} kartu. Kode kartu bersifat rahasia: simpan hasil cetak dengan aman. Pembukaan halaman ini tercatat di log audit.</p>
      </div>
      <div className="flex flex-wrap gap-[4mm] print:gap-[3mm]">{res.data.map((c) => <AccessCardFace key={c.id} c={c} />)}</div>
    </div>
  );
}

export default function PrintCardsPage(props: PageProps<"/security/access-cards/print">) {
  return (
    <>
      <div className="print:hidden"><PageHeader title="Cetak kartu akses" back={{ href: "/security/access-cards", label: "Kartu akses" }} /></div>
      <Suspense fallback={<LoadingBlock rows={4} />}><Content {...props} /></Suspense>
    </>
  );
}
