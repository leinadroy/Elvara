import type { Metadata } from "next";
import { Suspense } from "react";
import { RIDER_STATUS_LABELS, TRIP_DIRECTION_LABELS, type RiderStatus, type TripDetail } from "@smart-school/contracts";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section } from "@/components/services/bits";
import { Manifest } from "@/components/transport/manifest";
import { RemoveRider, TripControls, TripManage } from "@/components/transport/transport-forms";
import { TripStatusPill } from "@/components/transport/transport-views";
import { apiGet } from "@/lib/api-server";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Manifest perjalanan" };

/** Manifest pendamping di ponsel 390 px (FR-40.3) dan detail perjalanan koordinator dengan linimasa (FR-40.10). */
async function Content({ params }: PageProps<"/transport/trips/[id]">) {
  const { id } = await params;
  const res = await apiGet<TripDetail>(`/transport/trips/${id}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const d = res.data;
  const t = d.trip;
  const riders = d.stops.flatMap((s) => s.riders);
  return (
    <>
      <PageHeader
        title={`${t.route.code} · ${TRIP_DIRECTION_LABELS[t.direction]} · ${t.date}`}
        description={`${t.route.name} · ${t.vehicle ? `${t.vehicle.label} (${t.vehicle.plate})` : "kendaraan belum ditentukan"} · pengemudi ${t.driverName ?? t.driverEmployee?.fullName ?? "—"} · pendamping ${t.escort?.fullName ?? "—"}`}
        back={{ href: "/transport/trips", label: "Perjalanan" }}
      />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2"><TripStatusPill t={t} />{t.cancelReason && <span className="text-sm text-muted-foreground">Alasan batal: {t.cancelReason}</span>}</div>
        <TripControls detail={d} />
        {!d.canOperate && t.status !== "CANCELLED" && <p className="text-sm text-muted-foreground">Mode baca. Catatan naik/turun dibuat pendamping perjalanan ini pada hari perjalanan, atau koordinator. Pengemudi melihat manifest tanpa mencatat.</p>}
        <Manifest detail={d} />
        {d.canManage && (
          <Section title="Pengaturan perjalanan (koordinator)" description="Perubahan manifest wajib alasan dan tercatat di linimasa.">
            <TripManage detail={d} />
            {riders.some((r) => r.status === "SCHEDULED" || r.status === "SKIPPED" || r.status === "NOT_BOARDED") && t.status !== "COMPLETED" && t.status !== "CANCELLED" && (
              <ul className="flex flex-col divide-y rounded-lg border text-sm">
                {riders.filter((r) => r.status === "SCHEDULED" || r.status === "SKIPPED" || r.status === "NOT_BOARDED").map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-2"><span>{r.student.fullName} · {RIDER_STATUS_LABELS[r.status as RiderStatus]}</span><RemoveRider riderId={r.id} version={r.version} name={r.student.fullName} /></li>
                ))}
              </ul>
            )}
          </Section>
        )}
        <Section title="Linimasa" description="Catatan naik, turun, tidak naik, dan koreksi beserta pencatatnya.">
          {d.events.length ? (
            <ol className="flex flex-col gap-1 text-sm">
              {d.events.map((e, i) => <li key={i}><span className="tabular-nums text-muted-foreground">{formatDateTime(e.at)}</span> · {e.student} · {RIDER_STATUS_LABELS[e.kind as RiderStatus] ?? e.kind} · {e.actor}{e.note ? ` · ${e.note}` : ""}</li>)}
            </ol>
          ) : <p className="text-sm text-muted-foreground">Belum ada catatan.</p>}
        </Section>
      </div>
    </>
  );
}

export default function Page(props: PageProps<"/transport/trips/[id]">) {
  return <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>;
}
