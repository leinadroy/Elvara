import type { Metadata } from "next";
import { Suspense } from "react";
import type { SafetyHelp } from "@smart-school/contracts";
import { ApiErrorState, DeniedState, LoadingBlock, PageHeader } from "@/components/page-states";
import { HelpContacts } from "@/components/safety/safety-bits";
import { SosForm } from "@/components/safety/safety-forms";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Kirim SOS" };

async function Content({ searchParams }: PageProps<"/safety/emergencies/new">) {
  const sp = await searchParams;
  const drill = sp.latihan === "1";
  const res = await apiGet<SafetyHelp>("/safety/help");
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const h = res.data;
  if (drill ? !h.canSendDrill : !h.canSendSos) return <><DeniedState message={drill ? "SOS latihan hanya untuk konselor, kepala sekolah, dan admin." : h.sosEnabled ? "Peran Anda tidak dapat mengirim SOS." : "SOS belum diaktifkan sekolah. Cari guru atau petugas terdekat."} /><HelpContacts contacts={h.helpContacts} /></>;
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {drill && <p className="rounded-lg border border-amber-500/40 bg-amber-100 p-3 text-sm text-amber-900">Ini SOS LATIHAN. Penerima melihat tanda LATIHAN dan latihan tidak masuk statistik.</p>}
      <SosForm help={h} drill={drill} />
      <HelpContacts contacts={h.helpContacts} title="Bila aplikasi tidak bisa dipakai, hubungi" />
    </div>
  );
}

export default function SosPage(props: PageProps<"/safety/emergencies/new">) {
  return (
    <>
      <PageHeader title="Kirim SOS" description="Untuk keadaan mendesak di sekolah. Petugas melihat permintaan ini beserta tempat pengirimnya berada." back={{ href: "/safety/help", label: "Bantuan" }} />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content {...props} /></Suspense>
    </>
  );
}
