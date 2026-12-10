import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { FootageRequestView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { FootageStatusBadge, footageRange } from "@/components/security/r4c2-bits";
import { FootageRequestForm } from "@/components/security/r4c2-forms";
import { apiGet, flatParams, toQuery } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Permintaan rekaman CCTV" };

type Options = { canRequestAny: boolean; cameras: { id: string; name: string; building: string }[]; incidents: { id: string; label: string }[] };

async function Content({ searchParams }: PageProps<"/security/footage-requests">) {
  const sp = flatParams(await searchParams);
  const status = sp.status === "OPEN" ? "OPEN" : undefined;
  const [res, opts] = await Promise.all([apiGet<FootageRequestView[]>(`/security/footage-requests${toQuery({ status }, ["status"])}`), apiGet<Options>("/security/footage-requests/options")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const o = opts.ok ? opts.data : null;
  const canRequest = !!o && (o.canRequestAny || o.incidents.length > 0);
  const tab = (s: string | undefined, label: string) => (
    <Link href={`/security/footage-requests${s ? `?status=${s}` : ""}`} aria-current={status === s ? "page" : undefined} className={`rounded-full border px-3 py-1 text-sm ${status === s ? "border-primary bg-accent font-medium text-accent-foreground" : "hover:bg-muted"}`}>{label}</Link>
  );
  return (
    <div className="flex flex-col gap-6">
      {canRequest && o && (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold">Ajukan permintaan rekaman</h2>
          <div className="rounded-2xl border bg-card p-4">
            <FootageRequestForm
              cameras={o.cameras.map((c) => ({ value: c.id, label: `${c.name} (${c.building})` }))}
              incidents={o.incidents.map((i) => ({ value: i.id, label: i.label }))}
              incidentRequired={!o.canRequestAny}
              defaultIncident={sp.incident}
            />
            <p className="mt-2 text-xs text-muted-foreground">Rentang maksimal 24 jam. Permintaan disetujui kepala sekolah (ajuan kepala sekolah disetujui admin); setelah itu admin mengamankan rekaman di sistem CCTV.</p>
          </div>
        </section>
      )}
      <nav aria-label="Saringan" className="flex gap-2">{tab(undefined, "Semua")}{tab("OPEN", "Belum selesai")}</nav>
      {res.data.length ? (
        <ul className="flex flex-col gap-2">
          {res.data.map((r) => (
            <li key={r.id}>
              <Link href={`/security/footage-requests/${r.id}`} className="flex flex-wrap items-start justify-between gap-2 rounded-2xl border bg-card p-4 hover:bg-muted/50">
                <div>
                  <p className="font-semibold">{r.camera.name} <span className="font-normal text-muted-foreground">· {r.camera.building}</span></p>
                  <p className="text-sm text-muted-foreground">{footageRange(r)}{r.incident ? ` · ${r.incident.incidentNo}` : ""}</p>
                  <p className="text-sm text-muted-foreground">Diajukan {r.requestedBy.name}, {formatDateTime(r.createdAt)}</p>
                </div>
                <FootageStatusBadge status={r.status} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Belum ada permintaan rekaman" />
      )}
    </div>
  );
}

export default function FootageRequestsPage(props: PageProps<"/security/footage-requests">) {
  return (
    <>
      <PageHeader title="Permintaan rekaman CCTV" description="Ajukan, setujui, dan catat rekaman yang diamankan. Setiap pembukaan rincian tercatat di log audit." />
      <Suspense fallback={<LoadingBlock rows={5} />}><Content {...props} /></Suspense>
    </>
  );
}
