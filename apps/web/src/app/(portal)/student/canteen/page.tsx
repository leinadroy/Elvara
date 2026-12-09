import type { Metadata } from "next";
import { Suspense } from "react";
import { MyCanteenPage } from "@/components/canteen/canteen-views";
import { LoadingBlock, PageHeader } from "@/components/page-states";
import { flatParams } from "@/lib/api-server";

export const metadata: Metadata = { title: "Kantin" };

async function Content({ searchParams }: PageProps<"/student/canteen">) {
  const sp = flatParams(await searchParams);
  return <MyCanteenPage basePath="/student/canteen" tenant={sp.tenant} category={sp.category} />;
}

export default function Page(props: PageProps<"/student/canteen">) {
  return (
    <>
      <PageHeader title="Kantin" description="Pesan sebelum batas waktu, ambil di kios saat istirahat, bayar dengan saldo kantin atau tunai." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
