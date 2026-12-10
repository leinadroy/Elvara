import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { FootageRequestView } from "@smart-school/contracts";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { FootageStatusBadge, footageRange } from "@/components/security/r4c2-bits";
import { FootageActions } from "@/components/security/r4c2-forms";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Rincian permintaan rekaman" };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[12rem_1fr]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

async function Content({ params }: PageProps<"/security/footage-requests/[id]">) {
  const { id } = await params;
  const res = await apiGet<FootageRequestView>(`/security/footage-requests/${id}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const r = res.data;
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{r.camera.name}</h2>
          <FootageStatusBadge status={r.status} />
        </div>
        <dl className="flex flex-col gap-2 text-sm">
          <Row label="Gedung">{r.camera.building}</Row>
          {r.camera.systemRef && <Row label="Kode sistem CCTV"><span className="font-mono">{r.camera.systemRef}</span></Row>}
          <Row label="Rentang rekaman">{footageRange(r)}</Row>
          <Row label="Alasan">{r.reason}</Row>
          {r.incident && <Row label="Insiden"><Link href={`/security/incidents/${r.incident.id}`} className="text-primary underline">{r.incident.incidentNo}</Link></Row>}
          <Row label="Diajukan">{r.requestedBy.name}, {formatDateTime(r.createdAt)}</Row>
          {r.decidedBy && <Row label={r.status === "REJECTED" ? "Ditolak" : "Disetujui"}>{r.decidedBy}, {formatDateTime(r.decidedAt)}: {r.decisionNote}</Row>}
          {r.securedBy && <Row label="Diamankan">{r.securedBy}, {formatDateTime(r.securedAt)}</Row>}
          {r.storageLocation && <Row label="Lokasi penyimpanan">{r.storageLocation}</Row>}
          {r.cancelledAt && <Row label="Dibatalkan">{formatDateTime(r.cancelledAt)}: {r.cancelReason}</Row>}
        </dl>
      </div>
      {r.status === "SUBMITTED" && !r.can.decide && <p className="text-sm text-muted-foreground">Menunggu persetujuan kepala sekolah (ajuan kepala sekolah diputus admin).</p>}
      <FootageActions r={r} />
      <p className="text-xs text-muted-foreground">Pembukaan halaman ini tercatat di log audit.</p>
    </div>
  );
}

export default function FootageRequestPage(props: PageProps<"/security/footage-requests/[id]">) {
  return (
    <>
      <PageHeader title="Permintaan rekaman CCTV" back={{ href: "/security/footage-requests", label: "Permintaan rekaman" }} />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content {...props} /></Suspense>
    </>
  );
}
