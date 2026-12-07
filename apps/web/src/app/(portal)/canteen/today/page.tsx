import type { Metadata } from "next";
import { Suspense } from "react";
import type { TodayMenu } from "@smart-school/contracts";
import { MenuBoard } from "@/components/canteen/canteen-views";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { apiGet, flatParams } from "@/lib/api-server";

export const metadata: Metadata = { title: "Menu kantin hari ini" };

async function Content({ searchParams }: PageProps<"/canteen/today">) {
  const sp = flatParams(await searchParams);
  const res = await apiGet<TodayMenu>("/canteen/menu");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{res.data.isSchoolDay ? `Menu ${res.data.date}. Siswa dan wali memesan dari portal masing-masing.` : "Hari ini bukan hari sekolah; kantin tidak menerima pesanan."}</p>
      <MenuBoard menu={res.data} basePath="/canteen/today" tenant={sp.tenant} category={sp.category} />
    </div>
  );
}

export default function Page(props: PageProps<"/canteen/today">) {
  return (
    <>
      <PageHeader title="Menu kantin hari ini" description="Harga, label alergen, dan menu habis per kios." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
