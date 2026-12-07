import type { Metadata } from "next";
import { Suspense } from "react";
import { ChildTabs, resolveChild } from "@/components/attendance/child-picker";
import { LoadingBlock, PageHeader } from "@/components/page-states";
import { MyTransportPage } from "@/components/transport/transport-views";
import { flatParams } from "@/lib/api-server";

export const metadata: Metadata = { title: "Antar-jemput anak" };

async function Content({ searchParams }: PageProps<"/guardian/transport">) {
  const { children, chosen } = await resolveChild(flatParams(await searchParams).studentId);
  return (
    <>
      <PageHeader title={chosen ? `Antar-jemput ${chosen.fullName}` : "Antar-jemput anak"} description="Daftarkan anak, tandai tidak ikut, dan pantau naik/turun hari ini." />
      <ChildTabs basePath="/guardian/transport" items={children} chosenId={chosen?.studentId ?? null} />
      {chosen && <MyTransportPage studentId={chosen.studentId} guardian />}
    </>
  );
}

export default function Page(props: PageProps<"/guardian/transport">) {
  return <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>;
}
