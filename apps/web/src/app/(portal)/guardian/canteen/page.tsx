import type { Metadata } from "next";
import { Suspense } from "react";
import { ChildTabs, resolveChild } from "@/components/attendance/child-picker";
import { MyCanteenPage } from "@/components/canteen/canteen-views";
import { LoadingBlock, PageHeader } from "@/components/page-states";
import { flatParams } from "@/lib/api-server";

export const metadata: Metadata = { title: "Kantin anak" };

async function Content({ searchParams }: PageProps<"/guardian/canteen">) {
  const sp = flatParams(await searchParams);
  const { children, chosen } = await resolveChild(sp.studentId);
  return (
    <>
      <PageHeader title={chosen ? `Kantin ${chosen.fullName}` : "Kantin anak"} description="Pesankan makanan untuk diambil anak saat istirahat; bayar dengan saldo kantin atau tunai di kios." />
      <ChildTabs basePath="/guardian/canteen" items={children} chosenId={chosen?.studentId ?? null} />
      {chosen && <MyCanteenPage studentId={chosen.studentId} basePath="/guardian/canteen" tenant={sp.tenant} category={sp.category} />}
    </>
  );
}

export default function Page(props: PageProps<"/guardian/canteen">) {
  return <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>;
}
