import type { Metadata } from "next";
import { Suspense } from "react";
import type { MyDuty } from "@smart-school/contracts";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { ReportIncidentForm } from "@/components/security/incident-forms";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Lapor insiden" };

async function Content() {
  const me = await getMe();
  const [locs, duty] = await Promise.all([
    apiGet<{ id: string; name: string; rooms: { id: string; code: string; name: string }[] }[]>("/security/incidents/location-options"),
    me.permissions.includes("security:operate") ? apiGet<MyDuty>("/security/me") : Promise.resolve(null),
  ]);
  if (!locs.ok) return <ApiErrorState status={locs.status} error={locs.error} />;
  // Gedung default: gedung pos yang sedang dijaga petugas.
  const current = duty?.ok && !duty.data.coordinator ? duty.data.posts.find((p) => p.current)?.building.id : undefined;
  return (
    <div className="mx-auto max-w-2xl rounded-2xl border bg-card p-4 sm:p-6">
      <ReportIncidentForm locations={locs.data} defaultBuildingId={current ?? ""} />
    </div>
  );
}

export default function NewIncidentPage() {
  return (
    <>
      <PageHeader title="Lapor insiden" description="Catat kejadian keamanan dalam satu formulir. Keadaan darurat ditangani dulu sesuai SOP sekolah, lalu dicatat." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
