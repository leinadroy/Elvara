import type { Metadata } from "next";
import { Suspense } from "react";
import type { SafetySettingView } from "@smart-school/contracts";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { SafetySettingsForm } from "@/components/safety/safety-forms";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Pengaturan keselamatan" };

async function Content() {
  const res = await apiGet<SafetySettingView>("/safety/settings");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  return <SafetySettingsForm initial={res.data} />;
}

export default function SafetySettingsPage() {
  return (
    <>
      <PageHeader title="Pengaturan keselamatan" description="SOS dan nomor bantuan sekolah. Admin tidak membaca laporan, kasus, kunjungan ruang kesehatan, atau catatan konseling." />
      <Suspense fallback={<LoadingBlock rows={3} />}><Content /></Suspense>
    </>
  );
}
