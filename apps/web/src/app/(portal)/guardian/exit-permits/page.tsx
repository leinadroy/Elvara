import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingBlock, PageHeader } from "@/components/page-states";
import { PermitsPage } from "@/components/security/permit-pages";

export const metadata: Metadata = { title: "Izin keluar anak" };

export default function Page() {
  return (
    <>
      <PageHeader title="Izin keluar anak" description="Ajukan izin pulang lebih awal. Penjemput harus wali yang berhak menjemput atau orang yang Anda cantumkan." />
      <Suspense fallback={<LoadingBlock rows={6} />}><PermitsPage mode="guardian" /></Suspense>
    </>
  );
}
