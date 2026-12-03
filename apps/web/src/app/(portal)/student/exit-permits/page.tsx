import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingBlock, PageHeader } from "@/components/page-states";
import { PermitsPage } from "@/components/security/permit-pages";

export const metadata: Metadata = { title: "Izin keluar saya" };

export default function Page() {
  return (
    <>
      <PageHeader title="Izin keluar saya" description="Status izin keluar yang diajukan orang tua/wali atau wali kelas." />
      <Suspense fallback={<LoadingBlock rows={6} />}><PermitsPage mode="student" /></Suspense>
    </>
  );
}
