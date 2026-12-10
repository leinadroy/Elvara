import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import type { AccessSummary, AlarmSummary, SecurityBoard } from "@smart-school/contracts";
import { ArrowRight, BellRing, Plus, ScanLine } from "lucide-react";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { IncidentCard } from "@/components/security/incident-bits";
import { DutyNotice, PermitCard, VisitCard } from "@/components/security/security-bits";
import { ROLE_AREA, homeFor } from "@/lib/areas";
import { apiGet, getMe } from "@/lib/api-server";

export const metadata: Metadata = { title: "Beranda" };

function Tile({ label, value, href, warn }: { label: string; value: number; href: string; warn?: boolean }) {
  return (
    <Link href={href} className="flex flex-col gap-1 rounded-2xl border bg-card p-4 hover:underline">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className={`text-3xl font-bold tabular-nums ${warn && value > 0 ? "text-primary" : ""}`}>{value}</span>
      {warn && value > 0 && <span className="text-xs text-muted-foreground">Perlu perhatian</span>}
    </Link>
  );
}

function Section({ title, href, children }: { title: string; href: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        <Link href={href} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">Buka <ArrowRight className="size-4" aria-hidden="true" /></Link>
      </div>
      {children}
    </section>
  );
}

/** Beranda petugas keamanan (FR-30.1): satu kolom, ramah tablet. */
async function Content() {
  const me = await getMe();
  if (ROLE_AREA[me.activeRole].area !== "security") redirect(homeFor(me.activeRole));
  const [res, acc, al] = await Promise.all([apiGet<SecurityBoard>("/security/board"), apiGet<AccessSummary>("/security/access-summary"), apiGet<AlarmSummary>("/security/alarm-summary")]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const b = res.data;
  const exitsOpen = b.exits.filter((e) => e.status === "APPROVED");
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <Link href="/security/incidents/new" className="inline-flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-lg font-semibold text-primary-foreground hover:bg-primary/90">
        <Plus className="size-6" aria-hidden="true" />Lapor insiden
      </Link>
      <Link href="/security/scan" className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl border bg-card px-5 text-base font-medium hover:bg-muted">
        <ScanLine className="size-5" aria-hidden="true" />Pindai kartu di gerbang
      </Link>
      {al.ok && al.data.openAlarms > 0 && (
        <Link href="/security/alarms" role="alert" className="flex items-center gap-3 rounded-2xl border-2 border-primary bg-accent p-4 font-semibold text-accent-foreground hover:underline">
          <BellRing className="size-6 shrink-0" aria-hidden="true" />{al.data.openAlarms} alarm belum diakui. Buka dan akui sekarang.
        </Link>
      )}
      <DutyNotice duty={b.duty} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Tamu di dalam" value={b.inside.length} href="/security/visits" />
        <Tile label="Dijadwalkan hari ini" value={b.expected.length} href="/security/visits#dijadwalkan" />
        <Tile label="Belum check-out" value={b.overdue.length} href="/security/visits" warn />
        <Tile label="Izin keluar belum dilepas" value={exitsOpen.length} href="/security/exit-permits" warn />
        <Tile label="Insiden terbuka" value={b.incidents.length} href="/security/incidents?status=OPEN" warn />
        <Tile label="Kendaraan di dalam" value={b.vehicles.inside} href="/security/vehicles" />
        <Tile label="Kendaraan belum keluar" value={b.vehicles.notExited} href="/security/vehicles#belum-keluar" warn />
        {al.ok && <Tile label="Alarm belum diakui" value={al.data.openAlarms} href="/security/alarms" warn />}
        {acc.ok && <Tile label="Lewat gerbang hari ini" value={acc.data.eventsToday} href="/security/access-log" />}
        {acc.ok && <Tile label="Anomali gerbang" value={acc.data.openAnomalies} href="/security/access-log#anom" warn />}
        {acc.ok && <Tile label="Perangkat gerbang offline" value={acc.data.offlineDevices} href="/security/access-log" warn />}
      </div>
      {b.incidents.length > 0 && (
        <Section title="Insiden terbuka" href="/security/incidents?status=OPEN">
          <ul className="flex flex-col gap-2">{b.incidents.slice(0, 5).map((i) => <IncidentCard key={i.id} i={i} />)}</ul>
        </Section>
      )}
      {b.overdue.length > 0 && (
        <Section title="Belum check-out" href="/security/visits">
          <ul className="flex flex-col gap-2">{b.overdue.map((v) => <VisitCard key={v.id} v={v} />)}</ul>
        </Section>
      )}
      <Section title="Izin keluar hari ini" href="/security/exit-permits">
        {exitsOpen.length ? <ul className="flex flex-col gap-2">{exitsOpen.map((p) => <PermitCard key={p.id} p={p} />)}</ul> : <p className="text-sm text-muted-foreground">Tidak ada siswa yang menunggu dilepas.</p>}
      </Section>
      <Section title="Tamu dijadwalkan hari ini" href="/security/visits#dijadwalkan">
        {b.expected.length ? <ul className="flex flex-col gap-2">{b.expected.map((v) => <VisitCard key={v.id} v={v} />)}</ul> : <p className="text-sm text-muted-foreground">Tidak ada tamu terjadwal.</p>}
      </Section>
    </div>
  );
}

export default function SecurityHomePage() {
  return (
    <>
      <PageHeader title="Beranda keamanan" description="Tamu, izin keluar siswa, insiden, kendaraan, dan tugas jaga Anda hari ini." />
      <Suspense fallback={<LoadingBlock rows={6} />}><Content /></Suspense>
    </>
  );
}
