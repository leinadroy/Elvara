import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingBlock, PageHeader } from "@/components/page-states";
import { MyExtracurricularList } from "@/components/services/my-extracurriculars";

export const metadata: Metadata = { title: "Ekstrakurikuler saya" };

export default function StudentExtracurricularsPage() {
  return (
    <>
      <PageHeader title="Ekstrakurikuler saya" description="Daftar ekstrakurikuler dan pantau status serta kehadiran latihan." />
      <Suspense fallback={<LoadingBlock rows={5} />}><MyExtracurricularList canAct /></Suspense>
    </>
  );
}
