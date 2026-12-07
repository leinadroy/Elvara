import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingBlock, PageHeader } from "@/components/page-states";
import { MyTransportPage } from "@/components/transport/transport-views";

export const metadata: Metadata = { title: "Antar-jemput saya" };

export default function Page() {
  return (
    <>
      <PageHeader title="Antar-jemput saya" description="Jadwal dan status antar-jemput hari ini." />
      <Suspense fallback={<LoadingBlock rows={4} />}><MyTransportPage guardian={false} /></Suspense>
    </>
  );
}
