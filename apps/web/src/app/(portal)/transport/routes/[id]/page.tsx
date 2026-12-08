import type { Metadata } from "next";
import { Suspense } from "react";
import type { RouteVersionView, SchoolVehicleView, TransportRouteView, TransportStopView } from "@smart-school/contracts";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section } from "@/components/services/bits";
import { EditRoute, EndStaff, RouteVersionEditor, StaffAssign } from "@/components/transport/transport-forms";
import { todayJakarta } from "@/components/transport/transport-views";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Rute" };

function VersionTable({ v }: { v: RouteVersionView }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 font-medium">#</th><th className="font-medium">Halte</th><th className="font-medium">Pagi</th><th className="font-medium">Pulang</th></tr></thead>
        <tbody className="divide-y">{v.stops.map((s) => <tr key={s.stopId}><td className="py-1 tabular-nums">{s.order}</td><td>{s.name}{s.landmark ? <span className="text-xs text-muted-foreground"> · {s.landmark}</span> : null}</td><td className="tabular-nums">{s.morningTime}</td><td className="tabular-nums">{s.afternoonTime}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

async function Content({ params }: PageProps<"/transport/routes/[id]">) {
  const { id } = await params;
  const me = await getMe();
  const manager = me.permissions.includes("transport:manage");
  const [res, stops, vehicles, employees] = await Promise.all([
    apiGet<TransportRouteView>(`/transport/routes/${id}`),
    apiGet<TransportStopView[]>("/transport/stops"),
    apiGet<SchoolVehicleView[]>("/transport/vehicles"),
    manager ? apiGet<{ id: string; fullName: string }[]>("/transport/employees") : Promise.resolve(null),
  ]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const r = res.data;
  const today = todayJakarta();
  const base = r.upcoming.at(-1) ?? r.current;
  return (
    <>
      <PageHeader title={`${r.code} · ${r.name}`} description={`${r.defaultVehicle ? `${r.defaultVehicle.label} (${r.defaultVehicle.plate}), ${r.defaultVehicle.seatCapacity} kursi` : "Kendaraan belum ditentukan"} · pengemudi ${r.driverName ?? "—"}${r.driverPhone ? ` (${r.driverPhone})` : ""}${r.driverEmployee ? " · berakun" : ""}`} back={{ href: "/transport/routes", label: "Rute" }} />
      <div className="flex flex-col gap-4">
        {manager && vehicles.ok && <EditRoute r={r} vehicles={vehicles.data.filter((v) => v.isActive).map((v) => ({ id: v.id, label: `${v.label} · ${v.seatCapacity} kursi` }))} employees={employees?.ok ? employees.data : []} />}
        <p className="text-sm">Kursi terpakai {r.counts.accepted}/{r.counts.capacity ?? "—"} · menunggu persetujuan {r.counts.applied} · daftar tunggu {r.counts.waitlisted}</p>
        <Section title={r.current ? `Halte berlaku (versi ${r.current.versionNo}, sejak ${r.current.effectiveFrom})` : "Belum ada halte berlaku"}>
          {r.current ? <VersionTable v={r.current} /> : <p className="text-sm text-muted-foreground">Susun halte di bawah.</p>}
        </Section>
        {r.upcoming.map((v) => <Section key={v.id} title={`Versi ${v.versionNo}, berlaku mulai ${v.effectiveFrom}`}><VersionTable v={v} /></Section>)}
        {manager && stops.ok && (
          <Section title="Terbitkan versi halte baru" description="Mulai dari urutan terakhir; ubah, lalu pilih tanggal berlaku.">
            <RouteVersionEditor routeId={r.id} stops={stops.data} today={today} initial={(base?.stops ?? []).map((s) => ({ stopId: s.stopId, morningTime: s.morningTime, afternoonTime: s.afternoonTime }))} />
          </Section>
        )}
        <Section title="Pendamping" description="Pendamping hanya melihat manifest perjalanan rute ini pada tanggal penugasan.">
          {r.staff.length ? (
            <ul className="flex flex-col divide-y rounded-lg border text-sm">
              {r.staff.map((s) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-2"><span>{s.employee.fullName} · {s.validFrom} s.d. {s.validUntil ?? "seterusnya"}</span>{manager && (!s.validUntil || s.validUntil >= today) && <EndStaff id={s.id} today={today} />}</li>)}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Belum ada pendamping.</p>}
          {manager && employees?.ok && <StaffAssign routeId={r.id} employees={employees.data} today={today} />}
        </Section>
      </div>
    </>
  );
}

export default function Page(props: PageProps<"/transport/routes/[id]">) {
  return <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>;
}
