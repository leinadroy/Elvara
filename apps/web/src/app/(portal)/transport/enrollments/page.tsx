import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { TRANSPORT_ENROLLMENT_STATUS_LABELS, TRANSPORT_ENROLLMENT_STATUSES, type TransportEnrollmentView, type TransportRouteView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState, LoadingBlock, PageHeader } from "@/components/page-states";
import { EndEnrollment, EnrollmentDecision, HandoverToggle } from "@/components/transport/transport-forms";
import { EnrollmentStatusPill, enrollmentLine, todayJakarta } from "@/components/transport/transport-views";
import { apiGet, flatParams, getMe, toQuery } from "@/lib/api-server";

export const metadata: Metadata = { title: "Pendaftaran antar-jemput" };

async function Content({ searchParams }: PageProps<"/transport/enrollments">) {
  const params = await searchParams;
  const sp = flatParams(params);
  const me = await getMe();
  const manager = me.permissions.includes("transport:manage");
  const [res, routes] = await Promise.all([apiGet<TransportEnrollmentView[]>(`/transport/enrollments${toQuery(params, ["status", "routeId"])}`), apiGet<TransportRouteView[]>("/transport/routes")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const today = todayJakarta();
  const link = (patch: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ status: sp.status, routeId: sp.routeId, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/transport/enrollments${q.size ? `?${q}` : ""}`;
  };
  const pill = (active: boolean) => `rounded-full border px-3 py-1 ${active ? "border-primary bg-primary text-primary-foreground" : ""}`;
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Saring status" className="flex flex-wrap gap-2 text-sm">
        <Link href={link({ status: undefined })} aria-current={!sp.status ? "page" : undefined} className={pill(!sp.status)}>Aktif</Link>
        {TRANSPORT_ENROLLMENT_STATUSES.map((s) => <Link key={s} href={link({ status: s })} aria-current={sp.status === s ? "page" : undefined} className={pill(sp.status === s)}>{TRANSPORT_ENROLLMENT_STATUS_LABELS[s]}</Link>)}
      </nav>
      {routes.ok && routes.data.length > 1 && (
        <nav aria-label="Saring rute" className="flex flex-wrap gap-2 text-sm">
          <Link href={link({ routeId: undefined })} aria-current={!sp.routeId ? "page" : undefined} className={pill(!sp.routeId)}>Semua rute</Link>
          {routes.data.map((r) => <Link key={r.id} href={link({ routeId: r.id })} aria-current={sp.routeId === r.id ? "page" : undefined} className={pill(sp.routeId === r.id)}>{r.code} ({r.counts.accepted}/{r.counts.capacity ?? "—"})</Link>)}
        </nav>
      )}
      {!res.data.length ? <EmptyState title="Tidak ada pendaftaran" /> : (
        <ul className="flex flex-col gap-2">
          {res.data.map((e) => (
            <li key={e.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="flex flex-col">
                  <span className="font-semibold">{e.student.fullName}{e.student.classGroup ? ` · ${e.student.classGroup}` : ""}</span>
                  <span className="text-sm text-muted-foreground">{enrollmentLine(e)}</span>
                  {e.replacesId && <span className="text-sm">Pengajuan pindah dari pendaftaran berjalan</span>}
                  {e.note && <span className="text-sm">Catatan wali: {e.note}</span>}
                  {e.decisionNote && <span className="text-xs text-muted-foreground">Catatan keputusan: {e.decisionNote}</span>}
                </span>
                <span className="flex flex-wrap gap-1"><EnrollmentStatusPill status={e.status} />{e.handover && <span className="text-xs font-medium">Wajib diserahkan</span>}</span>
              </div>
              {manager && (
                <div className="flex flex-wrap items-start gap-2">
                  {(e.status === "APPLIED" || e.status === "WAITLISTED") && <EnrollmentDecision e={e} />}
                  {(e.status === "ACCEPTED" || e.status === "APPLIED") && <HandoverToggle e={e} />}
                  {(e.status === "ACCEPTED" || e.status === "APPLIED" || e.status === "WAITLISTED") && <EndEnrollment e={e} today={today} />}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/transport/enrollments">) {
  return (
    <>
      <PageHeader title="Pendaftaran antar-jemput" description="Setujui sesuai kapasitas kursi; bila penuh masuk daftar tunggu dan naik otomatis saat ada kursi." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>
    </>
  );
}
