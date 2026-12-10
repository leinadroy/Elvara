import type { Metadata } from "next";
import { Suspense } from "react";
import type { AccessPointOption, MyDuty } from "@smart-school/contracts";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { ScanStation } from "@/components/security/access-forms";
import { DutyNotice } from "@/components/security/security-bits";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Pindai kartu" };

async function Content() {
  const [points, duty] = await Promise.all([apiGet<AccessPointOption[]>("/security/scan/options"), apiGet<MyDuty>("/security/me")]);
  if (!points.ok) return <ApiErrorState status={points.status} error={points.error} />;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      {duty.ok && <DutyNotice duty={duty.data} />}
      <ScanStation points={points.data} />
    </div>
  );
}

export default function ScanPage() {
  return (
    <>
      <PageHeader title="Pindai kartu" description="Tablet di pos: pindai kartu QR siswa atau pegawai di gerbang. Hasil tampil besar; bila perlu, izinkan atau tolak dengan catatan." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content /></Suspense>
    </>
  );
}
