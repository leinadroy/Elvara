import type { Metadata } from "next";
import { Suspense } from "react";
import type { SafetyHelp } from "@smart-school/contracts";
import { ApiErrorState, DeniedState, LoadingBlock, PageHeader } from "@/components/page-states";
import { NewReportForm } from "@/components/safety/safety-forms";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Buat laporan keselamatan" };

async function Content() {
  const [me, res] = await Promise.all([getMe(), apiGet<SafetyHelp>("/safety/help")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  if (!res.data.canReport) return <DeniedState message="Peran Anda tidak dapat membuat laporan keselamatan." />;
  const isEmployee = me.activeRole !== "STUDENT" && me.activeRole !== "GUARDIAN";
  return <div className="mx-auto max-w-2xl"><NewReportForm help={res.data} isEmployee={isEmployee} isStudent={me.activeRole === "STUDENT"} /></div>;
}

export default function NewReportPage() {
  return (
    <>
      <PageHeader title="Laporkan sesuatu" description="Ceritakan dengan kata-kata sendiri. Guru bimbingan konseling membacanya dan membalas lewat aplikasi." back={{ href: "/safety/help", label: "Bantuan" }} />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
