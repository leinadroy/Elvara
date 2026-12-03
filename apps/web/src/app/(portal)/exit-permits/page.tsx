import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingBlock, PageHeader } from "@/components/page-states";
import { PermitsPage } from "@/components/security/permit-pages";

export const metadata: Metadata = { title: "Izin keluar siswa" };

export default function Page() {
  return (
    <>
      <PageHeader title="Izin keluar siswa" description="Ajukan atas nama siswa rombel binaan, putuskan izin dari wali, dan pantau pelepasan di pos." />
      <Suspense fallback={<LoadingBlock rows={6} />}><PermitsPage mode="staff" /></Suspense>
    </>
  );
}
